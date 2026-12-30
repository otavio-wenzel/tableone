import { db } from "@/prisma/db";
import { computeRecommendedSwissRounds } from "@/lib/tournament-constants";

export const POINTS_WIN = 3;
export const POINTS_TECHNICAL_WIN = 2; // BYE ou W.O. por desqualificação
export const POINTS_DRAW = 1; // Empate em confrontos de esquadrões (Grupos / Pontos Corridos / Suíço)

export interface StandingRow {
  rank: number;
  participantId: string;
  displayNick: string;
  groupNumber: number | null;
  wins: number;
  technicalWins: number;
  losses: number;
  draws: number;
  points: number;
  matchPoints: number;
  gameWins: number;
  gameLosses: number;
  gameDiff: number;
  owp: number;
  sonnebornBerger: number;
  initialLeagueRank: number | null;
  disqualified: boolean;
}

export interface OverallStandingRow extends StandingRow {
  highestStageOrder: number;
  highestStageName: string;
  eliminatedInRound: number | null;
}

export interface ProjectedMatchSlot {
  roundNumber: number;
  slotIndex: number;
  bracketSide: "WINNERS" | "LOSERS" | "GRAND_FINAL" | "GROUP" | "SWISS";
  labelA: string;
  labelB: string;
}

export interface StageEngineResult {
  ok: boolean;
  message?: string;
  error?: string;
  stageFinished?: boolean;
  tournamentReadyToFinalize?: boolean;
  advancedStage?: boolean;
  generatedRound?: number;
}

interface ParticipantLike {
  id: string;
  seed: number | null;
  initialLeagueRank: number | null;
  dropped: boolean;
  disqualified?: boolean;
  createdAt: Date;
}

interface MatchLike {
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

type BracketSideValue = "WINNERS" | "LOSERS" | "GRAND_FINAL" | "GROUP" | "SWISS";
type MatchStatusValue = "SCHEDULED" | "BYE";
type MatchResolutionValue = "NORMAL" | "BYE" | "DISQUALIFICATION";

interface NewMatchInput {
  tournamentId: string;
  stageId: string;
  roundNumber: number;
  groupNumber: number | null;
  bracketSide: BracketSideValue;
  participantAId: string | null;
  participantBId: string | null;
  scoreA: number;
  scoreB: number;
  winnerId: string | null;
  status: MatchStatusValue;
  resolution: MatchResolutionValue;
  startsAt: Date;
  deadlineAt: Date;
}

export function validateBestOfScore(
  scoreA: number,
  scoreB: number,
  bestOf: number
): string | null {
  const winsNeeded = Math.floor(bestOf / 2) + 1;

  if (
    !Number.isInteger(scoreA) ||
    !Number.isInteger(scoreB) ||
    scoreA < 0 ||
    scoreB < 0
  ) {
    return "Os placares devem ser números inteiros não negativos.";
  }

  if (scoreA === scoreB) {
    return "Não há empate em séries oficiais; um dos lados precisa atingir a vitória.";
  }

  const maxScore = Math.max(scoreA, scoreB);
  const minScore = Math.min(scoreA, scoreB);

  if (maxScore !== winsNeeded) {
    return `Para uma série Melhor de ${bestOf} (Bo${bestOf}), o vencedor deve ter exatamente ${winsNeeded} vitória(s).`;
  }

  if (minScore >= winsNeeded) {
    return `O perdedor deve ter menos de ${winsNeeded} vitória(s).`;
  }

  return null;
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Calcula grupos equilibrados (diferença máxima de 1 participante entre grupos)
 * com distribuição em serpentina (Snake Draft) respeitando limites mínimos.
 */
export function computeBalancedGroups(
  orderedIds: readonly string[],
  options: {
    playersPerGroup?: number | null;
    format: string;
    advanceCount?: number | null;
    advanceScope?: string | null;
  }
): string[][] {
  const n = orderedIds.length;
  if (n === 0) return [];

  if (options.format === "ROUND_ROBIN" && !options.playersPerGroup) {
    return [[...orderedIds]];
  }

  const baseMin = options.format === "DOUBLE_ELIM_GROUPS" ? 4 : 3;
  const advanceMin =
    options.advanceScope === "PER_GROUP" && options.advanceCount
      ? options.advanceCount + 1
      : 3;
  const minSize = Math.max(baseMin, advanceMin);

  const defaultPerGroup = options.format === "DOUBLE_ELIM_GROUPS" ? 8 : 4;
  const targetPerGroup = Math.max(
    minSize,
    options.playersPerGroup ?? defaultPerGroup
  );

  let groupCount = Math.max(1, Math.ceil(n / targetPerGroup));
  while (groupCount > 1 && Math.floor(n / groupCount) < minSize) {
    groupCount--;
  }

  const groups: string[][] = Array.from({ length: groupCount }, () => []);

  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / groupCount);
    const col = i % groupCount;
    const gIdx = row % 2 === 0 ? col : groupCount - 1 - col;
    groups[gIdx].push(orderedIds[i]);
  }

  return groups;
}

function buildRoundRobinSchedule(
  ids: readonly string[]
): Array<Array<[string | null, string | null]>> {
  if (ids.length < 2) return [];

  const list: Array<string | null> = [...ids];
  if (list.length % 2 === 1) list.push(null);

  const n = list.length;
  const totalRounds = n - 1;
  const rounds: Array<Array<[string | null, string | null]>> = [];
  const rot = [...list];

  for (let r = 0; r < totalRounds; r++) {
    const pairs: Array<[string | null, string | null]> = [];
    for (let i = 0; i < n / 2; i++) {
      const a = rot[i];
      const b = rot[n - 1 - i];
      if (a || b) {
        pairs.push(a ? [a, b] : [b, null]);
      }
    }
    rounds.push(pairs);

    const last = rot.pop()!;
    rot.splice(1, 0, last);
  }

  return rounds;
}

export function buildBracketSeedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const nextSize = order.length * 2;
    const next: number[] = [];
    for (const s of order) {
      next.push(s, nextSize + 1 - s);
    }
    order = next;
  }
  return order;
}

