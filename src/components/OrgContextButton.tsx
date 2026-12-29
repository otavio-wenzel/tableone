"use client";

import { useAccountMode } from "./AccountModeContext";

interface OrgContextButtonProps {
  targetHref: string;
  direction?: "to-org" | "to-user";
  label?: string;
}

export function OrgContextButton({
  targetHref,
  direction = "to-org",
  label,
}: OrgContextButtonProps) {
  const { requestModeSwitch } = useAccountMode();

  if (direction === "to-user") {
    return (
      <button
        type="button"
        onClick={() => requestModeSwitch("USER", targetHref)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
      >
        <span>🎮</span>
        <span>{label ?? "Ver como Usuário"}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => requestModeSwitch("ORG", targetHref)}
      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/55 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25"
    >
      <span>⚙</span>
      <span>{label ?? "Organização"}</span>
    </button>
  );
}