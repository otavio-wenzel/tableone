"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AwardBadge } from "@/components/AwardBadge";
import { CountryBadge } from "@/components/CountryBadge";
import { SquadTagBadge } from "@/components/SquadTagBadge";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import type { BestAwardBadge } from "@/lib/awards-constants";
import {
  BATTLE_FORMAT_LABELS,
  getBattleFormatBadgeClass,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";

interface PrimarySquadRef {
  teamId: string;
  tag: string;
  name: string;
}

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
    canSeeMasterRole: boolean;
    isMember: boolean;
    viaTournament: boolean;
  };
  standings: Array<{
    id: string;
    rank: number | null;
    teamTag: string | null;
    primarySquad?: PrimarySquadRef | null;
    displayName: string;
    profileNick: string | null;
    countryCode: string | null;
    bestAward: BestAwardBadge | null;
    points: number;
    wins: number;
    losses: number;
    tournamentsPlayed: number;
  }>;
  members: Array<{
    playerId: string;
    displayNick: string;
    countryCode: string | null;
    primarySquad?: PrimarySquadRef | null;
    viaTournament: boolean;
    joinedAt: string;
    bestAward: BestAwardBadge | null;
  }>;
  membersCount: number;
  admins: Array<{
    displayNick: string;
    countryCode: string | null;
    role: "MASTER" | "ADMIN";
    isSelf: boolean;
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

type PublicLeagueTab = "standings" | "tournaments" | "community";

function LeagueDetailContent() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [data, setData] = useState<LeagueDetailData | null>(null);
  const [activeTab, setActiveTab] = useState<PublicLeagueTab>("standings");
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const clearToast = useCallback(() => setToast(null), []);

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

  async function handleJoinLeague() {
    setJoining(true);
    try {
      const res = await fetch(`/api/leagues/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join_league" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Não foi possível participar da liga.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? "Você agora participa desta liga!",
      });
      await loadLeague();
    } finally {
      setJoining(false);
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

  const { league, viewer, standings, members, membersCount, admins, tournaments } =
    data;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 space-y-5">
        <header className="border-b border-zinc-800 pb-5 space-y-3">
          <Link
            href="/leagues"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Todas as Ligas
          </Link>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-extrabold">
                  {league.name}
                </h1>
                <CountryBadge countryCode={league.countryCode} />
                {league.region && (
                  <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300">
                    {league.region}
                  </span>
                )}
              </div>
              {league.description && (
                <p className="text-sm text-zinc-400 max-w-2xl">
                  {league.description}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {viewer.adminRole && (
                <OrgContextButton targetHref={`/org/leagues/${league.slug}`} />
              )}

              {viewer.authenticated ? (
                viewer.isMember ? (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200">
                    ✔ Participante
                    {viewer.viaTournament && (
                      <span className="text-[10px] font-normal text-emerald-300/80">
                        (via torneio)
                      </span>
                    )}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={joining}
                    onClick={handleJoinLeague}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    {joining ? "Conectando..." : "+ Participar da Liga"}
                  </button>
                )
              ) : (
                <Link
                  href="/login"
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                >
                  Entrar para participar
                </Link>
              )}
            </div>
          </div>
        </header>

        {/* ABAS DA LIGA */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {[
            { id: "standings" as const, label: `Ranking (${standings.length})` },
            {
              id: "tournaments" as const,
              label: `Torneios (${tournaments.length})`,
            },
            {
              id: "community" as const,
              label: `Comunidade (${membersCount})`,
            },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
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

        {/* ABA 1: RANKING */}
        {activeTab === "standings" && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold">Ranking Geral da Liga</h2>
              <span className="text-[11px] text-zinc-400">
                Atualizado automaticamente ao finalizar torneios (3 pts/vitória + pódio)
              </span>
            </div>

            {standings.length === 0 ? (
              <p className="text-sm text-zinc-500">
                Ainda não há resultados consolidados nesta liga.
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
                          ) : row.teamTag ? (
                            <Link
                              href={`/squads/${encodeURIComponent(row.teamTag)}`}
                              className="font-semibold text-zinc-100 hover:text-emerald-300"
                            >
                              {row.displayName}
                            </Link>
                          ) : (
                            <span className="font-semibold">
                              {row.displayName}
                            </span>
                          )}
                          <CountryBadge countryCode={row.countryCode} />
                          {row.primarySquad && (
                            <SquadTagBadge
                              tag={row.primarySquad.tag}
                              name={row.primarySquad.name}
                            />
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
        )}

        {/* ABA 2: TORNEIOS */}
        {activeTab === "tournaments" && (
          <section className="space-y-3">
            {tournaments.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">
                Nenhum torneio vinculado a esta liga ainda.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {tournaments.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tournaments/${t.slug}`}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 hover:border-emerald-500/50 transition"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <p className="font-bold text-zinc-100 truncate">
                        {t.name}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={`rounded-full border px-2 py-0.5 font-semibold ${getBattleFormatBadgeClass(
                            t.battleFormat
                          )}`}
                        >
                          {t.isHybridFormat
                            ? "Híbrido"
                            : BATTLE_FORMAT_LABELS[t.battleFormat] ??
                              t.battleFormat}
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-300">
                      {TOURNAMENT_STATUS_LABELS[t.status] ?? t.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ABA 3: COMUNIDADE */}
        {activeTab === "community" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-8 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold">
                  Participantes ({membersCount})
                </h2>
                <span className="text-[11px] text-zinc-500">
                  Registro comunitário permanente
                </span>
              </div>

              {members.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  Nenhum participante registrado ainda.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
                  {members.map((m) => (
                    <div
                      key={m.playerId}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                    >
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/players/${encodeURIComponent(m.displayNick)}`}
                          className="font-semibold text-zinc-100 hover:text-emerald-300"
                        >
                          {m.displayNick}
                        </Link>
                        <CountryBadge countryCode={m.countryCode} />
                        {m.primarySquad && (
                          <SquadTagBadge
                            tag={m.primarySquad.tag}
                            name={m.primarySquad.name}
                          />
                        )}
                        <AwardBadge award={m.bestAward} />
                      </div>
                      <span className="text-[11px] text-zinc-500">
                        {m.viaTournament ? "Via torneio" : "Membro da comunidade"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="lg:col-span-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3 h-fit">
              <h2 className="text-base font-bold">
                Organizadores ({admins.length})
              </h2>
              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
                {admins.map((a, idx) => {
                  const showMaster = viewer.canSeeMasterRole && a.role === "MASTER";
                  return (
                    <div
                      key={`${a.displayNick}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Link
                          href={`/players/${encodeURIComponent(a.displayNick)}`}
                          className="font-medium text-zinc-100 hover:text-emerald-300 truncate"
                        >
                          {a.displayNick}
                        </Link>
                        <CountryBadge countryCode={a.countryCode} />
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          showMaster
                            ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                            : "border-sky-400/40 bg-sky-500/15 text-sky-200"
                        }`}
                      >
                        {showMaster ? "MASTER" : "ADMIN"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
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