function buildSeededEliminationPairs(
  orderedIds: readonly string[]
): Array<[string, string | null]> {
  const n = orderedIds.length;
  if (n < 2) return [];

  let bracketSize = 2;
  while (bracketSize < n) bracketSize *= 2;

  const seedOrder = buildBracketSeedOrder(bracketSize);
  const pairs: Array<[string, string | null]> = [];

  for (let i = 0; i < seedOrder.length; i += 2) {
    const pA = orderedIds[seedOrder[i] - 1] ?? null;
    const pB = orderedIds[seedOrder[i + 1] - 1] ?? null;
    if (pA && pB) {
      pairs.push([pA, pB]);
    } else if (pA) {
      pairs.push([pA, null]);
    } else if (pB) {
      pairs.push([pB, null]);
    }
  }

  return pairs;
}

/**
 * Classificação de uma fase diferenciando:
 * - Vitória jogada (NORMAL): 3 pts (wins)
 * - Vitória técnica (BYE ou DISQUALIFICATION): 2 pts (technicalWins)
 * - Derrota: 0 pts (losses)
 */
export function computeStageStandings(params: {
  participants: readonly ParticipantLike[];
  nickByParticipantId: Record<string, string>;
  stageMatches: readonly MatchLike[];
  tiebreakerRules?: readonly string[];
}): StandingRow[] {
  const { participants, nickByParticipantId, stageMatches } = params;
  const rules =
    params.tiebreakerRules && params.tiebreakerRules.length > 0
      ? params.tiebreakerRules
      : ["HEAD_TO_HEAD", "SONNEBORN_BERGER", "OWP", "GAME_DIFF"];

  const stageParticipantIds = new Set<string>();
  const groupByParticipant = new Map<string, number | null>();

  for (const m of stageMatches) {
    if (m.participantAId) {
      stageParticipantIds.add(m.participantAId);
      if (m.groupNumber !== null) {
        groupByParticipant.set(m.participantAId, m.groupNumber);
      }
    }
    if (m.participantBId) {
      stageParticipantIds.add(m.participantBId);
      if (m.groupNumber !== null) {
        groupByParticipant.set(m.participantBId, m.groupNumber);
      }
    }
  }

  const targetParticipants =
    stageParticipantIds.size > 0
      ? participants.filter((p) => stageParticipantIds.has(p.id))
      : [...participants];

  const statsMap = new Map<
    string,
    {
      participantId: string;
      displayNick: string;
      groupNumber: number | null;
      wins: number;
      technicalWins: number;
      losses: number;
      draws: number;
      points: number;
      gameWins: number;
      gameLosses: number;
      opponents: string[];
      defeated: string[];
      initialLeagueRank: number | null;
      disqualified: boolean;
    }
  >();

  for (const p of targetParticipants) {
    statsMap.set(p.id, {
      participantId: p.id,
      displayNick: nickByParticipantId[p.id] ?? "Competidor",
      groupNumber: groupByParticipant.get(p.id) ?? null,
      wins: 0,
      technicalWins: 0,
      losses: 0,
      draws: 0,
      points: 0,
      gameWins: 0,
      gameLosses: 0,
      opponents: [],
      defeated: [],
      initialLeagueRank: p.initialLeagueRank ?? null,
      disqualified: Boolean(p.disqualified),
    });
  }

  const h2hWins = new Map<string, number>();

  for (const m of stageMatches) {
    // Partida anulada (0 reportes em fase de grupos/pontos corridos/suíço): 0 pontos
    if (m.resolution === "VOIDED") continue;

    const isBye = m.status === "BYE" || m.resolution === "BYE";
    if (isBye && m.participantAId) {
      const st = statsMap.get(m.participantAId);
      if (st) {
        st.technicalWins += 1;
        st.points += POINTS_TECHNICAL_WIN;
      }
      continue;
    }

    if (m.status !== "COMPLETED") continue;
    if (!m.participantAId || !m.participantBId) continue;

    const stA = statsMap.get(m.participantAId);
    const stB = statsMap.get(m.participantBId);
    if (!stA || !stB) continue;

    const isTechWin =
      m.resolution === "DISQUALIFICATION" || m.resolution === "TIMEOUT_WO";

    if (!isTechWin) {
      stA.opponents.push(stB.participantId);
      stB.opponents.push(stA.participantId);
      stA.gameWins += m.scoreA;
      stA.gameLosses += m.scoreB;
      stB.gameWins += m.scoreB;
      stB.gameLosses += m.scoreA;
    }

    if (m.winnerId === m.participantAId) {
      if (isTechWin) {
        stA.technicalWins += 1;
        stA.points += POINTS_TECHNICAL_WIN;
      } else {
        stA.wins += 1;
        stA.points += POINTS_WIN;
        stA.defeated.push(stB.participantId);
        const key = `${m.participantAId}:${m.participantBId}`;
        h2hWins.set(key, (h2hWins.get(key) ?? 0) + 1);
      }
      stB.losses += 1;
    } else if (m.winnerId === m.participantBId) {
      if (isTechWin) {
        stB.technicalWins += 1;
        stB.points += POINTS_TECHNICAL_WIN;
      } else {
        stB.wins += 1;
        stB.points += POINTS_WIN;
        stB.defeated.push(stA.participantId);
        const key = `${m.participantBId}:${m.participantAId}`;
        h2hWins.set(key, (h2hWins.get(key) ?? 0) + 1);
      }
      stA.losses += 1;
    } else if (!isTechWin && m.winnerId === null) {
      // Empate válido (confronto de esquadrões em Grupos / Pontos Corridos / Suíço)
      stA.draws += 1;
      stB.draws += 1;
      stA.points += POINTS_DRAW;
      stB.points += POINTS_DRAW;
    }
  }

  // Aproveitamento individual (piso de 25% conforme padrão competitivo OWP)
  const winPctMap = new Map<string, number>();
  for (const st of statsMap.values()) {
    const played = st.wins + st.losses;
    const rawPct = played > 0 ? st.wins / played : 0;
    winPctMap.set(st.participantId, Math.max(0.25, rawPct));
  }

  const rows: StandingRow[] = [];
  for (const st of statsMap.values()) {
    const owp =
      st.opponents.length > 0
        ? st.opponents.reduce(
            (sum, oppId) => sum + (winPctMap.get(oppId) ?? 0.25),
            0
          ) / st.opponents.length
        : 0;

    const sbDefeated = st.defeated.reduce(
      (sum, oppId) => sum + (statsMap.get(oppId)?.points ?? 0),
      0
    );

    rows.push({
      rank: 0,
      participantId: st.participantId,
      displayNick: st.displayNick,
      groupNumber: st.groupNumber,
      wins: st.wins,
      technicalWins: st.technicalWins,
      losses: st.losses,
      draws: st.draws,
      points: st.points,
      matchPoints: st.points,
      gameWins: st.gameWins,
      gameLosses: st.gameLosses,
      gameDiff: st.gameWins - st.gameLosses,
      owp: Number((owp * 100).toFixed(2)),
      sonnebornBerger: Number(sbDefeated.toFixed(2)),
      initialLeagueRank: st.initialLeagueRank,
      disqualified: st.disqualified,
    });
  }

  rows.sort((a, b) => {
    // Desqualificados ficam sempre abaixo dos ativos
    if (a.disqualified !== b.disqualified) return a.disqualified ? 1 : -1;

    if (b.points !== a.points) return b.points - a.points;

    // Empatados em pontos: mais vitórias jogadas reais superam vitórias técnicas
    if (b.wins !== a.wins) return b.wins - a.wins;

    for (const rule of rules) {
      if (rule === "HEAD_TO_HEAD") {
        const aBeatsB = h2hWins.get(`${a.participantId}:${b.participantId}`) ?? 0;
        const bBeatsA = h2hWins.get(`${b.participantId}:${a.participantId}`) ?? 0;
        if (aBeatsB !== bBeatsA) return bBeatsA - aBeatsB;
      } else if (rule === "SONNEBORN_BERGER") {
        if (b.sonnebornBerger !== a.sonnebornBerger) {
          return b.sonnebornBerger - a.sonnebornBerger;
        }
      } else if (rule === "OWP") {
        if (b.owp !== a.owp) return b.owp - a.owp;
      } else if (rule === "GAME_DIFF") {
        if (b.gameDiff !== a.gameDiff) return b.gameDiff - a.gameDiff;
      } else if (rule === "LEAGUE_RANK") {
        const rankA = a.initialLeagueRank ?? 999999;
        const rankB = b.initialLeagueRank ?? 999999;
        if (rankA !== rankB) return rankA - rankB;
      }
    }

    return a.displayNick.localeCompare(b.displayNick, "pt-BR");
  });

  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return rows;
}

