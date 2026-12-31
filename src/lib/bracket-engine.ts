import { db } from "@/prisma/db";
import { computeRecommendedSwissRounds } from "@/lib/tournament-constants";

export const POINTS_WIN = 3;
export const POINTS_TECHNICAL_WIN = 2; // BYE, W.O. de prazo, W.O. admin ou Desqualificação
export const POINTS_DRAW = 1; // Empate em Esquadrões (Grupos / Liga / Suíço)
export const POINTS_LOSS = 0;

export interface StandingRow {
  rank: number;
  participantId: string;
  displayNick: string;
  groupNumber: number | null;
  played: number;
  wins: number;
  technicalWins: number;
  draws: number;
  losses: number;
  points: number;
  matchPoints: number;
  gameWins: number;
  gameLosses: number;
  gameDiff: number;
  sonnebornBerger: number;
  owp: number;
  initialLeagueRank: number | null;
  disqualified: boolean;
}

export interface OverallStandingRow extends StandingRow {
  highestStageOrder: number;
  highestStageName: string;
}

export interface ProjectedFunnelSlot {
  roundNumber: number;
  slotIndex: number;
  bracketSide: "WINNERS" | "GRAND_FINAL";
  labelA: string;
  labelB: string;
}

interface ParticipantRecord {
  id: string;
  seed: number | null;
  initialLeagueRank: number | null;
  dropped: boolean;
  disqualified: boolean;
}

interface MatchRecord {
  id: string;
  stageId: string;
  roundNumber: number;
  groupNumber: number | null;
  bracketSide: string;
  participantAId: string | null;
  participantBId: string | null;
  scoreA: number;
  scoreB: number;
  winnerId: string | null;
  status: string;
  resolution?: string | null;
}

interface StageRecord {
  id: string;
  order: number;
  name: string;
  format: string;
  autoRounds: boolean;
  maxRounds: number | null;
  groupCount: number | null;
  playersPerGroup: number | null;
  advanceCount: number | null;
  advanceScope: string;
  durationMinutes: number;
  releaseAllRoundsAtOnce: boolean;
}

interface MatchInsert {
  roundNumber: number;
  groupNumber: number | null;
  bracketSide: "WINNERS" | "LOSERS" | "GRAND_FINAL" | "GROUP" | "SWISS";
  participantAId: string | null;
  participantBId: string | null;
  status?: "SCHEDULED" | "BYE";
  resolution?: "NORMAL" | "BYE";
  winnerId?: string | null;
}

export function isAdminWalkoverScore(scoreA: number, scoreB: number): boolean {
  return (scoreA === 0 && scoreB === -1) || (scoreA === -1 && scoreB === 0);
}

/**
 * Valida placares de uma série Bo1 / Bo3 / Bo5:
 * - Jogadores: valores >= 0, soma <= bestOf, máximo <= bestOf, vencedor >= maioria (ex.: Bo3 permite 2×0, 2×1, 3×0; Bo5 permite 3×0..5×0).
 * - Admin: além dos placares válidos acima, pode registrar exatamente 0 × -1 ou -1 × 0 (identificado como W.O. para quem ficou com -1).
 */
export function validateBestOfScore(
  scoreA: number,
  scoreB: number,
  bestOf: number,
  options?: { isAdmin?: boolean }
): string | null {
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB)) {
    return "Os placares devem ser números inteiros.";
  }

  if (scoreA < 0 || scoreB < 0) {
    if (!options?.isAdmin) {
      return "Jogadores não podem inserir placares negativos.";
    }
    if (!isAdminWalkoverScore(scoreA, scoreB)) {
      return "Para registrar W.O. administrativo, informe exatamente 0 × -1 ou -1 × 0.";
    }
    return null;
  }

  if (scoreA === scoreB) {
    return "A série precisa ter um vencedor (placares não podem ser iguais).";
  }

  if (scoreA > bestOf || scoreB > bestOf) {
    return `Em Melhor de ${bestOf}, nenhum placar pode ultrapassar ${bestOf}.`;
  }

  if (scoreA + scoreB > bestOf) {
    return `Em Melhor de ${bestOf}, a soma de batalhas não pode ultrapassar ${bestOf}.`;
  }

  const minWinnerScore = Math.floor(bestOf / 2) + 1;
  if (Math.max(scoreA, scoreB) < minWinnerScore) {
    return `Em Melhor de ${bestOf}, o vencedor precisa de pelo menos ${minWinnerScore} vitória(s).`;
  }

  return null;
}

function isTechnicalResolution(resolution?: string | null): boolean {
  return (
    resolution === "BYE" ||
    resolution === "DISQUALIFICATION" ||
    resolution === "TIMEOUT_WO" ||
    resolution === "WALKOVER"
  );
}

/**
 * Calcula classificação de uma fase com pontuação diferenciada:
 * - Vitória jogada = 3 pts
 * - Vitória técnica (BYE / W.O. / DQ) = 2 pts
 * - Empate (Esquadrões em Grupos/Liga/Suíço) = 1 pt
 * - Derrota / Anulada = 0 pts
 */
