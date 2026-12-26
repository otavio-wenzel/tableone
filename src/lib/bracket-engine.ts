import { db } from "@/prisma/db";

export interface StandingRow {
  participantId: string;
  playerId: string | null;
  displayNick: string;
  groupNumber: number | null;
  seed: number;
  initialLeagueRank: number | null;
  played: number;
  wins: number;
  losses: number;
  draws: number;
  byes: number;
  matchPoints: number;
  gamesWon: number;
  gamesLost: number;
  gameDiff: number;
  sonnebornBerger: number;
  owp: number;
  leagueUpsetScore: number;
}

type MatchRecord = {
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
};

type ParticipantRecord = {
  id: string;
  playerId: string | null;
  teamId: string | null;
  seed: number | null;
  initialLeagueRank: number | null;
  dropped: boolean;
  createdAt: Date;
};

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function requiredWinsForBestOf(bestOf: number): number {
  return Math.floor(bestOf / 2) + 1;
}

export function validateBestOfScore(
  scoreA: number,
  scoreB: number,
  bestOf: number
): string | null {
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB)) {
    return "Os placares devem ser números inteiros.";
  }
  if (scoreA < 0 || scoreB < 0) {
    return "Os placares não podem ser negativos.";
  }
  if (scoreA === scoreB) {
    return "A partida precisa ter um vencedor (sem empate).";
  }

  const target = requiredWinsForBestOf(bestOf);
  const maxScore = Math.max(scoreA, scoreB);
  const minScore = Math.min(scoreA, scoreB);

  if (maxScore !== target || minScore >= target) {
    return `Placar inválido para MD${bestOf}: o vencedor deve ter exatamente ${target} vitória(s) e o adversário menos de ${target}.`;
  }

  return null;
}

/**
 * Ordena os participantes conforme a política de seeding e persiste os seeds se ainda não definidos.
 */
export async function assignInitialSeeds(
  tournamentId: string,
  seedingMode: string,
  participants: ParticipantRecord[]
): Promise<ParticipantRecord[]> {
  const alreadySeeded = participants.every((p) => p.seed !== null);
  if (alreadySeeded) {
    return [...participants].sort((a, b) => (a.seed ?? 9999) - (b.seed ?? 9999));
  }

  let ordered: ParticipantRecord[];
  if (seedingMode === "LEAGUE_RANK") {
    ordered = [...participants].sort(
      (a, b) =>
        (a.initialLeagueRank ?? 999999) - (b.initialLeagueRank ?? 999999) ||
        a.createdAt.getTime() - b.createdAt.getTime()
    );
  } else if (seedingMode === "MANUAL") {
    ordered = [...participants].sort(
      (a, b) =>
        (a.seed ?? 9999) - (b.seed ?? 9999) ||
        a.createdAt.getTime() - b.createdAt.getTime()
    );
  } else {
    ordered = shuffleArray(participants);
  }

  for (let i = 0; i < ordered.length; i++) {
    const seed = i + 1;
    ordered[i] = { ...ordered[i], seed };
    await db.orm.public.Participant
      .where({ id: ordered[i].id, tournamentId })
      .updateFirst({ seed });
  }

  return ordered;
}

/**
 * Distribuição Snake Draft equilibrada: Grupo 1..G, depois G..1, etc.
 */
export function distributeIntoGroups(
  orderedIds: string[],
  playersPerGroup: number
): string[][] {
  const safePerGroup = Math.max(2, playersPerGroup);
  const groupCount = Math.max(1, Math.ceil(orderedIds.length / safePerGroup));
  const groups: string[][] = Array.from({ length: groupCount }, () => []);

  for (let i = 0; i < orderedIds.length; i++) {
    const row = Math.floor(i / groupCount);
    const col = i % groupCount;
    const targetGroup = row % 2 === 0 ? col : groupCount - 1 - col;
    groups[targetGroup].push(orderedIds[i]);
  }

  return groups;
}

