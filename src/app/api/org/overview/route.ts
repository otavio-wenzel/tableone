import { NextResponse } from "next/server";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";

export async function GET() {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const [leagueAdminRows, tournamentAdminRows, squadMemberRows] =
      await Promise.all([
        db.orm.public.LeagueAdmin.where({ userId: session.user.id }).all(),
        db.orm.public.TournamentAdmin.where({ userId: session.user.id }).all(),
        db.orm.public.TeamMember
          .where({ playerId: session.player.id, status: "ACCEPTED" })
          .all(),
      ]);

    const squadAdminRows = squadMemberRows.filter(
      (m) => m.role === "MASTER" || m.role === "ADMIN"
    );

    const leagueIds = leagueAdminRows.map((r) => r.leagueId);
    const tournamentIds = tournamentAdminRows.map((r) => r.tournamentId);
    const squadIds = squadAdminRows.map((r) => r.teamId);

    const [
      leaguesRaw,
      tournamentsRaw,
      squadsRaw,
      leagueMembersRaw,
      leagueTournamentsRaw,
      participantsRaw,
      squadMembersAllRaw,
    ] = await Promise.all([
      leagueIds.length > 0
        ? db.orm.public.League.where((l) => l.id.in(leagueIds)).all()
        : Promise.resolve([]),
      tournamentIds.length > 0
        ? db.orm.public.Tournament.where((t) => t.id.in(tournamentIds)).all()
        : Promise.resolve([]),
      squadIds.length > 0
        ? db.orm.public.Team.where((t) => t.id.in(squadIds)).all()
        : Promise.resolve([]),
      leagueIds.length > 0
        ? db.orm.public.LeagueMember
            .where((m) => m.leagueId.in(leagueIds))
            .all()
        : Promise.resolve([]),
      leagueIds.length > 0
        ? db.orm.public.Tournament
            .where((t) => t.leagueId.in(leagueIds))
            .all()
        : Promise.resolve([]),
      tournamentIds.length > 0
        ? db.orm.public.Participant
            .where((p) => p.tournamentId.in(tournamentIds))
            .all()
        : Promise.resolve([]),
      squadIds.length > 0
        ? db.orm.public.TeamMember.where((m) => m.teamId.in(squadIds)).all()
        : Promise.resolve([]),
    ]);

    const leagueRoleById: Record<string, "MASTER" | "ADMIN"> = {};
    for (const r of leagueAdminRows) leagueRoleById[r.leagueId] = r.role;

    const tournamentRoleById: Record<string, "MASTER" | "ADMIN"> = {};
    for (const r of tournamentAdminRows) {
      tournamentRoleById[r.tournamentId] = r.role;
    }

    const squadMetaById: Record<
      string,
      { role: "MASTER" | "ADMIN" | "MEMBER"; isCaptain: boolean }
    > = {};
    for (const r of squadAdminRows) {
      squadMetaById[r.teamId] = { role: r.role, isCaptain: r.isCaptain };
    }

    const leagueMemberCount: Record<string, number> = {};
    for (const m of leagueMembersRaw) {
      leagueMemberCount[m.leagueId] = (leagueMemberCount[m.leagueId] ?? 0) + 1;
    }

    const leagueTournamentCount: Record<string, number> = {};
    for (const t of leagueTournamentsRaw) {
      if (!t.deletedAt && t.leagueId) {
        leagueTournamentCount[t.leagueId] =
          (leagueTournamentCount[t.leagueId] ?? 0) + 1;
      }
    }

    const participantCountByTournament: Record<string, number> = {};
    for (const p of participantsRaw) {
      participantCountByTournament[p.tournamentId] =
        (participantCountByTournament[p.tournamentId] ?? 0) + 1;
    }

    const memberCountBySquad: Record<string, number> = {};
    const pendingCountBySquad: Record<string, number> = {};
    for (const m of squadMembersAllRaw) {
      if (m.status === "ACCEPTED") {
        memberCountBySquad[m.teamId] = (memberCountBySquad[m.teamId] ?? 0) + 1;
      } else if (m.status === "PENDING") {
        pendingCountBySquad[m.teamId] =
          (pendingCountBySquad[m.teamId] ?? 0) + 1;
      }
    }

    const leagues = leaguesRaw
      .filter((l) => !l.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((l) => ({
        id: l.id,
        name: l.name,
        slug: l.slug,
        region: l.region,
        role: leagueRoleById[l.id] ?? "ADMIN",
        membersCount: leagueMemberCount[l.id] ?? 0,
        tournamentsCount: leagueTournamentCount[l.id] ?? 0,
      }));

    const tournaments = tournamentsRaw
      .filter((t) => !t.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
        mode: t.mode,
        battleFormat: t.battleFormat,
        leagueId: t.leagueId,
        role: tournamentRoleById[t.id] ?? "ADMIN",
        participantsCount: participantCountByTournament[t.id] ?? 0,
      }));

    const squads = squadsRaw
      .filter((s) => !s.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((s) => ({
        id: s.id,
        name: s.name,
        tag: s.tag,
        role: squadMetaById[s.id]?.role ?? "ADMIN",
        isCaptain: squadMetaById[s.id]?.isCaptain ?? false,
        membersCount: memberCountBySquad[s.id] ?? 0,
        pendingInvitesCount: pendingCountBySquad[s.id] ?? 0,
      }));

    return NextResponse.json({
      leagues,
      tournaments,
      squads,
    });
  } catch (err) {
    console.error("Erro em GET /api/org/overview:", err);
    return NextResponse.json(
      { error: "Erro ao carregar painel de organização." },
      { status: 500 }
    );
  }
}