export function computeStageStandings(params: {
  participants: readonly ParticipantRecord[];
  nickByParticipantId: Record<string, string>;
  stageMatches: readonly MatchRecord[];
  tiebreakerRules: readonly string[];
}): StandingRow[] {
  const { participants, nickByParticipantId, stageMatches, tiebreakerRules } =
    params;

  interface Acc {
    participantId: string;
    groupNumber: number | null;
    played: number;
    wins: number;
    technicalWins: number;
    draws: number;
    losses: number;
    points: number;
    gameWins: number;
    gameLosses: number;
    opponents: string[];
    beatenOpponents: string[];
    h2hWinsAgainst: Record<string, number>;
    initialLeagueRank: number | null;
    disqualified: boolean;
  }

  const accById = new Map<string, Acc>();
  for (const p of participants) {
    accById.set(p.id, {
      participantId: p.id,
      groupNumber: null,
      played: 0,
      wins: 0,
      technicalWins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      gameWins: 0,
      gameLosses: 0,
      opponents: [],
      beatenOpponents: [],
      h2hWinsAgainst: {},
      initialLeagueRank: p.initialLeagueRank,
      disqualified: p.disqualified,
    });
  }

  // Determina grupo do participante pelas partidas da fase
  for (const m of stageMatches) {
    if (m.groupNumber !== null) {
      if (m.participantAId && accById.has(m.participantAId)) {
        accById.get(m.participantAId)!.groupNumber = m.groupNumber;
      }
      if (m.participantBId && accById.has(m.participantBId)) {
        accById.get(m.participantBId)!.groupNumber = m.groupNumber;
      }
    }
  }

  for (const m of stageMatches) {
    if (m.resolution === "VOIDED") continue;

    if ((m.status === "BYE" || m.resolution === "BYE") && m.participantAId) {
      const a = accById.get(m.participantAId);
      if (a) {
        a.technicalWins += 1;
        a.points += POINTS_TECHNICAL_WIN;
      }
      continue;
    }

    if (m.status !== "COMPLETED") continue;
    if (!m.participantAId || !m.participantBId) continue;

    const a = accById.get(m.participantAId);
    const b = accById.get(m.participantBId);
    if (!a || !b) continue;

    const isTech = isTechnicalResolution(m.resolution);

    a.played += 1;
    b.played += 1;
    a.opponents.push(b.participantId);
    b.opponents.push(a.participantId);

    if (!isTech) {
      const safeA = Math.max(0, m.scoreA);
      const safeB = Math.max(0, m.scoreB);
      a.gameWins += safeA;
      a.gameLosses += safeB;
      b.gameWins += safeB;
      b.gameLosses += safeA;
    }

    if (m.winnerId === a.participantId) {
      if (isTech) {
        a.technicalWins += 1;
        a.points += POINTS_TECHNICAL_WIN;
      } else {
        a.wins += 1;
        a.points += POINTS_WIN;
        a.beatenOpponents.push(b.participantId);
        a.h2hWinsAgainst[b.participantId] =
          (a.h2hWinsAgainst[b.participantId] ?? 0) + 1;
      }
      b.losses += 1;
    } else if (m.winnerId === b.participantId) {
      if (isTech) {
        b.technicalWins += 1;
        b.points += POINTS_TECHNICAL_WIN;
      } else {
        b.wins += 1;
        b.points += POINTS_WIN;
        b.beatenOpponents.push(a.participantId);
        b.h2hWinsAgainst[a.participantId] =
          (b.h2hWinsAgainst[a.participantId] ?? 0) + 1;
      }
      a.losses += 1;
    } else if (!isTech && m.winnerId === null) {
      a.draws += 1;
      b.draws += 1;
      a.points += POINTS_DRAW;
      b.points += POINTS_DRAW;
    }
  }

  // Aproveitamento (Win%) para OWP (piso mínimo de 25% conforme padrão Play! Pokémon)
  const winPctById = new Map<string, number>();
  for (const acc of accById.values()) {
    const totalMatches = acc.played + acc.technicalWins;
    const rawPct =
      totalMatches > 0
        ? (acc.wins + acc.technicalWins + acc.draws * 0.5) / totalMatches
        : 0;
    winPctById.set(acc.participantId, Math.max(0.25, rawPct));
  }

  const rows: StandingRow[] = [];
  for (const acc of accById.values()) {
    let sb = 0;
    for (const beatenId of acc.beatenOpponents) {
      sb += accById.get(beatenId)?.points ?? 0;
    }

    let owpSum = 0;
    for (const oppId of acc.opponents) {
      owpSum += winPctById.get(oppId) ?? 0.25;
    }
    const owp =
      acc.opponents.length > 0
        ? Number(((owpSum / acc.opponents.length) * 100).toFixed(1))
        : 0;

    rows.push({
      rank: 0,
      participantId: acc.participantId,
      displayNick: nickByParticipantId[acc.participantId] ?? "Participante",
      groupNumber: acc.groupNumber,
      played: acc.played,
      wins: acc.wins,
      technicalWins: acc.technicalWins,
      draws: acc.draws,
      losses: acc.losses,
      points: acc.points,
      matchPoints: acc.points,
      gameWins: acc.gameWins,
      gameLosses: acc.gameLosses,
      gameDiff: acc.gameWins - acc.gameLosses,
      sonnebornBerger: sb,
      owp,
      initialLeagueRank: acc.initialLeagueRank,
      disqualified: acc.disqualified,
    });
  }

  const rules =
    tiebreakerRules.length > 0
      ? tiebreakerRules
      : ["HEAD_TO_HEAD", "SONNEBORN_BERGER", "OWP", "GAME_DIFF"];

  rows.sort((a, b) => {
    // Desqualificados sempre ao final
    if (a.disqualified !== b.disqualified) {
      return a.disqualified ? 1 : -1;
    }
    if (b.points !== a.points) return b.points - a.points;

    for (const rule of rules) {
      if (rule === "HEAD_TO_HEAD") {
        const aBeatB =
          accById.get(a.participantId)?.h2hWinsAgainst[b.participantId] ?? 0;
        const bBeatA =
          accById.get(b.participantId)?.h2hWinsAgainst[a.participantId] ?? 0;
        if (aBeatB !== bBeatA) return bBeatA - aBeatB;
      } else if (rule === "SONNEBORN_BERGER") {
        if (b.sonnebornBerger !== a.sonnebornBerger) {
          return b.sonnebornBerger - a.sonnebornBerger;
        }
      } else if (rule === "OWP") {
        if (b.owp !== a.owp) return b.owp - a.owp;
      } else if (rule === "GAME_DIFF") {
        if (b.gameDiff !== a.gameDiff) return b.gameDiff - a.gameDiff;
      } else if (rule === "LEAGUE_RANK") {
        const rA = a.initialLeagueRank ?? 999999;
        const rB = b.initialLeagueRank ?? 999999;
        if (rA !== rB) return rA - rB;
      }
    }

    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.gameDiff !== a.gameDiff) return b.gameDiff - a.gameDiff;
    return a.displayNick.localeCompare(b.displayNick, "pt-BR");
  });

  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return rows;
}

/**
 * Classificação Geral consolidada do torneio (1 a 3 fases):
 * Prioridade absoluta para quem alcançou fases posteriores; desqualificados ao final.
 */
