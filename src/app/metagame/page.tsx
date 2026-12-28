"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BATTLE_FORMAT_LABELS } from "@/lib/tournament-constants";

interface MovesetStat {
  key: string;
  fastMoveName: string;
  chargedMoveNames: string[];
  megaMoveName: string | null;
  count: number;
  pct: number;
}

interface PokemonMetaStat {
  speciesId: string;
  dex: number;
  name: string;
  spriteUrl: string | null;
  types: string[];
  isMega: boolean;
  shadowEligible: boolean;
  teamCount: number;
  usagePct: number;
  shadowCount: number;
  normalCount: number;
  shadowPct: number;
  normalPct: number;
  movesets: MovesetStat[];
}

interface MetagameResponse {
  sample: {
    teamsCount: number;
    tournamentsCount: number;
  };
  pokemon: PokemonMetaStat[];
  filters: {
    tournaments: Array<{
      id: string;
      name: string;
      slug: string;
      battleFormat: string;
      allowMegas: boolean;
    }>;
    leagues: Array<{ id: string; name: string; slug: string }>;
    seasons: Array<{ id: string; name: string }>;
  };
}

function MetagameContent() {
  const searchParams = useSearchParams();

  const [tournamentId, setTournamentId] = useState(
    searchParams.get("tournamentId") ?? ""
  );
  const [leagueId, setLeagueId] = useState(searchParams.get("leagueId") ?? "");
  const [seasonId, setSeasonId] = useState(searchParams.get("seasonId") ?? "");
  const [battleFormat, setBattleFormat] = useState(
    searchParams.get("battleFormat") ?? "ALL"
  );
  const [megaFilter, setMegaFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [data, setData] = useState<MetagameResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (tournamentId) qs.set("tournamentId", tournamentId);
      if (leagueId) qs.set("leagueId", leagueId);
      if (seasonId) qs.set("seasonId", seasonId);
      if (battleFormat !== "ALL") qs.set("battleFormat", battleFormat);
      if (megaFilter !== "ALL") qs.set("megaFilter", megaFilter);
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);

      const res = await fetch(`/api/metagame?${qs.toString()}`);
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [
    tournamentId,
    leagueId,
    seasonId,
    battleFormat,
    megaFilter,
    dateFrom,
    dateTo,
  ]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  function clearFilters() {
    setTournamentId("");
    setLeagueId("");
    setSeasonId("");
    setBattleFormat("ALL");
    setMegaFilter("ALL");
    setDateFrom("");
    setDateTo("");
    setSearch("");
  }

  const filteredPokemon = (data?.pokemon ?? []).filter((p) => {
    if (!search.trim()) return true;
    return p.name.toLowerCase().includes(search.trim().toLowerCase());
  });

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-6xl px-4 py-8 space-y-6">
        <header className="border-b border-zinc-800 pb-5 space-y-2">
          <Link
            href="/"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Voltar para Table One
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold">
            Estatísticas de Metagame
          </h1>
          <p className="text-sm text-zinc-400">
            Taxa de uso por Pokémon, proporção Shadow vs. Normal e distribuição normalizada de movesets por torneio, liga, modalidade ou período.
          </p>
        </header>

        {/* PAINEL DE FILTROS */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Filtros da Amostragem
            </h2>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs text-emerald-400 hover:underline"
            >
              Limpar filtros
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Torneio específico
              </label>
              <select
                value={tournamentId}
                onChange={(e) => {
                  setTournamentId(e.target.value);
                  if (e.target.value) setLeagueId("");
                }}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
              >
                <option value="">Todos os torneios</option>
                {(data?.filters.tournaments ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Liga
              </label>
              <select
                value={leagueId}
                onChange={(e) => {
                  setLeagueId(e.target.value);
                  if (e.target.value) setTournamentId("");
                }}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
              >
                <option value="">Todas as ligas</option>
                {(data?.filters.leagues ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Modalidade (BattleFormat)
              </label>
              <select
                value={battleFormat}
                onChange={(e) => setBattleFormat(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
              >
                <option value="ALL">Todas as modalidades</option>
                <option value="GREAT">Great League</option>
                <option value="ULTRA">Ultra League</option>
                <option value="MASTER">Master League</option>
                <option value="LIMITED_CUP">Copa Temática</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Regra de Megas
              </label>
              <select
                value={megaFilter}
                onChange={(e) => setMegaFilter(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
              >
                <option value="ALL">Com e sem Megas</option>
                <option value="NO_MEGA">Apenas torneios sem Megas</option>
                <option value="ONLY_MEGA">Apenas torneios com Megas</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(data?.filters.seasons.length ?? 0) > 0 && (
              <div>
                <label className="block text-[11px] font-medium text-zinc-400">
                  Temporada
                </label>
                <select
                  value={seasonId}
                  onChange={(e) => setSeasonId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
                >
                  <option value="">Todas as temporadas</option>
                  {(data?.filters.seasons ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Período — De
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Período — Até
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Buscar Pokémon na lista
              </label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ex: Ninetales, Sableye..."
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </section>

        {/* RESUMO DA AMOSTRAGEM */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
            <p className="text-xs text-emerald-200/80">
              Amostragem (Equipes Show 6)
            </p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-300">
              N = {data?.sample.teamsCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">Torneios na Amostra</p>
            <p className="mt-1 text-2xl font-bold">
              {data?.sample.tournamentsCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">Espécies Distintas Usadas</p>
            <p className="mt-1 text-2xl font-bold text-sky-300">
              {data?.pokemon.length ?? 0}
            </p>
          </div>
        </section>

        {/* RANKING DO METAGAME */}
        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Calculando estatísticas de metagame...
          </div>
        ) : filteredPokemon.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center space-y-2">
            <p className="text-zinc-300 font-medium">
              Nenhum time Show 6 encontrado para os filtros selecionados.
            </p>
            <p className="text-xs text-zinc-500">
              Inscreva times Show 6 em torneios para alimentar automaticamente o relatório de metagame.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredPokemon.map((p, idx) => {
              const isExpanded = expandedId === p.speciesId;
              const topMoveset = p.movesets[0];

              return (
                <div
                  key={p.speciesId}
                  className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 text-xs font-mono font-bold text-zinc-500">
                        #{idx + 1}
                      </span>
                      {p.spriteUrl && (
                        <img
                          src={p.spriteUrl}
                          alt={p.name}
                          className="h-12 w-12 object-contain shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-zinc-100">
                            {p.name}
                          </h3>
                          {p.isMega && (
                            <span className="rounded bg-pink-500/20 border border-pink-500/40 px-1.5 py-0.5 text-[10px] font-bold text-pink-200">
                              MEGA
                            </span>
                          )}
                        </div>
                        {topMoveset && (
                          <p className="text-xs text-zinc-400 truncate">
                            Principal ({topMoveset.pct}%):{" "}
                            <span className="text-zinc-200">
                              {topMoveset.fastMoveName} ·{" "}
                              {topMoveset.chargedMoveNames.join(" / ")}
                              {topMoveset.megaMoveName
                                ? ` · 🔒 ${topMoveset.megaMoveName}`
                                : ""}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="text-lg font-extrabold text-emerald-300">
                          {p.usagePct}%
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {p.teamCount} de {data?.sample.teamsCount} equipes
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId(isExpanded ? null : p.speciesId)
                        }
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:border-emerald-500"
                      >
                        {isExpanded
                          ? "Ocultar"
                          : `Movesets (${p.movesets.length})`}
                      </button>
                    </div>
                  </div>

                  {/* BARRA DE USO + PROPORÇÃO SHADOW VS NORMAL */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-zinc-400">
                        <span>Presença no Meta</span>
                        <span>{p.usagePct}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${Math.min(100, p.usagePct)}%` }}
                        />
                      </div>
                    </div>

                    {(p.shadowEligible || p.shadowCount > 0) && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-purple-300">
                            🔥 Shadow: {p.shadowPct}% ({p.shadowCount})
                          </span>
                          <span className="text-zinc-400">
                            Normal: {p.normalPct}% ({p.normalCount})
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-zinc-700 overflow-hidden flex">
                          <div
                            className="h-full bg-purple-500"
                            style={{ width: `${p.shadowPct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* DISTRIBUIÇÃO COMPLETA DE MOVESETS */}
                  {isExpanded && (
                    <div className="border-t border-zinc-800/80 pt-3 space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                        Distribuição de Movesets (normalizada)
                      </p>
                      <div className="space-y-2">
                        {p.movesets.map((ms) => (
                          <div
                            key={ms.key}
                            className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-medium text-zinc-200">
                                {ms.fastMoveName} ·{" "}
                                {ms.chargedMoveNames.join(" + ")}
                                {ms.megaMoveName && (
                                  <span className="ml-1.5 text-pink-300">
                                    + 🔒 {ms.megaMoveName}
                                  </span>
                                )}
                              </span>
                              <span className="font-mono text-emerald-300 font-semibold">
                                {ms.pct}% ({ms.count})
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                              <div
                                className="h-full bg-sky-400 rounded-full"
                                style={{ width: `${ms.pct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

export default function MetagamePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando estatísticas de metagame...
        </main>
      }
    >
      <MetagameContent />
    </Suspense>
  );
}