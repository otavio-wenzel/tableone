export const BATTLE_FORMATS = [
  "GREAT",
  "MEGA_GREAT",
  "ULTRA",
  "MEGA_ULTRA",
  "MASTER",
  "MEGA_MASTER",
  "MASTER_PREMIER",
  "LIMITED_CUP",
] as const;

export type BattleFormatCode = (typeof BATTLE_FORMATS)[number];

export interface BattleFormatMeta {
  code: BattleFormatCode;
  label: string;
  allowMegas: boolean;
  maxMegasPerTeam: number;
  bannedTags: readonly string[];
  badgeClass: string;
}

export const BATTLE_FORMAT_META: Record<BattleFormatCode, BattleFormatMeta> = {
  GREAT: {
    code: "GREAT",
    label: "Great League",
    allowMegas: false,
    maxMegasPerTeam: 0,
    bannedTags: ["mega"],
    badgeClass: "border-blue-500/40 bg-blue-500/15 text-blue-300",
  },
  MEGA_GREAT: {
    code: "MEGA_GREAT",
    label: "Mega Great League",
    allowMegas: true,
    maxMegasPerTeam: 1,
    bannedTags: [],
    badgeClass: "border-blue-400/60 bg-blue-500/20 text-blue-200 ring-1 ring-pink-500/30",
  },
  ULTRA: {
    code: "ULTRA",
    label: "Ultra League",
    allowMegas: false,
    maxMegasPerTeam: 0,
    bannedTags: ["mega"],
    badgeClass: "border-amber-400/45 bg-amber-400/15 text-amber-200",
  },
  MEGA_ULTRA: {
    code: "MEGA_ULTRA",
    label: "Mega Ultra League",
    allowMegas: true,
    maxMegasPerTeam: 1,
    bannedTags: [],
    badgeClass: "border-amber-400/60 bg-amber-400/20 text-amber-100 ring-1 ring-pink-500/30",
  },
  MASTER: {
    code: "MASTER",
    label: "Master League",
    allowMegas: false,
    maxMegasPerTeam: 0,
    bannedTags: ["mega"],
    badgeClass: "border-purple-500/45 bg-purple-500/15 text-purple-200",
  },
  MEGA_MASTER: {
    code: "MEGA_MASTER",
    label: "Mega Master League",
    allowMegas: true,
    maxMegasPerTeam: 1,
    bannedTags: [],
    badgeClass: "border-purple-400/60 bg-purple-500/20 text-purple-100 ring-1 ring-pink-500/30",
  },
  MASTER_PREMIER: {
    code: "MASTER_PREMIER",
    label: "Master Premier",
    allowMegas: false,
    maxMegasPerTeam: 0,
    bannedTags: ["legendary", "mythical", "ultrabeast", "mega"],
    badgeClass: "border-zinc-300/50 bg-zinc-100/15 text-zinc-100",
  },
  LIMITED_CUP: {
    code: "LIMITED_CUP",
    label: "Copa Temática",
    allowMegas: true,
    maxMegasPerTeam: 1,
    bannedTags: [],
    badgeClass: "border-emerald-500/45 bg-emerald-500/15 text-emerald-300",
  },
};

export const BATTLE_FORMAT_LABELS: Record<string, string> = Object.fromEntries(
  BATTLE_FORMATS.map((code) => [code, BATTLE_FORMAT_META[code].label])
);

export function getBattleFormatBadgeClass(format: string): string {
  return (
    BATTLE_FORMAT_META[format as BattleFormatCode]?.badgeClass ??
    "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
  );
}

export interface PokemonTypeStyle {
  id: string;
  label: string;
  cardBorder: string;
  moveBorder: string;
  pillClass: string;
}

