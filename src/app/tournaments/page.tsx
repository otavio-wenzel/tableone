"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BATTLE_FORMAT_LABELS,
  getBattleFormatBadgeClass,
  STAGE_FORMAT_LABELS,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";

interface TournamentListItem {
  id: string;
  leagueId: string | null;
  league: {
    id: string;
    name: string;
    slug: string;
  } | null;
  name: string;
  slug: string;
  status: string;
  mode: string;
  registrationMode: string;
  battleFormat: string;
  isHybridFormat: boolean;
  allowMegas: boolean;
  requireShowSix: boolean;
  isAtomic: boolean;
  roundDurationMinutes: number;
  maxParticipants: number | null;
  participantCount: number;
  isRegistered?: boolean;
  primaryStageFormat: string | null;
  createdAt?: string;
}

type PublicStatusFilter = "all" | "open" | "in_progress" | "finished";
type SortOption = "recent" | "meta" | "league" | "participants";

function getMetaSortLabel(t: TournamentListItem): string {
  if (t.isHybridFormat) return "Híbrido";
  return BATTLE_FORMAT_LABELS[t.battleFormat] ?? t.battleFormat;
}

export default function TournamentsPage() {
  const [tournaments, setTournaments] = useState<TournamentListItem[]>([]);
  const [authenticated, setAuthenticated] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PublicStatusFilter>("all");
  const [onlyRegistered, setOnlyRegistered] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>("recent");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/tournaments")
      .then((r) => r.json())
      .then((d) => {
        setTournaments(d.tournaments ?? []);
        setAuthenticated(Boolean(d.authenticated));
      })
      .finally(() => setLoading(false));
  }, []);

  const publicTournaments = useMemo(
    () => tournaments.filter((t) => t.status !== "DRAFT"),
    [tournaments]
  );

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = publicTournaments.filter((t) => {
      if (onlyRegistered && !t.isRegistered) return false;
      if (statusFilter === "open" && t.status !== "REGISTRATION_OPEN") {
        return false;
      }
      if (statusFilter === "in_progress" && t.status !== "IN_PROGRESS") {
        return false;
      }
      if (
        statusFilter === "finished" &&
        t.status !== "COMPLETED" &&
        t.status !== "CANCELLED"
      ) {
        return false;
      }
      if (
        q &&
        !t.name.toLowerCase().includes(q) &&
        !(t.league?.name.toLowerCase().includes(q) ?? false)
      ) {
        return false;
      }
      return true;
    });

    const getTime = (t: TournamentListItem) =>
      t.createdAt ? new Date(t.createdAt).getTime() : 0;

    return [...list].sort((a, b) => {
      if (sortBy === "meta") {
        const cmp = getMetaSortLabel(a).localeCompare(
          getMetaSortLabel(b),
          "pt-BR"
        );
        if (cmp !== 0) return cmp;
        return getTime(b) - getTime(a);
      }

      if (sortBy === "league") {
        // Torneios sem liga ficam sempre ao final
        const aHas = Boolean(a.league);
        const bHas = Boolean(b.league);
        if (aHas !== bHas) return aHas ? -1 : 1;
        if (a.league && b.league) {
          const cmp = a.league.name.localeCompare(b.league.name, "pt-BR");
          if (cmp !== 0) return cmp;
        }
        return getTime(b) - getTime(a);
      }

      if (sortBy === "participants") {
        if (b.participantCount !== a.participantCount) {
          return b.participantCount - a.participantCount;
        }
        return getTime(b) - getTime(a);
      }

      // Padrão: mais recentes primeiro
      return getTime(b) - getTime(a);
    });
  }, [publicTournaments, search, statusFilter, onlyRegistered, sortBy]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-5">
        <header className="border-b border-zinc-800 pb-4 space-y-1">
          <h1 className="text-2xl font-bold">Torneios</h1>
          <p className="text-sm text-zinc-400">
            Encontre torneios abertos, acompanhe chaves ao vivo e consulte resultados encerrados.
          </p>
        </header>

        <div className="space-y-3">
          <div className="relative">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar torneio ou liga por nome..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            {search.trim().length > 0 && (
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

          {/* ABAS DE STATUS + TOGGLE "INSCRITO" + ORDENAÇÃO */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { id: "all" as const, label: "Todos" },
                { id: "open" as const, label: "Inscrições Abertas" },
                { id: "in_progress" as const, label: "Em Andamento" },
                { id: "finished" as const, label: "Encerrados" },
              ].map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                        : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {authenticated && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={onlyRegistered}
                  onClick={() => setOnlyRegistered((v) => !v)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    onlyRegistered
                      ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                      : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  }`}
                >
                  <span>Inscrito</span>
                  <span
                    className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                      onlyRegistered ? "bg-emerald-500" : "bg-zinc-700"
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-zinc-950 transition-transform ${
                        onlyRegistered ? "translate-x-3.5" : "translate-x-0.5"
                      }`}
                    />
                  </span>
                </button>
              )}

              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="tournaments-sort"
                  className="text-[11px] text-zinc-500 hidden sm:inline"
                >
                  Ordenar:
                </label>
                <select
                  id="tournaments-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="recent">Mais recentes</option>
                  <option value="meta">Meta</option>
                  <option value="league">Liga</option>
                  <option value="participants">Mais inscritos</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Carregando torneios...
          </div>
        ) : filteredAndSorted.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center text-sm text-zinc-500">
            {onlyRegistered
              ? "Você ainda não está inscrito em nenhum torneio neste filtro."
              : search.trim()
              ? `Nenhum torneio encontrado para "${search.trim()}".`
              : "Nenhum torneio disponível neste filtro."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredAndSorted.map((t) => (
              <Link
                key={t.id}
                href={`/tournaments/${t.slug}`}
                className={`block rounded-2xl border p-4 sm:p-5 transition hover:border-emerald-500/50 ${
                  t.isRegistered
                    ? "border-emerald-500/40 bg-emerald-500/[0.04]"
                    : "border-zinc-800 bg-zinc-900/60"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base sm:text-lg font-bold text-zinc-100 leading-snug">
                    {t.name}
                  </h2>
                  <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                    {TOURNAMENT_STATUS_LABELS[t.status] ?? t.status}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  {t.league ? (
                    <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200 max-w-full truncate">
                      👑 {t.league.name}
                    </span>
                  ) : (
                    <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-400">
                      Avulso
                    </span>
                  )}

                  <span
                    className={`rounded-full border px-2 py-0.5 font-semibold ${getBattleFormatBadgeClass(
                      t.battleFormat
                    )}`}
                  >
                    {t.isHybridFormat
                      ? "Híbrido"
                      : BATTLE_FORMAT_LABELS[t.battleFormat] ?? t.battleFormat}
                  </span>

                  {t.primaryStageFormat && (
                    <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-300">
                      {STAGE_FORMAT_LABELS[t.primaryStageFormat]}
                    </span>
                  )}

                  {t.requireShowSix ? (
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-200">
                      Com Show 6
                    </span>
                  ) : (
                    <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-400">
                      Sem Show 6
                    </span>
                  )}

                  {t.isAtomic && (
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-amber-300">
                      ⚡ Atômico ({t.roundDurationMinutes} min)
                    </span>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between text-xs text-zinc-400">
                  <div className="flex items-center gap-2">
                    <span>
                      Inscritos:{" "}
                      <strong className="text-zinc-200">
                        {t.participantCount}
                        {t.maxParticipants ? `/${t.maxParticipants}` : ""}
                      </strong>
                    </span>
                    {t.isRegistered && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        ✔ Inscrito
                      </span>
                    )}
                  </div>
                  <span className="font-semibold text-zinc-300">
                    {t.mode === "TEAM" ? "Esquadrões" : "Solo"}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}