/**
 * Classificação Geral Final do Torneio:
 * 1. Participantes ativos sempre acima de desqualificados;
 * 2. Prioridade absoluta para a fase mais alta alcançada (quem chegou aos Playoffs sempre fica acima de quem parou na Fase de Grupos);
 * 3. Dentro de fases eliminatórias, prioriza quem venceu a Final / chegou mais longe na chave;
 * 4. Desempate interno pela tabela da fase máxima alcançada.
 */
export function computeFinalTournamentStandings(params: {
  stages: readonly { id: string; order: number; name: string; format: string }[];
  participants: readonly ParticipantLike[];
  nickByParticipantId: Record<string, string>;
  allMatches: readonly MatchLike[];
  tiebreakerRules?: readonly string[];
}): OverallStandingRow[] {
  const { stages, participants, nickByParticipantId, allMatches, tiebreakerRules } =
    params;

  const orderedStages = [...stages].sort((a, b) => a.order - b.order);
  const stageById = new Map(orderedStages.map((s) => [s.id, s]));

  // Descobre a fase mais alta de cada participante e estatísticas por fase
  const highestStageByParticipant = new Map<string, number>();
  for (const p of participants) {
    highestStageByParticipant.set(p.id, orderedStages[0]?.order ?? 1);
  }

  for (const m of allMatches) {
    const st = stageById.get(m.stageId);
    if (!st) continue;
    if (m.participantAId) {
      const cur = highestStageByParticipant.get(m.participantAId) ?? 0;
      if (st.order > cur) highestStageByParticipant.set(m.participantAId, st.order);
    }
    if (m.participantBId) {
      const cur = highestStageByParticipant.get(m.participantBId) ?? 0;
      if (st.order > cur) highestStageByParticipant.set(m.participantBId, st.order);
    }
  }

  // Calcula standings por fase e estatísticas acumuladas globais
  const standingsByStageOrder = new Map<number, Map<string, StandingRow>>();
  const elimRankByStageOrder = new Map<
    number,
    Map<string, { tier: number; maxRound: number }>
  >();

  for (const st of orderedStages) {
    const stMatches = allMatches.filter((m) => m.stageId === st.id);
    const stRows = computeStageStandings({
      participants,
      nickByParticipantId,
      stageMatches: stMatches,
      tiebreakerRules,
    });
    standingsByStageOrder.set(
      st.order,
      new Map(stRows.map((r) => [r.participantId, r]))
    );

    if (
      (st.format === "SINGLE_ELIMINATION" ||
        st.format === "DOUBLE_ELIMINATION") &&
      stMatches.length > 0
    ) {
      const maxRound = Math.max(...stMatches.map((m) => m.roundNumber));
      const finalMatches = stMatches.filter((m) => m.roundNumber === maxRound);
      const grandFinal =
        finalMatches.find((m) => m.bracketSide === "GRAND_FINAL") ??
        (finalMatches.length === 1 ? finalMatches[0] : null);

      const map = new Map<string, { tier: number; maxRound: number }>();
      for (const m of stMatches) {
        for (const pid of [m.participantAId, m.participantBId]) {
          if (!pid) continue;
          const prev = map.get(pid);
          if (!prev || m.roundNumber > prev.maxRound) {
            map.set(pid, { tier: 3, maxRound: m.roundNumber });
          }
        }
      }

      if (grandFinal && grandFinal.status === "COMPLETED" && grandFinal.winnerId) {
        const champId = grandFinal.winnerId;
        const viceId =
          grandFinal.participantAId === champId
            ? grandFinal.participantBId
            : grandFinal.participantAId;
        map.set(champId, { tier: 1, maxRound: maxRound + 2 });
        if (viceId) {
          map.set(viceId, { tier: 2, maxRound: maxRound + 1 });
        }
      }

      elimRankByStageOrder.set(st.order, map);
    }
  }

  // Soma totais do torneio inteiro para exibição consolidada na tabela geral
  const globalStandings = computeStageStandings({
    participants,
    nickByParticipantId,
    stageMatches: allMatches,
    tiebreakerRules,
  });
  const globalById = new Map(globalStandings.map((r) => [r.participantId, r]));

  const rows: OverallStandingRow[] = participants.map((p) => {
    const highestOrder =
      highestStageByParticipant.get(p.id) ?? orderedStages[0]?.order ?? 1;
    const highestStage = orderedStages.find((s) => s.order === highestOrder);
    const globalRow = globalById.get(p.id);
    const elimInfo = elimRankByStageOrder.get(highestOrder)?.get(p.id);

    return {
      rank: 0,
      participantId: p.id,
      displayNick: nickByParticipantId[p.id] ?? "Competidor",
      groupNumber: globalRow?.groupNumber ?? null,
      wins: globalRow?.wins ?? 0,
      technicalWins: globalRow?.technicalWins ?? 0,
      losses: globalRow?.losses ?? 0,
      draws: globalRow?.draws ?? 0,
      points: globalRow?.points ?? 0,
      matchPoints: globalRow?.points ?? 0,
      gameWins: globalRow?.gameWins ?? 0,
      gameLosses: globalRow?.gameLosses ?? 0,
      gameDiff: globalRow?.gameDiff ?? 0,
      owp: globalRow?.owp ?? 0,
      sonnebornBerger: globalRow?.sonnebornBerger ?? 0,
      initialLeagueRank: p.initialLeagueRank ?? null,
      disqualified: Boolean(p.disqualified),
      highestStageOrder: highestOrder,
      highestStageName: highestStage?.name ?? `Fase ${highestOrder}`,
      eliminatedInRound: elimInfo ? elimInfo.maxRound : null,
    };
  });

  rows.sort((a, b) => {
    // 1. Desqualificados sempre no fim
    if (a.disqualified !== b.disqualified) return a.disqualified ? 1 : -1;

    // 2. Prioridade absoluta para quem avançou para uma fase superior
    if (b.highestStageOrder !== a.highestStageOrder) {
      return b.highestStageOrder - a.highestStageOrder;
    }

    // 3. Se a fase máxima for eliminatória, respeita campeão > vice > rodada alcançada
    const elimMap = elimRankByStageOrder.get(a.highestStageOrder);
    if (elimMap) {
      const eA = elimMap.get(a.participantId);
      const eB = elimMap.get(b.participantId);
      if (eA && eB) {
        if (eA.tier !== eB.tier) return eA.tier - eB.tier;
        if (eB.maxRound !== eA.maxRound) return eB.maxRound - eA.maxRound;
      }
    }

    // 4. Ordem dentro da própria fase máxima alcançada
    const stMap = standingsByStageOrder.get(a.highestStageOrder);
    const stA = stMap?.get(a.participantId)?.rank ?? 999999;
    const stB = stMap?.get(b.participantId)?.rank ?? 999999;
    if (stA !== stB) return stA - stB;

    // 5. Fallback por pontos acumulados
    if (b.points !== a.points) return b.points - a.points;
    return a.displayNick.localeCompare(b.displayNick, "pt-BR");
  });

  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return rows;
}