export const POKEMON_TYPE_STYLES: Record<string, PokemonTypeStyle> = {
  normal: {
    id: "normal",
    label: "Normal",
    cardBorder: "border-stone-400/35",
    moveBorder: "border-l-2 border-stone-400/70",
    pillClass: "border-stone-400/35 bg-stone-500/15 text-stone-200",
  },
  fire: {
    id: "fire",
    label: "Fogo",
    cardBorder: "border-orange-500/45",
    moveBorder: "border-l-2 border-orange-500/80",
    pillClass: "border-orange-500/40 bg-orange-500/15 text-orange-200",
  },
  water: {
    id: "water",
    label: "Água",
    cardBorder: "border-sky-500/45",
    moveBorder: "border-l-2 border-sky-500/80",
    pillClass: "border-sky-500/40 bg-sky-500/15 text-sky-200",
  },
  grass: {
    id: "grass",
    label: "Planta",
    cardBorder: "border-green-500/45",
    moveBorder: "border-l-2 border-green-500/80",
    pillClass: "border-green-500/40 bg-green-500/15 text-green-200",
  },
  electric: {
    id: "electric",
    label: "Elétrico",
    cardBorder: "border-yellow-400/45",
    moveBorder: "border-l-2 border-yellow-400/80",
    pillClass: "border-yellow-400/40 bg-yellow-400/15 text-yellow-200",
  },
  ice: {
    id: "ice",
    label: "Gelo",
    cardBorder: "border-cyan-300/45",
    moveBorder: "border-l-2 border-cyan-300/80",
    pillClass: "border-cyan-300/40 bg-cyan-300/15 text-cyan-100",
  },
  fighting: {
    id: "fighting",
    label: "Lutador",
    cardBorder: "border-red-600/45",
    moveBorder: "border-l-2 border-red-500/80",
    pillClass: "border-red-500/40 bg-red-600/15 text-red-200",
  },
  poison: {
    id: "poison",
    label: "Venenoso",
    cardBorder: "border-fuchsia-500/45",
    moveBorder: "border-l-2 border-fuchsia-500/80",
    pillClass: "border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-200",
  },
  ground: {
    id: "ground",
    label: "Terrestre",
    cardBorder: "border-amber-600/50",
    moveBorder: "border-l-2 border-amber-500/80",
    pillClass: "border-amber-600/45 bg-amber-600/15 text-amber-200",
  },
  flying: {
    id: "flying",
    label: "Voador",
    cardBorder: "border-indigo-400/45",
    moveBorder: "border-l-2 border-indigo-400/80",
    pillClass: "border-indigo-400/40 bg-indigo-400/15 text-indigo-200",
  },
  psychic: {
    id: "psychic",
    label: "Psíquico",
    cardBorder: "border-pink-500/45",
    moveBorder: "border-l-2 border-pink-500/80",
    pillClass: "border-pink-500/40 bg-pink-500/15 text-pink-200",
  },
  bug: {
    id: "bug",
    label: "Inseto",
    cardBorder: "border-lime-500/45",
    moveBorder: "border-l-2 border-lime-500/80",
    pillClass: "border-lime-500/40 bg-lime-500/15 text-lime-200",
  },
  rock: {
    id: "rock",
    label: "Pedra",
    cardBorder: "border-yellow-700/55",
    moveBorder: "border-l-2 border-yellow-600/80",
    pillClass: "border-yellow-700/50 bg-yellow-700/20 text-amber-200",
  },
  ghost: {
    id: "ghost",
    label: "Fantasma",
    cardBorder: "border-violet-500/50",
    moveBorder: "border-l-2 border-violet-500/85",
    pillClass: "border-violet-500/45 bg-violet-500/15 text-violet-200",
  },
  dragon: {
    id: "dragon",
    label: "Dragão",
    cardBorder: "border-indigo-500/55",
    moveBorder: "border-l-2 border-indigo-500/85",
    pillClass: "border-indigo-500/45 bg-indigo-500/20 text-indigo-200",
  },
  dark: {
    id: "dark",
    label: "Sombrio",
    cardBorder: "border-zinc-500/60",
    moveBorder: "border-l-2 border-zinc-400/80",
    pillClass: "border-zinc-500/50 bg-zinc-700/35 text-zinc-200",
  },
  steel: {
    id: "steel",
    label: "Aço",
    cardBorder: "border-slate-400/45",
    moveBorder: "border-l-2 border-slate-400/80",
    pillClass: "border-slate-400/40 bg-slate-400/15 text-slate-200",
  },
  fairy: {
    id: "fairy",
    label: "Fada",
    cardBorder: "border-rose-400/45",
    moveBorder: "border-l-2 border-rose-400/80",
    pillClass: "border-rose-400/40 bg-rose-400/15 text-rose-200",
  },
};

export interface CupTagOption {
  id: string;
  label: string;
  group: "type" | "category";
}

export const CUP_SPECIAL_TAGS: readonly CupTagOption[] = [
  { id: "mega", label: "Mega / Primal", group: "category" },
  { id: "legendary", label: "Lendário", group: "category" },
  { id: "mythical", label: "Mítico", group: "category" },
  { id: "ultrabeast", label: "Ultra Beast", group: "category" },
  { id: "regional", label: "Regional", group: "category" },
  { id: "alolan", label: "Alola", group: "category" },
  { id: "galarian", label: "Galar", group: "category" },
  { id: "hisuian", label: "Hisui", group: "category" },
  { id: "paldean", label: "Paldea", group: "category" },
  { id: "starter", label: "Inicial", group: "category" },
];

