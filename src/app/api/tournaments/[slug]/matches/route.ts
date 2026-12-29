import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import {
  computeStageStandings,
  generateNextRoundOrStage,
} from "@/lib/bracket-engine";
import { recalculateLeagueStandings } from "@/lib/leagues";

const actionSchema = z.object({
  action: z.enum(["generate_next", "finalize_tournament"]),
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

    const [stagesRaw, participantsRaw, matchesRaw, showSixEntries] =
      await Promise.all([
        db.orm.public.TournamentStage
          .where({ tournamentId: tournament.id })
          .all(),
        db.orm.public.Participant.where({ tournamentId: tournament.id }).all(),
        db.orm.public.Match.where({ tournamentId: tournament.id }).all(),
        db.orm.public.ShowSixEntry.where({ tournamentId: tournament.id }).all(),
      ]);

    const playerIds = participantsRaw
      .map((p) => p.playerId)
      .filter((id): id is string => Boolean(id));

    const players =
      playerIds.length > 0
        ? await db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
        : [];

    const teamIds = participantsRaw
      .map((p) => p.teamId)
      .filter((id): id is string => Boolean(id));

    const teams =
      teamIds.length > 0
        ? await db.orm.public.Team.where((t) => t.id.in(teamIds)).all()
        : [];
    const teamMap: Record<string, (typeof teams)[number]> = {};
    for (const tm of teams) teamMap[tm.id] = tm;

    const playerById: Record<string, (typeof players)[number]> = {};
    for (const pl of players) playerById[pl.id] = pl;

    const participantById: Record<string, (typeof participantsRaw)[number]> = {};
    const nickByParticipantId: Record<string, string> = {};
    const countryCodeByParticipantId: Record<string, string | null> = {};

    for (const p of participantsRaw) {
      participantById[p.id] = p;
      nickByParticipantId[p.id] = p.teamId
        ? `${teamMap[p.teamId]?.tag ?? "SQUAD"} ${teamMap[p.teamId]?.name ?? "Esquadrão"}`
        : p.playerId
        ? (playerById[p.playerId]?.displayNick ?? "Desconhecido")
        : "Desconhecido";
      countryCodeByParticipantId[p.id] = p.teamId
        ? (teamMap[p.teamId]?.countryCode ?? null)
        : p.playerId
        ? (playerById[p.playerId]?.countryCode ?? null)
        : null;
    }

    const myParticipant = session
      ? participantsRaw.find((p) => p.playerId === session.player.id) ?? null
      : null;

    // Descobre quais adversários o viewer tem direito de ver o Show 6
    const visiblePlayerIds = new Set<string>();
    if (tournament.showSixVisibility === "PUBLIC" || adminRole) {
      for (const pid of playerIds) visiblePlayerIds.add(pid);
    } else if (myParticipant) {
      if (myParticipant.playerId) visiblePlayerIds.add(myParticipant.playerId);
      for (const m of matchesRaw) {
        if (m.participantAId === myParticipant.id && m.participantBId) {
          const opp = participantById[m.participantBId];
          if (opp?.playerId) visiblePlayerIds.add(opp.playerId);
        } else if (m.participantBId === myParticipant.id && m.participantAId) {
          const opp = participantById[m.participantAId];
          if (opp?.playerId) visiblePlayerIds.add(opp.playerId);
        }
      }
    }

    const visibleEntries = showSixEntries.filter((e) =>
      visiblePlayerIds.has(e.playerId)
    );
    const visibleEntryIds = visibleEntries.map((e) => e.id);
    const visiblePokemon =
      visibleEntryIds.length > 0
        ? await db.orm.public.ShowSixPokemon
            .where((pk) => pk.showSixEntryId.in(visibleEntryIds))
            .all()
        : [];

    const pokemonByEntryId: Record<string, typeof visiblePokemon> = {};
    for (const pk of visiblePokemon) {
      if (!pokemonByEntryId[pk.showSixEntryId]) {
        pokemonByEntryId[pk.showSixEntryId] = [];
      }
      pokemonByEntryId[pk.showSixEntryId].push(pk);
    }

    const showSixByParticipantId: Record<
      string,
      Array<{
        slot: number;
        speciesId: string;
        isShadow: boolean;
        fastMoveId: string;
        chargedMove1Id: string;
        chargedMove2Id: string | null;
        chargedMove3Id: string | null;
      }>
    > = {};

    for (const p of participantsRaw) {
      if (!p.playerId) continue;
      const entry = visibleEntries.find((e) => e.playerId === p.playerId);
      if (!entry) continue;
      showSixByParticipantId[p.id] = (pokemonByEntryId[entry.id] ?? [])
        .sort((a, b) => a.slot - b.slot)
        .map((pk) => ({
          slot: pk.slot,
          speciesId: pk.speciesId,
          isShadow: pk.isShadow,
          fastMoveId: pk.fastMoveId,
          chargedMove1Id: pk.chargedMove1Id,
          chargedMove2Id: pk.chargedMove2Id,
          chargedMove3Id: pk.chargedMove3Id,
        }));
    }

    const stages = stagesRaw.sort((a, b) => a.order - b.order);

    const stageViews = stages.map((st) => {
      const stMatches = matchesRaw
        .filter((m) => m.stageId === st.id)
        .sort(
          (a, b) =>
            a.roundNumber - b.roundNumber ||
            (a.groupNumber ?? 0) - (b.groupNumber ?? 0)
        );

      const standings = computeStageStandings({
        participants: participantsRaw,
        nickByParticipantId,
        stageMatches: stMatches,
        tiebreakerRules: tournament.tiebreakerRules,
      }).map((s) => ({
        ...s,
        countryCode: countryCodeByParticipantId[s.participantId] ?? null,
      }));

      const matchesPayload = stMatches.map((m) => {
        const pA = m.participantAId ? participantById[m.participantAId] : null;
        const pB = m.participantBId ? participantById[m.participantBId] : null;
        const playerA = pA?.playerId ? playerById[pA.playerId] : null;
        const playerB = pB?.playerId ? playerById[pB.playerId] : null;

        return {
          id: m.id,
          roundNumber: m.roundNumber,
          groupNumber: m.groupNumber,
          bracketSide: m.bracketSide,
          status: m.status,
          scoreA: m.scoreA,
          scoreB: m.scoreB,
          winnerId: m.winnerId,
          deadlineAt: m.deadlineAt,
          reportedScoreAByA: m.reportedScoreAByA,
          reportedScoreBByA: m.reportedScoreBByA,
          reportedScoreAByB: m.reportedScoreAByB,
          reportedScoreBByB: m.reportedScoreBByB,
          adminOverride: m.adminOverride,
          participantA: pA
            ? {
                id: pA.id,
                displayNick: nickByParticipantId[pA.id] ?? "Desconhecido",
                friendCode: playerA?.friendCode ?? null,
              }
            : null,
          participantB: pB
            ? {
                id: pB.id,
                displayNick: nickByParticipantId[pB.id] ?? "Desconhecido",
                friendCode: playerB?.friendCode ?? null,
              }
            : null,
        };
      });

      return {
        id: st.id,
        order: st.order,
        name: st.name,
        format: st.format,
        maxRounds: st.maxRounds,
        groupCount: st.groupCount,
        advanceCount: st.advanceCount,
        advanceScope: st.advanceScope,
        matches: matchesPayload,
        standings,
      };
    });

    return NextResponse.json({
      myParticipantId: myParticipant?.id ?? null,
      stages: stageViews,
      showSixByParticipantId,
    });
  } catch (err) {
    console.error("Erro em GET /api/tournaments/[slug]/matches:", err);
    return NextResponse.json(
      { error: "Erro ao carregar confrontos e classificação." },
      { status: 500 }
    );
  }
}

