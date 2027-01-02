"use client";

import Link from "next/link";

interface SquadTagBadgeProps {
  tag?: string | null;
  name?: string | null;
  asLink?: boolean;
}

export function SquadTagBadge({
  tag,
  name,
  asLink = true,
}: SquadTagBadgeProps) {
  if (!tag) return null;

  const cls =
    "inline-flex shrink-0 items-center rounded-md border border-sky-500/35 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-sky-200 transition hover:border-sky-400/70 hover:bg-sky-500/20";

  if (!asLink) {
    return (
      <span title={name ?? tag} className={cls}>
        {tag}
      </span>
    );
  }

  return (
    <Link
      href={`/squads/${encodeURIComponent(tag)}`}
      title={name ?? tag}
      onClick={(e) => e.stopPropagation()}
      className={cls}
    >
      {tag}
    </Link>
  );
}