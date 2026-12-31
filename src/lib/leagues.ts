import { db } from "@/prisma/db";
import {
  POINTS_DRAW,
  POINTS_TECHNICAL_WIN,
  POINTS_WIN,
} from "@/lib/bracket-engine";

const PLACEMENT_BONUS: Record<number, number> = {
  1: 10,
  2: 6,
  3: 4,
  4: 2,
};

const LEAGUE_AWARD_PRIORITY: Record<number, number> = {
  1: 100,
  2: 80,
  3: 60,
  4: 40,
};

export async function getLeagueAdminRole(
  leagueId: string,
  userId: string
): Promise<"MASTER" | "ADMIN" | null> {
  const row = await db.orm.public.LeagueAdmin
    .where({ leagueId, userId })
    .first();

  if (!row) return null;
  return row.role;
}

/**
 * Grava o snapshot da posição atual na liga (initialLeagueRank) nos participantes
 * no momento em que o torneio começa.
 */
export async function snapshotLeagueRanksForTournament(
  tournamentId: string,
  leagueId: string
) {
  const [standings, participants] = await Promise.all([
    db.orm.public.LeagueStanding.where({ leagueId }).all(),
    db.orm.public.Participant.where({ tournamentId }).all(),
  ]);

  const rankByPlayerId: Record<string, number> = {};
  const rankByTeamId: Record<string, number> = {};

  for (const st of standings) {
    if (st.rank === null) continue;
    if (st.playerId) rankByPlayerId[st.playerId] = st.rank;
    if (st.teamId) rankByTeamId[st.teamId] = st.rank;
  }

  for (const p of participants) {
    const rank = p.playerId
      ? (rankByPlayerId[p.playerId] ?? null)
      : p.teamId
      ? (rankByTeamId[p.teamId] ?? null)
      : null;

    if (rank !== null) {
      await db.orm.public.Participant
        .where({ id: p.id })
        .updateFirst({ initialLeagueRank: rank });
    }
  }
}

/**
 * Recalcula todo o ranking agregado de uma Liga a partir dos torneios dela
 * (mantendo dados 100% isolados de outras ligas).
 */
