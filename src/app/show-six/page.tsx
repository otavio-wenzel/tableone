"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ShowSixBuilder,
  createEmptySlots,
  type CatalogMove,
  type CatalogSpecies,
  type SlotDraft,
} from "@/components/ShowSixBuilder";
import { ShowSixTeamCard } from "@/components/ShowSixTeamCard";

type BattleFormat = "GREAT" | "ULTRA" | "MASTER" | "LIMITED_CUP";

interface SavedTeamItem {
  id: string;
  name: string;
  battleFormat: BattleFormat;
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

const FORMAT_LABELS: Record<BattleFormat, string> = {
  GREAT: "Great League",
  ULTRA: "Ultra League",
  MASTER: "Master League",
  LIMITED_CUP: "Copa Temática",
};

export default function MyShowSixTeamsPage() {
  const [catalog, setCatalog] = useState<{
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null>(null);
  const [teams, setTeams] = useState<SavedTeamItem[]>([]);
  const [authRequired, setAuthRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Estado do editor (null = lista, "new" = criar, string = editar id)
  const [editorMode, setEditorMode] = useState<null | "new" | string>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [teamName, setTeamName] = useState("");
  const [battleFormat, setBattleFormat] = useState<BattleFormat>("GREAT");
  const [allowMegas, setAllowMegas] = useState(true);
  const [initialSlots, setInitialSlots] = useState<SlotDraft[]>(createEmptySlots);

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
    setFeedback(null);
    setTeamName("");
    setBattleFormat("GREAT");
    setAllowMegas(true);
    setInitialSlots(createEmptySlots());
    setEditorMode("new");
    setEditorKey((k) => k + 1);
  }

  function openEditTeam(team: SavedTeamItem) {
    if (team.isLocked) return;
    setFeedback(null);
    setTeamName(team.name);
    setBattleFormat(team.battleFormat);
    setAllowMegas(true);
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
    setFeedback(null);
    setTeamName(`${team.name} (Cópia)`);
    setBattleFormat(team.battleFormat);
    setAllowMegas(true);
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

  async function handleDeleteTeam(team: SavedTeamItem) {
    if (team.isLocked) return;
    const confirmed = window.confirm(`Excluir o time "${team.name}"?`);
    if (!confirmed) return;

    const res = await fetch(`/api/saved-teams/${team.id}`, {
      method: "DELETE",
    });

    const rawText = await res.text();
    let data: { error?: string } = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      setFeedback(`Erro HTTP ${res.status} ao tentar excluir o time.`);
      return;
    }

    if (!res.ok) {
      setFeedback(data.error ?? "Não foi possível excluir o time.");
      return;
    }

    setFeedback(`Time "${team.name}" excluído.`);
    await loadData();
  }

  async function handleSaveTeam(
    payload: Array<{
      slot: number;
      speciesId: string;
      isShadow: boolean;
      fastMoveId: string;
      chargedMove1Id: string;
      chargedMove2Id: string | null;
    }>
  ) {
    if (teamName.trim().length < 2) {
      return {
        ok: false,
        errors: ["Informe um nome com pelo menos 2 caracteres para o time."],
      };
    }

    const isEditing = editorMode && editorMode !== "new";
    const url = isEditing
      ? `/api/saved-teams/${editorMode}`
      : "/api/saved-teams";
    const method = isEditing ? "PUT" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: teamName.trim(),
        battleFormat,
        team: payload,
      }),
    });

    const rawText = await res.text();
    let data: { errors?: string[]; error?: string } = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      return {
        ok: false,
        errors: [`Erro HTTP ${res.status} ao comunicar com ${url}.`],
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        errors: data.errors ?? [data.error ?? `Erro HTTP ${res.status} ao salvar o time.`],
      };
    }

    setEditorMode(null);
    setFeedback(
      isEditing
        ? `Time "${teamName.trim()}" atualizado com sucesso!`
        : `Time "${teamName.trim()}" salvo na sua biblioteca!`
    );
    await loadData();
    return { ok: true };
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-6xl px-4 py-8 space-y-6">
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
              Monte e salve suas equipes para usar rapidamente em torneios de Great, Ultra ou Master League.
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

        {feedback && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            {feedback}
          </div>
        )}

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
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
              <div className="md:col-span-6">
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

              <div className="md:col-span-3">
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Modalidade
                </label>
                <select
                  value={battleFormat}
                  onChange={(e) =>
                    setBattleFormat(e.target.value as BattleFormat)
                  }
                  className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="GREAT">Great League</option>
                  <option value="ULTRA">Ultra League</option>
                  <option value="MASTER">Master League</option>
                  <option value="LIMITED_CUP">Copa Temática</option>
                </select>
              </div>

              <div className="md:col-span-3 flex items-end">
                <label className="flex w-full items-center gap-2.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowMegas}
                    onChange={(e) => setAllowMegas(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                  <span>Incluir Megas</span>
                </label>
              </div>
            </div>

            <ShowSixBuilder
              key={editorKey}
              catalog={catalog}
              initialSlots={initialSlots}
              allowMegas={allowMegas}
              maxMegasPerTeam={allowMegas ? 1 : 0}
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
          <div className="space-y-5">
            {teams.map((team) => (
              <section
                key={team.id}
                className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-lg font-bold text-zinc-100">
                      {team.name}
                    </h2>
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                      {FORMAT_LABELS[team.battleFormat]}
                    </span>
                    {team.isLocked && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                        🔒 Travado em:{" "}
                        {team.lockedByTournaments.map((t) => t.name).join(", ")}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={team.isLocked}
                      onClick={() => openEditTeam(team)}
                      className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-500 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => openDuplicateTeam(team)}
                      className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-500"
                    >
                      Duplicar
                    </button>
                    <button
                      type="button"
                      disabled={team.isLocked}
                      onClick={() => handleDeleteTeam(team)}
                      className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Excluir
                    </button>
                  </div>
                </div>

                {catalog && (
                  <ShowSixTeamCard
                    slots={team.pokemon}
                    speciesMap={speciesMap}
                    movesMap={catalog.moves}
                    compact
                  />
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}