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

/**
 * Recalcula o placar do confronto de equipes (Match) a partir das SubMatches concluídas.
 * Quando todas as mesas são finalizadas, fecha o Match automaticamente (ou marca vencedor por maioria).
 */
export async function recalculateTeamMatchFromSubMatches(matchId: string) {
  const match = await db.orm.public.Match.where({ id: matchId }).first();
  if (!match || !match.participantAId || !match.participantBId) return null;

  const [subMatches, rosterA, rosterB] = await Promise.all([
    db.orm.public.SubMatch.where({ matchId }).all(),
    db.orm.public.TournamentRoster
      .where({ participantId: match.participantAId })
      .all(),
    db.orm.public.TournamentRoster
      .where({ participantId: match.participantBId })
      .all(),
  ]);

  if (subMatches.length === 0) return null;

  const rosterAIds = new Set(rosterA.map((r) => r.playerId));
  const rosterBIds = new Set(rosterB.map((r) => r.playerId));

  let winsA = 0;
  let winsB = 0;
  let completedCount = 0;
  let hasDisputed = false;

  for (const sm of subMatches) {
    if (sm.status === "DISPUTED") hasDisputed = true;
    if (sm.status === "COMPLETED" && sm.winnerPlayerId) {
      completedCount++;
      if (
        sm.winnerPlayerId === sm.playerAId ||
        rosterAIds.has(sm.winnerPlayerId)
      ) {
        winsA++;
      } else if (
        sm.winnerPlayerId === sm.playerBId ||
        rosterBIds.has(sm.winnerPlayerId)
      ) {
        winsB++;
      }
    }
  }

  const allFinished = completedCount === subMatches.length;
  let nextStatus: "SCHEDULED" | "IN_PROGRESS" | "DISPUTED" | "COMPLETED" =
    completedCount > 0 ? "IN_PROGRESS" : "SCHEDULED";
  let winnerId: string | null = null;

  if (hasDisputed) {
    nextStatus = "DISPUTED";
  } else if (allFinished) {
    if (winsA > winsB) {
      winnerId = match.participantAId;
      nextStatus = "COMPLETED";
    } else if (winsB > winsA) {
      winnerId = match.participantBId;
      nextStatus = "COMPLETED";
    } else {
      // Empate nas mesas (ex.: 3x3 em 6x6) → aguarda critério/desempate do admin
      nextStatus = "DISPUTED";
    }
  }

  await db.orm.public.Match
    .where({ id: match.id })
    .updateFirst({
      scoreA: winsA,
      scoreB: winsB,
      winnerId,
      status: nextStatus,
      version: match.version + 1,
    });

  return { scoreA: winsA, scoreB: winsB, winnerId, status: nextStatus };
}