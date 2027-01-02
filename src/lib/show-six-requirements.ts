import {
  formatBoardFormatSummary,
  type BattleFormatCode,
} from "@/lib/battle-formats";

export interface RequiredShowSixSlot {
  slotKey: string;
  boardNumber: number; // 0 = uniforme ou formato padrão em híbrido; > 0 = Copa Temática específica em híbrido
  coveredBoardNumbers: number[];
  battleFormat: BattleFormatCode;
  allowMegas: boolean;
  maxMegasPerTeam: number;
  allowedTags: string[];
  bannedTags: string[];
  label: string;
}

interface TournamentRuleInput {
  requireShowSix: boolean;
  isHybridFormat: boolean;
  battleFormat: BattleFormatCode;
  allowMegas: boolean;
  maxMegasPerTeam: number;
  allowedTags: readonly string[];
  bannedTags: readonly string[];
  customFormatName: string | null;
}

interface BoardConfigRuleInput {
  boardNumber: number;
  battleFormat: BattleFormatCode;
  allowMegas: boolean;
  maxMegasPerTeam: number;
  allowedTags: readonly string[];
  bannedTags: readonly string[];
  customLabel: string | null;
}

export interface ShowSixEntryMeta {
  id: string;
  playerId: string;
  boardNumber: number;
  battleFormat: string;
  stageOrder: number;
  roundNumber: number;
  lockedAt: Date | null;
  savedShowSixId: string | null;
}

function makeRuleSignature(
  battleFormat: string,
  allowedTags: readonly string[],
  bannedTags: readonly string[]
): string {
  if (battleFormat !== "LIMITED_CUP") return battleFormat;
  const a = [...allowedTags].sort().join(",");
  const b = [...bannedTags].sort().join(",");
  return `LIMITED_CUP|A:${a}|B:${b}`;
}

/**
 * Retorna a lista de metas/slots de Show 6 fixo disponíveis para cadastro antes do início:
 * - Uniforme (Solo ou Esquadrão): 1 slot (boardNumber = 0).
 * - Híbrido (Esquadrão): 1 slot por modalidade/regra distinta das mesas (ex.: 1 Mega Master, 1 Ultra, 1 Great).
 */
export function getRequiredShowSixSlots(
  tournament: TournamentRuleInput,
  boardConfigs: readonly BoardConfigRuleInput[]
): RequiredShowSixSlot[] {
  if (!tournament.requireShowSix) return [];

  if (!tournament.isHybridFormat || boardConfigs.length === 0) {
    const label = formatBoardFormatSummary({
      battleFormat: tournament.battleFormat,
      allowedTags: tournament.allowedTags,
      bannedTags: tournament.bannedTags,
      customLabel: tournament.customFormatName,
    });
    return [
      {
        slotKey: `0:${tournament.battleFormat}`,
        boardNumber: 0,
        coveredBoardNumbers: [],
        battleFormat: tournament.battleFormat,
        allowMegas: tournament.allowMegas,
        maxMegasPerTeam: tournament.maxMegasPerTeam,
        allowedTags: [...tournament.allowedTags],
        bannedTags: [...tournament.bannedTags],
        label,
      },
    ];
  }

  const sortedBoards = [...boardConfigs].sort(
    (a, b) => a.boardNumber - b.boardNumber
  );

  const groups = new Map<string, BoardConfigRuleInput[]>();
  for (const b of sortedBoards) {
    const sig = makeRuleSignature(b.battleFormat, b.allowedTags, b.bannedTags);
    const list = groups.get(sig) ?? [];
    list.push(b);
    groups.set(sig, list);
  }

  const slots: RequiredShowSixSlot[] = [];
  for (const boards of groups.values()) {
    const first = boards[0];
    const canonicalBoardNumber =
      first.battleFormat === "LIMITED_CUP" ? first.boardNumber : 0;
    const coveredBoardNumbers = boards.map((b) => b.boardNumber);
    const baseSummary = formatBoardFormatSummary({
      battleFormat: first.battleFormat,
      allowedTags: first.allowedTags,
      bannedTags: first.bannedTags,
      customLabel: first.customLabel,
    });
    const mesasSuffix =
      coveredBoardNumbers.length === 1
        ? `Mesa ${coveredBoardNumbers[0]}`
        : `Mesas ${coveredBoardNumbers.join(", ")}`;

    slots.push({
      slotKey: `${canonicalBoardNumber}:${first.battleFormat}`,
      boardNumber: canonicalBoardNumber,
      coveredBoardNumbers,
      battleFormat: first.battleFormat,
      allowMegas: first.allowMegas,
      maxMegasPerTeam: first.maxMegasPerTeam,
      allowedTags: [...first.allowedTags],
      bannedTags: [...first.bannedTags],
      label: `${baseSummary} (${mesasSuffix})`,
    });
  }

  return slots;
}

