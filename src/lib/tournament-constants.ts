export {
  BATTLE_FORMATS,
  BATTLE_FORMAT_LABELS,
  BATTLE_FORMAT_META,
  getBattleFormatBadgeClass,
  type BattleFormatCode,
} from "./battle-formats";

export const STAGE_FORMAT_LABELS: Record<string, string> = {
  SWISS: "Sistema Suíço",
  SINGLE_ELIMINATION: "Eliminação Simples (Mata-Mata)",
  DOUBLE_ELIMINATION: "Dupla Eliminação (Mata-Mata)",
  ROUND_ROBIN: "Grupos / Todos contra Todos",
  DOUBLE_ELIM_GROUPS: "Grupos Dupla Eliminação (Play! Pokémon)",
};

export const TOURNAMENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  REGISTRATION_OPEN: "Inscrições Abertas",
  IN_PROGRESS: "Em Andamento",
  COMPLETED: "Encerrado",
  CANCELLED: "Cancelado",
};

export const START_MODE_LABELS: Record<string, string> = {
  MANUAL: "Início Manual (pelo Admin)",
  AUTOMATIC: "Início Automático (agendado)",
};

export const ADVANCE_SCOPE_LABELS: Record<string, string> = {
  OVERALL: "na classificação geral",
  PER_GROUP: "por grupo",
};

export const TIME_SCOPE_LABELS: Record<string, string> = {
  PER_ROUND: "por rodada",
  PER_STAGE: "para a fase inteira",
};

export const TIEBREAKER_LABELS: Record<string, { label: string; desc: string }> = {
  HEAD_TO_HEAD: {
    label: "Confronto Direto",
    desc: "Quem venceu o duelo direto entre os empatados.",
  },
  SONNEBORN_BERGER: {
    label: "Força de Vitórias (Sonneborn-Berger)",
    desc: "Premia quem venceu os jogadores mais bem colocados do torneio.",
  },
  OWP: {
    label: "OWP (Força dos Adversários)",
    desc: "Média de aproveitamento de todos os adversários enfrentados.",
  },
  LEAGUE_UPSET_SCORE: {
    label: "Vitória sobre Tops da Liga",
    desc: "Bônus de probabilidade por vencer jogadores do Top 10 da liga.",
  },
  GAME_DIFF: {
    label: "Saldo de Partidas",
    desc: "Diferença entre batalhas vencidas e perdidas na MD3/MD5.",
  },
  LEAGUE_RANK: {
    label: "Ranking Atual da Liga",
    desc: "Melhor posição prévia na tabela da liga.",
  },
};

export function formatDurationMinutes(minutes: number): string {
  if (minutes >= 1440 && minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? "1 dia" : `${days} dias`;
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hora" : `${hours} horas`;
  }
  return `${minutes} min`;
}

