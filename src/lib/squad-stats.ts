import type { BestAwardBadge } from "@/lib/awards-constants";

export interface IndividualPlayerSquadTag {
  id: string;
  tag: string;
  name: string;
}

export interface IndividualPlayerStatRow {
  rank: number;
  playerId: string;
  displayNick: string;
  countryCode: string | null;
  bestAward: BestAwardBadge | null;
  teams: IndividualPlayerSquadTag[];
  teamId: string | null;
  teamTag: string | null;
  teamName: string | null;
  matchesPlayed: number;
  matchWins: number;
  matchLosses: number;
  battleWins: number;
  battleLosses: number;
  battleDiff: number;
  winRate: number;
}

interface RosterInput {
  participantId: string;
  playerId: string;
}

interface ParticipantTeamInput {
  id: string;
  teamId: string | null;
}

interface SubMatchStatInput {
  playerAId: string | null;
  playerBId: string | null;
  scoreA: number;
  scoreB: number;
  winnerPlayerId: string | null;
  status: string;
  resolution?: string | null;
}

interface PlayerMetaInput {
  id: string;
  displayNick: string;
  countryCode: string | null;
}

interface TeamMetaInput {
  id: string;
  tag: string;
  name: string;
}

/**
 * Calcula o ranking individual de jogadores em um torneio de Esquadrões,
 * separando vitórias em mesas (confrontos individuais) e vitórias em batalhas (placares somados).
 * Quando um jogador participa por mais de um esquadrão no torneio, todas as tags aparecem em `teams`.
 */
export function computeSquadIndividualRanking(params: {
  participants: readonly ParticipantTeamInput[];
  rosters: readonly RosterInput[];
  subMatches: readonly SubMatchStatInput[];
  playerById: Record<string, PlayerMetaInput>;
  teamById: Record<string, TeamMetaInput>;
  bestAwardByPlayerId: Record<string, BestAwardBadge>;
}): IndividualPlayerStatRow[] {
  const {
    participants,
    rosters,
    subMatches,
    playerById,
    teamById,
    bestAwardByPlayerId,
  } = params;

  const teamIdByParticipantId = new Map<string, string | null>();
  for (const p of participants) {
    teamIdByParticipantId.set(p.id, p.teamId);
  }

  const teamIdsByPlayerId = new Map<string, Set<string>>();
  for (const r of rosters) {
    const teamId = teamIdByParticipantId.get(r.participantId);
    if (!teamId) continue;
    let set = teamIdsByPlayerId.get(r.playerId);
    if (!set) {
      set = new Set<string>();
      teamIdsByPlayerId.set(r.playerId, set);
    }
    set.add(teamId);
  }

  const statsMap = new Map<
    string,
    {
      playerId: string;
      matchesPlayed: number;
      matchWins: number;
      matchLosses: number;
      battleWins: number;
      battleLosses: number;
    }
  >();

  const ensurePlayer = (playerId: string) => {
    let row = statsMap.get(playerId);
    if (!row) {
      row = {
        playerId,
        matchesPlayed: 0,
        matchWins: 0,
        matchLosses: 0,
        battleWins: 0,
        battleLosses: 0,
      };
      statsMap.set(playerId, row);
    }
    return row;
  };

  // Garante que todos os inscritos no elenco apareçam na tabela (mesmo reservas com 0 jogos)
  for (const r of rosters) {
    ensurePlayer(r.playerId);
  }

  for (const sm of subMatches) {
    if (sm.status !== "COMPLETED") continue;
    if (sm.resolution === "VOIDED" || sm.resolution === "DISQUALIFICATION") {
      continue;
    }

    if (sm.playerAId) {
      const stA = ensurePlayer(sm.playerAId);
      stA.matchesPlayed += 1;
      stA.battleWins += sm.scoreA;
      stA.battleLosses += sm.scoreB;
      if (sm.winnerPlayerId === sm.playerAId) {
        stA.matchWins += 1;
      } else if (sm.winnerPlayerId) {
        stA.matchLosses += 1;
      }
    }

    if (sm.playerBId) {
      const stB = ensurePlayer(sm.playerBId);
      stB.matchesPlayed += 1;
      stB.battleWins += sm.scoreB;
      stB.battleLosses += sm.scoreA;
      if (sm.winnerPlayerId === sm.playerBId) {
        stB.matchWins += 1;
      } else if (sm.winnerPlayerId) {
        stB.matchLosses += 1;
      }
    }
  }

  const rows: IndividualPlayerStatRow[] = [];

  for (const st of statsMap.values()) {
    const pl = playerById[st.playerId];
    const teamIds = [...(teamIdsByPlayerId.get(st.playerId) ?? [])];
    const teams: IndividualPlayerSquadTag[] = teamIds
      .map((id) => teamById[id])
      .filter((tm): tm is TeamMetaInput => Boolean(tm))
      .map((tm) => ({ id: tm.id, tag: tm.tag, name: tm.name }))
      .sort((a, b) => a.tag.localeCompare(b.tag, "pt-BR"));

    const primaryTeam = teams[0] ?? null;
    const battleDiff = st.battleWins - st.battleLosses;
    const winRate =
      st.matchesPlayed > 0
        ? Number(((st.matchWins / st.matchesPlayed) * 100).toFixed(1))
        : 0;

    rows.push({
      rank: 0,
      playerId: st.playerId,
      displayNick: pl?.displayNick ?? "Treinador",
      countryCode: pl?.countryCode ?? null,
      bestAward: bestAwardByPlayerId[st.playerId] ?? null,
      teams,
      teamId: primaryTeam?.id ?? null,
      teamTag: primaryTeam?.tag ?? null,
      teamName: primaryTeam?.name ?? null,
      matchesPlayed: st.matchesPlayed,
      matchWins: st.matchWins,
      matchLosses: st.matchLosses,
      battleWins: st.battleWins,
      battleLosses: st.battleLosses,
      battleDiff,
      winRate,
    });
  }

  rows.sort((a, b) => {
    if (b.matchWins !== a.matchWins) return b.matchWins - a.matchWins;
    if (b.battleWins !== a.battleWins) return b.battleWins - a.battleWins;
    if (b.battleDiff !== a.battleDiff) return b.battleDiff - a.battleDiff;
    if (b.winRate !== a.winRate) return b.winRate - a.winRate;
    if (b.matchesPlayed !== a.matchesPlayed) {
      return b.matchesPlayed - a.matchesPlayed;
    }
    return a.displayNick.localeCompare(b.displayNick, "pt-BR");
  });

  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return rows;
}