/**
 * Gera a prévia visual de cruzamentos para uma fase futura que ainda não teve partidas criadas
 * (ex.: "1º do Grupo 1 × 2º do Grupo 2", "Vencedor J1 × Vencedor J2").
 */
export function buildProjectedNextStagePreview(params: {
  previousStage: {
    format: string;
    groupCount: number | null;
    playersPerGroup: number | null;
    advanceCount: number | null;
    advanceScope: string;
  };
  nextStage: {
    format: string;
  };
  participantCount: number;
}): ProjectedMatchSlot[] {
  const { previousStage, nextStage, participantCount } = params;
  const isElim =
    nextStage.format === "SINGLE_ELIMINATION" ||
    nextStage.format === "DOUBLE_ELIMINATION";

  if (!isElim) return [];

  const isPrevGroup =
    previousStage.format === "ROUND_ROBIN" ||
    previousStage.format === "DOUBLE_ELIM_GROUPS";

  let labels: string[] = [];

  if (isPrevGroup && previousStage.advanceScope === "PER_GROUP") {
    const inferredGroups =
      previousStage.groupCount ??
      Math.max(
        1,
        computeBalancedGroups(
          Array.from({ length: Math.max(4, participantCount) }, (_, i) => String(i)),
          {
            playersPerGroup: previousStage.playersPerGroup,
            format: previousStage.format,
            advanceCount: previousStage.advanceCount,
            advanceScope: previousStage.advanceScope,
          }
        ).length
      );
    const adv = Math.max(1, previousStage.advanceCount ?? 2);

    // Mesma lógica de intercalação usada no buildCrossGroupSeededList
    for (let pos = 0; pos < adv; pos++) {
      const order =
        pos % 2 === 0
          ? Array.from({ length: inferredGroups }, (_, i) => i + 1)
          : Array.from({ length: inferredGroups }, (_, i) => inferredGroups - i);
      for (const g of order) {
        labels.push(`${pos + 1}º do Grupo ${g}`);
      }
    }
  } else {
    const adv = Math.max(2, previousStage.advanceCount ?? 8);
    labels = Array.from({ length: adv }, (_, i) => `${i + 1}º Classificado`);
  }

  if (labels.length < 2) return [];

  let bracketSize = 2;
  while (bracketSize < labels.length) bracketSize *= 2;
  const seedOrder = buildBracketSeedOrder(bracketSize);

  const slots: ProjectedMatchSlot[] = [];
  let r1MatchCount = 0;

  for (let i = 0; i < seedOrder.length; i += 2) {
    const a = labels[seedOrder[i] - 1] ?? "BYE";
    const b = labels[seedOrder[i + 1] - 1] ?? "BYE";
    r1MatchCount++;
    slots.push({
      roundNumber: 1,
      slotIndex: r1MatchCount,
      bracketSide: "WINNERS",
      labelA: a,
      labelB: b,
    });
  }

  // Gera rodadas subsequentes do funil até a Final
  let prevRoundCount = r1MatchCount;
  let roundNum = 2;
  while (prevRoundCount > 1) {
    const nextCount = Math.ceil(prevRoundCount / 2);
    for (let i = 0; i < nextCount; i++) {
      const m1 = i * 2 + 1;
      const m2 = i * 2 + 2;
      slots.push({
        roundNumber: roundNum,
        slotIndex: i + 1,
        bracketSide:
          nextCount === 1 && nextStage.format === "DOUBLE_ELIMINATION"
            ? "GRAND_FINAL"
            : "WINNERS",
        labelA: `Vencedor R${roundNum - 1}·J${m1}`,
        labelB: m2 <= prevRoundCount ? `Vencedor R${roundNum - 1}·J${m2}` : "BYE",
      });
    }
    prevRoundCount = nextCount;
    roundNum++;
  }

  return slots;
}

