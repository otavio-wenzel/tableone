"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  isSpeciesEligibleForFormat,
  POKEMON_TYPE_STYLES,
  type BattleFormatCode,
} from "@/lib/battle-formats";
import { ShowSixTeamCard } from "./ShowSixTeamCard";

export interface CatalogSpecies {
  id: string;
  dex: number;
  name: string;
  types: string[];
  tags?: string[];
  isRegional: boolean;
  shadowEligible: boolean;
  isMega: boolean;
  megaChargedMoveId: string | null;
  fastMoveIds: string[];
  chargedMoveIds: string[];
  spriteUrl: string | null;
}

export interface CatalogMove {
  id: string;
  name: string;
  type: string;
  category: string;
}

export interface SlotDraft {
  slot: number;
  speciesId: string | null;
  isShadow: boolean;
  fastMoveId: string;
  chargedMove1Id: string;
  chargedMove2Id: string;
}

export interface ShowSixSubmitSlot {
  slot: number;
  speciesId: string;
  isShadow: boolean;
  fastMoveId: string;
  chargedMove1Id: string;
  chargedMove2Id: string | null;
}

export interface ValidatedShowSixSlot extends ShowSixSubmitSlot {
  chargedMove3Id: string | null;
  movesetKey: string;
}

interface ShowSixBuilderProps {
  catalog?: {
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null;
  initialSlots?: SlotDraft[];
  battleFormat?: BattleFormatCode;
  allowedTags?: readonly string[];
  bannedTags?: readonly string[];
  allowMegas?: boolean;
  maxMegasPerTeam?: number;
  enforceSpeciesClause?: boolean;
  onSave?: (
    slots: ShowSixSubmitSlot[]
  ) => Promise<string[] | null | void | { ok: boolean; errors?: string[] }>;
  onValidated?: (slots: ValidatedShowSixSlot[]) => void;
  submitLabel?: string;
}

export function createEmptySlots(): SlotDraft[] {
  return Array.from({ length: 6 }, (_, i) => ({
    slot: i + 1,
    speciesId: null,
    isShadow: false,
    fastMoveId: "",
    chargedMove1Id: "",
    chargedMove2Id: "",
  }));
}

function getClientAllowedChargedMoves(
  species: CatalogSpecies,
  isShadow: boolean
): string[] {
  const set = new Set(species.chargedMoveIds);

  if (!species.isMega && species.shadowEligible) {
    if (isShadow) {
      set.add("FRUSTRATION");
      set.delete("RETURN");
    } else {
      set.add("RETURN");
      set.delete("FRUSTRATION");
    }
  }

  return Array.from(set);
}

export function ShowSixBuilder({
  catalog: externalCatalog,
  initialSlots,
  battleFormat,
  allowedTags = [],
  bannedTags = [],
  allowMegas = false,
  maxMegasPerTeam = 0,
  enforceSpeciesClause = true,
  onSave,
  onValidated,
  submitLabel = "Salvar Time Show 6",
}: ShowSixBuilderProps) {
  const [speciesList, setSpeciesList] = useState<CatalogSpecies[]>(
    externalCatalog?.species ?? []
  );
  const [movesMap, setMovesMap] = useState<Record<string, CatalogMove>>(
    externalCatalog?.moves ?? {}
  );
  const [loadingCatalog, setLoadingCatalog] = useState(!externalCatalog);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [slots, setSlots] = useState<SlotDraft[]>(
    () => initialSlots ?? createEmptySlots()
  );
  const [activeSlot, setActiveSlot] = useState<number>(1);
  const [search, setSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [validatedResult, setValidatedResult] = useState<
    ValidatedShowSixSlot[] | null
  >(null);

  useEffect(() => {
    if (externalCatalog) {
      setSpeciesList(externalCatalog.species);
      setMovesMap(externalCatalog.moves);
      setLoadingCatalog(false);
      return;
    }

    let cancelled = false;
    async function loadCatalog() {
      try {
        const res = await fetch("/api/catalog");
        if (!res.ok) throw new Error("Falha ao carregar catálogo.");
        const data: {
          species: CatalogSpecies[];
          moves: Record<string, CatalogMove>;
        } = await res.json();
        if (!cancelled) {
          setSpeciesList(data.species);
          setMovesMap(data.moves);
        }
      } catch {
        if (!cancelled) {
          setCatalogError("Não foi possível carregar o catálogo de Pokémon GO.");
        }
      } finally {
        if (!cancelled) setLoadingCatalog(false);
      }
    }
    loadCatalog();
    return () => {
      cancelled = true;
    };
  }, [externalCatalog]);

  const speciesMap = useMemo(
    () => new Map(speciesList.map((s) => [s.id, s])),
    [speciesList]
  );

  const isEligible = useMemo(() => {
    return (sp: CatalogSpecies) => {
      if (battleFormat) {
        return isSpeciesEligibleForFormat(
          sp,
          battleFormat,
          allowedTags,
          bannedTags
        );
      }
      if (!allowMegas && sp.isMega) return false;
      return true;
    };
  }, [battleFormat, allowedTags, bannedTags, allowMegas]);

  const ineligibleSlots = useMemo(() => {
    const set = new Set<number>();
    for (const s of slots) {
      if (!s.speciesId) continue;
      const sp = speciesMap.get(s.speciesId);
      if (sp && !isEligible(sp)) {
        set.add(s.slot);
      }
    }
    return set;
  }, [slots, speciesMap, isEligible]);

  const currentSlot = slots[activeSlot - 1];
  const currentSpecies = currentSlot.speciesId
    ? speciesMap.get(currentSlot.speciesId) ?? null
    : null;

  const usedDexNumbers = useMemo(() => {
    const used = new Set<number>();
    for (const s of slots) {
      if (s.slot === activeSlot || !s.speciesId) continue;
      const sp = speciesMap.get(s.speciesId);
      if (sp) used.add(sp.dex);
    }
    return used;
  }, [slots, activeSlot, speciesMap]);

  const otherMegaCount = useMemo(() => {
    let count = 0;
    for (const s of slots) {
      if (s.slot === activeSlot || !s.speciesId) continue;
      const sp = speciesMap.get(s.speciesId);
      if (sp?.isMega) count++;
    }
    return count;
  }, [slots, activeSlot, speciesMap]);

  const eligibleSpeciesList = useMemo(
    () => speciesList.filter((sp) => isEligible(sp)),
    [speciesList, isEligible]
  );

  const hasSearchQuery = search.trim().length > 0;

  const filteredSpecies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return eligibleSpeciesList
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q) ||
          String(s.dex) === q
      )
      .slice(0, 30);
  }, [eligibleSpeciesList, search]);

  function handleSelectSlot(slotNum: number) {
    setActiveSlot(slotNum);
    setSearch("");
    const target = slots[slotNum - 1];
    // Só ativa o cursor no campo de pesquisa se o slot estiver vazio
    if (!target?.speciesId) {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }

  function updateSlot(
    slotNum: number,
    updater: (prev: SlotDraft) => SlotDraft
  ) {
    setValidationErrors([]);
    setValidatedResult(null);
    setSlots((prev) => prev.map((s) => (s.slot === slotNum ? updater(s) : s)));
  }

  function handleSelectSpecies(sp: CatalogSpecies) {
    if (enforceSpeciesClause && usedDexNumbers.has(sp.dex)) return;
    if (sp.isMega && (!allowMegas || otherMegaCount >= maxMegasPerTeam)) return;

    const defaultFast = sp.fastMoveIds[0] ?? "";
    const defaultCharged1 = sp.chargedMoveIds[0] ?? "";
    const defaultCharged2 = sp.chargedMoveIds[1] ?? "";

    updateSlot(activeSlot, () => ({
      slot: activeSlot,
      speciesId: sp.id,
      isShadow: false,
      fastMoveId: defaultFast,
      chargedMove1Id: defaultCharged1,
      chargedMove2Id: defaultCharged2,
    }));

    // Limpa busca e fecha a lista automaticamente
    setSearch("");
    searchInputRef.current?.blur();
  }

  function handleToggleShadow(nextShadow: boolean) {
    if (
      !currentSpecies ||
      !currentSpecies.shadowEligible ||
      currentSpecies.isMega
    ) {
      return;
    }

    const allowed = new Set(
      getClientAllowedChargedMoves(currentSpecies, nextShadow)
    );

    updateSlot(activeSlot, (prev) => ({
      ...prev,
      isShadow: nextShadow,
      chargedMove1Id: allowed.has(prev.chargedMove1Id)
        ? prev.chargedMove1Id
        : currentSpecies.chargedMoveIds[0] ?? "",
      chargedMove2Id:
        prev.chargedMove2Id && allowed.has(prev.chargedMove2Id)
          ? prev.chargedMove2Id
          : "",
    }));
  }

  function handleClearSlot(slotNum: number) {
    updateSlot(slotNum, () => ({
      slot: slotNum,
      speciesId: null,
      isShadow: false,
      fastMoveId: "",
      chargedMove1Id: "",
      chargedMove2Id: "",
    }));
  }

  function handleClearIneligible() {
    setSlots((prev) =>
      prev.map((s) =>
        ineligibleSlots.has(s.slot)
          ? {
              slot: s.slot,
              speciesId: null,
              isShadow: false,
              fastMoveId: "",
              chargedMove1Id: "",
              chargedMove2Id: "",
            }
          : s
      )
    );
  }

  const allowedChargedForCurrent = useMemo(() => {
    if (!currentSpecies) return [];
    return getClientAllowedChargedMoves(
      currentSpecies,
      currentSlot.isShadow
    ).sort((a, b) =>
      (movesMap[a]?.name ?? a).localeCompare(movesMap[b]?.name ?? b)
    );
  }, [currentSpecies, currentSlot.isShadow, movesMap]);

  const filledCount = slots.filter((s) => s.speciesId !== null).length;

  async function handleSubmit() {
    setSubmitting(true);
    setValidationErrors([]);
    setValidatedResult(null);

    try {
      const payload: ShowSixSubmitSlot[] = slots.map((s) => ({
        slot: s.slot,
        speciesId: s.speciesId ?? "",
        isShadow: s.isShadow,
        fastMoveId: s.fastMoveId,
        chargedMove1Id: s.chargedMove1Id,
        chargedMove2Id: s.chargedMove2Id || null,
      }));

      if (onSave) {
        const result = await onSave(payload);
        if (Array.isArray(result) && result.length > 0) {
          setValidationErrors(result);
        } else if (
          result &&
          typeof result === "object" &&
          !Array.isArray(result) &&
          !result.ok
        ) {
          setValidationErrors(
            result.errors?.length
              ? result.errors
              : ["Não foi possível salvar o time."]
          );
        }
        return;
      }

      const res = await fetch("/api/show-six/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          team: payload,
          allowMegas,
          maxMegasPerTeam,
          enforceSpeciesClause,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        setValidationErrors(data.errors ?? ["Erro ao validar o time."]);
        return;
      }

      setValidatedResult(data.data);
      onValidated?.(data.data);
    } catch {
      setValidationErrors(["Erro de conexão ao salvar o time."]);
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingCatalog) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8 text-center text-sm text-zinc-400">
        Carregando catálogo de Pokémon GO...
      </div>
    );
  }

  if (catalogError) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-sm text-red-300">
        {catalogError}
      </div>
    );
  }

  const megaFixedMove =
    currentSpecies?.isMega && currentSpecies.megaChargedMoveId
      ? movesMap[currentSpecies.megaChargedMoveId] ?? null
      : null;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* GRADE VISUAL DOS 6 SLOTS (3x2 NO MOBILE, 6x1 NO DESKTOP) */}
      <ShowSixTeamCard
        slots={slots}
        speciesMap={speciesMap}
        movesMap={movesMap}
        activeSlot={activeSlot}
        onSelectSlot={handleSelectSlot}
        ineligibleSlots={ineligibleSlots}
      />

      {ineligibleSlots.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          <span>
            {ineligibleSlots.size} Pokémon selecionado(s) não atendem às regras do meta atual.
          </span>
          <button
            type="button"
            onClick={handleClearIneligible}
            className="rounded-lg border border-red-400/50 bg-red-500/20 px-3 py-1 font-semibold text-red-100 hover:bg-red-500/30"
          >
            Limpar incompatíveis
          </button>
        </div>
      )}

      {/* PAINEL DE EDIÇÃO DO SLOT ATIVO */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5 space-y-4">
        {/* CAMPO DE BUSCA SOB DEMANDA (SEM LISTA FIXA OCUPANDO ESPAÇO) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-200">
              Slot #{activeSlot} —{" "}
              {currentSpecies ? "Trocar Pokémon" : "Escolher Pokémon"}
            </h2>
            <div className="flex items-center gap-3">
              <span className="text-[11px] text-zinc-500">
                {eligibleSpeciesList.length} elegíveis
              </span>
              {currentSpecies && (
                <button
                  type="button"
                  onClick={() => handleClearSlot(activeSlot)}
                  className="text-xs text-red-400 hover:underline"
                >
                  Remover
                </button>
              )}
            </div>
          </div>

          <div className="relative">
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSearch("");
              }}
              placeholder={
                currentSpecies
                  ? `Digite para trocar ${currentSpecies.name}...`
                  : "Digite o nome, região ou nº Dex do Pokémon..."
              }
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            {hasSearchQuery && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                ✕
              </button>
            )}
          </div>

          {/* LISTA APARECE SOMENTE ENQUANTO O JOGADOR DIGITA */}
          {hasSearchQuery && (
            <div className="max-h-64 overflow-y-auto divide-y divide-zinc-800/80 rounded-xl border border-zinc-700 bg-zinc-950/95 shadow-lg">
              {filteredSpecies.map((sp) => {
                const duplicateDex =
                  enforceSpeciesClause && usedDexNumbers.has(sp.dex);
                const megaBlocked =
                  sp.isMega &&
                  (!allowMegas || otherMegaCount >= maxMegasPerTeam);
                const disabled = duplicateDex || megaBlocked;
                const isCurrent = currentSlot.speciesId === sp.id;

                return (
                  <button
                    key={sp.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectSpecies(sp)}
                    className={`flex w-full items-center gap-3 px-3 py-2 text-left transition ${
                      isCurrent
                        ? "bg-emerald-500/15"
                        : disabled
                        ? "opacity-40 cursor-not-allowed"
                        : "hover:bg-zinc-900"
                    }`}
                  >
                    {sp.spriteUrl && (
                      <img
                        src={sp.spriteUrl}
                        alt={sp.name}
                        loading="lazy"
                        className="h-9 w-9 object-contain shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-zinc-100">
                          {sp.name}
                        </span>
                        {sp.isMega && (
                          <span className="rounded bg-pink-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-pink-300">
                            MEGA
                          </span>
                        )}
                        {sp.isRegional && (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                            REGIONAL
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {sp.types.map((t) => {
                          const style = POKEMON_TYPE_STYLES[t.toLowerCase()];
                          return (
                            <span
                              key={t}
                              className={`rounded-full border px-1.5 text-[10px] ${
                                style?.pillClass ??
                                "bg-zinc-800 text-zinc-300 border-zinc-700"
                              }`}
                            >
                              {style?.label ?? t}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    {duplicateDex && (
                      <span className="text-[10px] text-amber-400">
                        Já no time
                      </span>
                    )}
                    {!duplicateDex && megaBlocked && (
                      <span className="text-[10px] text-pink-400">
                        Limite Mega
                      </span>
                    )}
                  </button>
                );
              })}
              {filteredSpecies.length === 0 && (
                <p className="p-4 text-center text-xs text-zinc-500">
                  Nenhum Pokémon elegível encontrado para &ldquo;{search.trim()}
                  &rdquo;.
                </p>
              )}
            </div>
          )}
        </div>

        {/* CONFIGURAÇÃO DE FORMA E GOLPES DO SLOT ATIVO */}
        {!currentSpecies ? (
          <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs sm:text-sm text-zinc-500">
            Digite acima para encontrar e selecionar o Pokémon do Slot #{activeSlot}.
          </div>
        ) : (
          <div className="space-y-4 border-t border-zinc-800/80 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
              <div className="flex items-center gap-3">
                <div className="relative h-12 w-12 sm:h-14 sm:w-14 flex items-center justify-center">
                  {currentSlot.isShadow && (
                    <div className="absolute inset-0 rounded-full bg-purple-600/35 blur-md" />
                  )}
                  {currentSpecies.spriteUrl && (
                    <img
                      src={currentSpecies.spriteUrl}
                      alt={currentSpecies.name}
                      className="relative h-12 w-12 sm:h-14 sm:w-14 object-contain"
                    />
                  )}
                </div>
                <div>
                  <p className="text-base sm:text-lg font-bold text-zinc-100">
                    {currentSpecies.name}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-zinc-400">
                      Dex #{currentSpecies.dex}
                    </span>
                    {currentSpecies.types.map((t) => {
                      const style = POKEMON_TYPE_STYLES[t.toLowerCase()];
                      return (
                        <span
                          key={t}
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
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

              {currentSpecies.shadowEligible && !currentSpecies.isMega && (
                <button
                  type="button"
                  onClick={() => handleToggleShadow(!currentSlot.isShadow)}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                    currentSlot.isShadow
                      ? "border-purple-400 bg-purple-600/25 text-purple-200"
                      : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  {currentSlot.isShadow
                    ? "🔥 Shadow Ativado"
                    : "Usar forma Shadow"}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Ataque Ágil (Fast)
                </label>
                <select
                  value={currentSlot.fastMoveId}
                  onChange={(e) =>
                    updateSlot(activeSlot, (prev) => ({
                      ...prev,
                      fastMoveId: e.target.value,
                    }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  {currentSpecies.fastMoveIds.map((moveId) => (
                    <option key={moveId} value={moveId}>
                      {movesMap[moveId]?.name ?? moveId} (
                      {POKEMON_TYPE_STYLES[
                        movesMap[moveId]?.type.toLowerCase() ?? ""
                      ]?.label ??
                        movesMap[moveId]?.type ??
                        ""}
                      )
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Carregado 1
                </label>
                <select
                  value={currentSlot.chargedMove1Id}
                  onChange={(e) => {
                    const nextMove1 = e.target.value;
                    updateSlot(activeSlot, (prev) => ({
                      ...prev,
                      chargedMove1Id: nextMove1,
                      chargedMove2Id:
                        prev.chargedMove2Id === nextMove1
                          ? ""
                          : prev.chargedMove2Id,
                    }));
                  }}
                  className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  {allowedChargedForCurrent.map((moveId) => (
                    <option key={moveId} value={moveId}>
                      {movesMap[moveId]?.name ?? moveId} (
                      {POKEMON_TYPE_STYLES[
                        movesMap[moveId]?.type.toLowerCase() ?? ""
                      ]?.label ??
                        movesMap[moveId]?.type ??
                        ""}
                      )
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Carregado 2{" "}
                  <span className="text-zinc-500 normal-case">(opcional)</span>
                </label>
                <select
                  value={currentSlot.chargedMove2Id}
                  onChange={(e) =>
                    updateSlot(activeSlot, (prev) => ({
                      ...prev,
                      chargedMove2Id: e.target.value,
                    }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Nenhum</option>
                  {allowedChargedForCurrent
                    .filter((id) => id !== currentSlot.chargedMove1Id)
                    .map((moveId) => (
                      <option key={moveId} value={moveId}>
                        {movesMap[moveId]?.name ?? moveId} (
                        {POKEMON_TYPE_STYLES[
                          movesMap[moveId]?.type.toLowerCase() ?? ""
                        ]?.label ??
                          movesMap[moveId]?.type ??
                          ""}
                        )
                      </option>
                    ))}
                </select>
              </div>

              {currentSpecies.isMega && megaFixedMove && (
                <div className="sm:col-span-3 rounded-xl border border-pink-500/35 bg-pink-500/10 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-pink-300">
                      Ataque Carregado 3 (Mega)
                    </span>
                    <span className="rounded-full bg-pink-500/20 px-2 py-0.5 text-[10px] font-semibold text-pink-200">
                      🔒 Fixo pelo sistema
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-bold text-zinc-100">
                    {megaFixedMove.name} (
                    {POKEMON_TYPE_STYLES[megaFixedMove.type.toLowerCase()]
                      ?.label ?? megaFixedMove.type}
                    )
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {validationErrors.length > 0 && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 space-y-1 text-sm text-red-300">
          {validationErrors.map((err, idx) => (
            <p key={idx}>• {err}</p>
          ))}
        </div>
      )}

      {validatedResult && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2 text-sm text-emerald-200">
          <p className="font-semibold">
            ✔ Show 6 validado pelo servidor com sucesso!
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-400">
          Progresso: <strong className="text-zinc-100">{filledCount}/6</strong>{" "}
          Pokémon selecionados
        </p>

        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting || filledCount < 6 || ineligibleSlots.size > 0}
          className="rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40"
        >
          {submitting ? "Salvando..." : submitLabel}
        </button>
      </div>
    </div>
  );
}