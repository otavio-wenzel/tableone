import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import {
  computeFinalTournamentStandings,
  computeProjectedEliminationSlots,
  computeStageStandings,
  generateNextRoundOrStage,
} from "@/lib/bracket-engine";
import { finalizeTournamentAndAwards } from "@/lib/tournament-progression";
import { resolveExpiredMatchesForTournament } from "@/lib/match-timeouts";
import { computeSquadIndividualRanking } from "@/lib/squad-stats";
import { getBestAwardByPlayerIds } from "@/lib/awards";
import { formatCupRulesSummary } from "@/lib/battle-formats";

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
        tournament.requireShowSix
          ? db.orm.public.ShowSixEntry
              .where({ tournamentId: tournament.id })
              .all()
          : Promise.resolve([]),
      ]);

    const teamParticipantIds = participantsRaw
      .filter((p) => Boolean(p.teamId))
      .map((p) => p.id);
    const matchIds = matchesRaw.map((m) => m.id);
    const teamIds = [
      ...new Set(
        participantsRaw
          .map((p) => p.teamId)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const [rostersRaw, subMatchesRaw, viewerTeamMemberships] =
      tournament.mode === "TEAM"
        ? await Promise.all([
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
            session && teamIds.length > 0
              ? db.orm.public.TeamMember
                  .where((m) => m.teamId.in(teamIds))
                  .where({ playerId: session.player.id, status: "ACCEPTED" })
                  .all()
              : Promise.resolve([]),
          ])
        : [[], [], []];

    const playerIds = [
      ...new Set(
        [
          ...participantsRaw.map((p) => p.playerId),
          ...rostersRaw.map((r) => r.playerId),
          ...subMatchesRaw.map((sm) => sm.playerAId),
          ...subMatchesRaw.map((sm) => sm.playerBId),
        ].filter((id): id is string => Boolean(id))
      ),
    ];

    const [players, teams, bestAwards] = await Promise.all([
      playerIds.length > 0
        ? db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
        : Promise.resolve([]),
      teamIds.length > 0
        ? db.orm.public.Team.where((t) => t.id.in(teamIds)).all()
        : Promise.resolve([]),
      tournament.mode === "TEAM" && playerIds.length > 0
        ? getBestAwardByPlayerIds(playerIds)
        : Promise.resolve({}),
    ]);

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

    // Identifica todos os Participant.id vinculados ao usuário logado (Solo ou Esquadrão)
    const myParticipantIdSet = new Set<string>();
    if (myParticipant) {
      myParticipantIdSet.add(myParticipant.id);
    }
    if (session && tournament.mode === "TEAM") {
      for (const r of rostersRaw) {
        if (r.playerId === session.player.id) {
          myParticipantIdSet.add(r.participantId);
        }
      }
      const managedTeamIds = new Set(
        viewerTeamMemberships
          .filter(
            (m) => m.role === "MASTER" || m.role === "ADMIN" || m.isCaptain
          )
          .map((m) => m.teamId)
      );
      for (const p of participantsRaw) {
        if (p.teamId && managedTeamIds.has(p.teamId)) {
          myParticipantIdSet.add(p.id);
        }
      }
    }
    const myParticipantIds = [...myParticipantIdSet];

    const stages = stagesRaw.sort((a, b) => a.order - b.order);
    const stageById = new Map(stages.map((s) => [s.id, s]));

    // =========================================================
    // PRIVACIDADE ESTRITA DE SHOW 6 (SOLO):
    // - requireShowSix === false → tudo vazio.
    // - PUBLIC: todos veem após início (e em PER_ROUND, só após revelação dupla ou fim do confronto).
    // - OPPONENT_ONLY: NINGUÉM (nem Master/Admin) vê o time fora do confronto específico em que joga.
    //   - Em FIXED_TOURNAMENT: vê o time do adversário apenas dentro do confronto contra ele após o início.
    //   - Em PER_ROUND: vê o próprio time sempre; o do adversário SOMENTE após revelação dupla.
    // =========================================================
    const showSixByMatchKey: Record<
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

    const hasShowSixByMatchKey = new Map<string, boolean>();

    if (tournament.requireShowSix && tournament.mode === "SOLO") {
      const isPublic = tournament.showSixVisibility === "PUBLIC";
      const isPerRound = tournament.showSixLockPolicy === "PER_ROUND";
      const isStartedOrEnded =
        tournament.status === "IN_PROGRESS" ||
        tournament.status === "COMPLETED";

      const entriesByPlayerId = new Map<
        string,
        (typeof showSixEntries)[number][]
      >();
      for (const e of showSixEntries) {
        const arr = entriesByPlayerId.get(e.playerId) ?? [];
        arr.push(e);
        entriesByPlayerId.set(e.playerId, arr);
      }

      const pickEntryForMatch = (
        playerId: string | null | undefined,
        stageOrder: number,
        roundNumber: number
      ) => {
        if (!playerId) return null;
        const list = entriesByPlayerId.get(playerId) ?? [];
        if (list.length === 0) return null;

        if (isPerRound) {
          return (
            list.find(
              (e) => e.stageOrder === stageOrder && e.roundNumber === roundNumber
            ) ?? null
          );
        }
        return (
          list.find((e) => e.stageOrder === 0 && e.roundNumber === 0) ?? list[0]
        );
      };

      const allowedMatchEntryPairs: Array<{
        key: string;
        entry: (typeof showSixEntries)[number];
      }> = [];
      const allowedParticipantEntries = new Map<
        string,
        (typeof showSixEntries)[number]
      >();

      // Próprio time (em torneio fixo) sempre visível para o próprio jogador
      if (!isPerRound && myParticipant?.playerId) {
        const myFixed = pickEntryForMatch(myParticipant.playerId, 0, 0);
        if (myFixed) allowedParticipantEntries.set(myParticipant.id, myFixed);
      }

      // Mapa global por participante SÓ existe quando showSixVisibility === "PUBLIC" (e fixo após início)
      if (!isPerRound && isPublic && isStartedOrEnded) {
        for (const p of participantsRaw) {
          if (!p.playerId) continue;
          const fixed = pickEntryForMatch(p.playerId, 0, 0);
          if (fixed) allowedParticipantEntries.set(p.id, fixed);
        }
      }

      for (const m of matchesRaw) {
        const st = stageById.get(m.stageId);
        const stageOrder = st?.order ?? 1;
        const pA = m.participantAId ? participantById[m.participantAId] : null;
        const pB = m.participantBId ? participantById[m.participantBId] : null;

        const entryA = pickEntryForMatch(
          pA?.playerId,
          stageOrder,
          m.roundNumber
        );
        const entryB = pickEntryForMatch(
          pB?.playerId,
          stageOrder,
          m.roundNumber
        );

        if (pA) hasShowSixByMatchKey.set(`${m.id}:${pA.id}`, Boolean(entryA));
        if (pB) hasShowSixByMatchKey.set(`${m.id}:${pB.id}`, Boolean(entryB));

        const viewerIsA = Boolean(myParticipant && pA?.id === myParticipant.id);
        const viewerIsB = Boolean(myParticipant && pB?.id === myParticipant.id);
        const revealedOrCompleted =
          m.teamsRevealedAt !== null || m.status === "COMPLETED";

        const canSeeA = Boolean(
          entryA &&
            (viewerIsA ||
              (isPublic &&
                isStartedOrEnded &&
                (!isPerRound || revealedOrCompleted)) ||
              (viewerIsB &&
                isStartedOrEnded &&
                (!isPerRound || revealedOrCompleted)))
        );

        const canSeeB = Boolean(
          entryB &&
            (viewerIsB ||
              (isPublic &&
                isStartedOrEnded &&
                (!isPerRound || revealedOrCompleted)) ||
              (viewerIsA &&
                isStartedOrEnded &&
                (!isPerRound || revealedOrCompleted)))
        );

        if (canSeeA && entryA && pA) {
          allowedMatchEntryPairs.push({
            key: `${m.id}:${pA.id}`,
            entry: entryA,
          });
        }
        if (canSeeB && entryB && pB) {
          allowedMatchEntryPairs.push({
            key: `${m.id}:${pB.id}`,
            entry: entryB,
          });
        }
      }

      const neededEntryIds = [
        ...new Set([
          ...allowedMatchEntryPairs.map((x) => x.entry.id),
          ...[...allowedParticipantEntries.values()].map((e) => e.id),
        ]),
      ];

      const visiblePokemon =
        neededEntryIds.length > 0
          ? await db.orm.public.ShowSixPokemon
              .where((pk) => pk.showSixEntryId.in(neededEntryIds))
              .all()
          : [];

      const pokemonByEntryId: Record<string, typeof visiblePokemon> = {};
      for (const pk of visiblePokemon) {
        if (!pokemonByEntryId[pk.showSixEntryId]) {
          pokemonByEntryId[pk.showSixEntryId] = [];
        }
        pokemonByEntryId[pk.showSixEntryId].push(pk);
      }

      const serializeEntrySlots = (entryId: string) =>
        (pokemonByEntryId[entryId] ?? [])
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

      for (const item of allowedMatchEntryPairs) {
        showSixByMatchKey[item.key] = serializeEntrySlots(item.entry.id);
      }

      for (const [partId, entry] of allowedParticipantEntries.entries()) {
        showSixByParticipantId[partId] = serializeEntrySlots(entry.id);
      }
    }

    const stageViews = stages.map((st, idx) => {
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

      const projectedMatches =
        stMatches.length === 0
          ? computeProjectedEliminationSlots({
              prevStage: idx > 0 ? stages[idx - 1] : null,
              targetStage: st,
              participantCount: participantsRaw.filter((p) => !p.disqualified)
                .length,
            })
          : [];

      const matchesPayload = stMatches.map((m) => {
        const pA = m.participantAId ? participantById[m.participantAId] : null;
        const pB = m.participantBId ? participantById[m.participantBId] : null;
        const playerA = pA?.playerId ? playerById[pA.playerId] : null;
        const playerB = pB?.playerId ? playerById[pB.playerId] : null;

        return {
          id: m.id,
          stageOrder: st.order,
          roundNumber: m.roundNumber,
          groupNumber: m.groupNumber,
          bracketSide: m.bracketSide,
          status: m.status,
          resolution: m.resolution,
          scoreA: m.scoreA,
          scoreB: m.scoreB,
          winnerId: m.winnerId,
          deadlineAt: m.deadlineAt,
          revealReadyA: m.revealReadyA,
          revealReadyB: m.revealReadyB,
          teamsRevealedAt: m.teamsRevealedAt,
          hasShowSixA:
            tournament.requireShowSix && pA
              ? (hasShowSixByMatchKey.get(`${m.id}:${pA.id}`) ?? false)
              : false,
          hasShowSixB:
            tournament.requireShowSix && pB
              ? (hasShowSixByMatchKey.get(`${m.id}:${pB.id}`) ?? false)
              : false,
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
        releaseAllRoundsAtOnce: st.releaseAllRoundsAtOnce,
        projectedMatches,
        matches: matchesPayload,
        standings,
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

    const individualRanking =
      tournament.mode === "TEAM"
        ? computeSquadIndividualRanking({
            participants: participantsRaw,
            rosters: rostersRaw,
            subMatches: subMatchesRaw,
            playerById,
            teamById: teamMap,
            bestAwardByPlayerId: bestAwards,
          })
        : [];

    const cupRulesSummary =
      !tournament.isHybridFormat && tournament.battleFormat === "LIMITED_CUP"
        ? formatCupRulesSummary(
            tournament.allowedTags,
            tournament.bannedTags,
            tournament.customFormatName
          )
        : null;

    return NextResponse.json({
      myParticipantId: myParticipant?.id ?? null,
      myParticipantIds,
      stages: stageViews,
      overallStandings,
      individualRanking,
      showSixByMatchKey,
      showSixByParticipantId,
      tournamentMeta: {
        battleFormat: tournament.battleFormat,
        allowMegas: tournament.allowMegas,
        maxMegasPerTeam: tournament.maxMegasPerTeam,
        allowedTags: [...tournament.allowedTags],
        bannedTags: [...tournament.bannedTags],
        cupRulesSummary,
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

    const fin = await finalizeTournamentAndAwards(
      tournament.id,
      session.user.id
    );
    if (!fin.ok) {
      return NextResponse.json(
        { error: fin.error ?? "Não foi possível finalizar o torneio." },
        { status: 409 }
      );
    }

    return NextResponse.json({ ok: true, message: fin.message });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/matches:", err);
    return NextResponse.json(
      { error: "Erro interno ao gerenciar partidas." },
      { status: 500 }
    );
  }
}