function buildSwissPairs(
  orderedIds: readonly string[],
  previousMatches: readonly MatchLike[]
): Array<[string, string | null]> {
  const playedAgainst = new Map<string, Set<string>>();
  const hadBye = new Set<string>();

  for (const id of orderedIds) playedAgainst.set(id, new Set());
  for (const m of previousMatches) {
    if ((m.status === "BYE" || m.resolution === "BYE") && m.participantAId) {
      hadBye.add(m.participantAId);
    } else if (m.participantAId && m.participantBId) {
      playedAgainst.get(m.participantAId)?.add(m.participantBId);
      playedAgainst.get(m.participantBId)?.add(m.participantAId);
    }
  }

  const pool = [...orderedIds];
  let byeId: string | null = null;

  if (pool.length % 2 === 1) {
    for (let i = pool.length - 1; i >= 0; i--) {
      if (!hadBye.has(pool[i])) {
        byeId = pool.splice(i, 1)[0];
        break;
      }
    }
    if (!byeId) {
      byeId = pool.pop()!;
    }
  }

  const pairs: Array<[string, string | null]> = [];
  const used = new Set<string>();

  for (let i = 0; i < pool.length; i++) {
    const a = pool[i];
    if (used.has(a)) continue;

    let partnerIdx = -1;
    for (let j = i + 1; j < pool.length; j++) {
      const b = pool[j];
      if (used.has(b)) continue;
      if (!playedAgainst.get(a)?.has(b)) {
        partnerIdx = j;
        break;
      }
    }

    if (partnerIdx === -1) {
      for (let j = i + 1; j < pool.length; j++) {
        if (!used.has(pool[j])) {
          partnerIdx = j;
          break;
        }
      }
    }

    if (partnerIdx !== -1) {
      const b = pool[partnerIdx];
      used.add(a);
      used.add(b);
      pairs.push([a, b]);
    }
  }

  if (byeId) {
    pairs.push([byeId, null]);
  }

  return pairs;
}

function buildCrossGroupSeededList(
  standings: readonly StandingRow[],
  groupCount: number,
  advancePerGroup: number
): string[] {
  const byGroup: StandingRow[][] = [];
  for (let g = 1; g <= groupCount; g++) {
    const groupRows = standings
      .filter((s) => s.groupNumber === g && !s.disqualified)
      .sort((a, b) => a.rank - b.rank);
    if (groupRows.length > 0) {
      const maxTake = Math.max(1, Math.min(advancePerGroup, groupRows.length));
      byGroup.push(groupRows.slice(0, maxTake));
    }
  }

  if (byGroup.length <= 1) {
    return (byGroup[0] ?? []).map((r) => r.participantId);
  }

  const result: string[] = [];
  const maxDepth = Math.max(...byGroup.map((g) => g.length));

  for (let pos = 0; pos < maxDepth; pos++) {
    const groupOrder =
      pos % 2 === 0
        ? byGroup.map((_, idx) => idx)
        : byGroup.map((_, idx) => byGroup.length - 1 - idx);

    for (const gIdx of groupOrder) {
      const row = byGroup[gIdx][pos];
      if (row) result.push(row.participantId);
    }
  }

  return result;
}

function buildNextDoubleElimMatches(params: {
  tournamentId: string;
  stageId: string;
  nextRound: number;
  groupNumber: number | null;
  groupMatches: readonly MatchLike[];
  disqualifiedIds: ReadonlySet<string>;
  stopAtSurvivors: number;
  now: Date;
  deadlineAt: Date;
}): { matches: NewMatchInput[]; finished: boolean } {
  const {
    tournamentId,
    stageId,
    nextRound,
    groupNumber,
    groupMatches,
    disqualifiedIds,
    stopAtSurvivors,
    now,
    deadlineAt,
  } = params;

  const participants = new Set<string>();
  const losses = new Map<string, number>();
  const playedAgainst = new Map<string, Set<string>>();

  for (const m of groupMatches) {
    if (m.participantAId) participants.add(m.participantAId);
    if (m.participantBId) participants.add(m.participantBId);
  }

  for (const pid of participants) {
    losses.set(pid, disqualifiedIds.has(pid) ? 99 : 0);
    playedAgainst.set(pid, new Set());
  }

  let grandFinalCount = 0;
  let lastGrandFinalWinner: string | null = null;

  for (const m of groupMatches) {
    if (m.status !== "COMPLETED") continue;
    if (m.participantAId && m.participantBId) {
      playedAgainst.get(m.participantAId)?.add(m.participantBId);
      playedAgainst.get(m.participantBId)?.add(m.participantAId);
      const loser =
        m.winnerId === m.participantAId ? m.participantBId : m.participantAId;
      losses.set(loser, (losses.get(loser) ?? 0) + 1);
    }
    if (m.bracketSide === "GRAND_FINAL") {
      grandFinalCount++;
      lastGrandFinalWinner = m.winnerId;
    }
  }

  const undefeated = [...participants].filter((p) => (losses.get(p) ?? 0) === 0);
  const oneLoss = [...participants].filter((p) => (losses.get(p) ?? 0) === 1);
  const alive = [...undefeated, ...oneLoss];

  if (alive.length <= stopAtSurvivors) {
    return { matches: [], finished: true };
  }

  if (grandFinalCount >= 2) {
    return { matches: [], finished: true };
  }

  if (
    grandFinalCount === 1 &&
    lastGrandFinalWinner &&
    (losses.get(lastGrandFinalWinner) ?? 0) === 0
  ) {
    return { matches: [], finished: true };
  }

  const out: NewMatchInput[] = [];

  const pushPair = (
    a: string,
    b: string | null,
    side: BracketSideValue
  ) => {
    out.push({
      tournamentId,
      stageId,
      roundNumber: nextRound,
      groupNumber,
      bracketSide: side,
      participantAId: a,
      participantBId: b,
      scoreA: 0,
      scoreB: 0,
      winnerId: b === null ? a : null,
      status: b === null ? "BYE" : "SCHEDULED",
      resolution: b === null ? "BYE" : "NORMAL",
      startsAt: now,
      deadlineAt,
    });
  };

  if (
    stopAtSurvivors === 1 &&
    ((undefeated.length === 1 && oneLoss.length === 1) ||
      (undefeated.length === 0 && oneLoss.length === 2))
  ) {
    const pA = undefeated[0] ?? oneLoss[0];
    const pB = undefeated.length === 1 ? oneLoss[0] : oneLoss[1];
    pushPair(pA, pB, "GRAND_FINAL");
    return { matches: out, finished: false };
  }

  if (undefeated.length >= 2) {
    for (let i = 0; i < undefeated.length; i += 2) {
      pushPair(undefeated[i], undefeated[i + 1] ?? null, "WINNERS");
    }
  }

  if (oneLoss.length >= 2) {
    const used = new Set<string>();
    for (let i = 0; i < oneLoss.length; i++) {
      const a = oneLoss[i];
      if (used.has(a)) continue;

      let partnerIdx = -1;
      for (let j = i + 1; j < oneLoss.length; j++) {
        const b = oneLoss[j];
        if (!used.has(b) && !playedAgainst.get(a)?.has(b)) {
          partnerIdx = j;
          break;
        }
      }
      if (partnerIdx === -1) {
        for (let j = i + 1; j < oneLoss.length; j++) {
          if (!used.has(oneLoss[j])) {
            partnerIdx = j;
            break;
          }
        }
      }

      if (partnerIdx !== -1) {
        const b = oneLoss[partnerIdx];
        used.add(a);
        used.add(b);
        pushPair(a, b, "LOSERS");
      } else {
        used.add(a);
        pushPair(a, null, "LOSERS");
      }
    }
  }

  return { matches: out, finished: out.length === 0 };
}

