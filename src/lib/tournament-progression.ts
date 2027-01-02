import { db } from "@/prisma/db";
import {
  computeFinalTournamentStandings,
  generateNextRoundOrStage,
} from "@/lib/bracket-engine";
import { recalculateLeagueStandings } from "@/lib/leagues";
import { computeRecommendedSwissRounds } from "@/lib/tournament-constants";

const TOURNAMENT_AWARD_PRIORITY: Record<number, number> = {
  1: 90,
  2: 70,
  3: 50,
  4: 30,
};

export interface FinalizeResult {
  ok: boolean;
  message?: string;
  error?: string;
}

export interface AutoAdvanceResult {
  advanced: boolean;
  finalized?: boolean;
  readyToFinalize?: boolean;
  message?: string;
}

export interface DisqualifyResult {
  ok: boolean;
  affectedMatches?: number;
  message?: string;
  error?: string;
}

/**
 * Verifica se a fase final do torneio já está 100% encerrada (sem novas rodadas pendentes).
 */
function isFinalStageTrulyFinished(params: {
  stage: {
    format: string;
    maxRounds: number | null;
    releaseAllRoundsAtOnce: boolean;
  };
  stageMatches: ReadonlyArray<{
    roundNumber: number;
    groupNumber: number | null;
    bracketSide: string;
    participantAId: string | null;
    participantBId: string | null;
    winnerId: string | null;
    status: string;
    resolution?: string | null;
  }>;
  activeParticipantIdSet: ReadonlySet<string>;
}): boolean {
  const { stage, stageMatches, activeParticipantIdSet } = params;
  if (stageMatches.length === 0) return false;

  const anyOpen = stageMatches.some(
    (m) => m.status !== "COMPLETED" && m.status !== "BYE"
  );
  if (anyOpen) return false;

  const currentRound = Math.max(...stageMatches.map((m) => m.roundNumber));

  const stageParticipantIds = new Set<string>();
  for (const m of stageMatches) {
    if (m.participantAId && activeParticipantIdSet.has(m.participantAId)) {
      stageParticipantIds.add(m.participantAId);
    }
    if (m.participantBId && activeParticipantIdSet.has(m.participantBId)) {
      stageParticipantIds.add(m.participantBId);
    }
  }

  if (stageParticipantIds.size <= 1) return true;

  if (stage.format === "SWISS") {
    const maxRounds =
      stage.maxRounds ??
      computeRecommendedSwissRounds(stageParticipantIds.size);
    return currentRound >= maxRounds;
  }

  if (stage.format === "ROUND_ROBIN") {
    if (stage.releaseAllRoundsAtOnce) return true;
    const groupsMap = new Map<number, Set<string>>();
    for (const m of stageMatches.filter((x) => x.roundNumber === 1)) {
      const g = m.groupNumber ?? 1;
      if (!groupsMap.has(g)) groupsMap.set(g, new Set());
      if (m.participantAId) groupsMap.get(g)!.add(m.participantAId);
      if (m.participantBId) groupsMap.get(g)!.add(m.participantBId);
    }
    let maxRoundsNeeded = 1;
    for (const set of groupsMap.values()) {
      const evenSize = set.size % 2 === 0 ? set.size : set.size + 1;
      maxRoundsNeeded = Math.max(maxRoundsNeeded, evenSize - 1);
    }
    return currentRound >= maxRoundsNeeded;
  }

  if (stage.format === "SINGLE_ELIMINATION") {
    const lastRoundMatches = stageMatches.filter(
      (m) => m.roundNumber === currentRound
    );
    const survivors = lastRoundMatches
      .map((m) => m.winnerId)
      .filter((id): id is string =>
        Boolean(id && activeParticipantIdSet.has(id))
      );
    return survivors.length <= 1;
  }

  if (
    stage.format === "DOUBLE_ELIMINATION" ||
    stage.format === "DOUBLE_ELIM_GROUPS"
  ) {
    const groupsMap = new Map<number, Set<string>>();
    for (const m of stageMatches) {
      const g = stage.format === "DOUBLE_ELIM_GROUPS" ? (m.groupNumber ?? 1) : 1;
      if (!groupsMap.has(g)) groupsMap.set(g, new Set());
      if (m.participantAId && activeParticipantIdSet.has(m.participantAId)) {
        groupsMap.get(g)!.add(m.participantAId);
      }
      if (m.participantBId && activeParticipantIdSet.has(m.participantBId)) {
        groupsMap.get(g)!.add(m.participantBId);
      }
    }

    for (const [gNum, members] of groupsMap.entries()) {
      const gMatches =
        stage.format === "DOUBLE_ELIM_GROUPS"
          ? stageMatches.filter((m) => (m.groupNumber ?? 1) === gNum)
          : stageMatches;

      const lossesById = new Map<string, number>();
      for (const id of members) lossesById.set(id, 0);

      for (const m of gMatches) {
        if (m.status !== "COMPLETED" || m.resolution === "VOIDED") continue;
        if (!m.participantAId || !m.participantBId || !m.winnerId) continue;
        const loserId =
          m.winnerId === m.participantAId ? m.participantBId : m.participantAId;
        if (lossesById.has(loserId)) {
          lossesById.set(loserId, (lossesById.get(loserId) ?? 0) + 1);
        }
      }

      const aliveCount = [...members].filter(
        (id) => (lossesById.get(id) ?? 0) < 2
      ).length;
      if (aliveCount > 1) return false;
    }

    return true;
  }

  return false;
}