export function computeFinalTournamentStandings(params: {
  stages: readonly StageRecord[];
  participants: readonly ParticipantRecord[];
  nickByParticipantId: Record<string, string>;
  allMatches: readonly MatchRecord[];
  tiebreakerRules: readonly string[];
}): OverallStandingRow[] {
  const {
    stages,
    participants,
    nickByParticipantId,
    allMatches,
    tiebreakerRules,
  } = params;

  const sortedStages = [...stages].sort((a, b) => a.order - b.order);

  const globalRows = computeStageStandings({
    participants,
    nickByParticipantId,
    stageMatches: allMatches,
    tiebreakerRules,
  });
  const globalById = new Map(globalRows.map((r) => [r.participantId, r]));

  const highestStageById = new Map<string, StageRecord>();
  const stageRankByStageAndParticipant = new Map<string, Map<string, number>>();

  for (const st of sortedStages) {
    const stMatches = allMatches.filter((m) => m.stageId === st.id);
    if (stMatches.length === 0) continue;

    const stStandings = computeStageStandings({
      participants,
      nickByParticipantId,
      stageMatches: stMatches,
      tiebreakerRules,
    });
    const rankMap = new Map<string, number>();
    for (const r of stStandings) rankMap.set(r.participantId, r.rank);
    stageRankByStageAndParticipant.set(st.id, rankMap);

    for (const m of stMatches) {
      if (m.participantAId) highestStageById.set(m.participantAId, st);
      if (m.participantBId) highestStageById.set(m.participantBId, st);
    }
  }

  const firstStage = sortedStages[0];

  const rows: OverallStandingRow[] = participants.map((p) => {
    const globalRow = globalById.get(p.id);
    const highest = highestStageById.get(p.id) ?? firstStage;

    return {
      rank: 0,
      participantId: p.id,
      displayNick: nickByParticipantId[p.id] ?? "Participante",
      groupNumber: globalRow?.groupNumber ?? null,
      played: globalRow?.played ?? 0,
      wins: globalRow?.wins ?? 0,
      technicalWins: globalRow?.technicalWins ?? 0,
      draws: globalRow?.draws ?? 0,
      losses: globalRow?.losses ?? 0,
      points: globalRow?.points ?? 0,
      matchPoints: globalRow?.matchPoints ?? 0,
      gameWins: globalRow?.gameWins ?? 0,
      gameLosses: globalRow?.gameLosses ?? 0,
      gameDiff: globalRow?.gameDiff ?? 0,
      sonnebornBerger: globalRow?.sonnebornBerger ?? 0,
      owp: globalRow?.owp ?? 0,
      initialLeagueRank: p.initialLeagueRank,
      disqualified: p.disqualified,
      highestStageOrder: highest?.order ?? 1,
      highestStageName: highest?.name ?? "Fase 1",
    };
  });

  // Se a fase final for eliminatória e tiver uma Final / Grande Final concluída,
  // garante 1º ao vencedor e 2º ao perdedor dessa final
  const lastStage = sortedStages[sortedStages.length - 1];
  let finalChampionId: string | null = null;
  let finalRunnerUpId: string | null = null;

  if (
    lastStage &&
    (lastStage.format === "SINGLE_ELIMINATION" ||
      lastStage.format === "DOUBLE_ELIMINATION")
  ) {
    const lastStageMatches = allMatches
      .filter((m) => m.stageId === lastStage.id && m.status === "COMPLETED")
      .sort((a, b) => b.roundNumber - a.roundNumber);

    const gfMatch =
      lastStageMatches.find((m) => m.bracketSide === "GRAND_FINAL") ??
      (lastStage.format === "SINGLE_ELIMINATION"
        ? lastStageMatches[0] ?? null
        : null);

    if (gfMatch && gfMatch.winnerId && gfMatch.participantAId && gfMatch.participantBId) {
      const maxRound = lastStageMatches[0]?.roundNumber ?? 0;
      const matchesInLastRound = lastStageMatches.filter(
        (m) => m.roundNumber === maxRound
      );
      if (matchesInLastRound.length === 1 && gfMatch.roundNumber === maxRound) {
        finalChampionId = gfMatch.winnerId;
        finalRunnerUpId =
          gfMatch.winnerId === gfMatch.participantAId
            ? gfMatch.participantBId
            : gfMatch.participantAId;
      }
    }
  }

  rows.sort((a, b) => {
    if (a.disqualified !== b.disqualified) return a.disqualified ? 1 : -1;

    if (finalChampionId) {
      if (a.participantId === finalChampionId) return -1;
      if (b.participantId === finalChampionId) return 1;
    }
    if (finalRunnerUpId) {
      if (a.participantId === finalRunnerUpId) return -1;
      if (b.participantId === finalRunnerUpId) return 1;
    }

    if (b.highestStageOrder !== a.highestStageOrder) {
      return b.highestStageOrder - a.highestStageOrder;
    }

    const stageObj = sortedStages.find((s) => s.order === a.highestStageOrder);
    if (stageObj) {
      const rankMap = stageRankByStageAndParticipant.get(stageObj.id);
      const rA = rankMap?.get(a.participantId) ?? 9999;
      const rB = rankMap?.get(b.participantId) ?? 9999;
      if (rA !== rB) return rA - rB;
    }

    if (b.points !== a.points) return b.points - a.points;
    if (b.gameDiff !== a.gameDiff) return b.gameDiff - a.gameDiff;
    return a.displayNick.localeCompare(b.displayNick, "pt-BR");
  });

  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return rows;
}

/**
 * Gera a prévia visual do funil eliminatório para fases futuras (ainda sem partidas).
 */
