"use client";

import { useState } from "react";
import {
  ALL_CUP_FILTER_TAGS,
  formatCupRulesSummary,
  POKEMON_TYPE_STYLES,
} from "@/lib/battle-formats";

interface CupRulesEditorProps {
  allowedTags: string[];
  bannedTags: string[];
  onChange: (next: { allowedTags: string[]; bannedTags: string[] }) => void;
  customName?: string;
  onCustomNameChange?: (name: string) => void;
  customNameLabel?: string;
  customNamePlaceholder?: string;
  compact?: boolean;
  defaultExpanded?: boolean;
  accent?: "emerald" | "amber";
}

const TYPE_TAGS = ALL_CUP_FILTER_TAGS.filter((t) => t.group === "type");
const CATEGORY_TAGS = ALL_CUP_FILTER_TAGS.filter((t) => t.group === "category");

export function CupRulesEditor({
  allowedTags,
  bannedTags,
  onChange,
  customName,
  onCustomNameChange,
  customNameLabel = "Nome / legenda da Copa (opcional)",
  customNamePlaceholder = "Ex: Copa Fantasia, Copa Kanto...",
  compact = false,
  defaultExpanded = true,
  accent = "amber",
}: CupRulesEditorProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const megaBanned = bannedTags.includes("mega");
  const summary = formatCupRulesSummary(allowedTags, bannedTags, customName);

  function toggleAllowed(tagId: string) {
    const exists = allowedTags.includes(tagId);
    const nextAllowed = exists
      ? allowedTags.filter((t) => t !== tagId)
      : [...allowedTags, tagId];
    const nextBanned = exists
      ? bannedTags
      : bannedTags.filter((t) => t !== tagId);
    onChange({ allowedTags: nextAllowed, bannedTags: nextBanned });
  }

  function toggleBanned(tagId: string) {
    const exists = bannedTags.includes(tagId);
    const nextBanned = exists
      ? bannedTags.filter((t) => t !== tagId)
      : [...bannedTags, tagId];
    const nextAllowed = exists
      ? allowedTags
      : allowedTags.filter((t) => t !== tagId);
    onChange({ allowedTags: nextAllowed, bannedTags: nextBanned });
  }

  const borderAccent =
    accent === "amber" ? "border-amber-500/30" : "border-emerald-500/30";
  const focusAccent =
    accent === "amber" ? "focus:border-amber-400" : "focus:border-emerald-500";

  return (
    <div
      className={`rounded-xl border ${borderAccent} bg-zinc-950/70 ${
        compact ? "p-3 space-y-3" : "p-4 space-y-3.5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-emerald-300">
              Regras da Copa Temática
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                megaBanned
                  ? "border-red-500/35 bg-red-500/10 text-red-300"
                  : "border-pink-500/35 bg-pink-500/10 text-pink-200"
              }`}
            >
              {megaBanned ? "Megas proibidas" : "Até 1 Mega permitida"}
            </span>
          </div>
          {!expanded && (
            <p className="text-[11px] text-zinc-400 truncate">{summary}</p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-600"
        >
          {expanded ? "Recolher regras ▲" : "Editar regras ▼"}
        </button>
      </div>

      {expanded && (
        <div className="space-y-3.5">
          {onCustomNameChange && (
            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                {customNameLabel}
              </label>
              <input
                type="text"
                maxLength={60}
                value={customName ?? ""}
                onChange={(e) => onCustomNameChange(e.target.value)}
                placeholder={customNamePlaceholder}
                className={`mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:outline-none ${focusAccent}`}
              />
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* PERMITIDOS */}
            <div className="rounded-lg border border-emerald-500/25 bg-zinc-900/50 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-emerald-300">
                  Tags Permitidas{" "}
                  <span className="font-normal text-zinc-500">(opcional · OU)</span>
                </span>
                {allowedTags.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({ allowedTags: [], bannedTags })
                    }
                    className="text-[10px] text-zinc-400 hover:text-zinc-200 underline"
                  >
                    Limpar ({allowedTags.length})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {TYPE_TAGS.map((tag) => {
                  const active = allowedTags.includes(tag.id);
                  const style = POKEMON_TYPE_STYLES[tag.id];
                  return (
                    <button
                      key={`allow-${tag.id}`}
                      type="button"
                      onClick={() => toggleAllowed(tag.id)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? style?.pillClass ??
                            "border-emerald-400 bg-emerald-500/20 text-emerald-100"
                          : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-800/70">
                {CATEGORY_TAGS.map((tag) => {
                  const active = allowedTags.includes(tag.id);
                  return (
                    <button
                      key={`allow-${tag.id}`}
                      type="button"
                      onClick={() => toggleAllowed(tag.id)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? "border-emerald-400/70 bg-emerald-500/20 text-emerald-200"
                          : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* PROIBIDOS */}
            <div className="rounded-lg border border-red-500/25 bg-zinc-900/50 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-red-300">
                  Tags Proibidas{" "}
                  <span className="font-normal text-zinc-500">(opcional)</span>
                </span>
                {bannedTags.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({ allowedTags, bannedTags: [] })
                    }
                    className="text-[10px] text-zinc-400 hover:text-zinc-200 underline"
                  >
                    Limpar ({bannedTags.length})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {TYPE_TAGS.map((tag) => {
                  const active = bannedTags.includes(tag.id);
                  return (
                    <button
                      key={`ban-${tag.id}`}
                      type="button"
                      onClick={() => toggleBanned(tag.id)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? "border-red-400/70 bg-red-500/20 text-red-200 line-through"
                          : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-800/70">
                {CATEGORY_TAGS.map((tag) => {
                  const active = bannedTags.includes(tag.id);
                  return (
                    <button
                      key={`ban-${tag.id}`}
                      type="button"
                      onClick={() => toggleBanned(tag.id)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? "border-red-400/70 bg-red-500/20 text-red-200 line-through"
                          : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-zinc-500">
            Resumo exibido na inscrição e escalação:{" "}
            <span className="text-zinc-300">{summary}</span>
          </p>
        </div>
      )}
    </div>
  );
}