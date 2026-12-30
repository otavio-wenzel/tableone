import { db } from "@/prisma/db";
import {
  computeFinalTournamentStandings,
  generateNextRoundOrStage,
} from "@/lib/bracket-engine";
import { recalculateLeagueStandings } from "@/lib/leagues";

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
 * Encerra o torneio usando a Classificação Geral com prioridade absoluta de fase avançada,
 * grava colocações finais, emite medalhas do Top 4 e recalcula automaticamente a Liga vinculada.
 */
export async function finalizeTournamentAndAwards(
  tournamentId: string,
  actorUserId?: string | null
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
      error: `Ainda há ${openMatches.length} partida(s) em aberto. Conclua todas antes de encerrar.`,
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
  await db.orm.public.Tournament
    .where({ id: tournamentId })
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

  await db.orm.public.AuditLog.create({
    actorUserId: actorUserId ?? null,
    entityType: "TOURNAMENT",
    entityId: tournamentId,
    action: "FINALIZE_TOURNAMENT",
    payload: {
      awardsCount: awardsToCreate.length,
      leagueRecalculated: Boolean(tournament.leagueId),
    },
  });

  return {
    ok: true,
    message: "Torneio encerrado e medalhas de pódio (1º ao 4º) emitidas!",
  };
}

/**
 * Desqualifica um participante em torneio em andamento:
 * - Em Pontos Corridos / Grupos (ROUND_ROBIN): TODOS os confrontos do participante na fase atual
 *   (jogados ou abertos) viram derrota por DQ, concedendo vitória técnica (2 pts) aos adversários.
 * - Em Suíço / Mata-Mata / Dupla Eliminação: remove de rodadas futuras e aplica derrota por DQ
 *   apenas no confronto em aberto ou no último confronto com resultado reportado.
 * - Em torneios TEAM: encerra também todas as mesas (SubMatches) em aberto dos confrontos afetados.
 */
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

      // Em torneios de Esquadrões, encerra também todas as mesas em aberto desse confronto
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
      // Grupos / Pontos Corridos: todos os confrontos da fase passam a vitória técnica aos adversários
      for (const m of playerStageMatches) {
        await markAsDqLoss(m);
      }
    } else {
      // Mata-Mata / Suíço / Dupla Eliminação:
      // Aplica no confronto em aberto; se não houver aberto, aplica somente no último confronto com resultado reportado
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

  const allowAutoRound = tournament.isAtomic || tournament.autoAdvanceRound;
  const allowAutoPhase = tournament.isAtomic || tournament.autoAdvancePhase;
  if (!allowAutoRound && !allowAutoPhase) {
    return { advanced: false };
  }

  const [stagesRaw, matchesRaw] = await Promise.all([
    db.orm.public.TournamentStage.where({ tournamentId }).all(),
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

  if (activeStage.releaseAllRoundsAtOnce) {
    const anyOpenInStage = stageMatches.some(
      (m) => m.status !== "COMPLETED" && m.status !== "BYE"
    );
    if (anyOpenInStage) return { advanced: false };

    if (!hasNextStage) {
      if (tournament.isAtomic) {
        const fin = await finalizeTournamentAndAwards(
          tournamentId,
          actorUserId
        );
        return {
          advanced: fin.ok,
          finalized: fin.ok,
          message: fin.message,
        };
      }
      return {
        advanced: false,
        readyToFinalize: true,
        message: "Fase final concluída! Torneio pronto para encerramento.",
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

  if (!allowAutoRound && !allowAutoPhase) return { advanced: false };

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
    if (tournament.isAtomic) {
      const fin = await finalizeTournamentAndAwards(tournamentId, actorUserId);
      return {
        advanced: fin.ok,
        finalized: fin.ok,
        message: fin.message,
      };
    }
    return {
      advanced: false,
      readyToFinalize: true,
      message: "Última rodada concluída! Torneio pronto para encerramento.",
    };
  }

  return { advanced: false };
}