export const ALL_CUP_FILTER_TAGS: readonly CupTagOption[] = [
  ...Object.values(POKEMON_TYPE_STYLES).map((t) => ({
    id: t.id,
    label: t.label,
    group: "type" as const,
  })),
  ...CUP_SPECIAL_TAGS,
];

export const VALID_CUP_TAG_SET = new Set(ALL_CUP_FILTER_TAGS.map((t) => t.id));

export function getFormatMegaRules(
  format: BattleFormatCode,
  bannedTags: readonly string[] = []
): { allowMegas: boolean; maxMegasPerTeam: number } {
  if (format === "LIMITED_CUP") {
    const megaBanned = bannedTags.includes("mega");
    return {
      allowMegas: !megaBanned,
      maxMegasPerTeam: megaBanned ? 0 : 1,
    };
  }
  const meta = BATTLE_FORMAT_META[format] ?? BATTLE_FORMAT_META.GREAT;
  return {
    allowMegas: meta.allowMegas,
    maxMegasPerTeam: meta.maxMegasPerTeam,
  };
}

export function isSpeciesEligibleForFormat(
  species: {
    types: readonly string[];
    tags?: readonly string[];
    isMega: boolean;
  },
  format: BattleFormatCode,
  allowedTags: readonly string[] = [],
  bannedTags: readonly string[] = []
): boolean {
  const tokens = new Set<string>([
    ...species.types.map((t) => t.toLowerCase()),
    ...(species.tags ?? []).map((t) => t.toLowerCase()),
  ]);
  if (species.isMega) tokens.add("mega");

  const meta = BATTLE_FORMAT_META[format] ?? BATTLE_FORMAT_META.GREAT;

  // 1. Regras fixas do meta (ex.: ligas sem Mega, Master Premier sem lendários/míticos/UB/Megas)
  for (const banned of meta.bannedTags) {
    if (tokens.has(banned)) return false;
  }

  // 2. Regras personalizadas da Copa Temática (tags permitidas OU / tags proibidas excluem)
  if (format === "LIMITED_CUP") {
    if (bannedTags.length > 0) {
      for (const banned of bannedTags) {
        if (tokens.has(banned.toLowerCase())) return false;
      }
    }
    if (allowedTags.length > 0) {
      const matched = allowedTags.some((tag) => tokens.has(tag.toLowerCase()));
      if (!matched) return false;
    }
  }

  return true;
}

export const CUP_TAG_LABEL_MAP: Record<string, string> = Object.fromEntries(
  ALL_CUP_FILTER_TAGS.map((t) => [t.id, t.label])
);

export function sanitizeCupTags(tags: readonly string[] | undefined): string[] {
  if (!tags || tags.length === 0) return [];
  return [...new Set(tags.map((t) => t.toLowerCase()).filter((t) => VALID_CUP_TAG_SET.has(t)))];
}

export function formatCupRulesSummary(
  allowedTags: readonly string[] = [],
  bannedTags: readonly string[] = [],
  customName?: string | null
): string {
  const parts: string[] = [];
  if (customName && customName.trim()) {
    parts.push(customName.trim());
  }
  if (allowedTags.length > 0) {
    const labels = allowedTags.map((t) => CUP_TAG_LABEL_MAP[t] ?? t);
    parts.push(`Permitidos: ${labels.join(", ")}`);
  }
  if (bannedTags.length > 0) {
    const labels = bannedTags.map((t) => CUP_TAG_LABEL_MAP[t] ?? t);
    parts.push(`Proibidos: ${labels.join(", ")}`);
  }
  if (parts.length === 0) {
    return "Copa Temática (sem restrições de tag)";
  }
  return parts.join(" · ");
}

export function formatBoardFormatSummary(board: {
  battleFormat: string;
  allowedTags?: readonly string[];
  bannedTags?: readonly string[];
  customLabel?: string | null;
}): string {
  if (board.battleFormat === "LIMITED_CUP") {
    return formatCupRulesSummary(
      board.allowedTags ?? [],
      board.bannedTags ?? [],
      board.customLabel
    );
  }
  return BATTLE_FORMAT_LABELS[board.battleFormat] ?? board.battleFormat;
}