/**
 * Encerra (ou reavalia após alteração administrativa) o torneio:
 * - Grava colocações finais
 * - Emite/atualiza medalhas do Top 4
 * - Recalcula automaticamente a Liga vinculada
 */
export async function finalizeTournamentAndAwards(
  tournamentId: string,
  actorUserId?: string | null,
  options?: { isReevaluation?: boolean }
): Promise<FinalizeResult> {
  const tournament = await db.orm.public.Tournament
    .where({ id: tournamentId })
    .first();

  if (!tournament || tournament.deletedAt) {
    return { ok: false, error: "Torneio não encontrado." };
  }

  const [stagesRaw, participantsRaw, matchesRaw] = await Promise.all([
    db.orm.public.TournamentStage.where({ tournamentId }).all(),
    db.orm.public.Participant.where({ tournamentId }).all(),
    db.orm.public.Match.where({ tournamentId }).all(),
  ]);

  const openMatches = matchesRaw.filter(
    (m) => m.status !== "COMPLETED" && m.status !== "BYE"
  );
  if (openMatches.length > 0) {
    return {
      ok: false,
      error: `Ainda há ${openMatches.length} partida(s) em aberto. Conclua todas antes de finalizar.`,
    };
  }

  const stages = stagesRaw.sort((a, b) => a.order - b.order);
  const nickByParticipantId: Record<string, string> = {};
  for (const p of participantsRaw) nickByParticipantId[p.id] = p.id;

  const finalRanking = computeFinalTournamentStandings({
    stages,
    participants: participantsRaw,
    nickByParticipantId,
    allMatches: matchesRaw,
    tiebreakerRules: tournament.tiebreakerRules,
  });

  const participantMap: Record<string, (typeof participantsRaw)[number]> = {};
  for (const p of participantsRaw) participantMap[p.id] = p;

  await db.orm.public.Award.where({ tournamentId }).deleteAll();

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

    if (placement <= 4 && !row.disqualified) {
      const p = participantMap[row.participantId];
      awardsToCreate.push({
        playerId: p?.playerId ?? null,
        teamId: p?.teamId ?? null,
        tournamentId,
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
  const completedAt = tournament.completedAt ?? now;
  const chatExpiresAt = tournament.chatEnabled
    ? (tournament.chatExpiresAt ??
      new Date(completedAt.getTime() + 7 * 24 * 60 * 60 * 1000))
    : null;

  await db.orm.public.Tournament
    .where({ id: tournamentId })
    .updateFirst({
      status: "COMPLETED",
      completedAt,
      chatExpiresAt,
    });

  if (tournament.leagueId) {
    await recalculateLeagueStandings(tournament.leagueId);
  }

  await db.orm.public.AuditLog.create({
    actorUserId: actorUserId ?? null,
    entityType: "TOURNAMENT",
    entityId: tournamentId,
    action: options?.isReevaluation
      ? "REEVALUATE_COMPLETED_TOURNAMENT"
      : "FINALIZE_TOURNAMENT",
    payload: {
      awardsCount: awardsToCreate.length,
      leagueRecalculated: Boolean(tournament.leagueId),
    },
  });

  return {
    ok: true,
    message: options?.isReevaluation
      ? "Classificação final e premiação do torneio reavaliadas com sucesso!"
      : "Torneio finalizado e pódio oficial registrado!",
  };
}

export async function disqualifyParticipant(params: {
  tournamentId: string;
  participantId: string;
  actorUserId: string;
}): Promise<DisqualifyResult> {
  const { tournamentId, participantId, actorUserId } = params;

  const tournament = await db.orm.public.Tournament
    .where({ id: tournamentId })
    .first();

  if (!tournament || tournament.deletedAt) {
    return { ok: false, error: "Torneio não encontrado." };
  }

  if (tournament.status !== "IN_PROGRESS") {
    return {
      ok: false,
      error:
        "A desqualificação só se aplica a torneios em andamento. Antes de iniciar, use a remoção normal.",
    };
  }

  const participant = await db.orm.public.Participant
    .where({ id: participantId, tournamentId })
    .first();

  if (!participant) {
    return { ok: false, error: "Participante não encontrado neste torneio." };
  }

  if (participant.disqualified) {
    return { ok: false, error: "Este participante já foi desqualificado." };
  }

  const now = new Date();
  await db.orm.public.Participant
    .where({ id: participant.id })
    .updateFirst({
      disqualified: true,
      dropped: true,
      disqualifiedAt: now,
    });

  const [stagesRaw, matchesRaw] = await Promise.all([
    db.orm.public.TournamentStage.where({ tournamentId }).all(),
    db.orm.public.Match.where({ tournamentId }).all(),
  ]);

  const stages = stagesRaw.sort((a, b) => a.order - b.order);
  let activeStage = stages[0] ?? null;
  for (let i = stages.length - 1; i >= 0; i--) {
    if (matchesRaw.some((m) => m.stageId === stages[i].id)) {
      activeStage = stages[i];
      break;
    }
  }

  let affectedMatches = 0;

  if (activeStage) {
    const playerStageMatches = matchesRaw
      .filter(
        (m) =>
          m.stageId === activeStage.id &&
          (m.participantAId === participantId ||
            m.participantBId === participantId) &&
          m.participantAId !== null &&
          m.participantBId !== null
      )
      .sort((a, b) => b.roundNumber - a.roundNumber);

    const markAsDqLoss = async (m: (typeof playerStageMatches)[number]) => {
      const opponentId =
        m.participantAId === participantId
          ? m.participantBId!
          : m.participantAId!;

      await db.orm.public.Match
        .where({ id: m.id })
        .updateFirst({
          scoreA: 0,
          scoreB: 0,
          winnerId: opponentId,
          status: "COMPLETED",
          resolution: "DISQUALIFICATION",
          adminOverride: true,
          version: m.version + 1,
        });

      if (tournament.mode === "TEAM") {
        const subMatches = await db.orm.public.SubMatch
          .where({ matchId: m.id })
          .all();

        for (const sm of subMatches) {
          if (sm.status === "COMPLETED" || sm.status === "BYE") continue;
          await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
              scoreA: 0,
              scoreB: 0,
              winnerPlayerId: null,
              status: "COMPLETED",
              resolution: "DISQUALIFICATION",
              adminOverride: true,
              version: sm.version + 1,
            });
        }
      }

      affectedMatches++;
    };

    if (activeStage.format === "ROUND_ROBIN") {
      for (const m of playerStageMatches) {
        await markAsDqLoss(m);
      }
    } else {
      const openMatch = playerStageMatches.find(
        (m) => m.status !== "COMPLETED" && m.status !== "BYE"
      );
      if (openMatch) {
        await markAsDqLoss(openMatch);
      } else {
        const lastReported = playerStageMatches.find(
          (m) => m.status === "COMPLETED"
        );
        if (lastReported) {
          await markAsDqLoss(lastReported);
        }
      }
    }
  }

  await db.orm.public.AuditLog.create({
    actorUserId,
    entityType: "PARTICIPANT",
    entityId: participant.id,
    action: "DISQUALIFY_PARTICIPANT",
    payload: {
      tournamentId,
      stageFormat: activeStage?.format ?? null,
      affectedMatches,
    },
  });

  const autoRes = await tryAutoAdvanceTournament(tournamentId, actorUserId);

  return {
    ok: true,
    affectedMatches,
    message: autoRes.message
      ? `Participante desqualificado (${affectedMatches} confronto(s) atualizado(s) para W.O.). ${autoRes.message}`
      : `Participante desqualificado (${affectedMatches} confronto(s) atualizado(s) para vitória técnica ao adversário).`,
  };
}

/**
 * Avança rodadas/fases automaticamente conforme configuração E finaliza
 * automaticamente sempre que a última rodada/final do torneio for concluída.
 */
export async function tryAutoAdvanceTournament(
  tournamentId: string,
  actorUserId?: string | null
): Promise<AutoAdvanceResult> {
  const tournament = await db.orm.public.Tournament
    .where({ id: tournamentId })
    .first();

  if (
    !tournament ||
    tournament.deletedAt ||
    tournament.status !== "IN_PROGRESS"
  ) {
    return { advanced: false };
  }

  const [stagesRaw, participantsRaw, matchesRaw] = await Promise.all([
    db.orm.public.TournamentStage.where({ tournamentId }).all(),
    db.orm.public.Participant.where({ tournamentId }).all(),
    db.orm.public.Match.where({ tournamentId }).all(),
  ]);

  const stages = stagesRaw.sort((a, b) => a.order - b.order);
  if (stages.length === 0 || matchesRaw.length === 0) {
    return { advanced: false };
  }

  let activeStageIdx = -1;
  for (let i = stages.length - 1; i >= 0; i--) {
    if (matchesRaw.some((m) => m.stageId === stages[i].id)) {
      activeStageIdx = i;
      break;
    }
  }
  if (activeStageIdx === -1) return { advanced: false };

  const activeStage = stages[activeStageIdx];
  const stageMatches = matchesRaw.filter((m) => m.stageId === activeStage.id);
  const hasNextStage = activeStageIdx < stages.length - 1;

  const activeParticipantIdSet = new Set(
    participantsRaw
      .filter((p) => !p.dropped && !p.disqualified)
      .map((p) => p.id)
  );

  // 1. REGRA GLOBAL: Se a fase final terminou 100% (final / última rodada concluída),
  // finaliza e premia automaticamente — independentemente de autoAdvanceRound!
  if (
    !hasNextStage &&
    isFinalStageTrulyFinished({
      stage: activeStage,
      stageMatches,
      activeParticipantIdSet,
    })
  ) {
    const fin = await finalizeTournamentAndAwards(tournamentId, actorUserId);
    if (fin.ok) {
      return {
        advanced: true,
        finalized: true,
        message: fin.message,
      };
    }
  }

  // 2. AVANÇO DE RODADAS / FASES INTERMEDIÁRIAS (respeita configuração de automação)
  const allowAutoRound = tournament.isAtomic || tournament.autoAdvanceRound;
  const allowAutoPhase = tournament.isAtomic || tournament.autoAdvancePhase;
  if (!allowAutoRound && !allowAutoPhase) {
    return { advanced: false };
  }

  if (activeStage.releaseAllRoundsAtOnce) {
    const anyOpenInStage = stageMatches.some(
      (m) => m.status !== "COMPLETED" && m.status !== "BYE"
    );
    if (anyOpenInStage) return { advanced: false };

    if (!hasNextStage) {
      const fin = await finalizeTournamentAndAwards(tournamentId, actorUserId);
      return {
        advanced: fin.ok,
        finalized: fin.ok,
        message: fin.message,
      };
    }

    if (!allowAutoPhase) return { advanced: false };

    const nextRes = await generateNextRoundOrStage(tournamentId, {
      actorUserId,
    });
    if (nextRes.ok) {
      await db.orm.public.AuditLog.create({
        actorUserId: actorUserId ?? null,
        entityType: "TOURNAMENT",
        entityId: tournamentId,
        action: "AUTO_ADVANCE_PHASE",
        payload: {
          fromStageOrder: activeStage.order,
          message: nextRes.message ?? null,
        },
      });
      return { advanced: true, message: nextRes.message };
    }
    return { advanced: false };
  }

  const maxRound = Math.max(...stageMatches.map((m) => m.roundNumber));
  const currentRoundMatches = stageMatches.filter(
    (m) => m.roundNumber === maxRound
  );
  const anyOpenInRound = currentRoundMatches.some(
    (m) => m.status !== "COMPLETED" && m.status !== "BYE"
  );
  if (anyOpenInRound) return { advanced: false };

  const res = await generateNextRoundOrStage(tournamentId, { actorUserId });

  if (res.ok) {
    await db.orm.public.AuditLog.create({
      actorUserId: actorUserId ?? null,
      entityType: "TOURNAMENT",
      entityId: tournamentId,
      action: res.advancedStage ? "AUTO_ADVANCE_PHASE" : "AUTO_ADVANCE_ROUND",
      payload: {
        stageOrder: activeStage.order,
        generatedRound: res.generatedRound ?? null,
        message: res.message ?? null,
      },
    });
    return { advanced: true, message: res.message };
  }

  if (res.tournamentReadyToFinalize) {
    const fin = await finalizeTournamentAndAwards(tournamentId, actorUserId);
    return {
      advanced: fin.ok,
      finalized: fin.ok,
      message: fin.message,
    };
  }

  return { advanced: false };
}