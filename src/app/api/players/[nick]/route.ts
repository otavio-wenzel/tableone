import { NextResponse } from "next/server";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";
import { buildAwardBadge } from "@/lib/awards-constants";

export async function GET(
  _request: Request,
  context: { params: Promise<{ nick: string }> }
) {
  try {
    const { nick } = await context.params;
    const normalizedNick = normalizeNick(decodeURIComponent(nick));

    const player = await db.orm.public.Player
      .where({ normalizedNick })
      .first();

    if (!player) {
      return NextResponse.json(
        { error: "Treinador não encontrado." },
        { status: 404 }
      );
    }

    const session = await getCurrentUser();
    const isOwner = Boolean(session && session.player.id === player.id);

    const [participations, awardsRaw, teamMemberships] = await Promise.all([
      db.orm.public.Participant.where({ playerId: player.id }).all(),
      db.orm.public.Award.where({ playerId: player.id }).all(),
      db.orm.public.TeamMember
        .where({ playerId: player.id, status: "ACCEPTED" })
        .all(),
    ]);

    const squadIds = teamMemberships.map((m) => m.teamId);

    const tournamentIds = [
      ...new Set(
        [
          ...participations.map((p) => p.tournamentId),
          ...awardsRaw.map((a) => a.tournamentId),
        ].filter((id): id is string => Boolean(id))
      ),
    ];

    const leagueIds = [
      ...new Set(
        awardsRaw
          .map((a) => a.leagueId)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const participantIds = participations.map((p) => p.id);

    const [tournaments, leagues, matchesAsA, matchesAsB, squadsRaw] =
      await Promise.all([
        tournamentIds.length > 0
          ? db.orm.public.Tournament
              .where((t) => t.id.in(tournamentIds))
              .all()
          : Promise.resolve([]),
        leagueIds.length > 0
          ? db.orm.public.League.where((l) => l.id.in(leagueIds)).all()
          : Promise.resolve([]),
        participantIds.length > 0
          ? db.orm.public.Match
              .where((m) => m.participantAId.in(participantIds))
              .all()
          : Promise.resolve([]),
        participantIds.length > 0
          ? db.orm.public.Match
              .where((m) => m.participantBId.in(participantIds))
              .all()
          : Promise.resolve([]),
        squadIds.length > 0
          ? db.orm.public.Team.where((t) => t.id.in(squadIds)).all()
          : Promise.resolve([]),
      ]);

    const mySquads = squadsRaw
      .filter((t) => !t.deletedAt)
      .sort((a, b) => a.tag.localeCompare(b.tag, "pt-BR"))
      .map((t) => ({ id: t.id, tag: t.tag, name: t.name }));

    let primarySquad: { id: string; tag: string; name: string } | null = null;
    if (player.showPrimarySquadTag && mySquads.length > 0) {
      if (player.primarySquadId) {
        primarySquad =
          mySquads.find((s) => s.id === player.primarySquadId) ?? null;
      }
      if (!primarySquad && mySquads.length === 1) {
        primarySquad = mySquads[0];
      }
    }

    const tournamentMap: Record<string, (typeof tournaments)[number]> = {};
    for (const t of tournaments) tournamentMap[t.id] = t;

    const leagueMap: Record<string, (typeof leagues)[number]> = {};
    for (const l of leagues) leagueMap[l.id] = l;

    const myParticipantIdSet = new Set(participantIds);
    const seenMatches = new Set<string>();
    let wins = 0;
    let losses = 0;

    for (const m of [...matchesAsA, ...matchesAsB]) {
      if (seenMatches.has(m.id)) continue;
      seenMatches.add(m.id);
      if (m.status !== "COMPLETED" || !m.winnerId) continue;

      if (myParticipantIdSet.has(m.winnerId)) wins++;
      else losses++;
    }

    const sortedAwards = [...awardsRaw].sort(
      (a, b) =>
        b.priority - a.priority ||
        b.awardedAt.getTime() - a.awardedAt.getTime()
    );

    const bestAward = sortedAwards[0]
      ? buildAwardBadge(
          sortedAwards[0].placement,
          sortedAwards[0].priority,
          Boolean(sortedAwards[0].leagueId)
        )
      : null;

    const trophyCounts = { first: 0, second: 0, third: 0, fourth: 0 };
    for (const aw of sortedAwards) {
      if (aw.placement === 1) trophyCounts.first++;
      else if (aw.placement === 2) trophyCounts.second++;
      else if (aw.placement === 3) trophyCounts.third++;
      else if (aw.placement === 4) trophyCounts.fourth++;
    }

    const awards = sortedAwards.map((aw) => {
      const t = aw.tournamentId ? tournamentMap[aw.tournamentId] : null;
      const l = aw.leagueId ? leagueMap[aw.leagueId] : null;
      return {
        id: aw.id,
        awardedAt: aw.awardedAt,
        badge: buildAwardBadge(aw.placement, aw.priority, Boolean(aw.leagueId)),
        tournamentName: t?.name ?? null,
        tournamentSlug: t?.slug ?? null,
        leagueName: l?.name ?? null,
        leagueSlug: l?.slug ?? null,
      };
    });

    const history = participations
      .map((p) => {
        const t = tournamentMap[p.tournamentId];
        if (!t || t.deletedAt) return null;
        return {
          tournamentId: t.id,
          name: t.name,
          slug: t.slug,
          battleFormat: t.battleFormat,
          status: t.status,
          finalPlacement: p.finalPlacement,
          createdAt: t.createdAt,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return NextResponse.json({
      player: {
        id: player.id,
        displayNick: player.displayNick,
        hasAccount: Boolean(player.userId),
        friendCode: player.friendCode,
        countryCode: player.countryCode,
        region: player.region,
        showPrimarySquadTag: player.showPrimarySquadTag,
        primarySquadId: player.primarySquadId,
      },
      primarySquad,
      mySquads,
      isOwner,
      bestAward,
      trophyCounts,
      stats: {
        tournamentsPlayed: history.length,
        wins,
        losses,
        winRate:
          wins + losses > 0
            ? Number(((wins / (wins + losses)) * 100).toFixed(1))
            : 0,
      },
      awards,
      history,
    });
  } catch (err) {
    console.error("Erro em GET /api/players/[nick]:", err);
    return NextResponse.json(
      { error: "Erro ao carregar perfil do treinador." },
      { status: 500 }
    );
  }
}