/**
 * Calcula classificação completa da fase (ou por grupo) aplicando tiebreakerRules em ordem.
 */
export function computeStageStandings(params: {
  participants: ParticipantRecord[];
  nickByParticipantId: Record<string, string>;
  stageMatches: MatchRecord[];
  tiebreakerRules: readonly string[];
  filterGroupNumber?: number | null;
}): StandingRow[] {
  const {
    participants,
    nickByParticipantId,
    stageMatches,
    tiebreakerRules,
    filterGroupNumber,
  } = params;

  const groupByParticipant: Record<string, number | null> = {};
  for (const m of stageMatches) {
    if (m.groupNumber !== null) {
      if (m.participantAId) groupByParticipant[m.participantAId] = m.groupNumber;
      if (m.participantBId) groupByParticipant[m.participantBId] = m.groupNumber;
    }
  }

  const relevantParticipants =
    filterGroupNumber !== undefined && filterGroupNumber !== null
      ? participants.filter(
          (p) => groupByParticipant[p.id] === filterGroupNumber
        )
      : participants;

  const rowMap: Record<string, StandingRow> = {};
  const opponentsById: Record<string, string[]> = {};
  const beatenOpponentsById: Record<string, string[]> = {};
  const h2hWins: Record<string, number> = {};

  for (let i = 0; i < relevantParticipants.length; i++) {
    const p = relevantParticipants[i];
    rowMap[p.id] = {
      participantId: p.id,
      playerId: p.playerId,
      displayNick: nickByParticipantId[p.id] ?? "Desconhecido",
      groupNumber: groupByParticipant[p.id] ?? null,
      seed: p.seed ?? i + 1,
      initialLeagueRank: p.initialLeagueRank,
      played: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      byes: 0,
      matchPoints: 0,
      gamesWon: 0,
      gamesLost: 0,
      gameDiff: 0,
      sonnebornBerger: 0,
      owp: 0,
      leagueUpsetScore: 0,
    };
    opponentsById[p.id] = [];
    beatenOpponentsById[p.id] = [];
  }

  for (const m of stageMatches) {
    if (
      filterGroupNumber !== undefined &&
      filterGroupNumber !== null &&
      m.groupNumber !== filterGroupNumber
    ) {
      continue;
    }

    if (m.status === "BYE" && m.participantAId && rowMap[m.participantAId]) {
      const r = rowMap[m.participantAId];
      r.wins += 1;
      r.byes += 1;
      r.matchPoints += 1;
      continue;
    }

    if (m.status !== "COMPLETED" || !m.participantAId || !m.participantBId) {
      continue;
    }

    const a = rowMap[m.participantAId];
    const b = rowMap[m.participantBId];
    if (!a || !b) continue;

    a.played += 1;
    b.played += 1;
    a.gamesWon += m.scoreA;
    a.gamesLost += m.scoreB;
    b.gamesWon += m.scoreB;
    b.gamesLost += m.scoreA;

    opponentsById[a.participantId].push(b.participantId);
    opponentsById[b.participantId].push(a.participantId);

    if (m.winnerId === a.participantId) {
      a.wins += 1;
      a.matchPoints += 1;
      b.losses += 1;
      beatenOpponentsById[a.participantId].push(b.participantId);
      const key = `${a.participantId}:${b.participantId}`;
      h2hWins[key] = (h2hWins[key] ?? 0) + 1;
    } else if (m.winnerId === b.participantId) {
      b.wins += 1;
      b.matchPoints += 1;
      a.losses += 1;
      beatenOpponentsById[b.participantId].push(a.participantId);
      const key = `${b.participantId}:${a.participantId}`;
      h2hWins[key] = (h2hWins[key] ?? 0) + 1;
    }
  }

  // Calcula Win%, OWP, Sonneborn-Berger e League Upset Score
  const winRateById: Record<string, number> = {};
  for (const row of Object.values(rowMap)) {
    row.gameDiff = row.gamesWon - row.gamesLost;
    const rawRate = row.played > 0 ? row.wins / row.played : 0;
    // Piso de 25% padrão Play! Pokémon para OWP
    winRateById[row.participantId] = Math.max(0.25, rawRate);
  }

  for (const row of Object.values(rowMap)) {
    const opps = opponentsById[row.participantId] ?? [];
    if (opps.length > 0) {
      const totalRate = opps.reduce(
        (acc, oppId) => acc + (winRateById[oppId] ?? 0.25),
        0
      );
      row.owp = Number(((totalRate / opps.length) * 100).toFixed(2));
    }

    const beaten = beatenOpponentsById[row.participantId] ?? [];
    let sb = 0;
    let upset = 0;

    for (const oppId of beaten) {
      const opp = rowMap[oppId];
      if (!opp) continue;
      sb += opp.matchPoints;

      // Pontuação de qualidade/probabilidade contra ranking da liga (premia vitórias sobre Top 10)
      if (opp.initialLeagueRank !== null) {
        const rankWeight =
          opp.initialLeagueRank <= 10
            ? 2.0 + (11 - opp.initialLeagueRank) * 0.15
            : 1 / Math.log2(opp.initialLeagueRank + 2);
        upset += rankWeight;
      }
    }

    row.sonnebornBerger = Number(sb.toFixed(2));
    row.leagueUpsetScore = Number(upset.toFixed(3));
  }

  const rules =
    tiebreakerRules.length > 0
      ? tiebreakerRules
      : ["HEAD_TO_HEAD", "SONNEBORN_BERGER", "OWP", "GAME_DIFF"];

  return Object.values(rowMap).sort((a, b) => {
    if (b.matchPoints !== a.matchPoints) return b.matchPoints - a.matchPoints;

    for (const rule of rules) {
      if (rule === "HEAD_TO_HEAD") {
        const ab = h2hWins[`${a.participantId}:${b.participantId}`] ?? 0;
        const ba = h2hWins[`${b.participantId}:${a.participantId}`] ?? 0;
        if (ab !== ba) return ba - ab;
      } else if (rule === "SONNEBORN_BERGER") {
        if (b.sonnebornBerger !== a.sonnebornBerger) {
          return b.sonnebornBerger - a.sonnebornBerger;
        }
      } else if (rule === "OWP") {
        if (b.owp !== a.owp) return b.owp - a.owp;
      } else if (rule === "LEAGUE_UPSET_SCORE") {
        if (b.leagueUpsetScore !== a.leagueUpsetScore) {
          return b.leagueUpsetScore - a.leagueUpsetScore;
        }
      } else if (rule === "GAME_DIFF") {
        if (b.gameDiff !== a.gameDiff) return b.gameDiff - a.gameDiff;
      } else if (rule === "LEAGUE_RANK") {
        const rankA = a.initialLeagueRank ?? 999999;
        const rankB = b.initialLeagueRank ?? 999999;
        if (rankA !== rankB) return rankA - rankB;
      }
    }

    return a.seed - b.seed;
  });
}