async function startStageFirstRound(params: {
  tournamentId: string;
  stage: {
    id: string;
    name: string;
    format: string;
    autoRounds: boolean;
    maxRounds: number | null;
    playersPerGroup: number | null;
    advanceCount: number | null;
    advanceScope: string;
    releaseAllRoundsAtOnce: boolean;
    durationMinutes: number;
  };
  orderedIds: string[];
}): Promise<StageEngineResult> {
  const { tournamentId, stage, orderedIds } = params;
  if (orderedIds.length < 2) {
    return {
      ok: false,
      error:
        "São necessários pelo menos 2 participantes ativos para iniciar a fase.",
    };
  }

  const now = new Date();
  const deadlineAt = new Date(now.getTime() + stage.durationMinutes * 60 * 1000);
  const toCreate: NewMatchInput[] = [];

  if (stage.format === "SWISS") {
    let effectiveRounds = stage.maxRounds;
    if (stage.autoRounds || !effectiveRounds) {
      effectiveRounds = computeRecommendedSwissRounds(orderedIds.length);
      await db.orm.public.TournamentStage
        .where({ id: stage.id })
        .updateFirst({ maxRounds: effectiveRounds });
    }

    const pairs = buildSwissPairs(orderedIds, []);
    for (const [a, b] of pairs) {
      toCreate.push({
        tournamentId,
        stageId: stage.id,
        roundNumber: 1,
        groupNumber: null,
        bracketSide: "SWISS",
        participantAId: a,
        participantBId: b,
        scoreA: 0,
        scoreB: 0,
        winnerId: b === null ? a : null,
        status: b === null ? "BYE" : "SCHEDULED",
        resolution: b === null ? "BYE" : "NORMAL",
        startsAt: now,
        deadlineAt,
      });
    }

    await db.orm.public.Match.createAll(toCreate);
    return {
      ok: true,
      generatedRound: 1,
      message: `Rodada 1 de ${effectiveRounds} da fase "${stage.name}" gerada!`,
    };
  }

  if (stage.format === "ROUND_ROBIN") {
    const groups = computeBalancedGroups(orderedIds, {
      playersPerGroup: stage.playersPerGroup,
      format: stage.format,
      advanceCount: stage.advanceCount,
      advanceScope: stage.advanceScope,
    });

    await db.orm.public.TournamentStage
      .where({ id: stage.id })
      .updateFirst({ groupCount: groups.length });

    const isMultiGroup = groups.length > 1;

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const schedule = buildRoundRobinSchedule(groups[gIdx]);
      const roundsToPersist = stage.releaseAllRoundsAtOnce
        ? schedule.length
        : Math.min(1, schedule.length);

      for (let r = 0; r < roundsToPersist; r++) {
        for (const [a, b] of schedule[r]) {
          if (!a) continue;
          toCreate.push({
            tournamentId,
            stageId: stage.id,
            roundNumber: r + 1,
            groupNumber: isMultiGroup ? gIdx + 1 : null,
            bracketSide: "GROUP",
            participantAId: a,
            participantBId: b,
            scoreA: 0,
            scoreB: 0,
            winnerId: b === null ? a : null,
            status: b === null ? "BYE" : "SCHEDULED",
            resolution: b === null ? "BYE" : "NORMAL",
            startsAt: now,
            deadlineAt,
          });
        }
      }
    }

    await db.orm.public.Match.createAll(toCreate);
    return {
      ok: true,
      generatedRound: 1,
      message: stage.releaseAllRoundsAtOnce
        ? `Todas as rodadas da fase "${stage.name}" (${groups.length} grupo(s)) foram liberadas!`
        : `Rodada 1 da fase "${stage.name}" (${groups.length} grupo(s)) gerada!`,
    };
  }

  if (stage.format === "DOUBLE_ELIM_GROUPS") {
    const groups = computeBalancedGroups(orderedIds, {
      playersPerGroup: stage.playersPerGroup,
      format: stage.format,
      advanceCount: stage.advanceCount,
      advanceScope: stage.advanceScope,
    });

    await db.orm.public.TournamentStage
      .where({ id: stage.id })
      .updateFirst({ groupCount: groups.length });

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const pairs = buildSeededEliminationPairs(groups[gIdx]);
      for (const [a, b] of pairs) {
        toCreate.push({
          tournamentId,
          stageId: stage.id,
          roundNumber: 1,
          groupNumber: gIdx + 1,
          bracketSide: "WINNERS",
          participantAId: a,
          participantBId: b,
          scoreA: 0,
          scoreB: 0,
          winnerId: b === null ? a : null,
          status: b === null ? "BYE" : "SCHEDULED",
          resolution: b === null ? "BYE" : "NORMAL",
          startsAt: now,
          deadlineAt,
        });
      }
    }

    await db.orm.public.Match.createAll(toCreate);
    return {
      ok: true,
      generatedRound: 1,
      message: `Rodada 1 da fase "${stage.name}" (${groups.length} grupo(s) em Dupla Eliminação) gerada!`,
    };
  }

  const pairs = buildSeededEliminationPairs(orderedIds);
  for (const [a, b] of pairs) {
    toCreate.push({
      tournamentId,
      stageId: stage.id,
      roundNumber: 1,
      groupNumber: null,
      bracketSide: "WINNERS",
      participantAId: a,
      participantBId: b,
      scoreA: 0,
      scoreB: 0,
      winnerId: b === null ? a : null,
      status: b === null ? "BYE" : "SCHEDULED",
      resolution: b === null ? "BYE" : "NORMAL",
      startsAt: now,
      deadlineAt,
    });
  }

  await db.orm.public.Match.createAll(toCreate);
  return {
    ok: true,
    generatedRound: 1,
    message: `Chave inicial da fase "${stage.name}" gerada!`,
  };
}

