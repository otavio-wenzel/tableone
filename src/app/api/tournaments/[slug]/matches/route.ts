import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import {
  buildProjectedNextStagePreview,
  computeFinalTournamentStandings,
  computeStageStandings,
  generateNextRoundOrStage,
} from "@/lib/bracket-engine";
import { finalizeTournamentAndAwards } from "@/lib/tournament-progression";
import { resolveExpiredMatchesForTournament } from "@/lib/match-timeouts";
import { getBestAwardByPlayerIds } from "@/lib/awards";
import {
  computeSquadIndividualRanking,
  type IndividualPlayerStatRow,
} from "@/lib/squad-stats";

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

    if (tournament.status === "IN_PROGRESS") {
      await resolveExpiredMatchesForTournament(
        tournament.id,
        session?.user.id ?? null
      );
    }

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

    const stages = stagesRaw.sort((a, b) => a.order - b.order);

    // Identifica fase e rodada mais recente para seleção de Show 6 em PER_ROUND
    let latestStageOrder = 0;
    let latestRoundNumber = 0;
    for (let i = stages.length - 1; i >= 0; i--) {
      const stMatches = matchesRaw.filter((m) => m.stageId === stages[i].id);
      if (stMatches.length > 0) {
        latestStageOrder = stages[i].order;
        latestRoundNumber = Math.max(...stMatches.map((m) => m.roundNumber));
        break;
      }
    }

    const pickEntryForPlayer = (playerId: string) => {
      const list = showSixEntries.filter((e) => e.playerId === playerId);
      if (list.length === 0) return null;
      if (tournament.showSixLockPolicy === "PER_ROUND" && latestRoundNumber > 0) {
        const exact = list.find(
          (e) =>
            e.stageOrder === latestStageOrder &&
            e.roundNumber === latestRoundNumber
        );
        if (exact) return exact;
      }
      return list.sort(
        (a, b) =>
          b.stageOrder - a.stageOrder || b.roundNumber - a.roundNumber
      )[0];
    };

    const viewerHasCurrentRoundEntry = Boolean(
      myParticipant?.playerId &&
        showSixEntries.some(
          (e) =>
            e.playerId === myParticipant.playerId &&
            (tournament.showSixLockPolicy !== "PER_ROUND" ||
              (e.stageOrder === latestStageOrder &&
                e.roundNumber === latestRoundNumber))
        )
    );

    // Descobre quais adversários o viewer tem direito de ver o Show 6
    const visiblePlayerIds = new Set<string>();
    const isStartedOrEnded =
      tournament.status === "IN_PROGRESS" || tournament.status === "COMPLETED";

    if (adminRole || (tournament.showSixVisibility === "PUBLIC" && isStartedOrEnded)) {
      for (const pid of playerIds) visiblePlayerIds.add(pid);
    } else if (myParticipant && isStartedOrEnded) {
      if (myParticipant.playerId) visiblePlayerIds.add(myParticipant.playerId);
      for (const m of matchesRaw) {
        const isCurrentRoundMatch =
          m.roundNumber === latestRoundNumber && m.status !== "COMPLETED";
        // Em PER_ROUND, só revela o time do oponente da rodada atual depois que você também enviou o seu
        if (
          tournament.showSixLockPolicy === "PER_ROUND" &&
          isCurrentRoundMatch &&
          !viewerHasCurrentRoundEntry
        ) {
          continue;
        }
        if (m.participantAId === myParticipant.id && m.participantBId) {
          const opp = participantById[m.participantBId];
          if (opp?.playerId) visiblePlayerIds.add(opp.playerId);
        } else if (m.participantBId === myParticipant.id && m.participantAId) {
          const opp = participantById[m.participantAId];
          if (opp?.playerId) visiblePlayerIds.add(opp.playerId);
        }
      }
    }

    const chosenEntries: typeof showSixEntries = [];
    const chosenEntryByPlayerId = new Map<string, (typeof showSixEntries)[number]>();
    for (const pid of visiblePlayerIds) {
      const entry = pickEntryForPlayer(pid);
      if (entry) {
        chosenEntries.push(entry);
        chosenEntryByPlayerId.set(pid, entry);
      }
    }

    const visibleEntryIds = chosenEntries.map((e) => e.id);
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
      const entry = chosenEntryByPlayerId.get(p.playerId);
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

    const stageViews = stages.map((st, stageIdx) => {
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
          resolution: m.resolution,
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
          stageOrder: st.order,
          hasShowSixA: Boolean(pA?.playerId && pickEntryForPlayer(pA.playerId)),
          hasShowSixB: Boolean(pB?.playerId && pickEntryForPlayer(pB.playerId)),
        };
      });

      const previousStage = stageIdx > 0 ? stages[stageIdx - 1] : null;
      const projectedMatches =
        stMatches.length === 0 && previousStage
          ? buildProjectedNextStagePreview({
              previousStage,
              nextStage: st,
              participantCount: participantsRaw.length,
            })
          : [];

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
        projectedMatches,
        releaseAllRoundsAtOnce: st.releaseAllRoundsAtOnce,
      };
    });

    const overallStandings = computeFinalTournamentStandings({
      stages,
      participants: participantsRaw,
      nickByParticipantId,
      allMatches: matchesRaw,
      tiebreakerRules: tournament.tiebreakerRules,
    }).map((s) => ({
      ...s,
      countryCode: countryCodeByParticipantId[s.participantId] ?? null,
    }));

    let individualRanking: IndividualPlayerStatRow[] = [];

    if (tournament.mode === "TEAM") {
      const teamParticipantIds = participantsRaw
        .filter((p) => Boolean(p.teamId))
        .map((p) => p.id);
      const matchIds = matchesRaw.map((m) => m.id);

      const [rostersRaw, subMatchesRaw] = await Promise.all([
        teamParticipantIds.length > 0
          ? db.orm.public.TournamentRoster
              .where((r) => r.participantId.in(teamParticipantIds))
              .all()
          : Promise.resolve([]),
        matchIds.length > 0
          ? db.orm.public.SubMatch
              .where((sm) => sm.matchId.in(matchIds))
              .all()
          : Promise.resolve([]),
      ]);

      const indPlayerIds = [
        ...new Set(
          [
            ...rostersRaw.map((r) => r.playerId),
            ...subMatchesRaw.map((sm) => sm.playerAId),
            ...subMatchesRaw.map((sm) => sm.playerBId),
          ].filter((id): id is string => Boolean(id))
        ),
      ];

      const [indPlayers, indAwards] = await Promise.all([
        indPlayerIds.length > 0
          ? db.orm.public.Player.where((p) => p.id.in(indPlayerIds)).all()
          : Promise.resolve([]),
        getBestAwardByPlayerIds(indPlayerIds),
      ]);

      const indPlayerById: Record<string, (typeof indPlayers)[number]> = {};
      for (const pl of indPlayers) indPlayerById[pl.id] = pl;

      individualRanking = computeSquadIndividualRanking({
        participants: participantsRaw,
        rosters: rostersRaw,
        subMatches: subMatchesRaw,
        playerById: indPlayerById,
        teamById: teamMap,
        bestAwardByPlayerId: indAwards,
      });
    }

    return NextResponse.json({
      myParticipantId: myParticipant?.id ?? null,
      stages: stageViews,
      showSixByParticipantId,
      overallStandings,
      individualRanking,
      tournamentMeta: {
        battleFormat: tournament.battleFormat,
        requireShowSix: tournament.requireShowSix,
        showSixLockPolicy: tournament.showSixLockPolicy,
        showSixVisibility: tournament.showSixVisibility,
      },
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

      await resolveExpiredMatchesForTournament(tournament.id, session.user.id);

      const result = await generateNextRoundOrStage(tournament.id, {
        actorUserId: session.user.id,
      });
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error, stageFinished: result.stageFinished ?? false },
          { status: 409 }
        );
      }

      return NextResponse.json({ ok: true, message: result.message });
    }

    const finalized = await finalizeTournamentAndAwards(
      tournament.id,
      session.user.id
    );
    if (!finalized.ok) {
      return NextResponse.json(
        { error: finalized.error ?? "Não foi possível encerrar o torneio." },
        { status: 409 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: finalized.message,
    });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/matches:", err);
    return NextResponse.json(
      { error: "Erro interno ao gerenciar partidas." },
      { status: 500 }
    );
  }
}