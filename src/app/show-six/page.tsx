"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ALL_CUP_FILTER_TAGS,
  BATTLE_FORMATS,
  BATTLE_FORMAT_LABELS,
  BATTLE_FORMAT_META,
  getBattleFormatBadgeClass,
  getFormatMegaRules,
  type BattleFormatCode,
} from "@/lib/battle-formats";
import {
  ShowSixBuilder,
  createEmptySlots,
  type CatalogMove,
  type CatalogSpecies,
  type ShowSixSubmitSlot,
  type SlotDraft,
} from "@/components/ShowSixBuilder";
import { ShowSixTeamCard } from "@/components/ShowSixTeamCard";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";

interface SavedTeamItem {
  id: string;
  name: string;
  battleFormat: BattleFormatCode;
  allowedTags: string[];
  bannedTags: string[];
  isLocked: boolean;
  lockedByTournaments: Array<{ id: string; name: string; slug: string }>;
  pokemon: Array<{
    slot: number;
    speciesId: string;
    isShadow: boolean;
    fastMoveId: string;
    chargedMove1Id: string;
    chargedMove2Id: string | null;
    chargedMove3Id: string | null;
  }>;
}

const TAG_LABEL_MAP: Record<string, string> = Object.fromEntries(
  ALL_CUP_FILTER_TAGS.map((t) => [t.id, t.label])
);

const TYPE_TAGS = ALL_CUP_FILTER_TAGS.filter((t) => t.group === "type");
const CATEGORY_TAGS = ALL_CUP_FILTER_TAGS.filter((t) => t.group === "category");

