"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { METAGAME_ENABLED } from "@/lib/feature-flags";
import { BATTLE_FORMATS, BATTLE_FORMAT_META } from "@/lib/battle-formats";

interface MovesetStat {
  key: string;
  fastMoveName: string;
  chargedMoveNames: string[];
  megaMoveName: string | null;
  count: number;
  pct: number;
}

interface PokemonStat {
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
  pokemon: PokemonStat[];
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

function MetagameDisabledNotice() {
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8 text-center space-y-4">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-xl">
            📊
          </span>
          <h1 className="text-xl font-bold text-zinc-100">
            Estatísticas de Metagame em Breve
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Esta seção está temporariamente desativada enquanto refinamos os
            relatórios de uso de Pokémon e movesets dos torneios concluídos.
          </p>
          <div className="pt-2">
            <Link
              href="/tournaments"
              className="inline-block rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
            >
              Ir para Torneios
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}

function MetagameContent() {
  const searchParams = useSearchParams();

  const [tournamentId, setTournamentId] = useState(
    () => searchParams.get("tournamentId") ?? ""
  );
  const [tournamentSlug] = useState(
    () => searchParams.get("tournament") ?? ""
  );
  const [leagueId, setLeagueId] = useState(
    () => searchParams.get("leagueId") ?? ""
  );
  const [seasonId, setSeasonId] = useState(
    () => searchParams.get("seasonId") ?? ""
  );
  const [battleFormat, setBattleFormat] = useState(
    () => searchParams.get("battleFormat") ?? "ALL"
  );
  const [megaFilter, setMegaFilter] = useState(
    () => searchParams.get("megaFilter") ?? "ALL"
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [data, setData] = useState<MetagameResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (tournamentId) qs.set("tournamentId", tournamentId);
      else if (tournamentSlug) qs.set("tournament", tournamentSlug);
      if (leagueId) qs.set("leagueId", leagueId);
      if (seasonId) qs.set("seasonId", seasonId);
      if (battleFormat !== "ALL") qs.set("battleFormat", battleFormat);
      if (megaFilter !== "ALL") qs.set("megaFilter", megaFilter);
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);

      const res = await fetch(`/api/metagame?${qs.toString()}`);
      if (res.ok) {
        const json: MetagameResponse = await res.json();
        setData(json);
        if (!tournamentId && tournamentSlug) {
          const matched = json.filters.tournaments.find(
            (t) => t.slug === tournamentSlug
          );
          if (matched) setTournamentId(matched.id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [
    tournamentId,
    tournamentSlug,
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

  function resetFilters() {
    setTournamentId("");
    setLeagueId("");
    setSeasonId("");
    setBattleFormat("ALL");
    setMegaFilter("ALL");
    setDateFrom("");
    setDateTo("");
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-6xl px-4 py-8 space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-800 pb-5">
          <div>
            <Link
              href="/tournaments"
              className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
            >
              ← Torneios
            </Link>
            <h1 className="mt-1 text-3xl font-extrabold">
              Estatísticas de Metagame
            </h1>
            <p className="text-sm text-zinc-400">
              Uso de Pokémon, proporção Shadow vs. Normal e distribuição exata de golpes nos times Show 6.
            </p>
          </div>

          {data && (
            <div className="flex gap-3 text-xs">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2">
                <p className="text-zinc-400">Amostra (N)</p>
                <p className="text-lg font-bold text-emerald-400">
                  {data.sample.teamsCount} times
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2">
                <p className="text-zinc-400">Torneios</p>
                <p className="text-lg font-bold text-zinc-100">
                  {data.sample.tournamentsCount}
                </p>
              </div>
            </div>
          )}
        </header>

        {/* FILTROS COMBINÁVEIS */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Modalidade
              </label>
              <select
                value={battleFormat}
                onChange={(e) => setBattleFormat(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs"
              >
                <option value="ALL">Todas as modalidades</option>
                {BATTLE_FORMATS.map((code) => (
                  <option key={code} value={code}>
                    {BATTLE_FORMAT_META[code].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Regra de Megas
              </label>
              <select
                value={megaFilter}
                onChange={(e) => setMegaFilter(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs"
              >
                <option value="ALL">Todos (Com e Sem Mega)</option>
                <option value="NO_MEGA">Apenas Sem Mega</option>
                <option value="ONLY_MEGA">Apenas Com Mega</option>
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
                  setTournamentId("");
                }}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs"
              >
                <option value="">Todas as ligas</option>
                {(data?.filters.leagues ?? []).map((lg) => (
                  <option key={lg.id} value={lg.id}>
                    {lg.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Torneio específico
              </label>
              <select
                value={tournamentId}
                onChange={(e) => setTournamentId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs"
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
                Temporada
              </label>
              <select
                value={seasonId}
                onChange={(e) => setSeasonId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs"
              >
                <option value="">Todas as temporadas</option>
                {(data?.filters.seasons ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Data inicial
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                Data final
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={resetFilters}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-500"
              >
                Limpar Filtros
              </button>
            </div>
          </div>
        </section>

        {/* RANKING DE POKÉMON */}
        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Calculando estatísticas de metagame...
          </div>
        ) : !data || data.pokemon.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-10 text-center text-sm text-zinc-500">
            Nenhum time Show 6 público encontrado para os filtros selecionados.
          </div>
        ) : (
          <section className="space-y-3">
            {data.pokemon.map((pk, idx) => (
              <div
                key={pk.speciesId}
                className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="w-7 text-center font-mono text-sm font-bold text-zinc-500">
                      #{idx + 1}
                    </span>

                    {pk.spriteUrl && (
                      <img
                        src={pk.spriteUrl}
                        alt={pk.name}
                        loading="lazy"
                        className="h-14 w-14 object-contain"
                      />
                    )}

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-zinc-100">
                          {pk.name}
                        </h2>
                        {pk.isMega && (
                          <span className="rounded bg-pink-500/20 border border-pink-400/40 px-1.5 py-0.5 text-[10px] font-bold text-pink-200">
                            MEGA
                          </span>
                        )}
                        <span className="text-[11px] uppercase text-zinc-500">
                          {pk.types.join(" / ")}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                        <span>
                          Presente em{" "}
                          <strong className="text-emerald-300">
                            {pk.usagePct}%
                          </strong>{" "}
                          dos times ({pk.teamCount}/{data.sample.teamsCount})
                        </span>

                        {pk.shadowEligible && !pk.isMega && (
                          <span>
                            ·{" "}
                            <strong className="text-purple-300">
                              {pk.shadowPct}% Shadow
                            </strong>{" "}
                            ({pk.shadowCount}) /{" "}
                            <strong className="text-zinc-200">
                              {pk.normalPct}% Normal
                            </strong>{" "}
                            ({pk.normalCount})
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* BARRA DE USO */}
                  <div className="w-full sm:w-44 space-y-1">
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${Math.min(100, pk.usagePct)}%` }}
                      />
                    </div>
                    {pk.shadowEligible && !pk.isMega && (
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full bg-purple-500"
                          style={{ width: `${pk.shadowPct}%` }}
                          title={`Shadow: ${pk.shadowPct}%`}
                        />
                        <div
                          className="h-full bg-zinc-400"
                          style={{ width: `${pk.normalPct}%` }}
                          title={`Normal: ${pk.normalPct}%`}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* DISTRIBUIÇÃO DE MOVESETS */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-zinc-800/80">
                  {pk.movesets.map((ms) => (
                    <div
                      key={ms.key}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-200 truncate">
                          ⚡ {ms.fastMoveName}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          • {ms.chargedMoveNames.join(" + ")}
                        </p>
                        {ms.megaMoveName && (
                          <p className="text-[11px] font-semibold text-pink-300 truncate">
                            🔒 {ms.megaMoveName}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right font-mono">
                        <p className="font-bold text-emerald-300">{ms.pct}%</p>
                        <p className="text-[10px] text-zinc-500">{ms.count}x</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}

export default function MetagamePage() {
  if (!METAGAME_ENABLED) {
    return <MetagameDisabledNotice />;
  }

  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando estatísticas...
        </main>
      }
    >
      <MetagameContent />
    </Suspense>
  );
}