import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";
import { getTeamMemberRole } from "@/lib/teams";
import { getBestAwardByPlayerIds } from "@/lib/awards";

const teamActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("invite_player"),
    nick: z.string().trim().min(3).max(15),
  }),
  z.object({
    action: z.literal("respond_invite"),
    accept: z.boolean(),
  }),
  z.object({
    action: z.literal("leave_team"),
  }),
  z.object({
    action: z.literal("remove_member"),
    playerId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("transfer_captain"),
    newCaptainPlayerId: z.string().uuid(),
  }),
]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ tag: string }> }
) {
  try {
    const { tag } = await context.params;
    const upperTag = decodeURIComponent(tag).toUpperCase();

    const team = await db.orm.public.Team.where({ tag: upperTag }).first();
    if (!team || team.deletedAt) {
      return NextResponse.json(
        { error: "Equipe não encontrada." },
        { status: 404 }
      );
    }

    const session = await getCurrentUser();

    const [membersRaw, participations] = await Promise.all([
      db.orm.public.TeamMember.where({ teamId: team.id }).all(),
      db.orm.public.Participant.where({ teamId: team.id }).all(),
    ]);

    const playerIds = [...new Set(membersRaw.map((m) => m.playerId))];
    const tournamentIds = [...new Set(participations.map((p) => p.tournamentId))];
    const participantIds = participations.map((p) => p.id);

    const [players, bestAwards, tournaments, matchesA, matchesB] =
      await Promise.all([
        playerIds.length > 0
          ? db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
          : Promise.resolve([]),
        getBestAwardByPlayerIds(playerIds),
        tournamentIds.length > 0
          ? db.orm.public.Tournament
              .where((t) => t.id.in(tournamentIds))
              .all()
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
      ]);

    const playerById: Record<string, (typeof players)[number]> = {};
    for (const pl of players) playerById[pl.id] = pl;

    const tournamentById: Record<string, (typeof tournaments)[number]> = {};
    for (const t of tournaments) tournamentById[t.id] = t;

    const myMembership = session
      ? membersRaw.find((m) => m.playerId === session.player.id) ?? null
      : null;

    const myParticipantIdSet = new Set(participantIds);
    const seenMatches = new Set<string>();
    let wins = 0;
    let losses = 0;
    for (const m of [...matchesA, ...matchesB]) {
      if (seenMatches.has(m.id)) continue;
      seenMatches.add(m.id);
      if (m.status !== "COMPLETED" || !m.winnerId) continue;
      if (myParticipantIdSet.has(m.winnerId)) wins++;
      else losses++;
    }

    const acceptedMembers = membersRaw
      .filter((m) => m.status === "ACCEPTED")
      .sort((a, b) => (a.role === "CAPTAIN" ? -1 : b.role === "CAPTAIN" ? 1 : 0))
      .map((m) => ({
        playerId: m.playerId,
        displayNick: playerById[m.playerId]?.displayNick ?? "Treinador",
        role: m.role,
        joinedAt: m.joinedAt,
        bestAward: bestAwards[m.playerId] ?? null,
      }));

    const pendingInvites =
      myMembership?.role === "CAPTAIN" && myMembership.status === "ACCEPTED"
        ? membersRaw
            .filter((m) => m.status === "PENDING")
            .map((m) => ({
              playerId: m.playerId,
              displayNick: playerById[m.playerId]?.displayNick ?? "Treinador",
              joinedAt: m.joinedAt,
            }))
        : [];

    const history = participations
      .map((p) => {
        const t = tournamentById[p.tournamentId];
        if (!t || t.deletedAt) return null;
        return {
          tournamentId: t.id,
          name: t.name,
          slug: t.slug,
          status: t.status,
          finalPlacement: p.finalPlacement,
          createdAt: t.createdAt,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return NextResponse.json({
      team: {
        id: team.id,
        name: team.name,
        tag: team.tag,
        logoUrl: team.logoUrl,
        createdAt: team.createdAt,
      },
      viewer: {
        authenticated: Boolean(session),
        role: myMembership?.status === "ACCEPTED" ? myMembership.role : null,
        hasPendingInvite: myMembership?.status === "PENDING",
      },
      stats: {
        tournamentsPlayed: history.length,
        wins,
        losses,
      },
      members: acceptedMembers,
      pendingInvites,
      history,
    });
  } catch (err) {
    console.error("Erro em GET /api/teams/[tag]:", err);
    return NextResponse.json(
      { error: "Erro ao carregar equipe." },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tag: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const { tag } = await context.params;
    const team = await db.orm.public.Team
      .where({ tag: decodeURIComponent(tag).toUpperCase() })
      .first();

    if (!team || team.deletedAt) {
      return NextResponse.json(
        { error: "Equipe não encontrada." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = teamActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Ação inválida." },
        { status: 400 }
      );
    }

    const d = parsed.data;

    // 1. RESPONDER CONVITE
    if (d.action === "respond_invite") {
      const invite = await db.orm.public.TeamMember
        .where({ teamId: team.id, playerId: session.player.id, status: "PENDING" })
        .first();

      if (!invite) {
        return NextResponse.json(
          { error: "Convite pendente não encontrado." },
          { status: 404 }
        );
      }

      await db.orm.public.TeamMember
        .where({ id: invite.id })
        .updateFirst({ status: d.accept ? "ACCEPTED" : "DECLINED" });

      return NextResponse.json({
        ok: true,
        message: d.accept
          ? `Você agora faz parte da equipe [${team.tag}] ${team.name}!`
          : "Convite recusado.",
      });
    }

    // 2. SAIR DA EQUIPE
    if (d.action === "leave_team") {
      const membership = await db.orm.public.TeamMember
        .where({ teamId: team.id, playerId: session.player.id, status: "ACCEPTED" })
        .first();

      if (!membership) {
        return NextResponse.json(
          { error: "Você não faz parte desta equipe." },
          { status: 404 }
        );
      }

      if (membership.role === "CAPTAIN") {
        const others = await db.orm.public.TeamMember
          .where({ teamId: team.id, status: "ACCEPTED" })
          .all();
        if (others.length > 1) {
          return NextResponse.json(
            {
              error:
                "Transfira a capitania para outro membro antes de sair da equipe.",
            },
            { status: 409 }
          );
        }
      }

      await db.orm.public.TeamMember.where({ id: membership.id }).deleteFirst();
      return NextResponse.json({ ok: true, message: "Você saiu da equipe." });
    }

    // AÇÕES EXCLUSIVAS DO CAPITÃO
    const myRole = await getTeamMemberRole(team.id, session.player.id);
    if (myRole !== "CAPTAIN") {
      return NextResponse.json(
        { error: "Apenas o capitão da equipe pode executar esta ação." },
        { status: 403 }
      );
    }

    if (d.action === "invite_player") {
      const targetPlayer = await db.orm.public.Player
        .where({ normalizedNick: normalizeNick(d.nick) })
        .first();

      if (!targetPlayer || !targetPlayer.userId) {
        return NextResponse.json(
          {
            error: `Jogador "${d.nick}" não encontrado ou ainda não possui conta criada no Table One.`,
          },
          { status: 404 }
        );
      }

      const existing = await db.orm.public.TeamMember
        .where({ teamId: team.id, playerId: targetPlayer.id })
        .first();

      if (existing) {
        if (existing.status === "ACCEPTED") {
          return NextResponse.json(
            { error: `${targetPlayer.displayNick} já faz parte da equipe.` },
            { status: 409 }
          );
        }
        if (existing.status === "PENDING") {
          return NextResponse.json(
            { error: `Já existe um convite pendente para ${targetPlayer.displayNick}.` },
            { status: 409 }
          );
        }

        await db.orm.public.TeamMember
          .where({ id: existing.id })
          .updateFirst({ status: "PENDING", role: "MEMBER" });
      } else {
        await db.orm.public.TeamMember.create({
          teamId: team.id,
          playerId: targetPlayer.id,
          role: "MEMBER",
          status: "PENDING",
        });
      }

      return NextResponse.json(
        { ok: true, message: `Convite enviado para ${targetPlayer.displayNick}!` },
        { status: 201 }
      );
    }

    if (d.action === "remove_member") {
      if (d.playerId === session.player.id) {
        return NextResponse.json(
          { error: "Use a opção 'Sair da equipe' para remover a si mesmo." },
          { status: 400 }
        );
      }

      await db.orm.public.TeamMember
        .where({ teamId: team.id, playerId: d.playerId })
        .deleteAll();

      return NextResponse.json({ ok: true, message: "Membro/convite removido." });
    }

    // transfer_captain
    const targetMember = await db.orm.public.TeamMember
      .where({
        teamId: team.id,
        playerId: d.newCaptainPlayerId,
        status: "ACCEPTED",
      })
      .first();

    if (!targetMember) {
      return NextResponse.json(
        { error: "O novo capitão precisa ser um membro ativo da equipe." },
        { status: 404 }
      );
    }

    await db.orm.public.TeamMember
      .where({ teamId: team.id, playerId: session.player.id })
      .updateFirst({ role: "MEMBER" });

    await db.orm.public.TeamMember
      .where({ id: targetMember.id })
      .updateFirst({ role: "CAPTAIN" });

    return NextResponse.json({
      ok: true,
      message: "Capitania transferida com sucesso!",
    });
  } catch (err) {
    console.error("Erro em POST /api/teams/[tag]:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar equipe." },
      { status: 500 }
    );
  }
}