export function computeProjectedEliminationSlots(params: {
  prevStage: StageRecord | null;
  targetStage: StageRecord;
  participantCount: number;
}): ProjectedFunnelSlot[] {
  const { prevStage, targetStage, participantCount } = params;
  if (
    targetStage.format !== "SINGLE_ELIMINATION" &&
    targetStage.format !== "DOUBLE_ELIMINATION"
  ) {
    return [];
  }

  let labels: string[] = [];
  if (prevStage && prevStage.advanceCount) {
    const groups = prevStage.groupCount ?? 1;
    if (prevStage.advanceScope === "PER_GROUP" && groups > 1) {
      // Cruzamento em serpentina entre grupos: 1º G1 × último G2, etc.
      const totalAdv = prevStage.advanceCount * groups;
      for (let pos = 1; pos <= prevStage.advanceCount; pos++) {
        for (let g = 1; g <= groups; g++) {
          labels.push(`${pos}º Grupo ${g}`);
        }
      }
      if (labels.length > totalAdv) labels = labels.slice(0, totalAdv);
    } else {
      const count = Math.min(prevStage.advanceCount, Math.max(2, participantCount));
      for (let i = 1; i <= count; i++) {
        labels.push(`${i}º Fase ${prevStage.order}`);
      }
    }
  } else {
    const count = Math.max(2, Math.min(16, participantCount));
    for (let i = 1; i <= count; i++) {
      labels.push(`Seed #${i}`);
    }
  }

  if (labels.length < 2) return [];

  const slots: ProjectedFunnelSlot[] = [];
  let currentLabels = [...labels];
  let roundNumber = 1;

  while (currentLabels.length > 1) {
    const nextLabels: string[] = [];
    let slotIndex = 0;

    // Se ímpar, apenas 1 BYE (top seed avança)
    if (currentLabels.length % 2 === 1) {
      const byeLabel = currentLabels.shift()!;
      nextLabels.push(byeLabel);
    }

    const half = currentLabels.length / 2;
    const isFinal =
      half === 1 && nextLabels.length === 0;
    const bracketSide: "WINNERS" | "GRAND_FINAL" =
      isFinal && targetStage.format === "DOUBLE_ELIMINATION"
        ? "GRAND_FINAL"
        : "WINNERS";

    for (let i = 0; i < half; i++) {
      const labelA = currentLabels[i];
      const labelB = currentLabels[currentLabels.length - 1 - i];
      slots.push({
        roundNumber,
        slotIndex: slotIndex++,
        bracketSide,
        labelA,
        labelB,
      });
      nextLabels.push(`Venc. R${roundNumber}J${i + 1}`);
    }

    currentLabels = nextLabels;
    roundNumber++;
    if (roundNumber > 10) break;
  }

  return slots;
}

// =========================================================
// HELPERS INTERNOS DE DISTRIBUIÇÃO E EMPARELHAMENTO
// =========================================================

function computeBalancedGroups(
  orderedIds: string[],
  playersPerGroup: number,
  format: string,
  advanceScope: string,
  advanceCount: number | null
): Map<number, string[]> {
  const n = orderedIds.length;
  const minBase = format === "DOUBLE_ELIM_GROUPS" ? 4 : 3;
  const minSize = Math.max(
    minBase,
    advanceScope === "PER_GROUP" && advanceCount ? advanceCount + 1 : minBase
  );

  let groupCount = Math.max(1, Math.ceil(n / Math.max(minBase, playersPerGroup)));
  while (groupCount > 1 && Math.floor(n / groupCount) < minSize) {
    groupCount--;
  }

  const groups = new Map<number, string[]>();
  for (let g = 1; g <= groupCount; g++) groups.set(g, []);

  // Distribuição em serpentina (Snake Draft)
  orderedIds.forEach((id, idx) => {
    const cycle = Math.floor(idx / groupCount);
    const offset = idx % groupCount;
    const groupNum = cycle % 2 === 0 ? offset + 1 : groupCount - offset;
    groups.get(groupNum)!.push(id);
  });

  return groups;
}

function buildRoundRobinSchedule(
  ids: string[],
  groupNumber: number | null
): MatchInsert[] {
  const list: Array<string | null> = [...ids];
  if (list.length % 2 === 1) list.push(null);

  const total = list.length;
  const numRounds = total - 1;
  const half = total / 2;
  const matches: MatchInsert[] = [];

  for (let round = 1; round <= numRounds; round++) {
    for (let i = 0; i < half; i++) {
      const a = list[i];
      const b = list[total - 1 - i];

      if (a && b) {
        matches.push({
          roundNumber: round,
          groupNumber,
          bracketSide: "GROUP",
          participantAId: a,
          participantBId: b,
        });
      } else if (a || b) {
        const solo = (a ?? b)!;
        matches.push({
          roundNumber: round,
          groupNumber,
          bracketSide: "GROUP",
          participantAId: solo,
          participantBId: null,
          status: "BYE",
          resolution: "BYE",
          winnerId: solo,
        });
      }
    }

    // Rotaciona mantendo índice 0 fixo
    const last = list.pop()!;
    list.splice(1, 0, last);
  }

  return matches;
}

function buildPairingsMaxOneBye(params: {
  orderedIds: string[];
  roundNumber: number;
  groupNumber: number | null;
  bracketSide: "WINNERS" | "LOSERS" | "GRAND_FINAL" | "SWISS";
  byeCountById: Map<string, number>;
  playedAgainst: Map<string, Set<string>>;
  pairingStyle: "TOP_VS_BOTTOM" | "ADJACENT";
}): MatchInsert[] {
  const {
    orderedIds,
    roundNumber,
    groupNumber,
    bracketSide,
    byeCountById,
    playedAgainst,
    pairingStyle,
  } = params;

  if (orderedIds.length === 0) return [];
  if (orderedIds.length === 1) return [];

  const pool = [...orderedIds];
  const result: MatchInsert[] = [];

  // Regra universal: se ímpar, exatamente 1 BYE para quem teve menos BYEs até agora
  if (pool.length % 2 === 1) {
    let byeIdx = 0;
    if (pairingStyle === "ADJACENT") {
      // Suíço: dá BYE para o menor colocado com menos BYEs
      let bestScore = Number.POSITIVE_INFINITY;
      for (let i = pool.length - 1; i >= 0; i--) {
        const bc = byeCountById.get(pool[i]) ?? 0;
        if (bc < bestScore) {
          bestScore = bc;
          byeIdx = i;
        }
      }
    } else {
      // Eliminatória: dá BYE para o melhor seed com menos BYEs
      let bestScore = Number.POSITIVE_INFINITY;
      for (let i = 0; i < pool.length; i++) {
        const bc = byeCountById.get(pool[i]) ?? 0;
        if (bc < bestScore) {
          bestScore = bc;
          byeIdx = i;
        }
      }
    }

    const [byePlayer] = pool.splice(byeIdx, 1);
    result.push({
      roundNumber,
      groupNumber,
      bracketSide,
      participantAId: byePlayer,
      participantBId: null,
      status: "BYE",
      resolution: "BYE",
      winnerId: byePlayer,
    });
  }

  // Emparelha o restante (sempre par) evitando rematches quando possível
  const remaining = [...pool];
  while (remaining.length >= 2) {
    const first = remaining.shift()!;
    const prevOpps = playedAgainst.get(first) ?? new Set<string>();

    let opponentIdx = -1;
    if (pairingStyle === "TOP_VS_BOTTOM") {
      // Tenta do fundo para o topo evitando rematch
      for (let i = remaining.length - 1; i >= 0; i--) {
        if (!prevOpps.has(remaining[i])) {
          opponentIdx = i;
          break;
        }
      }
      if (opponentIdx === -1) opponentIdx = remaining.length - 1;
    } else {
      // Tenta do topo para o fundo evitando rematch (Suíço / Losers)
      for (let i = 0; i < remaining.length; i++) {
        if (!prevOpps.has(remaining[i])) {
          opponentIdx = i;
          break;
        }
      }
      if (opponentIdx === -1) opponentIdx = 0;
    }

    const [second] = remaining.splice(opponentIdx, 1);
    result.push({
      roundNumber,
      groupNumber,
      bracketSide,
      participantAId: first,
      participantBId: second,
    });
  }

  return result;
}