/**
 * Gera todas as rodadas de Round Robin pelo algoritmo de Berger (círculo).
 */
function buildRoundRobinSchedule(groupIds: string[]): Array<Array<[string, string | null]>> {
  const list: Array<string | null> = [...groupIds];
  if (list.length % 2 !== 0) list.push(null);

  const n = list.length;
  const totalRounds = n - 1;
  const rounds: Array<Array<[string, string | null]>> = [];

  for (let r = 0; r < totalRounds; r++) {
    const pairs: Array<[string, string | null]> = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a === null && b === null) continue;
      if (a === null && b !== null) {
        pairs.push([b, null]);
      } else if (a !== null) {
        pairs.push([a, b]);
      }
    }
    rounds.push(pairs);

    // Rotaciona todos exceto o índice 0
    const last = list.pop()!;
    list.splice(1, 0, last);
  }

  return rounds;
}

/**
 * Pareamento padrão de 1ª rodada de chave eliminatória em potência de 2 (1 vs N, 2 vs N-1...).
 */
function buildEliminationFirstRound(orderedIds: string[]): Array<[string, string | null]> {
  let bracketSize = 2;
  while (bracketSize < orderedIds.length) {
    bracketSize *= 2;
  }

  // Ordem clássica de chaves para manter #1 e #2 em lados opostos até a final
  let seedOrder = [1, 2];
  while (seedOrder.length < bracketSize) {
    const nextSize = seedOrder.length * 2;
    const nextOrder: number[] = [];
    for (const s of seedOrder) {
      nextOrder.push(s);
      nextOrder.push(nextSize + 1 - s);
    }
    seedOrder = nextOrder;
  }

  const pairs: Array<[string, string | null]> = [];
  for (let i = 0; i < seedOrder.length; i += 2) {
    const pA = orderedIds[seedOrder[i] - 1] ?? null;
    const pB = orderedIds[seedOrder[i + 1] - 1] ?? null;
    if (!pA && !pB) continue;
    if (pA && !pB) pairs.push([pA, null]);
    else if (!pA && pB) pairs.push([pB, null]);
    else if (pA && pB) pairs.push([pA, pB]);
  }

  return pairs;
}

