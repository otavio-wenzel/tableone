import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import { generateNextRoundOrStage } from "@/lib/bracket-engine";
import { getBestAwardByPlayerIds } from "@/lib/awards";
import {
  getLeagueAdminRole,
  recalculateLeagueStandings,
  snapshotLeagueRanksForTournament,
} from "@/lib/leagues";

const patchTournamentSchema = z.object({
  status: z
    .enum([
      "DRAFT",
      "REGISTRATION_OPEN",
      "IN_PROGRESS",
      "COMPLETED",
      "CANCELLED",
    ])
    .optional(),
  leagueId: z.string().uuid().nullable().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  registrationClosesAt: z.string().datetime().nullable().optional(),
  chatEnabled: z.boolean().optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const tournament = await db.orm.public.Tournament.where({ slug }).first();

    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const session = await getCurrentUser();
    const adminRole = session
      ? await getTournamentAdminRole(tournament.id, session.user.id)
      : null;

    const [stages, boardConfigs, participants, showSixEntries] =
      await Promise.all([
        db.orm.public.TournamentStage
          .where({ tournamentId: tournament.id })
          .all(),
        db.orm.public.TournamentBoardConfig
          .where({ tournamentId: tournament.id })
          .all(),
        db.orm.public.Participant.where({ tournamentId: tournament.id }).all(),
        db.orm.public.ShowSixEntry.where({ tournamentId: tournament.id }).all(),
      ]);

    const playerIds = participants
      .map((p) => p.playerId)
      .filter((id): id is string => Boolean(id));

    const players =
      playerIds.length > 0
        ? await db.orm.public.Player
            .where((p) => p.id.in(playerIds))
            .all()
        : [];

    const teamIds = participants
      .map((p) => p.teamId)
      .filter((id): id is string => Boolean(id));

    const teams =
      teamIds.length > 0
        ? await db.orm.public.Team.where((t) => t.id.in(teamIds)).all()
        : [];
    const teamMap: Record<string, (typeof teams)[number]> = {};
    for (const tm of teams) teamMap[tm.id] = tm;

    const bestAwards = await getBestAwardByPlayerIds(playerIds);

    const playerMap = new Map(players.map((p) => [p.id, p]));
    const showSixByPlayer = new Map(showSixEntries.map((e) => [e.playerId, e]));

    const participantList = participants
      .sort((a, b) => (a.seed ?? 9999) - (b.seed ?? 9999) || a.createdAt.getTime() - b.createdAt.getTime())
      .map((p) => {
        const player = p.playerId ? playerMap.get(p.playerId) : null;
        const entry = p.playerId ? showSixByPlayer.get(p.playerId) : null;
        return {
          id: p.id,
          playerId: p.playerId,
          teamId: p.teamId,
          teamTag: p.teamId ? (teamMap[p.teamId]?.tag ?? null) : null,
          displayNick: p.teamId
            ? `${teamMap[p.teamId]?.tag ?? "SQUAD"} ${teamMap[p.teamId]?.name ?? "Esquadrão"}`
            : (player?.displayNick ?? "Desconhecido"),
          countryCode: p.teamId
            ? (teamMap[p.teamId]?.countryCode ?? null)
            : (player?.countryCode ?? null),
          hasAccount: Boolean(player?.userId),
          bestAward: p.playerId ? (bestAwards[p.playerId] ?? null) : null,
          seed: p.seed,
          checkedIn: p.checkedIn,
          dropped: p.dropped,
          hasShowSix: Boolean(entry),
          showSixLocked: Boolean(entry?.lockedAt),
        };
      });

    // Verifica se o jogador logado já está inscrito e carrega seu Show 6 (se existir)
    const myParticipant = session
      ? participants.find((p) => p.playerId === session.player.id) ?? null
      : null;

    let myShowSix = null;
    if (session && myParticipant) {
      const myEntry = showSixByPlayer.get(session.player.id);
      if (myEntry) {
        const myPokemon = await db.orm.public.ShowSixPokemon
          .where({ showSixEntryId: myEntry.id })
          .all();

        myShowSix = {
          entryId: myEntry.id,
          savedShowSixId: myEntry.savedShowSixId,
          lockedAt: myEntry.lockedAt,
          pokemon: myPokemon
            .sort((a, b) => a.slot - b.slot)
            .map((pk) => ({
              slot: pk.slot,
              speciesId: pk.speciesId,
              isShadow: pk.isShadow,
              fastMoveId: pk.fastMoveId,
              chargedMove1Id: pk.chargedMove1Id,
              chargedMove2Id: pk.chargedMove2Id,
              chargedMove3Id: pk.chargedMove3Id,
            })),
        };
      }
    }

    return NextResponse.json({
      tournament: {
        id: tournament.id,
        leagueId: tournament.leagueId,
        name: tournament.name,
        slug: tournament.slug,
        status: tournament.status,
        mode: tournament.mode,
        registrationMode: tournament.registrationMode,
        seedingMode: tournament.seedingMode,
        maxParticipants: tournament.maxParticipants,
        bestOf: tournament.bestOf,
        battleFormat: tournament.battleFormat,
        isHybridFormat: tournament.isHybridFormat,
        allowMegas: tournament.allowMegas,
        maxMegasPerTeam: tournament.maxMegasPerTeam,
        requireShowSix: tournament.requireShowSix,
        showSixVisibility: tournament.showSixVisibility,
        showSixLockPolicy: tournament.showSixLockPolicy,
        isAtomic: tournament.isAtomic,
        roundDurationMinutes: tournament.roundDurationMinutes,
        autoAdvanceRound: tournament.autoAdvanceRound,
        autoAdvanceDelayMinutes: tournament.autoAdvanceDelayMinutes,
        chatEnabled: tournament.chatEnabled,
        teamMatchSize: tournament.teamMatchSize,
        teamMaxRosterSize: tournament.teamMaxRosterSize,
        teamLineupMode: tournament.teamLineupMode,
        startsAt: tournament.startsAt,
        endsAt: tournament.endsAt,
        registrationClosesAt: tournament.registrationClosesAt,
        startMode: tournament.startMode,
        registrationOpensAt: tournament.registrationOpensAt,
      },
      stages: stages.sort((a, b) => a.order - b.order),
      boardConfigs: boardConfigs.sort((a, b) => a.boardNumber - b.boardNumber),
      participants: participantList,
      viewer: {
        authenticated: Boolean(session),
        playerId: session?.player.id ?? null,
        adminRole,
        isRegistered: Boolean(myParticipant),
        myShowSix,
      },
    });
  } catch (err) {
    console.error("Erro em GET /api/tournaments/[slug]:", err);
    return NextResponse.json(
      { error: "Erro ao carregar torneio." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const { slug } = await context.params;
    const tournament = await db.orm.public.Tournament.where({ slug }).first();
    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const role = await getTournamentAdminRole(tournament.id, session.user.id);
    if (!role) {
      return NextResponse.json(
        { error: "Apenas administradores do torneio podem alterá-lo." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = patchTournamentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    const now = new Date();
    const isStartingNow =
      parsed.data.status === "IN_PROGRESS" &&
      tournament.status !== "IN_PROGRESS";

    if (parsed.data.status) {
      updateData.status = parsed.data.status;

      if (isStartingNow) {
        const countParticipants = await db.orm.public.Participant
          .where({ tournamentId: tournament.id })
          .all();
        if (countParticipants.length < 2) {
          return NextResponse.json(
            {
              error:
                "É necessário pelo menos 2 participantes para iniciar o torneio.",
            },
            { status: 400 }
          );
        }

        if (!tournament.startsAt) updateData.startsAt = now;

        // Trava automaticamente todos os Show 6 inscritos quando o torneio exige time fixo
        if (
          tournament.requireShowSix &&
          tournament.showSixLockPolicy === "FIXED_TOURNAMENT"
        ) {
          await db.orm.public.ShowSixEntry
            .where({ tournamentId: tournament.id })
            .updateAll({ lockedAt: now });
        }
      }

      if (parsed.data.status === "COMPLETED") {
        updateData.completedAt = now;
        if (tournament.chatEnabled) {
          updateData.chatExpiresAt = new Date(
            now.getTime() + 7 * 24 * 60 * 60 * 1000
          );
        }
      }
    }

    if (parsed.data.startsAt !== undefined) {
      updateData.startsAt = parsed.data.startsAt
        ? new Date(parsed.data.startsAt)
        : null;
    }
    if (parsed.data.endsAt !== undefined) {
      updateData.endsAt = parsed.data.endsAt
        ? new Date(parsed.data.endsAt)
        : null;
    }
    if (parsed.data.registrationClosesAt !== undefined) {
      updateData.registrationClosesAt = parsed.data.registrationClosesAt
        ? new Date(parsed.data.registrationClosesAt)
        : null;
    }
    if (parsed.data.chatEnabled !== undefined) {
      updateData.chatEnabled = parsed.data.chatEnabled;
    }

    if (parsed.data.leagueId !== undefined) {
      if (role !== "MASTER") {
        return NextResponse.json(
          { error: "Apenas o Master do torneio pode alterar o vínculo com liga." },
          { status: 403 }
        );
      }

      if (parsed.data.leagueId !== null) {
        const league = await db.orm.public.League
          .where({ id: parsed.data.leagueId })
          .first();
        if (!league || league.deletedAt) {
          return NextResponse.json(
            { error: "Liga não encontrada." },
            { status: 404 }
          );
        }
        const leagueRole = await getLeagueAdminRole(league.id, session.user.id);
        if (!leagueRole) {
          return NextResponse.json(
            {
              error:
                "Você precisa ser administrador da liga para vincular este torneio a ela.",
            },
            { status: 403 }
          );
        }
      }

      updateData.leagueId = parsed.data.leagueId;
    }

    await db.orm.public.Tournament
      .where({ id: tournament.id })
      .updateFirst(updateData);

    const effectiveLeagueId =
      parsed.data.leagueId !== undefined
        ? parsed.data.leagueId
        : tournament.leagueId;

    if (parsed.data.status === "COMPLETED" && effectiveLeagueId) {
      await recalculateLeagueStandings(effectiveLeagueId);
    }

    if (isStartingNow) {
      if (effectiveLeagueId) {
        await snapshotLeagueRanksForTournament(tournament.id, effectiveLeagueId);
      }
      await generateNextRoundOrStage(tournament.id, {
        actorUserId: session.user.id,
      });
    }

    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "TOURNAMENT",
      entityId: tournament.id,
      action: "UPDATE_TOURNAMENT",
      payload: parsed.data,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erro em PATCH /api/tournaments/[slug]:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar torneio." },
      { status: 500 }
    );
  }
}