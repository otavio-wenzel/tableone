import { db } from "@/prisma/db";

export interface SquadMembership {
  id: string;
  role: "MASTER" | "ADMIN" | "MEMBER";
  isCaptain: boolean;
}

export async function getSquadMembership(
  teamId: string,
  playerId: string
): Promise<SquadMembership | null> {
  const row = await db.orm.public.TeamMember
    .where({ teamId, playerId, status: "ACCEPTED" })
    .first();

  if (!row) return null;
  return {
    id: row.id,
    role: row.role,
    isCaptain: row.isCaptain,
  };
}

/** Pode administrar o esquadrão no Modo Organização (convidar, remover membros, etc.) */
export function isSquadAdmin(m: SquadMembership | null): boolean {
  return Boolean(m && (m.role === "MASTER" || m.role === "ADMIN"));
}

/** Pode inscrever o esquadrão em torneios e escalar mesas */
export function canManageSquadCompetition(m: SquadMembership | null): boolean {
  return Boolean(
    m && (m.isCaptain || m.role === "MASTER" || m.role === "ADMIN")
  );
}

export function isEliminationStageFormat(
  format: string | null | undefined
): boolean {
  return (
    format === "SINGLE_ELIMINATION" ||
    format === "DOUBLE_ELIMINATION" ||
    format === "DOUBLE_ELIM_GROUPS"
  );
}

/**
 * Recalcula o placar do confronto de esquadrões (Match) somando CADA BATALHA vencida nas mesas.
 * - Ex.: Mesa 1 (2×1) + Mesa 2 (1×2) = placar total 3×3.
 * - Se terminar empatado:
 *   - Em Grupos / Pontos Corridos / Suíço: encerra como empate (winnerId = null, 1 pt).
 *   - Em Eliminatórias: abre automaticamente uma nova mesa de desempate se ambos os elencos
 *     ainda tiverem jogadores distintos disponíveis que não atuaram neste confronto.
 */