export default function MyShowSixTeamsPage() {
  const [catalog, setCatalog] = useState<{
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null>(null);
  const [teams, setTeams] = useState<SavedTeamItem[]>([]);
  const [authRequired, setAuthRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [editorMode, setEditorMode] = useState<null | "new" | string>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [teamName, setTeamName] = useState("");
  const [battleFormat, setBattleFormat] = useState<BattleFormatCode>("GREAT");
  const [allowedTags, setAllowedTags] = useState<string[]>([]);
  const [bannedTags, setBannedTags] = useState<string[]>([]);
  const [cupTagsExpanded, setCupTagsExpanded] = useState(true);
  const [expandedTeamIds, setExpandedTeamIds] = useState<
    Record<string, boolean>
  >({});

  function toggleExpandTeam(teamId: string) {
    setExpandedTeamIds((prev) => ({
      ...prev,
      [teamId]: !prev[teamId],
    }));
  }
  const [initialSlots, setInitialSlots] =
    useState<SlotDraft[]>(createEmptySlots);

  const clearToast = useCallback(() => setToast(null), []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [catRes, teamsRes] = await Promise.all([
        fetch("/api/catalog"),
        fetch("/api/saved-teams"),
      ]);

      if (catRes.ok) {
        setCatalog(await catRes.json());
      }

      if (teamsRes.status === 401) {
        setAuthRequired(true);
      } else if (teamsRes.ok) {
        const data = await teamsRes.json();
        setTeams(data.teams ?? []);
        setAuthRequired(false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const speciesMap = useMemo(
    () => new Map((catalog?.species ?? []).map((s) => [s.id, s])),
    [catalog]
  );

  function openNewTeam() {
    setTeamName("");
    setBattleFormat("GREAT");
    setAllowedTags([]);
    setBannedTags([]);
    setInitialSlots(createEmptySlots());
    setEditorMode("new");
    setEditorKey((k) => k + 1);
  }

  function openEditTeam(team: SavedTeamItem) {
    if (team.isLocked) return;
    setTeamName(team.name);
    setBattleFormat(team.battleFormat);
    setAllowedTags(team.allowedTags ?? []);
    setBannedTags(team.bannedTags ?? []);
    setInitialSlots(
      team.pokemon.map((p) => ({
        slot: p.slot,
        speciesId: p.speciesId,
        isShadow: p.isShadow,
        fastMoveId: p.fastMoveId,
        chargedMove1Id: p.chargedMove1Id,
        chargedMove2Id: p.chargedMove2Id ?? "",
      }))
    );
    setEditorMode(team.id);
    setEditorKey((k) => k + 1);
  }

  function openDuplicateTeam(team: SavedTeamItem) {
    setTeamName(`${team.name} (Cópia)`);
    setBattleFormat(team.battleFormat);
    setAllowedTags(team.allowedTags ?? []);
    setBannedTags(team.bannedTags ?? []);
    setInitialSlots(
      team.pokemon.map((p) => ({
        slot: p.slot,
        speciesId: p.speciesId,
        isShadow: p.isShadow,
        fastMoveId: p.fastMoveId,
        chargedMove1Id: p.chargedMove1Id,
        chargedMove2Id: p.chargedMove2Id ?? "",
      }))
    );
    setEditorMode("new");
    setEditorKey((k) => k + 1);
  }

  function toggleAllowedTag(tagId: string) {
    setAllowedTags((prev) =>
      prev.includes(tagId) ? prev.filter((t) => t !== tagId) : [...prev, tagId]
    );
    setBannedTags((prev) => prev.filter((t) => t !== tagId));
  }

  function toggleBannedTag(tagId: string) {
    setBannedTags((prev) =>
      prev.includes(tagId) ? prev.filter((t) => t !== tagId) : [...prev, tagId]
    );
    setAllowedTags((prev) => prev.filter((t) => t !== tagId));
  }

  async function handleSaveTeam(
    slots: ShowSixSubmitSlot[]
  ): Promise<string[] | null> {
    if (teamName.trim().length < 2) {
      return ["Informe um nome com pelo menos 2 caracteres para o time."];
    }

    const isCreating = editorMode === "new";
    const endpoint = isCreating
      ? "/api/saved-teams"
      : `/api/saved-teams/${editorMode}`;

    const res = await fetch(endpoint, {
      method: isCreating ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: teamName.trim(),
        battleFormat,
        allowedTags: battleFormat === "LIMITED_CUP" ? allowedTags : [],
        bannedTags: battleFormat === "LIMITED_CUP" ? bannedTags : [],
        team: slots,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      return data.errors ?? [data.error ?? "Não foi possível salvar o time."];
    }

    setToast({
      type: "success",
      text: isCreating
        ? `Time "${teamName.trim()}" salvo na sua biblioteca!`
        : `Time "${teamName.trim()}" atualizado com sucesso!`,
    });
    setEditorMode(null);
    await loadData();
    return null;
  }

  async function handleDeleteTeam(team: SavedTeamItem) {
    if (team.isLocked) return;
    const confirmed = window.confirm(`Excluir o time "${team.name}"?`);
    if (!confirmed) return;

    const res = await fetch(`/api/saved-teams/${team.id}`, {
      method: "DELETE",
    });

    const data = await res.json();
    if (!res.ok) {
      setToast({
        type: "error",
        text: data.error ?? "Não foi possível excluir o time.",
      });
      return;
    }

    setToast({ type: "success", text: `Time "${team.name}" excluído.` });
    await loadData();
  }

  const megaRules = getFormatMegaRules(
    battleFormat,
    battleFormat === "LIMITED_CUP" ? bannedTags : []
  );

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-5">
          <div>
            <Link
              href="/"
              className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
            >
              ← Voltar para Table One
            </Link>
            <h1 className="mt-1 text-2xl font-bold">Meus Times Show 6</h1>
            <p className="text-sm text-zinc-400">
              Monte e salve seus times para usar rapidamente nos torneios.
            </p>
          </div>

          {!authRequired && editorMode === null && (
            <button
              type="button"
              onClick={openNewTeam}
              className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              + Novo Time
            </button>
          )}

          {editorMode !== null && (
            <button
              type="button"
              onClick={() => setEditorMode(null)}
              className="rounded-xl border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:border-zinc-500"
            >
              Cancelar edição
            </button>
          )}
        </header>

        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Carregando seus times...
          </div>
        ) : authRequired ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8 text-center space-y-4">
            <p className="text-zinc-300">
              Entre na sua conta para salvar, renomear e reutilizar seus times Show 6 nos torneios.
            </p>
            <div className="flex justify-center gap-3">
              <Link
                href="/login"
                className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950"
              >
                Entrar
              </Link>
              <Link
                href="/register"
                className="rounded-xl border border-zinc-700 px-5 py-2.5 text-sm font-semibold text-zinc-200"
              >
                Criar conta
              </Link>
            </div>
          </div>
        ) : editorMode !== null && catalog ? (
          <div className="space-y-5">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-7">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Nome do Time
                  </label>
                  <input
                    type="text"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Ex: GL Padrão - Temporada Atual"
                    maxLength={60}
                    className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="md:col-span-5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Meta / Modalidade
                    </label>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getBattleFormatBadgeClass(
                        battleFormat
                      )}`}
                    >
                      {BATTLE_FORMAT_META[battleFormat].label}
                    </span>
                  </div>
                  <select
                    value={battleFormat}
                    onChange={(e) =>
                      setBattleFormat(e.target.value as BattleFormatCode)
                    }
                    className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {BATTLE_FORMATS.map((code) => (
                      <option key={code} value={code}>
                        {BATTLE_FORMAT_META[code].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* REGRAS DE TAGS EXCLUSIVAS DA COPA TEMÁTICA */}
              {battleFormat === "LIMITED_CUP" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 border-t border-zinc-800 pt-4">
                  {/* TAGS PERMITIDAS */}
                  <div className="rounded-xl border border-emerald-500/25 bg-zinc-950/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setCupTagsExpanded((v) => !v)}
                        className="flex items-center gap-2 text-left text-xs font-bold text-emerald-300 hover:text-emerald-200"
                      >
                        <span>{cupTagsExpanded ? "▾" : "▸"}</span>
                        <span>
                          Pokémon Permitidos{" "}
                          <span className="font-normal text-zinc-500">
                            (opcional)
                          </span>
                        </span>
                        {allowedTags.length > 0 && (
                          <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                            {allowedTags.length}
                          </span>
                        )}
                      </button>

                      <div className="flex items-center gap-2.5">
                        {allowedTags.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setAllowedTags([])}
                            className="text-[11px] text-zinc-400 hover:text-zinc-200"
                          >
                            Limpar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCupTagsExpanded((v) => !v)}
                          className="text-[11px] text-zinc-400 hover:text-zinc-200"
                        >
                          {cupTagsExpanded ? "Minimizar" : "Expandir"}
                        </button>
                      </div>
                    </div>

                    {!cupTagsExpanded && allowedTags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {allowedTags.map((id) => (
                          <span
                            key={id}
                            className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-200"
                          >
                            {TAG_LABEL_MAP[id] ?? id}
                          </span>
                        ))}
                      </div>
                    )}

                    {cupTagsExpanded && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {TYPE_TAGS.map((t) => {
                            const active = allowedTags.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleAllowedTag(t.id)}
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                  active
                                    ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                                    : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600"
                                }`}
                              >
                                {t.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap gap-1.5 border-t border-zinc-800/80 pt-2">
                          {CATEGORY_TAGS.map((t) => {
                            const active = allowedTags.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleAllowedTag(t.id)}
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                  active
                                    ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                                    : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600"
                                }`}
                              >
                                {t.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* TAGS PROIBIDAS */}
                  <div className="rounded-xl border border-red-500/25 bg-zinc-950/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setCupTagsExpanded((v) => !v)}
                        className="flex items-center gap-2 text-left text-xs font-bold text-red-300 hover:text-red-200"
                      >
                        <span>{cupTagsExpanded ? "▾" : "▸"}</span>
                        <span>
                          Pokémon Proibidos{" "}
                          <span className="font-normal text-zinc-500">
                            (opcional)
                          </span>
                        </span>
                        {bannedTags.length > 0 && (
                          <span className="rounded-full bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-200">
                            {bannedTags.length}
                          </span>
                        )}
                      </button>

                      <div className="flex items-center gap-2.5">
                        {bannedTags.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setBannedTags([])}
                            className="text-[11px] text-zinc-400 hover:text-zinc-200"
                          >
                            Limpar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCupTagsExpanded((v) => !v)}
                          className="text-[11px] text-zinc-400 hover:text-zinc-200"
                        >
                          {cupTagsExpanded ? "Minimizar" : "Expandir"}
                        </button>
                      </div>
                    </div>

                    {!cupTagsExpanded && bannedTags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {bannedTags.map((id) => (
                          <span
                            key={id}
                            className="rounded-full border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] text-red-200"
                          >
                            {TAG_LABEL_MAP[id] ?? id}
                          </span>
                        ))}
                      </div>
                    )}

                    {cupTagsExpanded && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {TYPE_TAGS.map((t) => {
                            const active = bannedTags.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleBannedTag(t.id)}
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                  active
                                    ? "border-red-400 bg-red-500/20 text-red-200"
                                    : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600"
                                }`}
                              >
                                {t.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap gap-1.5 border-t border-zinc-800/80 pt-2">
                          {CATEGORY_TAGS.map((t) => {
                            const active = bannedTags.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleBannedTag(t.id)}
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                  active
                                    ? "border-red-400 bg-red-500/20 text-red-200"
                                    : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600"
                                }`}
                              >
                                {t.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <ShowSixBuilder
              key={editorKey}
              catalog={catalog}
              initialSlots={initialSlots}
              battleFormat={battleFormat}
              allowedTags={battleFormat === "LIMITED_CUP" ? allowedTags : []}
              bannedTags={battleFormat === "LIMITED_CUP" ? bannedTags : []}
              allowMegas={megaRules.allowMegas}
              maxMegasPerTeam={megaRules.maxMegasPerTeam}
              enforceSpeciesClause={true}
              submitLabel={
                editorMode === "new" ? "Salvar Novo Time" : "Salvar Alterações"
              }
              onSave={handleSaveTeam}
            />
          </div>
        ) : teams.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center space-y-3">
            <p className="text-zinc-300 font-medium">
              Você ainda não tem nenhum time Show 6 salvo.
            </p>
            <p className="text-sm text-zinc-500">
              Crie seu primeiro time agora para já deixá-lo pronto quando se inscrever nos torneios.
            </p>
            <button
              type="button"
              onClick={openNewTeam}
              className="mt-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Montar meu primeiro time
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {teams.map((team) => {
              const isExpanded = Boolean(expandedTeamIds[team.id]);

              return (
                <section
                  key={team.id}
                  className="rounded-2xl border border-zinc-800 bg-zinc-900/60 overflow-hidden"
                >
                  {/* PRÉVIA COMPACTA DO TIME */}
                  <div className="p-3.5 sm:p-4 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggleExpandTeam(team.id)}
                        className="flex flex-wrap items-center gap-2 text-left min-w-0 flex-1 group"
                      >
                        <span className="text-xs text-zinc-400 group-hover:text-emerald-300">
                          {isExpanded ? "▾" : "▸"}
                        </span>
                        <h2 className="text-base sm:text-lg font-bold text-zinc-100 truncate">
                          {team.name}
                        </h2>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getBattleFormatBadgeClass(
                            team.battleFormat
                          )}`}
                        >
                          {BATTLE_FORMAT_LABELS[team.battleFormat] ??
                            team.battleFormat}
                        </span>
                        {team.isLocked && (
                          <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                            🔒{" "}
                            {team.lockedByTournaments
                              .map((t) => t.name)
                              .join(", ")}
                          </span>
                        )}
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <button
                          type="button"
                          onClick={() => toggleExpandTeam(team.id)}
                          className="rounded-lg border border-zinc-700 bg-zinc-950/60 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-emerald-500/60"
                        >
                          {isExpanded ? "Recolher" : "Ver time"}
                        </button>
                        <button
                          type="button"
                          disabled={team.isLocked}
                          onClick={() => openEditTeam(team)}
                          className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-500 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => openDuplicateTeam(team)}
                          className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-500"
                        >
                          Duplicar
                        </button>
                        <button
                          type="button"
                          disabled={team.isLocked}
                          onClick={() => handleDeleteTeam(team)}
                          className="rounded-lg border border-red-500/40 px-2.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Excluir
                        </button>
                      </div>
                    </div>

                    {/* MINI-PRÉVIA DOS 6 SPRITES QUANDO RECOLHIDO */}
                    {!isExpanded && catalog && (
                      <button
                        type="button"
                        onClick={() => toggleExpandTeam(team.id)}
                        className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pt-0.5 text-left"
                      >
                        {team.pokemon.map((p) => {
                          const sp = speciesMap.get(p.speciesId);
                          return (
                            <div
                              key={p.slot}
                              title={sp?.name ?? p.speciesId}
                              className={`relative flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border bg-zinc-950/70 ${
                                p.isShadow
                                  ? "border-purple-500/50"
                                  : sp?.isMega
                                  ? "border-pink-500/50"
                                  : "border-zinc-800"
                              }`}
                            >
                              {sp?.spriteUrl && (
                                <img
                                  src={sp.spriteUrl}
                                  alt={sp.name}
                                  loading="lazy"
                                  className="h-7 w-7 sm:h-8 sm:w-8 object-contain"
                                />
                              )}
                            </div>
                          );
                        })}
                      </button>
                    )}
                  </div>

                  {/* VISUALIZAÇÃO COMPLETA EXPANDIDA */}
                  {isExpanded && (
                    <div className="border-t border-zinc-800/80 p-3 sm:p-5 space-y-3 bg-zinc-950/30">
                      {team.battleFormat === "LIMITED_CUP" &&
                        (team.allowedTags.length > 0 ||
                          team.bannedTags.length > 0) && (
                          <div className="flex flex-wrap gap-2 text-[11px]">
                            {team.allowedTags.length > 0 && (
                              <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
                                Permitidos:{" "}
                                {team.allowedTags
                                  .map((t) => TAG_LABEL_MAP[t] ?? t)
                                  .join(", ")}
                              </span>
                            )}
                            {team.bannedTags.length > 0 && (
                              <span className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-red-200">
                                Proibidos:{" "}
                                {team.bannedTags
                                  .map((t) => TAG_LABEL_MAP[t] ?? t)
                                  .join(", ")}
                              </span>
                            )}
                          </div>
                        )}

                      {catalog && (
                        <ShowSixTeamCard
                          slots={team.pokemon}
                          speciesMap={speciesMap}
                          movesMap={catalog.moves}
                          compact
                        />
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}