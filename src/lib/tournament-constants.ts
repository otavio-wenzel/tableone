export const BATTLE_FORMAT_LABELS: Record<string, string> = {
  GREAT: "Great League",
  ULTRA: "Ultra League",
  MASTER: "Master League",
  LIMITED_CUP: "Copa Temática",
};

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

export const DEFAULT_TIEBREAKERS = [
  "HEAD_TO_HEAD",
  "SONNEBORN_BERGER",
  "OWP",
  "LEAGUE_UPSET_SCORE",
  "GAME_DIFF",
];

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