export async function recalculateLeagueStandings(leagueId: string) {
  const tournamentsRaw = await db.orm.public.Tournament
    .where({ leagueId })
    .all();

  const validTournaments = tournamentsRaw.filter(
    (t) => !t.deletedAt && t.status !== "CANCELLED" && t.status !== "DRAFT"
  );

  await db.orm.public.LeagueStanding.where({ leagueId }).deleteAll();

  if (validTournaments.length === 0) {
    return { count: 0 };
  }

  const tournamentIds = validTournaments.map((t) => t.id);

  const [participants, matches] = await Promise.all([
    db.orm.public.Participant
      .where((p) => p.tournamentId.in(tournamentIds))
      .all(),
    db.orm.public.Match
      .where((m) => m.tournamentId.in(tournamentIds))
      .all(),
  ]);

  const participantById: Record<string, (typeof participants)[number]> = {};
  for (const p of participants) participantById[p.id] = p;

  interface AccRow {
    playerId: string | null;
    teamId: string | null;
    points: number;
    wins: number;
    losses: number;
    draws: number;
    tournaments: Set<string>;
  }

  const accByKey: Record<string, AccRow> = {};

  function getOrCreate(
    playerId: string | null,
    teamId: string | null
  ): AccRow | null {
    const key = playerId ? `P:${playerId}` : teamId ? `T:${teamId}` : null;
    if (!key) return null;

    if (!accByKey[key]) {
      accByKey[key] = {
        playerId,
        teamId,
        points: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        tournaments: new Set<string>(),
      };
    }
    return accByKey[key];
  }

  // Contabiliza participações e bônus de pódio de torneios encerrados
  for (const p of participants) {
    const row = getOrCreate(p.playerId, p.teamId);
    if (!row) continue;
    row.tournaments.add(p.tournamentId);

    if (!p.disqualified && p.finalPlacement && PLACEMENT_BONUS[p.finalPlacement]) {
      row.points += PLACEMENT_BONUS[p.finalPlacement];
    }
  }

  // Contabiliza partidas concluídas alinhado ao motor de torneios
  for (const m of matches) {
    if (m.resolution === "VOIDED") continue;

    // BYE conta como vitória técnica (2 pts)
    if ((m.status === "BYE" || m.resolution === "BYE") && m.participantAId) {
      const pA = participantById[m.participantAId];
      if (!pA) continue;
      const rowA = getOrCreate(pA.playerId, pA.teamId);
      if (rowA) {
        rowA.points += POINTS_TECHNICAL_WIN;
      }
      continue;
    }

    if (m.status !== "COMPLETED") continue;
    if (!m.participantAId || !m.participantBId) continue;

    const pA = participantById[m.participantAId];
    const pB = participantById[m.participantBId];
    if (!pA || !pB) continue;

    const rowA = getOrCreate(pA.playerId, pA.teamId);
    const rowB = getOrCreate(pB.playerId, pB.teamId);
    if (!rowA || !rowB) continue;

    const isTechWin =
      m.resolution === "DISQUALIFICATION" ||
      m.resolution === "TIMEOUT_WO" ||
      m.resolution === "WALKOVER";
      
    const winPts = isTechWin ? POINTS_TECHNICAL_WIN : POINTS_WIN;

    if (m.winnerId === pA.id) {
      if (!isTechWin) rowA.wins += 1;
      rowA.points += winPts;
      rowB.losses += 1;
    } else if (m.winnerId === pB.id) {
      if (!isTechWin) rowB.wins += 1;
      rowB.points += winPts;
      rowA.losses += 1;
    } else if (!isTechWin && m.winnerId === null) {
      // Empate válido (confronto de esquadrões em Grupos / Pontos Corridos / Suíço)
      rowA.draws += 1;
      rowB.draws += 1;
      rowA.points += POINTS_DRAW;
      rowB.points += POINTS_DRAW;
    }
  }

  const sorted = Object.values(accByKey).sort(
    (a, b) =>
      b.points - a.points ||
      b.wins - a.wins ||
      a.losses - b.losses ||
      b.tournaments.size - a.tournaments.size
  );

  if (sorted.length > 0) {
    await db.orm.public.LeagueStanding.createAll(
      sorted.map((item, idx) => ({
        leagueId,
        playerId: item.playerId,
        teamId: item.teamId,
        points: item.points,
        wins: item.wins,
        losses: item.losses,
        draws: item.draws,
        tournamentsPlayed: item.tournaments.size,
        rank: idx + 1,
      }))
    );
  }

  return { count: sorted.length };
}

/**
 * Emite as medalhas oficiais da liga (1º ao 4º lugar) com prioridade de Liga (100/80/60/40).
 */
export async function awardLeaguePodium(leagueId: string) {
  await recalculateLeagueStandings(leagueId);

  const standings = await db.orm.public.LeagueStanding
    .where({ leagueId })
    .all();

  const top4 = standings
    .filter((s) => s.rank !== null && s.rank <= 4)
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));

  await db.orm.public.Award.where({ leagueId }).deleteAll();

  if (top4.length > 0) {
    await db.orm.public.Award.createAll(
      top4.map((s) => ({
        playerId: s.playerId,
        teamId: s.teamId,
        tournamentId: null,
        leagueId,
        placement: s.rank!,
        priority: LEAGUE_AWARD_PRIORITY[s.rank!] ?? 40,
      }))
    );
  }

  return { awardedCount: top4.length };
}

/**
 * Garante automaticamente que os jogadores participantes de um torneio vinculado
 * a uma liga estejam registrados como participantes comunitários dessa liga.
 */
export async function ensureLeagueMembersForPlayers(
  leagueId: string | null | undefined,
  playerIds: readonly string[],
  viaTournament = true
) {
  if (!leagueId || playerIds.length === 0) return;

  const uniqueIds = [...new Set(playerIds)];
  const existing = await db.orm.public.LeagueMember
    .where({ leagueId })
    .all();

  const existingByPlayer = new Map(existing.map((m) => [m.playerId, m]));

  for (const playerId of uniqueIds) {
    const found = existingByPlayer.get(playerId);
    if (!found) {
      await db.orm.public.LeagueMember.create({
        leagueId,
        playerId,
        viaTournament,
      });
    } else if (viaTournament && !found.viaTournament) {
      // Promove conexão manual para vínculo permanente de torneio
      await db.orm.public.LeagueMember
        .where({ id: found.id })
        .updateFirst({ viaTournament: true });
    }
  }
}