export function slugifyName(raw: string): string {
  const base = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || "torneio"}-${suffix}`;
}

export const BEST_OF_OPTIONS = [
  { value: 1, label: "1 batalha (Jogo único)", shortLabel: "Bo1" },
  { value: 3, label: "Melhor de 3 (Bo3)", shortLabel: "Bo3" },
  { value: 5, label: "Melhor de 5 (Bo5)", shortLabel: "Bo5" },
] as const;

export function formatBestOfLabel(bestOf: number): string {
  const found = BEST_OF_OPTIONS.find((o) => o.value === bestOf);
  if (found) return found.label;
  return bestOf <= 1 ? "1 batalha (Jogo único)" : `Melhor de ${bestOf} (Bo${bestOf})`;
}

export function formatBestOfShort(bestOf: number): string {
  return bestOf <= 1 ? "Bo1" : `Bo${bestOf}`;
}

export interface TiebreakerMeta {
  code: string;
  label: string;
  description: string;
  requiresLeague?: boolean;
}

export const TIEBREAKER_CATALOG: readonly TiebreakerMeta[] = [
  {
    code: "HEAD_TO_HEAD",
    label: "Confronto Direto",
    description: "Quem venceu o duelo direto entre os empatados.",
  },
  {
    code: "SONNEBORN_BERGER",
    label: "Força de Vitórias (Sonneborn-Berger)",
    description: "Premia quem venceu os participantes mais bem colocados no torneio.",
  },
  {
    code: "OWP",
    label: "Força dos Adversários (OWP)",
    description: "Média de aproveitamento de todos os adversários enfrentados.",
  },
  {
    code: "GAME_DIFF",
    label: "Saldo de Batalhas",
    description: "Diferença entre batalhas vencidas e perdidas na série (Bo3/Bo5).",
  },
  {
    code: "LEAGUE_RANK",
    label: "Ranking da Liga",
    description: "Melhor posição prévia na tabela geral da liga vinculada.",
    requiresLeague: true,
  },
];

export const DEFAULT_TIEBREAKERS: string[] = [
  "HEAD_TO_HEAD",
  "SONNEBORN_BERGER",
  "OWP",
  "GAME_DIFF",
];

export function getDefaultTiebreakers(hasLeague: boolean): string[] {
  return hasLeague
    ? [...DEFAULT_TIEBREAKERS, "LEAGUE_RANK"]
    : [...DEFAULT_TIEBREAKERS];
}

export function getAvailableTiebreakers(hasLeague: boolean): TiebreakerMeta[] {
  return TIEBREAKER_CATALOG.filter((tb) => !tb.requiresLeague || hasLeague);
}

export type StageFormatCode =
  | "SWISS"
  | "ROUND_ROBIN"
  | "DOUBLE_ELIM_GROUPS"
  | "SINGLE_ELIMINATION"
  | "DOUBLE_ELIMINATION";

export interface StageFormatOption {
  value: StageFormatCode;
  label: string;
  isGroupFormat: boolean;
}

export function getAllowedStageFormats(
  totalStages: number,
  stageIndex: number
): StageFormatOption[] {
  if (totalStages <= 1) {
    return [
      { value: "SWISS", label: "Sistema Suíço", isGroupFormat: false },
      {
        value: "ROUND_ROBIN",
        label: "Liga / Pontos Corridos (Todos contra Todos)",
        isGroupFormat: false,
      },
      {
        value: "SINGLE_ELIMINATION",
        label: "Mata-Mata — Eliminação Simples",
        isGroupFormat: false,
      },
      {
        value: "DOUBLE_ELIMINATION",
        label: "Mata-Mata — Dupla Eliminação",
        isGroupFormat: false,
      },
    ];
  }

  const isFinalStage = stageIndex === totalStages - 1;
  if (!isFinalStage) {
    return [
      { value: "SWISS", label: "Sistema Suíço", isGroupFormat: false },
      {
        value: "ROUND_ROBIN",
        label: "Fase de Grupos (Pontos Corridos)",
        isGroupFormat: true,
      },
      {
        value: "DOUBLE_ELIM_GROUPS",
        label: "Fase de Grupos — Dupla Eliminação (Play! Pokémon)",
        isGroupFormat: true,
      },
    ];
  }

  return [
    {
      value: "SINGLE_ELIMINATION",
      label: "Mata-Mata — Eliminação Simples",
      isGroupFormat: false,
    },
    {
      value: "DOUBLE_ELIMINATION",
      label: "Mata-Mata — Dupla Eliminação",
      isGroupFormat: false,
    },
    {
      value: "ROUND_ROBIN",
      label: "Liga Final / Pontos Corridos",
      isGroupFormat: false,
    },
    { value: "SWISS", label: "Sistema Suíço", isGroupFormat: false },
  ];
}

export function getStageFormatLabel(
  format: string,
  totalStages = 1,
  stageIndex = 0
): string {
  const options = getAllowedStageFormats(totalStages, stageIndex);
  const found = options.find((o) => o.value === format);
  if (found) return found.label;

  const fallback: Record<string, string> = {
    SWISS: "Sistema Suíço",
    ROUND_ROBIN: "Liga / Pontos Corridos",
    DOUBLE_ELIM_GROUPS: "Grupos em Dupla Eliminação (Play! Pokémon)",
    SINGLE_ELIMINATION: "Mata-Mata — Eliminação Simples",
    DOUBLE_ELIMINATION: "Mata-Mata — Dupla Eliminação",
  };
  return fallback[format] ?? format;
}

/**
 * Calcula automaticamente o número recomendado de rodadas no Sistema Suíço
 * a partir da quantidade real de participantes (N): min(N-1, ceil(log2(N))).
 */
export function computeRecommendedSwissRounds(participantCount: number): number {
  const n = Math.max(2, Math.floor(participantCount));
  return Math.min(n - 1, Math.max(1, Math.ceil(Math.log2(n))));
}