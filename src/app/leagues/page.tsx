"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

interface LeagueListItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  countryCode: string | null;
  region: string | null;
  tournamentCount: number;
  rankedPlayersCount: number;
}

export default function LeaguesPage() {
  const [leagues, setLeagues] = useState<LeagueListItem[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const loadLeagues = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/leagues");
      if (res.ok) {
        const json = await res.json();
        setLeagues(json.leagues ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLeagues();
  }, [loadLeagues]);

  const filteredLeagues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leagues;
    return leagues.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        (l.region?.toLowerCase().includes(q) ?? false) ||
        (l.countryCode?.toLowerCase().includes(q) ?? false)
    );
  }, [leagues, search]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-5">
        <header className="border-b border-zinc-800 pb-4 space-y-1">
          <h1 className="text-2xl font-bold">Ligas</h1>
          <p className="text-sm text-zinc-400">
            Confederações comunitárias que consolidam torneios, rankings e medalhas oficiais.
          </p>
        </header>

        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar liga por nome, região ou país..."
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

        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Carregando ligas...
          </div>
        ) : filteredLeagues.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center text-sm text-zinc-500">
            {search.trim()
              ? `Nenhuma liga encontrada para "${search.trim()}".`
              : "Nenhuma liga criada ainda."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredLeagues.map((lg) => (
              <Link
                key={lg.id}
                href={`/leagues/${lg.slug}`}
                className="block rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 transition hover:border-emerald-500/50 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-zinc-100 leading-snug">
                    {lg.name}
                  </h2>
                  {(lg.region || lg.countryCode) && (
                    <span className="shrink-0 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300">
                      {[lg.region, lg.countryCode].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>

                {lg.description && (
                  <p className="text-xs text-zinc-400 line-clamp-2">
                    {lg.description}
                  </p>
                )}

                <div className="flex items-center gap-4 pt-1 text-xs text-zinc-400">
                  <span>
                    Edições:{" "}
                    <strong className="text-zinc-200">
                      {lg.tournamentCount}
                    </strong>
                  </span>
                  <span>
                    Ranqueados:{" "}
                    <strong className="text-zinc-200">
                      {lg.rankedPlayersCount}
                    </strong>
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