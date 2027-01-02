"use client";

import { POKEMON_TYPE_STYLES } from "@/lib/battle-formats";
import type { CatalogMove, CatalogSpecies } from "./ShowSixBuilder";

export interface TeamCardSlot {
  slot: number;
  speciesId: string | null;
  isShadow: boolean;
  fastMoveId: string;
  chargedMove1Id: string;
  chargedMove2Id?: string | null;
  chargedMove3Id?: string | null;
}

interface ShowSixTeamCardProps {
  slots: TeamCardSlot[];
  speciesMap: Map<string, CatalogSpecies>;
  movesMap: Record<string, CatalogMove>;
  activeSlot?: number;
  onSelectSlot?: (slot: number) => void;
  ineligibleSlots?: Set<number>;
  compact?: boolean;
  layout?: "default" | "match" | "match_mini";
}

function getMoveChipClass(move: CatalogMove | null): string {
  if (!move) return "border-zinc-800 bg-zinc-950/85 text-zinc-400";
  return (
    POKEMON_TYPE_STYLES[move.type.toLowerCase()]?.pillClass ??
    "border-zinc-700 bg-zinc-900 text-zinc-200"
  );
}

export function ShowSixTeamCard({
  slots,
  speciesMap,
  movesMap,
  activeSlot,
  onSelectSlot,
  ineligibleSlots,
  compact = false,
  layout = "default",
}: ShowSixTeamCardProps) {
  // =========================================================
  // LAYOUT ULTRA-COMPACTO MINIMIZADO (FAIXA 6x1 NA JANELA DE MATCH)
  // =========================================================
  if (layout === "match_mini") {
    return (
      <div className="grid grid-cols-6 gap-1">
        {slots.map((slot) => {
          const sp = slot.speciesId ? speciesMap.get(slot.speciesId) : null;
          const primaryTypeStyle = sp?.types[0]
            ? POKEMON_TYPE_STYLES[sp.types[0].toLowerCase()]
            : null;
          const cardBorderClass = sp
            ? `${primaryTypeStyle?.cardBorder ?? "border-zinc-800"} bg-zinc-950/85`
            : "border-zinc-800 bg-zinc-950/40";

          return (
            <div
              key={slot.slot}
              title={sp?.name ?? `Slot #${slot.slot}`}
              className={`relative flex flex-col items-center justify-center rounded-lg border px-0.5 py-1 min-w-0 ${cardBorderClass}`}
            >
              {slot.isShadow && (
                <span
                  title="Shadow"
                  className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-purple-400"
                />
              )}
              {sp?.isMega && (
                <span
                  title="Mega"
                  className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-pink-400"
                />
              )}

              {sp ? (
                <>
                  <div className="relative h-8 w-8 flex items-center justify-center">
                    {slot.isShadow && (
                      <div className="absolute inset-0.5 rounded-full bg-purple-600/35 blur-xs" />
                    )}
                    {sp.spriteUrl && (
                      <img
                        src={sp.spriteUrl}
                        alt={sp.name}
                        loading="lazy"
                        className="relative h-8 w-8 object-contain drop-shadow"
                      />
                    )}
                  </div>
                  <p className="w-full truncate text-center text-[9px] font-semibold text-zinc-200 leading-tight">
                    {sp.name}
                  </p>
                </>
              ) : (
                <span className="py-2 text-[9px] text-zinc-600">—</span>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  // =========================================================
  // LAYOUT ESTENDIDO PARA JANELA DE MATCH (DESKTOP 3x2 / MOBILE 2x3)
  // =========================================================
  if (layout === "match") {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {slots.map((slot) => {
          const sp = slot.speciesId ? speciesMap.get(slot.speciesId) : null;
          const fast = slot.fastMoveId ? movesMap[slot.fastMoveId] : null;
          const ch1 = slot.chargedMove1Id ? movesMap[slot.chargedMove1Id] : null;
          const ch2 = slot.chargedMove2Id ? movesMap[slot.chargedMove2Id] : null;

          const megaMoveId = sp?.isMega
            ? slot.chargedMove3Id ?? sp.megaChargedMoveId ?? null
            : null;
          const megaMove = megaMoveId ? movesMap[megaMoveId] : null;

          const primaryTypeStyle = sp?.types[0]
            ? POKEMON_TYPE_STYLES[sp.types[0].toLowerCase()]
            : null;

          const cardBorderClass = sp
            ? `${primaryTypeStyle?.cardBorder ?? "border-zinc-800"} bg-zinc-900/75`
            : "border-zinc-800 bg-zinc-900/40";

          return (
            <div
              key={slot.slot}
              className={`relative rounded-xl border p-2 min-w-0 flex flex-col gap-1.5 ${cardBorderClass}`}
            >
              {sp ? (
                <>
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="relative h-10 w-10 shrink-0 flex items-center justify-center">
                      {slot.isShadow && (
                        <div className="absolute inset-0.5 rounded-full bg-purple-600/35 blur-sm" />
                      )}
                      {sp.spriteUrl && (
                        <img
                          src={sp.spriteUrl}
                          alt={sp.name}
                          loading="lazy"
                          className="relative h-10 w-10 object-contain drop-shadow"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p
                        title={sp.name}
                        className="truncate text-[11px] font-bold text-zinc-100 leading-tight"
                      >
                        {sp.name}
                      </p>

                      <div className="flex flex-wrap items-center gap-0.5">
                        {slot.isShadow && (
                          <span className="rounded bg-purple-600/30 border border-purple-400/50 px-1 py-0 text-[8px] font-bold text-purple-200 leading-tight">
                            Shadow
                          </span>
                        )}
                        {sp.isMega && (
                          <span className="rounded bg-pink-600/30 border border-pink-400/50 px-1 py-0 text-[8px] font-bold text-pink-200 leading-tight">
                            Mega
                          </span>
                        )}
                        {sp.types.map((t) => {
                          const style = POKEMON_TYPE_STYLES[t.toLowerCase()];
                          return (
                            <span
                              key={t}
                              className={`rounded-full border px-1.5 py-0 text-[8px] font-semibold leading-tight ${
                                style?.pillClass ??
                                "border-zinc-700 bg-zinc-800 text-zinc-300"
                              }`}
                            >
                              {style?.label ?? t}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 text-[10px] leading-tight">
                    <div
                      title={fast?.name}
                      className={`truncate rounded border px-1.5 py-0.5 font-medium ${getMoveChipClass(
                        fast
                      )}`}
                    >
                      ⚡ {fast?.name ?? "—"}
                    </div>
                    <div
                      title={ch1?.name}
                      className={`truncate rounded border px-1.5 py-0.5 font-medium ${getMoveChipClass(
                        ch1
                      )}`}
                    >
                      • {ch1?.name ?? "—"}
                    </div>
                    {ch2 && (
                      <div
                        title={ch2.name}
                        className={`truncate rounded border px-1.5 py-0.5 font-medium ${getMoveChipClass(
                          ch2
                        )}`}
                      >
                        • {ch2.name}
                      </div>
                    )}
                    {sp.isMega && megaMove && (
                      <div
                        title={`3º golpe fixo da Mega: ${megaMove.name}`}
                        className={`truncate rounded border px-1.5 py-0.5 font-semibold ${getMoveChipClass(
                          megaMove
                        )}`}
                      >
                        🔒 {megaMove.name}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex h-20 items-center justify-center text-[11px] text-zinc-500">
                  Vazio
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  // =========================================================
  // LAYOUT PADRÃO (CONSTRUTOR E BIBLIOTECA DE TIMES)
  // =========================================================
  return (
    <div className="grid grid-cols-3 lg:grid-cols-6 gap-1.5 sm:gap-3">
      {slots.map((slot) => {
        const sp = slot.speciesId ? speciesMap.get(slot.speciesId) : null;
        const isSelected = activeSlot === slot.slot;
        const isIneligible = ineligibleSlots?.has(slot.slot) ?? false;

        const fast = slot.fastMoveId ? movesMap[slot.fastMoveId] : null;
        const ch1 = slot.chargedMove1Id ? movesMap[slot.chargedMove1Id] : null;
        const ch2 = slot.chargedMove2Id ? movesMap[slot.chargedMove2Id] : null;

        const megaMoveId = sp?.isMega
          ? slot.chargedMove3Id ?? sp.megaChargedMoveId ?? null
          : null;
        const megaMove = megaMoveId ? movesMap[megaMoveId] : null;

        const primaryTypeStyle = sp?.types[0]
          ? POKEMON_TYPE_STYLES[sp.types[0].toLowerCase()]
          : null;

        const cardBorderClass = isIneligible
          ? "border-red-500/70 bg-red-950/20"
          : isSelected
          ? `${primaryTypeStyle?.cardBorder ?? "border-emerald-400"} bg-zinc-900 ring-2 ring-emerald-400/50`
          : sp
          ? `${primaryTypeStyle?.cardBorder ?? "border-zinc-800"} bg-zinc-900/55`
          : "border-zinc-800 bg-zinc-900/40";

        const interactive = Boolean(onSelectSlot);
        const Wrapper = interactive ? "button" : "div";

        return (
          <Wrapper
            key={slot.slot}
            {...(interactive
              ? {
                  type: "button" as const,
                  onClick: () => onSelectSlot?.(slot.slot),
                }
              : {})}
            className={`relative flex flex-col items-center rounded-xl sm:rounded-2xl border p-1.5 sm:p-3 text-left transition min-w-0 ${cardBorderClass} ${
              interactive && !isSelected
                ? "hover:brightness-110 cursor-pointer"
                : ""
            }`}
          >
            <span className="absolute top-1 left-1.5 sm:top-2 sm:left-2.5 text-[9px] sm:text-[10px] font-bold text-zinc-500">
              #{slot.slot}
            </span>

            {isIneligible ? (
              <span className="absolute top-1 right-1 sm:top-2 sm:right-2 rounded-full bg-red-500/25 border border-red-400/60 px-1 sm:px-1.5 py-0 sm:py-0.5 text-[8px] sm:text-[9px] font-bold text-red-200">
                Inválido
              </span>
            ) : slot.isShadow ? (
              <span className="absolute top-1 right-1 sm:top-2 sm:right-2 rounded-full bg-purple-600/30 border border-purple-400/50 px-1 sm:px-1.5 py-0 sm:py-0.5 text-[8px] sm:text-[10px] font-bold text-purple-200">
                Shadow
              </span>
            ) : sp?.isMega ? (
              <span className="absolute top-1 right-1 sm:top-2 sm:right-2 rounded-full bg-pink-600/30 border border-pink-400/50 px-1 sm:px-1.5 py-0 sm:py-0.5 text-[8px] sm:text-[10px] font-bold text-pink-200">
                Mega
              </span>
            ) : null}

            {sp ? (
              <>
                <div
                  className={`relative mt-3 mb-1 sm:mb-1.5 flex items-center justify-center ${
                    compact
                      ? "h-11 w-11 sm:h-14 sm:w-14"
                      : "h-12 w-12 sm:h-18 sm:w-18"
                  }`}
                >
                  {slot.isShadow && (
                    <div className="absolute inset-1 rounded-full bg-purple-600/30 blur-md" />
                  )}
                  {sp.spriteUrl && (
                    <img
                      src={sp.spriteUrl}
                      alt={sp.name}
                      loading="lazy"
                      className={`relative object-contain drop-shadow ${
                        compact
                          ? "h-11 w-11 sm:h-14 sm:w-14"
                          : "h-12 w-12 sm:h-18 sm:w-18"
                      }`}
                    />
                  )}
                </div>

                <p className="w-full truncate text-center text-[10px] sm:text-xs font-bold text-zinc-100 leading-tight">
                  {sp.name}
                </p>

                <div className="mt-1 flex flex-wrap items-center justify-center gap-0.5 sm:gap-1">
                  {sp.types.map((t) => {
                    const style = POKEMON_TYPE_STYLES[t.toLowerCase()];
                    return (
                      <span
                        key={t}
                        className={`rounded-full border px-1 sm:px-1.5 py-0 sm:py-[1px] text-[8px] sm:text-[9px] font-semibold leading-tight ${
                          style?.pillClass ??
                          "border-zinc-700 bg-zinc-800 text-zinc-300"
                        }`}
                      >
                        {style?.label ?? t}
                      </span>
                    );
                  })}
                </div>

                <div className="mt-1.5 sm:mt-2 w-full space-y-0.5 sm:space-y-1 text-[8.5px] sm:text-[10px]">
                  <div
                    className={`truncate rounded border px-1 sm:px-1.5 py-0.5 font-medium ${getMoveChipClass(
                      fast
                    )}`}
                  >
                    ⚡ {fast?.name ?? "—"}
                  </div>
                  <div
                    className={`truncate rounded border px-1 sm:px-1.5 py-0.5 font-medium ${getMoveChipClass(
                      ch1
                    )}`}
                  >
                    • {ch1?.name ?? "—"}
                  </div>
                  {ch2 && (
                    <div
                      className={`truncate rounded border px-1 sm:px-1.5 py-0.5 font-medium ${getMoveChipClass(
                        ch2
                      )}`}
                    >
                      • {ch2.name}
                    </div>
                  )}
                  {sp.isMega && megaMove && (
                    <div
                      title={`3º golpe fixo da Mega: ${megaMove.name}`}
                      className={`truncate rounded border px-1 sm:px-1.5 py-0.5 font-semibold ${getMoveChipClass(
                        megaMove
                      )}`}
                    >
                      🔒 {megaMove.name}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex h-24 sm:h-36 flex-col items-center justify-center text-zinc-500">
                <span className="text-xl sm:text-2xl font-light">+</span>
                <span className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs">
                  Escolher
                </span>
              </div>
            )}
          </Wrapper>
        );
      })}
    </div>
  );
}