function computeHistoryMaps(matches: readonly MatchRecord[]) {
  const byeCountById = new Map<string, number>();
  const playedAgainst = new Map<string, Set<string>>();

  const addOpp = (a: string, b: string) => {
    if (!playedAgainst.has(a)) playedAgainst.set(a, new Set());
    playedAgainst.get(a)!.add(b);
  };

  for (const m of matches) {
    if ((m.status === "BYE" || m.resolution === "BYE") && m.participantAId) {
      byeCountById.set(
        m.participantAId,
        (byeCountById.get(m.participantAId) ?? 0) + 1
      );
      continue;
    }
    if (m.participantAId && m.participantBId) {
      addOpp(m.participantAId, m.participantBId);
      addOpp(m.participantBId, m.participantAId);
    }
  }

  return { byeCountById, playedAgainst };
}

function computeDoubleElimNextRoundForGroup(params: {
  groupParticipantIds: string[];
  groupMatches: readonly MatchRecord[];
  nextRoundNumber: number;
  groupNumber: number | null;
  seedOrderById: Map<string, number>;
}): { matches: MatchInsert[]; finished: boolean } {
  const {
    groupParticipantIds,
    groupMatches,
    nextRoundNumber,
    groupNumber,
    seedOrderById,
  } = params;

  const lossesById = new Map<string, number>();
  for (const id of groupParticipantIds) lossesById.set(id, 0);

  for (const m of groupMatches) {
    if (m.status !== "COMPLETED") continue;
    if (m.resolution === "VOIDED") continue;
    if (!m.participantAId || !m.participantBId || !m.winnerId) continue;

    const loserId =
      m.winnerId === m.participantAId ? m.participantBId : m.participantAId;
    if (lossesById.has(loserId)) {
      lossesById.set(loserId, (lossesById.get(loserId) ?? 0) + 1);
    }
  }

  const sortBySeed = (ids: string[]) =>
    [...ids].sort(
      (a, b) => (seedOrderById.get(a) ?? 9999) - (seedOrderById.get(b) ?? 9999)
    );

  const winnersPool = sortBySeed(
    groupParticipantIds.filter((id) => (lossesById.get(id) ?? 0) === 0)
  );
  const losersPool = sortBySeed(
    groupParticipantIds.filter((id) => (lossesById.get(id) ?? 0) === 1)
  );

  const totalAlive = winnersPool.length + losersPool.length;
  if (totalAlive <= 1) {
    return { matches: [], finished: true };
  }

  // Grande Final (1 invicto × 1 da repescagem)
  if (winnersPool.length === 1 && losersPool.length === 1) {
    return {
      finished: false,
      matches: [
        {
          roundNumber: nextRoundNumber,
          groupNumber,
          bracketSide: "GRAND_FINAL",
          participantAId: winnersPool[0],
          participantBId: losersPool[0],
        },
      ],
    };
  }

  // Bracket Reset (ambos com 1 derrota após a Grande Final #1)
  if (winnersPool.length === 0 && losersPool.length === 2) {
    const hadGrandFinal = groupMatches.some(
      (m) => m.bracketSide === "GRAND_FINAL" && m.status === "COMPLETED"
    );
    if (hadGrandFinal) {
      return {
        finished: false,
        matches: [
          {
            roundNumber: nextRoundNumber,
            groupNumber,
            bracketSide: "GRAND_FINAL",
            participantAId: losersPool[0],
            participantBId: losersPool[1],
          },
        ],
      };
    }
  }

  const { byeCountById, playedAgainst } = computeHistoryMaps(groupMatches);
  const nextMatches: MatchInsert[] = [];

  // Chave Principal (Winners): só emparelha quando há >= 2 invictos (se restar 1, ele aguarda a repescagem sem BYE falso)
  if (winnersPool.length >= 2) {
    nextMatches.push(
      ...buildPairingsMaxOneBye({
        orderedIds: winnersPool,
        roundNumber: nextRoundNumber,
        groupNumber,
        bracketSide: "WINNERS",
        byeCountById,
        playedAgainst,
        pairingStyle: "TOP_VS_BOTTOM",
      })
    );
  }

  // Chave de Repescagem (Losers): só emparelha quando há >= 2 com 1 derrota
  if (losersPool.length >= 2) {
    nextMatches.push(
      ...buildPairingsMaxOneBye({
        orderedIds: losersPool,
        roundNumber: nextRoundNumber,
        groupNumber,
        bracketSide: "LOSERS",
        byeCountById,
        playedAgainst,
        pairingStyle: "ADJACENT",
      })
    );
  }

  return {
    matches: nextMatches,
    finished: nextMatches.length === 0,
  };
}

// =========================================================
// GERADOR PRINCIPAL DE RODADA / PRÓXIMA FASE
// =========================================================

