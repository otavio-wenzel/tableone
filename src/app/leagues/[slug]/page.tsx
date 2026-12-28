"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AwardBadge } from "@/components/AwardBadge";
import type { BestAwardBadge } from "@/lib/awards-constants";
import {
  BATTLE_FORMAT_LABELS,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";

interface LeagueDetailData {
  league: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    countryCode: string | null;
    region: string | null;
  };
  viewer: {
    authenticated: boolean;
    adminRole: "MASTER" | "ADMIN" | null;
  };
  standings: Array<{
    id: string;
    rank: number | null;
    displayName: string;
    profileNick: string | null;
    bestAward: BestAwardBadge | null;
    points: number;
    wins: number;
    losses: number;
    tournamentsPlayed: number;
  }>;
  tournaments: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    mode: string;
    battleFormat: string;
    isHybridFormat: boolean;
    allowMegas: boolean;
  }>;
}

function LeagueDetailContent() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [data, setData] = useState<LeagueDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadLeague = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/leagues/${slug}`);
      if (!res.ok) {
        setData(null);
        return;
      }
      setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadLeague();
  }, [loadLeague]);

  async function handleAdminAction(
    action: "recalculate_standings" | "award_podium"
  ) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/leagues/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: json.error ?? "Erro na operação." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Atualizado!" });
      await loadLeague();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando liga...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Liga não encontrada.</p>
        <Link href="/leagues" className="text-emerald-400 underline text-sm">
          Voltar para ligas
        </Link>
      </main>
    );
  }

  const { league, viewer, standings, tournaments } = data;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-6xl px-4 py-8 space-y-6">
        <header className="border-b border-zinc-800 pb-5 space-y-3">
          <Link
            href="/leagues"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Todas as Ligas
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-3xl font-extrabold">{league.name}</h1>
              {league.description && (
                <p className="mt-1 text-sm text-zinc-400">{league.description}</p>
              )}
            </div>

            {viewer.adminRole && (
              <div className="flex flex-wrap gap-2">
                <Link
                  href={`/tournaments/new?leagueId=${league.id}`}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  + Nova Edição de Torneio
                </Link>
                <Link
                href={`/metagame?leagueId=${league.id}`}
                className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
                >
                📊 Metagame da Liga
                </Link>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAdminAction("recalculate_standings")}
                  className="rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-40"
                >
                  🔄 Recalcular Ranking
                </button>
                <button
                  type="button"
                  disabled={busy || standings.length === 0}
                  onClick={() => handleAdminAction("award_podium")}
                  className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                >
                  👑 Premiar Top 4 da Liga
                </button>
              </div>
            )}
          </div>
        </header>

        {notice && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm ${
              notice.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-red-500/40 bg-red-500/10 text-red-300"
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* RANKING CONSOLIDADO DA LIGA */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">Ranking Geral da Liga</h2>
            <span className="text-[11px] text-zinc-400">
              Pontuação: 3 pts/vitória + bônus de pódio (1º +10 · 2º +6 · 3º +4 · 4º +2)
            </span>
          </div>

          {standings.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Ainda não há resultados consolidados nesta liga. Crie e finalize a primeira edição de torneio!
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-zinc-400 uppercase">
                <tr>
                  <th className="py-2 pr-3">Pos</th>
                  <th className="py-2 pr-3">Competidor</th>
                  <th className="py-2 pr-3">Pontos</th>
                  <th className="py-2 pr-3">V–D</th>
                  <th className="py-2">Edições</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {standings.map((row) => (
                  <tr key={row.id} className="text-zinc-200">
                    <td className="py-2.5 pr-3 font-mono font-bold text-zinc-400">
                      #{row.rank}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5">
                        {row.profileNick ? (
                          <Link
                            href={`/players/${encodeURIComponent(row.profileNick)}`}
                            className="font-semibold text-zinc-100 hover:text-emerald-300"
                          >
                            {row.displayName}
                          </Link>
                        ) : (
                          <span className="font-semibold">{row.displayName}</span>
                        )}
                        <AwardBadge award={row.bestAward} />
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-emerald-300">
                      {row.points}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">
                      {row.wins}–{row.losses}
                    </td>
                    <td className="py-2.5 font-mono text-zinc-400">
                      {row.tournamentsPlayed}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* EDIÇÕES DE TORNEIOS DA LIGA */}
        <section className="space-y-3">
          <h2 className="text-base font-bold">
            Edições de Torneios ({tournaments.length})
          </h2>

          {tournaments.length === 0 ? (
            <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
              Nenhum torneio vinculado a esta liga ainda.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {tournaments.map((t) => (
                <Link
                  key={t.id}
                  href={`/tournaments/${t.slug}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 hover:border-emerald-500/50"
                >
                  <div>
                    <p className="font-bold text-zinc-100">{t.name}</p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {t.isHybridFormat
                        ? "Equipes Híbrido"
                        : BATTLE_FORMAT_LABELS[t.battleFormat] ?? t.battleFormat}
                      {t.allowMegas ? " · Mega" : ""}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-300">
                    {TOURNAMENT_STATUS_LABELS[t.status] ?? t.status}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function LeagueDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando liga...
        </main>
      }
    >
      <LeagueDetailContent />
    </Suspense>
  );
}