/**
 * Cruzamento olímpico entre grupos para o mata-mata (ex: 1ºA vs 4ºB, 2ºA vs 3ºB).
 */
export function buildCrossGroupSeeding(
  qualifiedByGroup: string[][]
): string[] {
  if (qualifiedByGroup.length <= 1) {
    return qualifiedByGroup[0] ?? [];
  }

  const maxSlots = Math.max(...qualifiedByGroup.map((g) => g.length));
  const result: string[] = [];

  // Intercala por colocação alternando direção de grupo para evitar confrontos do mesmo grupo na R1
  for (let place = 0; place < maxSlots; place++) {
    const forward = place % 2 === 0;
    const indices = qualifiedByGroup.map((_, idx) => idx);
    if (!forward) indices.reverse();

    for (const gIdx of indices) {
      const id = qualifiedByGroup[gIdx][place];
      if (id) result.push(id);
    }
  }

  return result;
}

/**
 * Pareamento Suíço da próxima rodada evitando rematches e Byes repetidos.
 */
function buildSwissNextRound(
  standings: StandingRow[],
  previousMatches: MatchRecord[]
): Array<[string, string | null]> {
  const playedPairs = new Set<string>();
  const hadBye = new Set<string>();

  for (const m of previousMatches) {
    if (m.status === "BYE" && m.participantAId) {
      hadBye.add(m.participantAId);
    } else if (m.participantAId && m.participantBId) {
      playedPairs.add(`${m.participantAId}:${m.participantBId}`);
      playedPairs.add(`${m.participantBId}:${m.participantAId}`);
    }
  }

  const pool = standings.map((s) => s.participantId);
  const pairs: Array<[string, string | null]> = [];

  // Se ímpar, dá BYE ao participante mais abaixo na tabela que ainda não teve BYE
  if (pool.length % 2 !== 0) {
    let byeIndex = pool.length - 1;
    for (let i = pool.length - 1; i >= 0; i--) {
      if (!hadBye.has(pool[i])) {
        byeIndex = i;
        break;
      }
    }
    const [byeId] = pool.splice(byeIndex, 1);
    pairs.push([byeId, null]);
  }

  const remaining = [...pool];
  while (remaining.length >= 2) {
    const pA = remaining.shift()!;
    let oppIdx = remaining.findIndex(
      (candidate) => !playedPairs.has(`${pA}:${candidate}`)
    );
    if (oppIdx === -1) oppIdx = 0; // Fallback caso já tenha enfrentado todos
    const [pB] = remaining.splice(oppIdx, 1);
    pairs.push([pA, pB]);
  }

  return pairs;
}

