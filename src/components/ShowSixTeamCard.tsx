"use client";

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
  compact?: boolean;
}

export function ShowSixTeamCard({
  slots,
  speciesMap,
  movesMap,
  activeSlot,
  onSelectSlot,
  compact = false,
}: ShowSixTeamCardProps) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
      {slots.map((slot) => {
        const sp = slot.speciesId ? speciesMap.get(slot.speciesId) : null;
        const isSelected = activeSlot === slot.slot;
        const fast = slot.fastMoveId ? movesMap[slot.fastMoveId] : null;
        const ch1 = slot.chargedMove1Id ? movesMap[slot.chargedMove1Id] : null;
        const ch2 = slot.chargedMove2Id ? movesMap[slot.chargedMove2Id] : null;

        // 3º golpe fixo: prioriza o ID salvo no slot (snapshot) e cai para o catálogo da Mega
        const megaMoveId = sp?.isMega
          ? slot.chargedMove3Id ?? sp.megaChargedMoveId ?? null
          : null;
        const megaMove = megaMoveId ? movesMap[megaMoveId] : null;

        const interactive = Boolean(onSelectSlot);
        const Wrapper = interactive ? "button" : "div";

        return (
          <Wrapper
            key={slot.slot}
            {...(interactive
              ? { type: "button" as const, onClick: () => onSelectSlot?.(slot.slot) }
              : {})}
            className={`relative flex flex-col items-center rounded-2xl border p-3 text-left transition ${
              isSelected
                ? "border-emerald-400 bg-zinc-900 ring-2 ring-emerald-400/30"
                : "border-zinc-800 bg-zinc-900/50"
            } ${interactive && !isSelected ? "hover:border-zinc-700 cursor-pointer" : ""}`}
          >
            <span className="absolute top-2 left-2.5 text-[10px] font-bold text-zinc-500">
              #{slot.slot}
            </span>

            {slot.isShadow && (
              <span className="absolute top-2 right-2 rounded-full bg-purple-600/30 border border-purple-400/50 px-1.5 py-0.5 text-[10px] font-bold text-purple-200">
                Shadow
              </span>
            )}

            {sp?.isMega && (
              <span className="absolute top-2 right-2 rounded-full bg-pink-600/30 border border-pink-400/50 px-1.5 py-0.5 text-[10px] font-bold text-pink-200">
                Mega
              </span>
            )}

            {sp ? (
              <>
                <div
                  className={`relative mt-3 mb-2 flex items-center justify-center ${
                    compact ? "h-14 w-14" : "h-20 w-20"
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
                        compact ? "h-14 w-14" : "h-20 w-20"
                      }`}
                    />
                  )}
                </div>

                <p className="w-full truncate text-center text-xs font-bold text-zinc-100">
                  {sp.name}
                </p>

                <div className="mt-2 w-full space-y-1 text-[10px] text-zinc-300">
                  <div className="truncate rounded bg-zinc-950/80 px-1.5 py-0.5">
                    ⚡ {fast?.name ?? "—"}
                  </div>
                  <div className="truncate rounded bg-zinc-950/80 px-1.5 py-0.5">
                    • {ch1?.name ?? "—"}
                  </div>
                  {ch2 && (
                    <div className="truncate rounded bg-zinc-950/80 px-1.5 py-0.5">
                      • {ch2.name}
                    </div>
                  )}
                  {sp.isMega && megaMove && (
                    <div
                        title={`3º golpe fixo da Mega: ${megaMove.name}`}
                        className="truncate rounded border border-pink-500/40 bg-pink-500/15 px-1.5 py-0.5 text-pink-200 font-semibold"
                    >
                        🔒 {megaMove.name}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex h-36 flex-col items-center justify-center text-zinc-500">
                <span className="text-2xl font-light">+</span>
                <span className="mt-1 text-xs">Escolher</span>
              </div>
            )}
          </Wrapper>
        );
      })}
    </div>
  );
}