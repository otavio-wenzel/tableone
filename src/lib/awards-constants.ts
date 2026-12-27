export interface BestAwardBadge {
  placement: number;
  priority: number;
  isLeague: boolean;
  icon: string;
  label: string;
  badgeClass: string;
}

export function buildAwardBadge(
  placement: number,
  priority: number,
  isLeague: boolean
): BestAwardBadge {
  if (placement === 1) {
    return {
      placement,
      priority,
      isLeague,
      icon: isLeague ? "👑" : "🏆",
      label: isLeague ? "Campeão de Liga" : "Campeão de Torneio",
      badgeClass:
        "border-amber-400/50 bg-amber-500/15 text-amber-200",
    };
  }
  if (placement === 2) {
    return {
      placement,
      priority,
      isLeague,
      icon: "🥈",
      label: isLeague ? "Vice-Campeão de Liga" : "Vice-Campeão de Torneio",
      badgeClass:
        "border-zinc-400/50 bg-zinc-400/15 text-zinc-200",
    };
  }
  if (placement === 3) {
    return {
      placement,
      priority,
      isLeague,
      icon: "🥉",
      label: isLeague ? "3º Lugar em Liga" : "3º Lugar em Torneio",
      badgeClass:
        "border-orange-500/50 bg-orange-500/15 text-orange-200",
    };
  }

  return {
    placement,
    priority,
    isLeague,
    icon: "🎖️",
    label: isLeague ? "4º Lugar em Liga" : "4º Lugar em Torneio",
    badgeClass:
      "border-sky-500/40 bg-sky-500/15 text-sky-200",
  };
}