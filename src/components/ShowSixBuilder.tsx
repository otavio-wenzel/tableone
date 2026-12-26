"use client";

import { useEffect, useMemo, useState } from "react";
import { ShowSixTeamCard } from "./ShowSixTeamCard";

export interface CatalogSpecies {
  id: string;
  dex: number;
  name: string;
  types: string[];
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

export interface ValidatedShowSixSlot {
  slot: number;
  speciesId: string;
  isShadow: boolean;
  fastMoveId: string;
  chargedMove1Id: string;
  chargedMove2Id: string | null;
  chargedMove3Id: string | null;
  movesetKey: string;
}

interface ShowSixBuilderProps {
  catalog?: {
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  };
  initialSlots?: SlotDraft[];
  allowMegas?: boolean;
  maxMegasPerTeam?: number;
  enforceSpeciesClause?: boolean;
  submitLabel?: string;
  /** Se informado, delega o envio (ex: salvar na biblioteca ou inscrever em torneio) */
  onSave?: (
    payload: Array<{
      slot: number;
      speciesId: string;
      isShadow: boolean;
      fastMoveId: string;
      chargedMove1Id: string;
      chargedMove2Id: string | null;
    }>
  ) => Promise<{ ok: boolean; errors?: string[] }>;
  onValidated?: (slots: ValidatedShowSixSlot[]) => void;
}

const TYPE_COLORS: Record<string, string> = {
  normal: "bg-stone-500/20 text-stone-200 border-stone-500/40",
  fire: "bg-orange-500/20 text-orange-300 border-orange-500/40",
  water: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  grass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  electric: "bg-yellow-500/20 text-yellow-300 border-yellow-500/40",
  ice: "bg-cyan-500/20 text-cyan-200 border-cyan-500/40",
  fighting: "bg-red-600/20 text-red-300 border-red-500/40",
  poison: "bg-purple-500/20 text-purple-300 border-purple-500/40",
  ground: "bg-amber-600/20 text-amber-300 border-amber-500/40",
  flying: "bg-indigo-400/20 text-indigo-200 border-indigo-400/40",
  psychic: "bg-pink-500/20 text-pink-300 border-pink-500/40",
  bug: "bg-lime-500/20 text-lime-300 border-lime-500/40",
  rock: "bg-yellow-700/25 text-amber-200 border-yellow-600/40",
  ghost: "bg-violet-600/25 text-violet-300 border-violet-500/40",
  dragon: "bg-blue-600/25 text-blue-300 border-blue-500/40",
  dark: "bg-zinc-600/30 text-zinc-200 border-zinc-500/50",
  steel: "bg-slate-400/20 text-slate-200 border-slate-400/40",
  fairy: "bg-rose-400/20 text-rose-200 border-rose-400/40",
};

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
  catalog,
  initialSlots,
  allowMegas = false,
  maxMegasPerTeam = 0,
  enforceSpeciesClause = true,
  submitLabel = "Salvar Time Show 6",
  onSave,
  onValidated,
}: ShowSixBuilderProps) {
  const [speciesList, setSpeciesList] = useState<CatalogSpecies[]>(
    catalog?.species ?? []
  );
  const [movesMap, setMovesMap] = useState<Record<string, CatalogMove>>(
    catalog?.moves ?? {}
  );
  const [loadingCatalog, setLoadingCatalog] = useState(!catalog);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [slots, setSlots] = useState<SlotDraft[]>(
    () => initialSlots ?? createEmptySlots()
  );
  const [activeSlot, setActiveSlot] = useState<number>(1);
  const [search, setSearch] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [validatedResult, setValidatedResult] = useState<
    ValidatedShowSixSlot[] | null
  >(null);

  useEffect(() => {
    if (catalog) {
      setSpeciesList(catalog.species);
      setMovesMap(catalog.moves);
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
  }, [catalog]);

  const speciesMap = useMemo(
    () => new Map(speciesList.map((s) => [s.id, s])),
    [speciesList]
  );

  useEffect(() => {
    if (!allowMegas) {
      setSlots((prev) =>
        prev.map((slot) => {
          const sp = slot.speciesId ? speciesMap.get(slot.speciesId) : null;
          if (sp?.isMega) {
            return {
              slot: slot.slot,
              speciesId: null,
              isShadow: false,
              fastMoveId: "",
              chargedMove1Id: "",
              chargedMove2Id: "",
            };
          }
          return slot;
        })
      );
    }
  }, [allowMegas, speciesMap]);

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

  const filteredSpecies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return speciesList
      .filter((s) => {
        if (!allowMegas && s.isMega) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q) ||
          String(s.dex) === q
        );
      })
      .slice(0, 40);
  }, [speciesList, search, allowMegas]);

  function updateSlot(slotNum: number, updater: (prev: SlotDraft) => SlotDraft) {
    setValidationErrors([]);
    setValidatedResult(null);
    setSlots((prev) =>
      prev.map((s) => (s.slot === slotNum ? updater(s) : s))
    );
  }

  function handleSelectSpecies(sp: CatalogSpecies) {
    if (enforceSpeciesClause && usedDexNumbers.has(sp.dex)) return;
    if (sp.isMega && (!allowMegas || otherMegaCount >= maxMegasPerTeam)) return;

    updateSlot(activeSlot, () => ({
      slot: activeSlot,
      speciesId: sp.id,
      isShadow: false,
      fastMoveId: sp.fastMoveIds[0] ?? "",
      chargedMove1Id: sp.chargedMoveIds[0] ?? "",
      chargedMove2Id: sp.chargedMoveIds[1] ?? "",
    }));

    setSearch("");
  }

  function handleToggleShadow(nextShadow: boolean) {
    if (!currentSpecies || !currentSpecies.shadowEligible || currentSpecies.isMega) {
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
      const payload = slots.map((s) => ({
        slot: s.slot,
        speciesId: s.speciesId ?? "",
        isShadow: s.isShadow,
        fastMoveId: s.fastMoveId,
        chargedMove1Id: s.chargedMove1Id,
        chargedMove2Id: s.chargedMove2Id || null,
      }));

      if (onSave) {
        const res = await onSave(payload);
        if (!res.ok) {
          setValidationErrors(res.errors ?? ["Erro ao salvar o time."]);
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
      setValidationErrors(["Erro de conexão ao processar o time."]);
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
      ? movesMap[currentSpecies.megaChargedMoveId] ?? {
          id: currentSpecies.megaChargedMoveId,
          name: currentSpecies.megaChargedMoveId,
          type: currentSpecies.types[0] ?? "normal",
          category: "CHARGED",
        }
      : null;

  return (
    <div className="space-y-6">
      {/* GRADE VISUAL DOS 6 SLOTS (COMPONENTE UNIFICADO COM 3º GOLPE MEGA) */}
      <ShowSixTeamCard
        slots={slots}
        speciesMap={speciesMap}
        movesMap={movesMap}
        activeSlot={activeSlot}
        onSelectSlot={setActiveSlot}
      />

      {/* PAINEL DE EDIÇÃO DO SLOT ATIVO */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-200">
              Slot #{activeSlot} — Escolher Pokémon
            </h2>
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

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, região ou nº Dex (ex: Corsola, Galarian, Mega)..."
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          />

          <div className="max-h-72 overflow-y-auto divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/60">
            {filteredSpecies.map((sp) => {
              const duplicateDex =
                enforceSpeciesClause && usedDexNumbers.has(sp.dex);
              const megaBlocked =
                sp.isMega && (!allowMegas || otherMegaCount >= maxMegasPerTeam);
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
                    <div className="mt-0.5 flex gap-1">
                      {sp.types.map((t) => (
                        <span
                          key={t}
                          className={`rounded border px-1.5 text-[10px] capitalize ${
                            TYPE_COLORS[t] ??
                            "bg-zinc-800 text-zinc-300 border-zinc-700"
                          }`}
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                  {duplicateDex && (
                    <span className="text-[10px] text-amber-400">Já no time</span>
                  )}
                  {!duplicateDex && megaBlocked && (
                    <span className="text-[10px] text-pink-400">Limite Mega</span>
                  )}
                </button>
              );
            })}
            {filteredSpecies.length === 0 && (
              <p className="p-4 text-center text-xs text-zinc-500">
                Nenhum Pokémon encontrado.
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 space-y-4">
          {!currentSpecies ? (
            <div className="flex h-full min-h-60 items-center justify-center rounded-xl border border-dashed border-zinc-800 text-sm text-zinc-500">
              Selecione um Pokémon à esquerda para configurar os golpes do Slot #{activeSlot}.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                <div className="flex items-center gap-3">
                  <div className="relative h-14 w-14 flex items-center justify-center">
                    {currentSlot.isShadow && (
                      <div className="absolute inset-0 rounded-full bg-purple-600/35 blur-md" />
                    )}
                    {currentSpecies.spriteUrl && (
                      <img
                        src={currentSpecies.spriteUrl}
                        alt={currentSpecies.name}
                        className="relative h-14 w-14 object-contain"
                      />
                    )}
                  </div>
                  <div>
                    <p className="text-lg font-bold text-zinc-100">
                      {currentSpecies.name}
                    </p>
                    <p className="text-xs text-zinc-400">
                      Dex #{currentSpecies.dex}
                    </p>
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
                    {currentSlot.isShadow ? "🔥 Shadow Ativado" : "Usar forma Shadow"}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Ataque Ágil (Fast Move)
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
                        {movesMap[moveId]?.type ?? ""})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Ataque Carregado 1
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
                        {movesMap[moveId]?.type ?? ""})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Ataque Carregado 2{" "}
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
                          {movesMap[moveId]?.type ?? ""})
                        </option>
                      ))}
                  </select>
                </div>

                {currentSpecies.isMega && megaFixedMove && (
                  <div className="sm:col-span-2">
                    <label className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-pink-300">
                      <span>Ataque Carregado 3 (Mega)</span>
                      <span className="normal-case text-[10px] font-medium text-pink-300/80">
                        🔒 Definido automaticamente pelo sistema
                      </span>
                    </label>
                    <div
                      aria-readonly="true"
                      className="mt-1.5 flex items-center justify-between rounded-lg border border-pink-500/40 bg-pink-500/10 px-3 py-2 text-sm font-semibold text-pink-100 select-none cursor-not-allowed"
                    >
                      <span>
                        {megaFixedMove.name} ({megaFixedMove.type})
                      </span>
                      <span className="text-xs text-pink-300">🔒</span>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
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
          disabled={submitting || filledCount < 6}
          className="rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40"
        >
          {submitting ? "Salvando..." : submitLabel}
        </button>
      </div>
    </div>
  );
}