/**
 * Gera a próxima rodada de uma fase ou avança para a próxima fase quando a atual encerrar.
 */
export async function generateNextRoundOrStage(tournamentId: string) {
  const tournament = await db.orm.public.Tournament
    .where({ id: tournamentId })
    .first();

  if (!tournament) {
    return { ok: false as const, error: "Torneio não encontrado." };
  }

  const [stagesRaw, participantsRaw, allMatchesRaw] = await Promise.all([
    db.orm.public.TournamentStage.where({ tournamentId }).all(),
    db.orm.public.Participant.where({ tournamentId }).all(),
    db.orm.public.Match.where({ tournamentId }).all(),
  ]);

  const stages = stagesRaw.sort((a, b) => a.order - b.order);
  const activeParticipants = participantsRaw.filter((p) => !p.dropped);

  if (stages.length === 0) {
    return { ok: false as const, error: "Nenhuma fase configurada no torneio." };
  }
  if (activeParticipants.length < 2) {
    return {
      ok: false as const,
      error: "É necessário pelo menos 2 participantes ativos.",
    };
  }

  const playerIds = activeParticipants
    .map((p) => p.playerId)
    .filter((id): id is string => Boolean(id));
  const players =
    playerIds.length > 0
      ? await db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
      : [];
  const playerNickMap: Record<string, string> = {};
  for (const pl of players) playerNickMap[pl.id] = pl.displayNick;

  const nickByParticipantId: Record<string, string> = {};
  for (const p of activeParticipants) {
    nickByParticipantId[p.id] = p.playerId
      ? (playerNickMap[p.playerId] ?? "Desconhecido")
      : "Equipe";
  }

  // Descobre qual fase está ativa (última fase que já possui partidas, ou Fase 1)
  let currentStageIndex = 0;
  for (let i = stages.length - 1; i >= 0; i--) {
    const hasMatches = allMatchesRaw.some((m) => m.stageId === stages[i].id);
    if (hasMatches) {
      currentStageIndex = i;
      break;
    }
  }

  const currentStage = stages[currentStageIndex];
  const stageMatches = allMatchesRaw.filter((m) => m.stageId === currentStage.id);

  // Bloqueia geração se ainda há partidas abertas na rodada atual
  const openMatches = stageMatches.filter(
    (m) => m.status !== "COMPLETED" && m.status !== "BYE"
  );
  if (openMatches.length > 0) {
    return {
      ok: false as const,
      error: `Ainda existem ${openMatches.length} partida(s) pendente(s) na fase "${currentStage.name}".`,
    };
  }

  const now = new Date();

  // Helper para gravar partidas no banco
  async function persistMatches(
    stage: { id: string; durationMinutes: number },
    roundNumber: number,
    bracketSide: "WINNERS" | "LOSERS" | "GRAND_FINAL" | "GROUP" | "SWISS",
    pairs: Array<[string, string | null]>,
    groupNumber: number | null
  ) {
    const deadlineAt = new Date(
      now.getTime() + stage.durationMinutes * 60 * 1000
    );

    const rows = pairs.map(([pA, pB]) => {
      const isBye = pB === null;
      return {
        tournamentId: tournament!.id,
        stageId: stage.id,
        roundNumber,
        groupNumber,
        bracketSide,
        participantAId: pA,
        participantBId: pB,
        scoreA: isBye ? requiredWinsForBestOf(tournament!.bestOf) : 0,
        scoreB: 0,
        winnerId: isBye ? pA : null,
        status: isBye ? ("BYE" as const) : ("SCHEDULED" as const),
        startsAt: now,
        deadlineAt,
      };
    });

    if (rows.length > 0) {
      await db.orm.public.Match.createAll(rows);
    }
    return rows.length;
  }

  // ========================================================
  // CASO 1: FASE ATUAL AINDA NÃO TEM NENHUMA PARTIDA (RODADA 1)
  // ========================================================
  if (stageMatches.length === 0) {
    const seeded = await assignInitialSeeds(
      tournamentId,
      tournament.seedingMode,
      activeParticipants
    );
    const orderedIds = seeded.map((p) => p.id);

    return await startStageFirstRound(currentStage, orderedIds, persistMatches);
  }

  // ========================================================
  // CASO 2: GERAR PRÓXIMA RODADA DENTRO DA FASE ATUAL
  // ========================================================
  const lastRound = Math.max(...stageMatches.map((m) => m.roundNumber));

  if (currentStage.format === "SWISS") {
    const maxRounds =
      currentStage.maxRounds ??
      Math.max(1, Math.ceil(Math.log2(activeParticipants.length)));

    if (lastRound < maxRounds) {
      const standings = computeStageStandings({
        participants: activeParticipants,
        nickByParticipantId,
        stageMatches,
        tiebreakerRules: tournament.tiebreakerRules,
      });
      const pairs = buildSwissNextRound(standings, stageMatches);
      const created = await persistMatches(
        currentStage,
        lastRound + 1,
        "SWISS",
        pairs,
        null
      );
      return {
        ok: true as const,
        message: `Rodada ${lastRound + 1} do Suíço gerada (${created} confronto(s)).`,
      };
    }
  } else if (currentStage.format === "ROUND_ROBIN") {
    // Descobre os grupos existentes a partir da R1
    const groupNumbers = [
      ...new Set(
        stageMatches
          .map((m) => m.groupNumber)
          .filter((g): g is number => g !== null)
      ),
    ].sort((a, b) => a - b);

    let createdTotal = 0;
    for (const gNum of groupNumbers) {
      const gMatches = stageMatches.filter((m) => m.groupNumber === gNum);
      const memberSet = new Set<string>();
      for (const m of gMatches) {
        if (m.participantAId) memberSet.add(m.participantAId);
        if (m.participantBId) memberSet.add(m.participantBId);
      }
      const schedule = buildRoundRobinSchedule(Array.from(memberSet));
      const nextRoundIdx = lastRound; // 0-based index para rodada (lastRound + 1)
      if (nextRoundIdx < schedule.length) {
        createdTotal += await persistMatches(
          currentStage,
          lastRound + 1,
          "GROUP",
          schedule[nextRoundIdx],
          gNum
        );
      }
    }

    if (createdTotal > 0) {
      return {
        ok: true as const,
        message: `Rodada ${lastRound + 1} dos grupos gerada (${createdTotal} confronto(s)).`,
      };
    }
  } else if (currentStage.format === "SINGLE_ELIMINATION") {
    const lastRoundMatches = stageMatches.filter(
      (m) => m.roundNumber === lastRound
    );
    const winners = lastRoundMatches
      .map((m) => m.winnerId)
      .filter((id): id is string => Boolean(id));

    if (winners.length >= 2) {
      const pairs: Array<[string, string | null]> = [];
      for (let i = 0; i < winners.length; i += 2) {
        pairs.push([winners[i], winners[i + 1] ?? null]);
      }
      const created = await persistMatches(
        currentStage,
        lastRound + 1,
        "WINNERS",
        pairs,
        null
      );
      return {
        ok: true as const,
        message: `Rodada ${lastRound + 1} do Mata-Mata gerada (${created} confronto(s)).`,
      };
    }
  } else if (
    currentStage.format === "DOUBLE_ELIMINATION" ||
    currentStage.format === "DOUBLE_ELIM_GROUPS"
  ) {
    const groupNumbers: Array<number | null> =
      currentStage.format === "DOUBLE_ELIM_GROUPS"
        ? [
            ...new Set(
              stageMatches
                .map((m) => m.groupNumber)
                .filter((g): g is number => g !== null)
            ),
          ].sort((a, b) => a - b)
        : [null];

    let createdTotal = 0;

    for (const gNum of groupNumbers) {
      const gMatches = stageMatches.filter((m) => m.groupNumber === gNum);
      const lossesById: Record<string, number> = {};
      const memberSet = new Set<string>();

      for (const m of gMatches) {
        if (m.participantAId) memberSet.add(m.participantAId);
        if (m.participantBId) memberSet.add(m.participantBId);
        if (m.status === "COMPLETED" && m.participantAId && m.participantBId && m.winnerId) {
          const loserId =
            m.winnerId === m.participantAId ? m.participantBId : m.participantAId;
          lossesById[loserId] = (lossesById[loserId] ?? 0) + 1;
        }
      }

      const alive = Array.from(memberSet).filter((id) => (lossesById[id] ?? 0) < 2);
      const zeroLoss = alive.filter((id) => (lossesById[id] ?? 0) === 0);
      const oneLoss = alive.filter((id) => (lossesById[id] ?? 0) === 1);

      // Em Grupos Play! Pokémon, o grupo encerra quando sobram apenas os classificados
      const targetSurvivors =
        currentStage.format === "DOUBLE_ELIM_GROUPS" && currentStage.advanceCount
          ? currentStage.advanceCount
          : 1;

      if (alive.length <= targetSurvivors) continue;

      if (zeroLoss.length === 1 && oneLoss.length === 1 && targetSurvivors === 1) {
        // Grand Final (ou Reset caso o da Losers tenha vencido a 1ª Grand Final)
        createdTotal += await persistMatches(
          currentStage,
          lastRound + 1,
          "GRAND_FINAL",
          [[zeroLoss[0], oneLoss[0]]],
          gNum
        );
      } else {
        if (zeroLoss.length >= 2) {
          const wPairs: Array<[string, string | null]> = [];
          for (let i = 0; i < zeroLoss.length; i += 2) {
            wPairs.push([zeroLoss[i], zeroLoss[i + 1] ?? null]);
          }
          createdTotal += await persistMatches(
            currentStage,
            lastRound + 1,
            "WINNERS",
            wPairs,
            gNum
          );
        }
        if (oneLoss.length >= 2) {
          const lPairs: Array<[string, string | null]> = [];
          for (let i = 0; i < oneLoss.length; i += 2) {
            lPairs.push([oneLoss[i], oneLoss[i + 1] ?? null]);
          }
          createdTotal += await persistMatches(
            currentStage,
            lastRound + 1,
            "LOSERS",
            lPairs,
            gNum
          );
        }
      }
    }

    if (createdTotal > 0) {
      return {
        ok: true as const,
        message: `Rodada ${lastRound + 1} da Dupla Eliminação gerada (${createdTotal} confronto(s)).`,
      };
    }
  }

  // ========================================================
  // CASO 3: FASE ATUAL ENCERRADA → AVANÇAR PARA A PRÓXIMA FASE
  // ========================================================
  const nextStage = stages[currentStageIndex + 1];
  if (!nextStage) {
    return {
      ok: false as const,
      stageFinished: true,
      error:
        "Todas as rodadas da fase final foram concluídas! Você já pode clicar em 'Finalizar e Premiar'.",
    };
  }

  const advCount = currentStage.advanceCount ?? 4;
  let qualifiedIds: string[] = [];

  if (
    currentStage.advanceScope === "PER_GROUP" &&
    (currentStage.format === "ROUND_ROBIN" ||
      currentStage.format === "DOUBLE_ELIM_GROUPS")
  ) {
    const groupNumbers = [
      ...new Set(
        stageMatches
          .map((m) => m.groupNumber)
          .filter((g): g is number => g !== null)
      ),
    ].sort((a, b) => a - b);

    const qualifiedByGroup: string[][] = [];
    for (const gNum of groupNumbers) {
      const gStandings = computeStageStandings({
        participants: activeParticipants,
        nickByParticipantId,
        stageMatches,
        tiebreakerRules: tournament.tiebreakerRules,
        filterGroupNumber: gNum,
      });
      qualifiedByGroup.push(
        gStandings.slice(0, advCount).map((s) => s.participantId)
      );
    }

    qualifiedIds = buildCrossGroupSeeding(qualifiedByGroup);
  } else {
    const overallStandings = computeStageStandings({
      participants: activeParticipants,
      nickByParticipantId,
      stageMatches,
      tiebreakerRules: tournament.tiebreakerRules,
    });
    qualifiedIds = overallStandings
      .slice(0, advCount)
      .map((s) => s.participantId);
  }

  if (qualifiedIds.length < 2) {
    return {
      ok: false as const,
      error: "Participantes classificados insuficientes para iniciar a próxima fase.",
    };
  }

  return await startStageFirstRound(nextStage, qualifiedIds, persistMatches);
}