export async function POST(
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
        { error: "Apenas administradores podem gerenciar rodadas." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
    }

    if (parsed.data.action === "generate_next") {
      if (tournament.status !== "IN_PROGRESS") {
        return NextResponse.json(
          { error: "Inicie o torneio antes de gerar rodadas." },
          { status: 409 }
        );
      }

      const result = await generateNextRoundOrStage(tournament.id);
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error, stageFinished: result.stageFinished ?? false },
          { status: 409 }
        );
      }

      return NextResponse.json({ ok: true, message: result.message });
    }

    // FINALIZAR TORNEIO + GRAVAR COLOCAÇÕES + MEDALHAS (1º AO 4º LUGAR)
    const [stagesRaw, participantsRaw, matchesRaw] = await Promise.all([
      db.orm.public.TournamentStage.where({ tournamentId: tournament.id }).all(),
      db.orm.public.Participant.where({ tournamentId: tournament.id }).all(),
      db.orm.public.Match.where({ tournamentId: tournament.id }).all(),
    ]);

    const openMatches = matchesRaw.filter(
      (m) => m.status !== "COMPLETED" && m.status !== "BYE"
    );
    if (openMatches.length > 0) {
      return NextResponse.json(
        {
          error: `Ainda há ${openMatches.length} partida(s) em aberto. Conclua todas antes de premiar.`,
        },
        { status: 409 }
      );
    }

    const stages = stagesRaw.sort((a, b) => a.order - b.order);
    const lastStage = stages[stages.length - 1];
    const lastStageMatches = lastStage
      ? matchesRaw.filter((m) => m.stageId === lastStage.id)
      : matchesRaw;

    const nickByParticipantId: Record<string, string> = {};
    for (const p of participantsRaw) nickByParticipantId[p.id] = p.id;

    const finalRanking = computeStageStandings({
      participants: participantsRaw,
      nickByParticipantId,
      stageMatches: lastStageMatches.length > 0 ? lastStageMatches : matchesRaw,
      tiebreakerRules: tournament.tiebreakerRules,
    });

    // Prioridades de medalha de torneio (1º=90, 2º=70, 3º=50, 4º=30)
    const TOURNAMENT_AWARD_PRIORITY: Record<number, number> = {
      1: 90,
      2: 70,
      3: 50,
      4: 30,
    };

    const participantMap: Record<string, (typeof participantsRaw)[number]> = {};
    for (const p of participantsRaw) participantMap[p.id] = p;

    await db.orm.public.Award.where({ tournamentId: tournament.id }).deleteAll();
    const awardsToCreate: Array<{
      playerId: string | null;
      teamId: string | null;
      tournamentId: string;
      leagueId: string | null;
      placement: number;
      priority: number;
    }> = [];

    for (let i = 0; i < finalRanking.length; i++) {
      const placement = i + 1;
      const row = finalRanking[i];
      await db.orm.public.Participant
        .where({ id: row.participantId })
        .updateFirst({ finalPlacement: placement });

      if (placement <= 4) {
        const p = participantMap[row.participantId];
        awardsToCreate.push({
          playerId: p?.playerId ?? null,
          teamId: p?.teamId ?? null,
          tournamentId: tournament.id,
          leagueId: null,
          placement,
          priority: TOURNAMENT_AWARD_PRIORITY[placement],
        });
      }
    }

    if (awardsToCreate.length > 0) {
      await db.orm.public.Award.createAll(awardsToCreate);
    }

    const now = new Date();
    await db.orm.public.Tournament
      .where({ id: tournament.id })
      .updateFirst({
        status: "COMPLETED",
        completedAt: now,
        chatExpiresAt: tournament.chatEnabled
          ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
          : null,
      });

    if (tournament.leagueId) {
      await recalculateLeagueStandings(tournament.leagueId);
    }

    return NextResponse.json({
      ok: true,
      message: "Torneio encerrado e medalhas de pódio (1º ao 4º) emitidas!",
    });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/matches:", err);
    return NextResponse.json(
      { error: "Erro interno ao gerenciar partidas." },
      { status: 500 }
    );
  }
}