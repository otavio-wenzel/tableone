export const BATTLE_FORMAT_LABELS: Record<string, string> = {
  GREAT: "Great League",
  ULTRA: "Ultra League",
  MASTER: "Master League",
  LIMITED_CUP: "Copa Temática",
};

export const STAGE_FORMAT_LABELS: Record<string, string> = {
  SWISS: "Sistema Suíço",
  SINGLE_ELIMINATION: "Eliminação Simples",
  DOUBLE_ELIMINATION: "Dupla Eliminação",
  ROUND_ROBIN: "Todos contra Todos (Round Robin)",
  DOUBLE_ELIM_GROUPS: "Grupos em Dupla Eliminação",
};

export const TOURNAMENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  REGISTRATION_OPEN: "Inscrições Abertas",
  IN_PROGRESS: "Em Andamento",
  COMPLETED: "Encerrado",
  CANCELLED: "Cancelado",
};

export const DEFAULT_TIEBREAKERS = [
  "HEAD_TO_HEAD",
  "SONNEBORN_BERGER",
  "OWP",
  "GAME_DIFF",
];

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