/**
 * Encontra a entrada ShowSixEntry fixa (stageOrder = 0, roundNumber = 0) de um jogador para um slot específico.
 */
export function findFixedEntryForSlot<T extends ShowSixEntryMeta>(
  entries: readonly T[],
  playerId: string,
  slot: RequiredShowSixSlot
): T | null {
  const candidates = entries.filter(
    (e) =>
      e.playerId === playerId &&
      e.stageOrder === 0 &&
      e.roundNumber === 0 &&
      e.battleFormat === slot.battleFormat
  );

  if (candidates.length === 0) return null;

  const exact = candidates.find((e) => e.boardNumber === slot.boardNumber);
  if (exact) return exact;

  if (slot.coveredBoardNumbers.length > 0) {
    const covered = candidates.find((e) =>
      slot.coveredBoardNumbers.includes(e.boardNumber)
    );
    if (covered) return covered;
  }

  if (slot.boardNumber === 0) {
    return candidates[0];
  }

  return null;
}

/**
 * Conta quantos slots fixos distintos o jogador já cadastrou.
 */
export function countPlayerFixedShowSix(
  entries: readonly ShowSixEntryMeta[],
  playerId: string,
  requiredSlots: readonly RequiredShowSixSlot[]
): number {
  let count = 0;
  for (const slot of requiredSlots) {
    if (findFixedEntryForSlot(entries, playerId, slot)) count++;
  }
  return count;
}

/**
 * Retorna true se o jogador cadastrou TODOS os slots fixos (usado no Solo, onde há 1 slot).
 */
export function playerHasAllFixedShowSix(
  entries: readonly ShowSixEntryMeta[],
  playerId: string,
  requiredSlots: readonly RequiredShowSixSlot[]
): boolean {
  if (requiredSlots.length === 0) return true;
  return requiredSlots.every((slot) =>
    Boolean(findFixedEntryForSlot(entries, playerId, slot))
  );
}

/**
 * Retorna true se o jogador cadastrou PELO MENOS 1 Show 6 fixo (regra de liberação em Esquadrões).
 */
export function playerHasAnyFixedShowSix(
  entries: readonly ShowSixEntryMeta[],
  playerId: string,
  requiredSlots: readonly RequiredShowSixSlot[]
): boolean {
  if (requiredSlots.length === 0) return true;
  return requiredSlots.some((slot) =>
    Boolean(findFixedEntryForSlot(entries, playerId, slot))
  );
}

/**
 * Verifica se o jogador possui um Show 6 fixo compatível com uma mesa específica (boardNumber).
 */
export function playerHasFixedShowSixForBoard(params: {
  entries: readonly ShowSixEntryMeta[];
  playerId: string;
  boardNumber: number;
  boardBattleFormat: string;
  requiredSlots: readonly RequiredShowSixSlot[];
  baseBoardCount: number;
}): boolean {
  const {
    entries,
    playerId,
    boardNumber,
    boardBattleFormat,
    requiredSlots,
    baseBoardCount,
  } = params;

  if (requiredSlots.length === 0) return true;

  // Mesa extra de desempate (> baseBoardCount): aceita qualquer jogador que tenha ao menos 1 Show 6 fixo compatível (ou qualquer fixo no modo híbrido)
  if (boardNumber > baseBoardCount) {
    const byFormat = requiredSlots.find(
      (s) => s.battleFormat === boardBattleFormat
    );
    if (byFormat) {
      return Boolean(findFixedEntryForSlot(entries, playerId, byFormat));
    }
    return playerHasAnyFixedShowSix(entries, playerId, requiredSlots);
  }

  const matchingSlot =
    requiredSlots.find((s) => s.coveredBoardNumbers.includes(boardNumber)) ??
    requiredSlots.find((s) => s.battleFormat === boardBattleFormat) ??
    requiredSlots[0] ??
    null;

  if (!matchingSlot) return false;
  return Boolean(findFixedEntryForSlot(entries, playerId, matchingSlot));
}

/**
 * Retorna todos os números de mesa (1..totalBoards) em que o jogador tem Show 6 fixo válido.
 */
export function getPlayerEligibleFixedBoardNumbers(params: {
  entries: readonly ShowSixEntryMeta[];
  playerId: string;
  boards: ReadonlyArray<{ boardNumber: number; battleFormat: string }>;
  requiredSlots: readonly RequiredShowSixSlot[];
  baseBoardCount: number;
}): number[] {
  const { entries, playerId, boards, requiredSlots, baseBoardCount } = params;
  return boards
    .filter((b) =>
      playerHasFixedShowSixForBoard({
        entries,
        playerId,
        boardNumber: b.boardNumber,
        boardBattleFormat: b.battleFormat,
        requiredSlots,
        baseBoardCount,
      })
    )
    .map((b) => b.boardNumber);
}