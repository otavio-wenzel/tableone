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
  primaryStageFormat: string | null;
}

type PublicStatusFilter = "all" | "open" | "in_progress" | "finished";

export default function TournamentsPage() {
  const [tournaments, setTournaments] = useState<TournamentListItem[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PublicStatusFilter>("all");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/tournaments")
      .then((r) => r.json())
      .then((d) => setTournaments(d.tournaments ?? []))
      .finally(() => setLoading(false));
  }, []);

  const publicTournaments = useMemo(
    () => tournaments.filter((t) => t.status !== "DRAFT"),
    [tournaments]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return publicTournaments.filter((t) => {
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
  }, [publicTournaments, search, statusFilter]);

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

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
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
                  className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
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
        </div>

        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Carregando torneios...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center text-sm text-zinc-500">
            {search.trim()
              ? `Nenhum torneio encontrado para "${search.trim()}".`
              : "Nenhum torneio disponível neste filtro."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filtered.map((t) => (
              <Link
                key={t.id}
                href={`/tournaments/${t.slug}`}
                className="block rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 transition hover:border-emerald-500/50"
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
                      ? "Híbrido (Esquadrões)"
                      : BATTLE_FORMAT_LABELS[t.battleFormat] ?? t.battleFormat}
                  </span>
                  {t.primaryStageFormat && (
                    <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-300">
                      {STAGE_FORMAT_LABELS[t.primaryStageFormat]}
                    </span>
                  )}
                  {t.isAtomic && (
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-amber-300">
                      ⚡ Atômico ({t.roundDurationMinutes} min)
                    </span>
                  )}
                  {!t.requireShowSix && (
                    <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-400">
                      Sem Show 6
                    </span>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    Inscritos:{" "}
                    <strong className="text-zinc-200">
                      {t.participantCount}
                      {t.maxParticipants ? `/${t.maxParticipants}` : ""}
                    </strong>
                  </span>
                  <span>
                    {t.mode === "TEAM"
                      ? "Esquadrões"
                      : t.registrationMode === "MANUAL_ONLY"
                      ? "Inscrição Manual"
                      : "Inscrição Aberta"}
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