export async function recalculateTeamMatchFromSubMatches(
  matchId: string,
  options?: { allowTiebreakerBoard?: boolean }
) {
  const allowTiebreakerBoard = options?.allowTiebreakerBoard ?? true;

  const match = await db.orm.public.Match.where({ id: matchId }).first();
  if (!match || !match.participantAId || !match.participantBId) return null;

  const [tournament, stage, subMatches, rosterA, rosterB] = await Promise.all([
    db.orm.public.Tournament.where({ id: match.tournamentId }).first(),
    db.orm.public.TournamentStage.where({ id: match.stageId }).first(),
    db.orm.public.SubMatch.where({ matchId }).all(),
    db.orm.public.TournamentRoster
      .where({ participantId: match.participantAId })
      .all(),
    db.orm.public.TournamentRoster
      .where({ participantId: match.participantBId })
      .all(),
  ]);

  if (subMatches.length === 0) return null;

  let totalBattlesA = 0;
  let totalBattlesB = 0;
  let completedCount = 0;
  let hasDisputed = false;
  let allVoided = true;

  for (const sm of subMatches) {
    if (sm.status === "DISPUTED") hasDisputed = true;

    if (sm.status === "COMPLETED" || sm.status === "BYE") {
      completedCount++;
      if (sm.resolution !== "VOIDED") {
        allVoided = false;
        totalBattlesA += sm.scoreA;
        totalBattlesB += sm.scoreB;
      }
    } else {
      allVoided = false;
    }
  }

  const expectedBoards = Math.max(
    tournament?.teamMatchSize ?? subMatches.length,
    subMatches.length
  );
  const allFinished = expectedBoards > 0 && completedCount >= expectedBoards;

  let nextStatus: "SCHEDULED" | "IN_PROGRESS" | "DISPUTED" | "COMPLETED" =
    completedCount > 0 ? "IN_PROGRESS" : "SCHEDULED";
  let nextResolution:
    | "NORMAL"
    | "BYE"
    | "DISQUALIFICATION"
    | "VOIDED"
    | "TIMEOUT_WO" = "NORMAL";
  let winnerId: string | null = null;
  let tiebreakerBoardCreated = false;
  let nextDeadlineAt = match.deadlineAt;

  if (hasDisputed) {
    nextStatus = "DISPUTED";
  } else if (allFinished) {
    if (allVoided && totalBattlesA === 0 && totalBattlesB === 0) {
      nextStatus = "COMPLETED";
      nextResolution = "VOIDED";
      winnerId = null;
    } else if (totalBattlesA > totalBattlesB) {
      winnerId = match.participantAId;
      nextStatus = "COMPLETED";
    } else if (totalBattlesB > totalBattlesA) {
      winnerId = match.participantBId;
      nextStatus = "COMPLETED";
    } else {
      // EMPATE NO TOTAL DE BATALHAS
      const isElim = isEliminationStageFormat(stage?.format);

      if (!isElim) {
        // Grupos / Pontos Corridos / Suíço: permanece empatado (1 pt cada)
        winnerId = null;
        nextStatus = "COMPLETED";
        nextResolution = "NORMAL";
      } else if (allowTiebreakerBoard && tournament) {
        // Fase eliminatória: nenhum jogador que já atuou por qualquer lado neste match pode repetir
        const usedInMatch = new Set<string>();
        for (const sm of subMatches) {
          if (sm.playerAId) usedInMatch.add(sm.playerAId);
          if (sm.playerBId) usedInMatch.add(sm.playerBId);
        }

        const unusedA = rosterA.filter((r) => !usedInMatch.has(r.playerId));
        const unusedB = rosterB.filter((r) => !usedInMatch.has(r.playerId));

        // Garante que existe ao menos um par de jogadores distintos (evita conflito de multi-squad)
        const hasValidPair = unusedA.some((a) =>
          unusedB.some((b) => b.playerId !== a.playerId)
        );

        if (hasValidPair) {
          const maxBoardNum = Math.max(
            ...subMatches.map((sm) => sm.boardNumber)
          );
          const nextBoardNumber = maxBoardNum + 1;

          await db.orm.public.SubMatch.create({
            matchId: match.id,
            boardNumber: nextBoardNumber,
            battleFormat: tournament.battleFormat,
            playerAId: null,
            playerBId: null,
            status: "SCHEDULED",
            resolution: "NORMAL",
          });

          tiebreakerBoardCreated = true;
          nextStatus = "IN_PROGRESS";
          winnerId = null;

          // Garante janela mínima para jogar a mesa de desempate caso o prazo esteja quase vencendo
          const now = Date.now();
          const minExtraMs =
            Math.min(stage?.durationMinutes ?? 60, 60) * 60 * 1000;
          if (
            !nextDeadlineAt ||
            nextDeadlineAt.getTime() - now < 15 * 60 * 1000
          ) {
            nextDeadlineAt = new Date(
              now + Math.max(minExtraMs, 20 * 60 * 1000)
            );
          }
        } else {
          // Sem reservas distintos disponíveis em ambos os esquadrões → encaminha para admin
          nextStatus = "DISPUTED";
          winnerId = null;
        }
      } else {
        // Sem abertura de mesa extra (ex.: durante expiração de prazo)
        nextStatus = "DISPUTED";
        winnerId = null;
      }
    }
  }

  await db.orm.public.Match
    .where({ id: match.id })
    .updateFirst({
      scoreA: totalBattlesA,
      scoreB: totalBattlesB,
      winnerId,
      status: nextStatus,
      resolution: nextResolution,
      deadlineAt: nextDeadlineAt,
      version: match.version + 1,
    });

  return {
    scoreA: totalBattlesA,
    scoreB: totalBattlesB,
    winnerId,
    status: nextStatus,
    resolution: nextResolution,
    tiebreakerBoardCreated,
  };
}