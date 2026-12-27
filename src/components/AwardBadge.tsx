"use client";

import type { BestAwardBadge } from "@/lib/awards-constants";

interface AwardBadgeProps {
  award?: BestAwardBadge | null;
  showLabel?: boolean;
}

export function AwardBadge({ award, showLabel = false }: AwardBadgeProps) {
  if (!award) return null;

  return (
    <span
      title={award.label}
      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${award.badgeClass}`}
    >
      <span>{award.icon}</span>
      {showLabel && <span>{award.label}</span>}
    </span>
  );
}