export async function generateNextRoundOrStage(
  tournamentId: string,
  options?: { actorUserId?: string | null }
): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
  stageFinished?: boolean;
  advancedStage?: boolean;
  generatedRound?: number;
  tournamentReadyToFinalize?: boolean;
}> {
  const tournament = await db.orm.public.Tournament
    .where({ id: tournamentId })
    .first();

  if (!tournament || tournament.deletedAt) {
    return { ok: false, error: "Torneio não encontrado." };
  }

  const [stagesRaw, participantsRaw, allMatchesRaw] = await Promise.all([
    db.orm.public.TournamentStage.where({ tournamentId }).all(),
    db.orm.public.Participant.where({ tournamentId }).all(),
    db.orm.public.Match.where({ tournamentId }).all(),
  ]);

  const stages = stagesRaw.sort((a, b) => a.order - b.order);
  if (stages.length === 0) {
    return { ok: false, error: "Este torneio não possui fases configuradas." };
  }

  const activeParticipants = participantsRaw.filter(
    (p) => !p.dropped && !p.disqualified
  );
  if (activeParticipants.length < 2) {
    return {
      ok: false,
      error: "São necessários pelo menos 2 participantes ativos.",
    };
  }

  const nickByParticipantId: Record<string, string> = {};
  for (const p of participantsRaw) nickByParticipantId[p.id] = p.id;

  const persistStageMatches = async (
    stage: StageRecord,
    inserts: MatchInsert[]
  ) => {
    if (inserts.length === 0) return;
    const now = new Date();
    const deadlineAt = new Date(
      now.getTime() + (stage.durationMinutes || 1440) * 60 * 1000
    );

    await db.orm.public.Match.createAll(
      inserts.map((ins) => ({
        tournamentId,
        stageId: stage.id,
        roundNumber: ins.roundNumber,
        groupNumber: ins.groupNumber,
        bracketSide: ins.bracketSide,
        participantAId: ins.participantAId,
        participantBId: ins.participantBId,
        status: ins.status ?? "SCHEDULED",
        resolution: ins.resolution ?? "NORMAL",
        winnerId: ins.winnerId ?? null,
        startsAt: now,
        deadlineAt: ins.status === "BYE" ? null : deadlineAt,
      }))
    );
  };

  // Ordena participantes iniciais conforme seedingMode (com fallback inteligente para RANDOM)
  const buildOrderedInitialIds = async (
    list: ParticipantRecord[]
  ): Promise<string[]> => {
    if (tournament.seedingMode === "MANUAL") {
      return [...list]
        .sort((a, b) => (a.seed ?? 9999) - (b.seed ?? 9999))
        .map((p) => p.id);
    }

    if (tournament.seedingMode === "LEAGUE_RANK") {
      const ranked = list
        .filter((p) => p.initialLeagueRank !== null)
        .sort(
          (a, b) =>
            (a.initialLeagueRank ?? 999999) - (b.initialLeagueRank ?? 999999)
        );
      const unranked = list
        .filter((p) => p.initialLeagueRank === null)
        .sort(() => Math.random() - 0.5);

      if (ranked.length === 0) {
        await db.orm.public.AuditLog.create({
          actorUserId: options?.actorUserId ?? null,
          entityType: "TOURNAMENT",
          entityId: tournamentId,
          action: "SEEDING_FALLBACK_RANDOM",
          payload: { reason: "Nenhum inscrito com ranking prévio na liga." },
        });
      }

      return [...ranked, ...unranked].map((p) => p.id);
    }

    return [...list].sort(() => Math.random() - 0.5).map((p) => p.id);
  };

  // Inicia a 1ª rodada de uma fase dada a lista ordenada de classificados
  const startStageFirstRound = async (
    stage: StageRecord,
    orderedIds: string[]
  ): Promise<{
    ok: boolean;
    message?: string;
    error?: string;
    generatedRound?: number;
  }> => {
    if (orderedIds.length < 2) {
      return {
        ok: false,
        error: `Participantes insuficientes (${orderedIds.length}) para iniciar ${stage.name}.`,
      };
    }

    const emptyBye = new Map<string, number>();
    const emptyPlayed = new Map<string, Set<string>>();

    // 1. SUÍÇO
    if (stage.format === "SWISS") {
      if (stage.autoRounds || !stage.maxRounds) {
        const recRounds = computeRecommendedSwissRounds(orderedIds.length);
        await db.orm.public.TournamentStage
          .where({ id: stage.id })
          .updateFirst({ maxRounds: recRounds });
      }

      const r1 = buildPairingsMaxOneBye({
        orderedIds,
        roundNumber: 1,
        groupNumber: null,
        bracketSide: "SWISS",
        byeCountById: emptyBye,
        playedAgainst: emptyPlayed,
        pairingStyle: "TOP_VS_BOTTOM",
      });

      await persistStageMatches(stage, r1);
      return {
        ok: true,
        generatedRound: 1,
        message: `${stage.name} — Rodada 1 gerada (${r1.length} confronto(s))!`,
      };
    }

    // 2. PONTOS CORRIDOS / GRUPOS
    if (stage.format === "ROUND_ROBIN") {
      const isSingleGroup = !stage.playersPerGroup || stages.length === 1;
      const groups = isSingleGroup
        ? new Map<number, string[]>([[1, orderedIds]])
        : computeBalancedGroups(
            orderedIds,
            stage.playersPerGroup!,
            stage.format,
            stage.advanceScope,
            stage.advanceCount
          );

      await db.orm.public.TournamentStage
        .where({ id: stage.id })
        .updateFirst({ groupCount: groups.size });

      const allInserts: MatchInsert[] = [];
      for (const [gNum, memberIds] of groups.entries()) {
        const sched = buildRoundRobinSchedule(
          memberIds,
          groups.size > 1 ? gNum : null
        );
        if (stage.releaseAllRoundsAtOnce) {
          allInserts.push(...sched);
        } else {
          allInserts.push(...sched.filter((m) => m.roundNumber === 1));
        }
      }

      await persistStageMatches(stage, allInserts);
      return {
        ok: true,
        generatedRound: 1,
        message: stage.releaseAllRoundsAtOnce
          ? `${stage.name} iniciada com todas as rodadas liberadas (${groups.size} grupo(s))!`
          : `${stage.name} — Rodada 1 gerada (${groups.size} grupo(s))!`,
      };
    }

    // 3. GRUPOS EM DUPLA ELIMINAÇÃO (PLAY! POKÉMON) — MÁXIMO 1 BYE POR GRUPO!
    if (stage.format === "DOUBLE_ELIM_GROUPS") {
      const groups = computeBalancedGroups(
        orderedIds,
        stage.playersPerGroup ?? 8,
        stage.format,
        stage.advanceScope,
        stage.advanceCount
      );

      await db.orm.public.TournamentStage
        .where({ id: stage.id })
        .updateFirst({ groupCount: groups.size });

      const inserts: MatchInsert[] = [];
      for (const [gNum, memberIds] of groups.entries()) {
        inserts.push(
          ...buildPairingsMaxOneBye({
            orderedIds: memberIds,
            roundNumber: 1,
            groupNumber: gNum,
            bracketSide: "WINNERS",
            byeCountById: emptyBye,
            playedAgainst: emptyPlayed,
            pairingStyle: "TOP_VS_BOTTOM",
          })
        );
      }

      await persistStageMatches(stage, inserts);
      return {
        ok: true,
        generatedRound: 1,
        message: `${stage.name} — Rodada 1 gerada (${groups.size} grupo(s))!`,
      };
    }

    // 4. ELIMINAÇÃO SIMPLES OU DUPLA ELIMINAÇÃO — MÁXIMO 1 BYE!
    const inserts = buildPairingsMaxOneBye({
      orderedIds,
      roundNumber: 1,
      groupNumber: null,
      bracketSide: "WINNERS",
      byeCountById: emptyBye,
      playedAgainst: emptyPlayed,
      pairingStyle: "TOP_VS_BOTTOM",
    });

    await persistStageMatches(stage, inserts);
    return {
      ok: true,
      generatedRound: 1,
      message: `${stage.name} — Rodada 1 gerada (${inserts.length} confronto(s))!`,
    };
  };

  // CASO A: Nenhuma partida gerada ainda → Inicia Fase 1
  if (allMatchesRaw.length === 0) {
    const orderedIds = await buildOrderedInitialIds(activeParticipants);
    return await startStageFirstRound(stages[0], orderedIds);
  }

  // Encontra fase ativa (última fase que já tem partidas)
  let activeStageIdx = 0;
  for (let i = stages.length - 1; i >= 0; i--) {
    if (allMatchesRaw.some((m) => m.stageId === stages[i].id)) {
      activeStageIdx = i;
      break;
    }
  }

  const activeStage = stages[activeStageIdx];
  const stageMatches = allMatchesRaw.filter(
    (m) => m.stageId === activeStage.id
  );

  // Não avança enquanto houver partidas abertas na fase/rodada atual
  const openInStage = stageMatches.filter(
    (m) => m.status !== "COMPLETED" && m.status !== "BYE"
  );
  if (openInStage.length > 0) {
    return {
      ok: false,
      error: `Ainda há ${openInStage.length} partida(s) em aberto na fase atual.`,
    };
  }

  const currentRound = Math.max(...stageMatches.map((m) => m.roundNumber));
  const nextRound = currentRound + 1;

  // Coleta participantes que entraram nesta fase (ainda ativos)
  const stageParticipantIdSet = new Set<string>();
  for (const m of stageMatches) {
    if (m.participantAId) stageParticipantIdSet.add(m.participantAId);
    if (m.participantBId) stageParticipantIdSet.add(m.participantBId);
  }
  const activeIdSet = new Set(activeParticipants.map((p) => p.id));
  const stageActiveParticipants = participantsRaw.filter(
    (p) => stageParticipantIdSet.has(p.id) && activeIdSet.has(p.id)
  );

  const seedOrderById = new Map<string, number>();
  participantsRaw.forEach((p, idx) => {
    seedOrderById.set(p.id, p.seed ?? idx + 1);
  });

  // =========================================================
  // TENTA GERAR PRÓXIMA RODADA DENTRO DA FASE ATUAL
  // =========================================================
  let stageCompleted = false;

  if (activeStage.format === "SWISS") {
    const maxRounds =
      activeStage.maxRounds ??
      computeRecommendedSwissRounds(stageActiveParticipants.length);

    if (currentRound >= maxRounds) {
      stageCompleted = true;
    } else {
      const standings = computeStageStandings({
        participants: stageActiveParticipants,
        nickByParticipantId,
        stageMatches,
        tiebreakerRules: tournament.tiebreakerRules,
      });
      const { byeCountById, playedAgainst } = computeHistoryMaps(stageMatches);
      const nextMatches = buildPairingsMaxOneBye({
        orderedIds: standings.map((s) => s.participantId),
        roundNumber: nextRound,
        groupNumber: null,
        bracketSide: "SWISS",
        byeCountById,
        playedAgainst,
        pairingStyle: "ADJACENT",
      });

      if (nextMatches.length === 0) {
        stageCompleted = true;
      } else {
        await persistStageMatches(activeStage, nextMatches);
        return {
          ok: true,
          generatedRound: nextRound,
          message: `${activeStage.name} — Rodada ${nextRound} gerada!`,
        };
      }
    }
  } else if (activeStage.format === "ROUND_ROBIN") {
    if (activeStage.releaseAllRoundsAtOnce) {
      stageCompleted = true;
    } else {
      // Reconstrói grupos a partir das partidas da R1 e gera a rodada seguinte
      const groupsMap = new Map<number, string[]>();
      for (const m of stageMatches.filter((x) => x.roundNumber === 1)) {
        const g = m.groupNumber ?? 1;
        if (!groupsMap.has(g)) groupsMap.set(g, []);
        const list = groupsMap.get(g)!;
        if (m.participantAId && !list.includes(m.participantAId)) {
          list.push(m.participantAId);
        }
        if (m.participantBId && !list.includes(m.participantBId)) {
          list.push(m.participantBId);
        }
      }

      const nextInserts: MatchInsert[] = [];
      for (const [gNum, members] of groupsMap.entries()) {
        const fullSched = buildRoundRobinSchedule(
          members,
          groupsMap.size > 1 ? gNum : null
        );
        const forNext = fullSched.filter((x) => x.roundNumber === nextRound);
        for (const ins of forNext) {
          // Pula confronto se algum lado foi desqualificado ou deu drop (vira BYE pro ativo)
          const aAlive = ins.participantAId
            ? activeIdSet.has(ins.participantAId)
            : false;
          const bAlive = ins.participantBId
            ? activeIdSet.has(ins.participantBId)
            : false;
          if (aAlive && bAlive) {
            nextInserts.push(ins);
          } else if (aAlive && !ins.participantBId) {
            nextInserts.push(ins);
          } else if (aAlive && !bAlive) {
            nextInserts.push({
              ...ins,
              participantBId: null,
              status: "BYE",
              resolution: "BYE",
              winnerId: ins.participantAId,
            });
          } else if (!aAlive && bAlive) {
            nextInserts.push({
              ...ins,
              participantAId: ins.participantBId,
              participantBId: null,
              status: "BYE",
              resolution: "BYE",
              winnerId: ins.participantBId,
            });
          }
        }
      }

      if (nextInserts.length === 0) {
        stageCompleted = true;
      } else {
        await persistStageMatches(activeStage, nextInserts);
        return {
          ok: true,
          generatedRound: nextRound,
          message: `${activeStage.name} — Rodada ${nextRound} gerada!`,
        };
      }
    }
  } else if (activeStage.format === "SINGLE_ELIMINATION") {
    const prevRoundMatches = stageMatches.filter(
      (m) => m.roundNumber === currentRound
    );
    const survivors: string[] = [];
    for (const m of prevRoundMatches) {
      if (m.winnerId && activeIdSet.has(m.winnerId)) {
        survivors.push(m.winnerId);
      }
    }

    if (survivors.length <= 1) {
      stageCompleted = true;
    } else {
      const { byeCountById, playedAgainst } = computeHistoryMaps(stageMatches);
      const nextMatches = buildPairingsMaxOneBye({
        orderedIds: survivors,
        roundNumber: nextRound,
        groupNumber: null,
        bracketSide: "WINNERS",
        byeCountById,
        playedAgainst,
        pairingStyle: "TOP_VS_BOTTOM",
      });

      if (nextMatches.length === 0) {
        stageCompleted = true;
      } else {
        await persistStageMatches(activeStage, nextMatches);
        return {
          ok: true,
          generatedRound: nextRound,
          message: `${activeStage.name} — Rodada ${nextRound} gerada!`,
        };
      }
    }
  } else if (activeStage.format === "DOUBLE_ELIMINATION") {
    const { matches: nextMatches, finished } =
      computeDoubleElimNextRoundForGroup({
        groupParticipantIds: stageActiveParticipants.map((p) => p.id),
        groupMatches: stageMatches,
        nextRoundNumber: nextRound,
        groupNumber: null,
        seedOrderById,
      });

    if (finished || nextMatches.length === 0) {
      stageCompleted = true;
    } else {
      await persistStageMatches(activeStage, nextMatches);
      return {
        ok: true,
        generatedRound: nextRound,
        message: `${activeStage.name} — Rodada ${nextRound} gerada!`,
      };
    }
  } else if (activeStage.format === "DOUBLE_ELIM_GROUPS") {
    const groupsMap = new Map<number, string[]>();
    for (const m of stageMatches) {
      const g = m.groupNumber ?? 1;
      if (!groupsMap.has(g)) groupsMap.set(g, []);
      const list = groupsMap.get(g)!;
      if (
        m.participantAId &&
        activeIdSet.has(m.participantAId) &&
        !list.includes(m.participantAId)
      ) {
        list.push(m.participantAId);
      }
      if (
        m.participantBId &&
        activeIdSet.has(m.participantBId) &&
        !list.includes(m.participantBId)
      ) {
        list.push(m.participantBId);
      }
    }

    const nextMatches: MatchInsert[] = [];
    for (const [gNum, members] of groupsMap.entries()) {
      const gMatches = stageMatches.filter((m) => (m.groupNumber ?? 1) === gNum);
      const res = computeDoubleElimNextRoundForGroup({
        groupParticipantIds: members,
        groupMatches: gMatches,
        nextRoundNumber: nextRound,
        groupNumber: gNum,
        seedOrderById,
      });
      if (!res.finished && res.matches.length > 0) {
        nextMatches.push(...res.matches);
      }
    }

    if (nextMatches.length === 0) {
      stageCompleted = true;
    } else {
      await persistStageMatches(activeStage, nextMatches);
      return {
        ok: true,
        generatedRound: nextRound,
        message: `${activeStage.name} — Rodada ${nextRound} gerada!`,
      };
    }
  }

  // =========================================================
  // FASE CONCLUÍDA → AVANÇA PARA A PRÓXIMA FASE OU SINALIZA FIM
  // =========================================================
  if (!stageCompleted) {
    return { ok: false, error: "Não foi possível gerar a próxima rodada." };
  }

  const nextStage = stages[activeStageIdx + 1] ?? null;
  if (!nextStage) {
    return {
      ok: false,
      stageFinished: true,
      tournamentReadyToFinalize: true,
      error:
        "Todas as rodadas da fase final foram concluídas! Use 'Finalizar e Premiar' para encerrar o torneio.",
    };
  }

  // Seleciona os classificados para a próxima fase
  const standings = computeStageStandings({
    participants: stageActiveParticipants,
    nickByParticipantId,
    stageMatches,
    tiebreakerRules: tournament.tiebreakerRules,
  }).filter((s) => !s.disqualified);

  const advanceCount = activeStage.advanceCount ?? Math.min(8, standings.length);
  let qualifiedIds: string[] = [];

  if (
    activeStage.advanceScope === "PER_GROUP" &&
    (activeStage.groupCount ?? 1) > 1
  ) {
    const groupNums = [
      ...new Set(
        standings
          .map((s) => s.groupNumber)
          .filter((g): g is number => g !== null)
      ),
    ].sort((a, b) => a - b);

    // Organiza por colocação (todos os 1ºs, depois 2ºs...) para cruzamento justo (1º G1 × último G2)
    for (let pos = 0; pos < advanceCount; pos++) {
      const tier = groupNums
        .map(
          (g) =>
            standings.filter((s) => s.groupNumber === g)[pos]?.participantId
        )
        .filter((id): id is string => Boolean(id));
      // Inverte ordem nos níveis pares para evitar reencontro imediato do mesmo grupo
      if (pos % 2 === 1) tier.reverse();
      qualifiedIds.push(...tier);
    }
  } else {
    qualifiedIds = standings
      .slice(0, Math.min(advanceCount, standings.length))
      .map((s) => s.participantId);
  }

  if (qualifiedIds.length < 2) {
    return {
      ok: false,
      error: "Classificados insuficientes para iniciar a próxima fase.",
    };
  }

  const startRes = await startStageFirstRound(nextStage, qualifiedIds);
  if (!startRes.ok) return startRes;

  return {
    ok: true,
    advancedStage: true,
    generatedRound: 1,
    message: `Fase ${activeStage.order} concluída! ${startRes.message}`,
  };
}