async function startStageFirstRound(
  stage: {
    id: string;
    name: string;
    format: string;
    playersPerGroup: number | null;
    releaseAllRoundsAtOnce: boolean;
    durationMinutes: number;
  },
  orderedIds: string[],
  persistMatches: (
    stage: { id: string; durationMinutes: number },
    roundNumber: number,
    bracketSide: "WINNERS" | "LOSERS" | "GRAND_FINAL" | "GROUP" | "SWISS",
    pairs: Array<[string, string | null]>,
    groupNumber: number | null
  ) => Promise<number>
) {
  if (stage.format === "ROUND_ROBIN") {
    const groups = distributeIntoGroups(orderedIds, stage.playersPerGroup ?? 4);
    await db.orm.public.TournamentStage
      .where({ id: stage.id })
      .updateFirst({ groupCount: groups.length });

    let totalMatches = 0;
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const schedule = buildRoundRobinSchedule(groups[gIdx]);
      const roundsToCreate = stage.releaseAllRoundsAtOnce
        ? schedule.length
        : 1;

      for (let r = 0; r < roundsToCreate; r++) {
        totalMatches += await persistMatches(
          stage,
          r + 1,
          "GROUP",
          schedule[r],
          gIdx + 1
        );
      }
    }

    return {
      ok: true as const,
      message: `${stage.name} iniciada: ${groups.length} grupo(s) e ${totalMatches} confronto(s) gerados.`,
    };
  }

  if (stage.format === "DOUBLE_ELIM_GROUPS") {
    const groups = distributeIntoGroups(orderedIds, stage.playersPerGroup ?? 8);
    await db.orm.public.TournamentStage
      .where({ id: stage.id })
      .updateFirst({ groupCount: groups.length });

    let totalMatches = 0;
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const r1Pairs = buildEliminationFirstRound(groups[gIdx]);
      totalMatches += await persistMatches(
        stage,
        1,
        "WINNERS",
        r1Pairs,
        gIdx + 1
      );
    }

    return {
      ok: true as const,
      message: `${stage.name} iniciada: ${groups.length} grupo(s) Play! Pokémon e ${totalMatches} confronto(s).`,
    };
  }

  if (
    stage.format === "SINGLE_ELIMINATION" ||
    stage.format === "DOUBLE_ELIMINATION"
  ) {
    const pairs = buildEliminationFirstRound(orderedIds);
    const created = await persistMatches(stage, 1, "WINNERS", pairs, null);
    return {
      ok: true as const,
      message: `${stage.name} iniciada (${created} confronto(s) na Rodada 1).`,
    };
  }

  // SWISS (Rodada 1: 1ª metade vs 2ª metade ou adjacentes por seed)
  const pairs: Array<[string, string | null]> = [];
  const list = [...orderedIds];
  if (list.length % 2 !== 0) {
    const byeId = list.pop()!;
    pairs.push([byeId, null]);
  }
  const half = list.length / 2;
  for (let i = 0; i < half; i++) {
    pairs.push([list[i], list[i + half]]);
  }

  const created = await persistMatches(stage, 1, "SWISS", pairs, null);
  return {
    ok: true as const,
    message: `${stage.name} iniciada: Rodada 1 do Suíço (${created} confronto(s)).`,
  };
}