export async function generateNextRoundOrStage(
  tournamentId: string,
  options?: { actorUserId?: string | null }
): Promise<StageEngineResult> {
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

  const stages = stagesRaw.sort((a, b) => a.order - b.order);
  if (stages.length === 0) {
    return { ok: false, error: "Nenhuma fase configurada neste torneio." };
  }

  const activeParticipants = participantsRaw.filter(
    (p) => !p.dropped && !p.disqualified
  );
  const disqualifiedIds = new Set(
    participantsRaw.filter((p) => p.disqualified || p.dropped).map((p) => p.id)
  );

  if (activeParticipants.length < 2) {
    return {
      ok: false,
      error: "É necessário pelo menos 2 participantes ativos.",
    };
  }

  const nickByParticipantId: Record<string, string> = {};
  for (const p of participantsRaw) nickByParticipantId[p.id] = p.id;

  if (matchesRaw.length === 0) {
    let orderedParticipants: ParticipantLike[];

    if (tournament.seedingMode === "MANUAL") {
      orderedParticipants = [...activeParticipants].sort(
        (a, b) =>
          (a.seed ?? 999999) - (b.seed ?? 999999) ||
          a.createdAt.getTime() - b.createdAt.getTime()
      );
    } else if (tournament.seedingMode === "LEAGUE_RANK") {
      const ranked = activeParticipants
        .filter((p) => p.initialLeagueRank !== null)
        .sort(
          (a, b) =>
            (a.initialLeagueRank ?? 999999) - (b.initialLeagueRank ?? 999999)
        );
      const unranked = shuffleArray(
        activeParticipants.filter((p) => p.initialLeagueRank === null)
      );

      if (ranked.length === 0) {
        orderedParticipants = shuffleArray(activeParticipants);
        await db.orm.public.AuditLog.create({
          actorUserId: options?.actorUserId ?? null,
          entityType: "TOURNAMENT",
          entityId: tournament.id,
          action: "SEEDING_FALLBACK_RANDOM",
          payload: {
            requestedSeedingMode: "LEAGUE_RANK",
            reason:
              "Liga sem ranking consolidado para os participantes inscritos.",
          },
        });
      } else {
        orderedParticipants = [...ranked, ...unranked];
      }
    } else {
      orderedParticipants = shuffleArray(activeParticipants);
    }

    return await startStageFirstRound({
      tournamentId,
      stage: stages[0],
      orderedIds: orderedParticipants.map((p) => p.id),
    });
  }

  let currentStageIdx = 0;
  for (let i = stages.length - 1; i >= 0; i--) {
    if (matchesRaw.some((m) => m.stageId === stages[i].id)) {
      currentStageIdx = i;
      break;
    }
  }

  const currentStage = stages[currentStageIdx];
  const stageMatches = matchesRaw.filter((m) => m.stageId === currentStage.id);

  const maxRound = Math.max(...stageMatches.map((m) => m.roundNumber));
  const matchesToCheck = currentStage.releaseAllRoundsAtOnce
    ? stageMatches
    : stageMatches.filter((m) => m.roundNumber === maxRound);

  const openMatches = matchesToCheck.filter(
    (m) => m.status !== "COMPLETED" && m.status !== "BYE"
  );

  if (openMatches.length > 0) {
    return {
      ok: false,
      error: `Ainda há ${openMatches.length} partida(s) pendente(s) na fase "${currentStage.name}".`,
    };
  }

  const nextRound = maxRound + 1;
  const now = new Date();
  const deadlineAt = new Date(
    now.getTime() + currentStage.durationMinutes * 60 * 1000
  );

  const stageStandings = computeStageStandings({
    participants: participantsRaw,
    nickByParticipantId,
    stageMatches,
    tiebreakerRules: tournament.tiebreakerRules,
  });

  const activeStandings = stageStandings.filter(
    (s) => !disqualifiedIds.has(s.participantId)
  );

  const transitionToNextStage = async (): Promise<StageEngineResult> => {
    const nextStage = stages[currentStageIdx + 1];
    if (!nextStage) {
      return {
        ok: false,
        stageFinished: true,
        tournamentReadyToFinalize: true,
        error:
          "Todas as rodadas e fases foram concluídas! O torneio está pronto para encerrar e premiar.",
      };
    }

    const totalEligible = activeStandings.length;
    const rawAdvance = currentStage.advanceCount ?? Math.min(8, totalEligible);
    let qualifiedIds: string[];

    if (
      currentStage.advanceScope === "PER_GROUP" &&
      currentStage.groupCount &&
      currentStage.groupCount > 1
    ) {
      qualifiedIds = buildCrossGroupSeededList(
        activeStandings,
        currentStage.groupCount,
        rawAdvance
      );
    } else {
      const safeCount = Math.max(
        2,
        Math.min(rawAdvance, Math.max(2, totalEligible - 1))
      );
      qualifiedIds = activeStandings
        .slice(0, Math.min(safeCount, totalEligible))
        .map((r) => r.participantId);
    }

    const res = await startStageFirstRound({
      tournamentId,
      stage: nextStage,
      orderedIds: qualifiedIds,
    });

    if (res.ok) {
      return {
        ...res,
        advancedStage: true,
        message: `Fase "${currentStage.name}" encerrada! ${res.message}`,
      };
    }
    return res;
  };

  if (currentStage.format === "SWISS") {
    const effectiveMaxRounds =
      currentStage.maxRounds ??
      computeRecommendedSwissRounds(activeStandings.length);

    if (maxRound >= effectiveMaxRounds) {
      return await transitionToNextStage();
    }

    const orderedIds = activeStandings.map((r) => r.participantId);
    const pairs = buildSwissPairs(orderedIds, stageMatches);

    await db.orm.public.Match.createAll(
      pairs.map(([a, b]) => ({
        tournamentId,
        stageId: currentStage.id,
        roundNumber: nextRound,
        groupNumber: null,
        bracketSide: "SWISS" as const,
        participantAId: a,
        participantBId: b,
        scoreA: 0,
        scoreB: 0,
        winnerId: b === null ? a : null,
        status: b === null ? ("BYE" as const) : ("SCHEDULED" as const),
        resolution: b === null ? ("BYE" as const) : ("NORMAL" as const),
        startsAt: now,
        deadlineAt,
      }))
    );

    return {
      ok: true,
      generatedRound: nextRound,
      message: `Rodada ${nextRound} de ${effectiveMaxRounds} da fase "${currentStage.name}" gerada!`,
    };
  }

  if (currentStage.format === "ROUND_ROBIN") {
    if (currentStage.releaseAllRoundsAtOnce) {
      return await transitionToNextStage();
    }

    const groupNumbers = [
      ...new Set(stageMatches.map((m) => m.groupNumber)),
    ].sort((a, b) => (a ?? 0) - (b ?? 0));

    const toCreate: NewMatchInput[] = [];

    for (const gNum of groupNumbers) {
      const gMatches = stageMatches.filter((m) => m.groupNumber === gNum);
      const gIds: string[] = [];
      const seen = new Set<string>();
      for (const m of gMatches.filter((x) => x.roundNumber === 1)) {
        if (m.participantAId && !seen.has(m.participantAId)) {
          seen.add(m.participantAId);
          gIds.push(m.participantAId);
        }
        if (m.participantBId && !seen.has(m.participantBId)) {
          seen.add(m.participantBId);
          gIds.push(m.participantBId);
        }
      }

      const schedule = buildRoundRobinSchedule(gIds);
      const nextRoundPairs = schedule[nextRound - 1];
      if (!nextRoundPairs) continue;

      for (const [a, b] of nextRoundPairs) {
        if (!a) continue;
        const aDq = disqualifiedIds.has(a);
        const bDq = b ? disqualifiedIds.has(b) : false;

        if (b && (aDq || bDq)) {
          if (aDq && bDq) continue;
          const winnerId = aDq ? b : a;
          toCreate.push({
            tournamentId,
            stageId: currentStage.id,
            roundNumber: nextRound,
            groupNumber: gNum,
            bracketSide: "GROUP",
            participantAId: a,
            participantBId: b,
            scoreA: 0,
            scoreB: 0,
            winnerId,
            status: "BYE",
            resolution: "DISQUALIFICATION",
            startsAt: now,
            deadlineAt,
          });
          continue;
        }

        toCreate.push({
          tournamentId,
          stageId: currentStage.id,
          roundNumber: nextRound,
          groupNumber: gNum,
          bracketSide: "GROUP",
          participantAId: a,
          participantBId: b,
          scoreA: 0,
          scoreB: 0,
          winnerId: b === null ? a : null,
          status: b === null ? "BYE" : "SCHEDULED",
          resolution: b === null ? "BYE" : "NORMAL",
          startsAt: now,
          deadlineAt,
        });
      }
    }

    if (toCreate.length === 0) {
      return await transitionToNextStage();
    }

    await db.orm.public.Match.createAll(toCreate);
    return {
      ok: true,
      generatedRound: nextRound,
      message: `Rodada ${nextRound} da fase "${currentStage.name}" gerada!`,
    };
  }

  if (currentStage.format === "SINGLE_ELIMINATION") {
    const lastRoundMatches = stageMatches.filter(
      (m) => m.roundNumber === maxRound
    );
    const winners = lastRoundMatches
      .map((m) => m.winnerId)
      .filter((id): id is string => id !== null && !disqualifiedIds.has(id));

    if (winners.length <= 1) {
      return await transitionToNextStage();
    }

    const toCreate: NewMatchInput[] = [];
    for (let i = 0; i < winners.length; i += 2) {
      const a = winners[i];
      const b = winners[i + 1] ?? null;
      toCreate.push({
        tournamentId,
        stageId: currentStage.id,
        roundNumber: nextRound,
        groupNumber: null,
        bracketSide: "WINNERS",
        participantAId: a,
        participantBId: b,
        scoreA: 0,
        scoreB: 0,
        winnerId: b === null ? a : null,
        status: b === null ? "BYE" : "SCHEDULED",
        resolution: b === null ? "BYE" : "NORMAL",
        startsAt: now,
        deadlineAt,
      });
    }

    await db.orm.public.Match.createAll(toCreate);
    return {
      ok: true,
      generatedRound: nextRound,
      message: `Rodada ${nextRound} da fase "${currentStage.name}" gerada!`,
    };
  }

  const isGroupedDoubleElim = currentStage.format === "DOUBLE_ELIM_GROUPS";
  const groupKeys = isGroupedDoubleElim
    ? [...new Set(stageMatches.map((m) => m.groupNumber))].sort(
        (a, b) => (a ?? 0) - (b ?? 0)
      )
    : [null];

  const stopAtSurvivors =
    isGroupedDoubleElim &&
    currentStage.advanceScope === "PER_GROUP" &&
    currentStage.advanceCount
      ? Math.max(1, currentStage.advanceCount)
      : 1;

  const toCreate: NewMatchInput[] = [];
  for (const gKey of groupKeys) {
    const gMatches = isGroupedDoubleElim
      ? stageMatches.filter((m) => m.groupNumber === gKey)
      : stageMatches;

    const { matches } = buildNextDoubleElimMatches({
      tournamentId,
      stageId: currentStage.id,
      nextRound,
      groupNumber: gKey,
      groupMatches: gMatches,
      disqualifiedIds,
      stopAtSurvivors,
      now,
      deadlineAt,
    });

    toCreate.push(...matches);
  }

  if (toCreate.length === 0) {
    return await transitionToNextStage();
  }

  await db.orm.public.Match.createAll(toCreate);
  return {
    ok: true,
    generatedRound: nextRound,
    message: `Rodada ${nextRound} da fase "${currentStage.name}" gerada!`,
  };
}