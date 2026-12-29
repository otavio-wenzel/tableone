"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AwardBadge } from "@/components/AwardBadge";
import { CountryBadge } from "@/components/CountryBadge";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import type { BestAwardBadge } from "@/lib/awards-constants";
import { TOURNAMENT_STATUS_LABELS } from "@/lib/tournament-constants";

interface SquadDetailData {
  team: {
    id: string;
    name: string;
    tag: string;
    description: string | null;
    countryCode: string | null;
    logoUrl: string | null;
  };
  viewer: {
    authenticated: boolean;
    role: "MASTER" | "ADMIN" | "MEMBER" | null;
    isCaptain: boolean;
    canSeeStaffRoles: boolean;
    canSeeMasterRole: boolean;
    hasPendingInvite: boolean;
  };
  stats: {
    tournamentsPlayed: number;
    wins: number;
    losses: number;
  };
  members: Array<{
    playerId: string;
    displayNick: string;
    countryCode: string | null;
    role: "MASTER" | "ADMIN" | "MEMBER" | null;
    isCaptain: boolean;
    bestAward: BestAwardBadge | null;
  }>;
  history: Array<{
    tournamentId: string;
    name: string;
    slug: string;
    status: string;
    finalPlacement: number | null;
  }>;
}

type MemberSquadTab = "overview" | "roster" | "history";

function SquadDetailContent() {
  const params = useParams<{ tag: string }>();
  const tag = params.tag;

  const [data, setData] = useState<SquadDetailData | null>(null);
  const [activeTab, setActiveTab] = useState<MemberSquadTab>("overview");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const clearToast = useCallback(() => setToast(null), []);

  const loadSquad = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/squads/${encodeURIComponent(tag)}`);
      if (!res.ok) {
        setData(null);
        return;
      }
      setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [tag]);

  useEffect(() => {
    loadSquad();
  }, [loadSquad]);

  async function sendPlayerAction(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/squads/${encodeURIComponent(tag)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro na operação." });
        return;
      }
      setToast({ type: "success", text: json.message ?? "Atualizado!" });
      await loadSquad();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando esquadrão...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Esquadrão não encontrado.</p>
        <Link href="/squads" className="text-emerald-400 underline text-sm">
          Voltar para esquadrões
        </Link>
      </main>
    );
  }

  const { team, viewer, stats, members, history } = data;
  const isMember = Boolean(viewer.role);
  const hasAdminAccess = viewer.role === "MASTER" || viewer.role === "ADMIN";

  const renderRosterList = () => (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3.5">
      <h2 className="text-base font-bold">Elenco Ativo ({members.length})</h2>

      <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
        {members.map((m) => {
          const showMaster = viewer.canSeeMasterRole && m.role === "MASTER";
          const showAdmin = viewer.canSeeStaffRoles && m.role === "ADMIN";
          return (
            <div
              key={m.playerId}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/players/${encodeURIComponent(m.displayNick)}`}
                  className="font-semibold text-zinc-100 hover:text-emerald-300"
                >
                  {m.displayNick}
                </Link>
                <CountryBadge countryCode={m.countryCode} />
                <AwardBadge award={m.bestAward} />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {m.isCaptain && (
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                    CAPITÃO
                  </span>
                )}
                {showMaster && (
                  <span className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                    MASTER
                  </span>
                )}
                {showAdmin && (
                  <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                    ADMIN
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  const renderStatsCards = () => (
    <section className="grid grid-cols-3 gap-2.5 sm:gap-3">
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 sm:p-4">
        <p className="text-[11px] sm:text-xs text-zinc-400">Torneios</p>
        <p className="mt-1 text-xl sm:text-2xl font-bold">
          {stats.tournamentsPlayed}
        </p>
      </div>
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 sm:p-4">
        <p className="text-[11px] sm:text-xs text-zinc-400">Vitórias</p>
        <p className="mt-1 text-xl sm:text-2xl font-bold text-emerald-400">
          {stats.wins}
        </p>
      </div>
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 sm:p-4">
        <p className="text-[11px] sm:text-xs text-zinc-400">Derrotas</p>
        <p className="mt-1 text-xl sm:text-2xl font-bold text-zinc-200">
          {stats.losses}
        </p>
      </div>
    </section>
  );

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-5">
        <header className="border-b border-zinc-800 pb-5 space-y-3">
          <Link
            href="/squads"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Todos os Esquadrões
          </Link>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="shrink-0 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1 font-mono text-base sm:text-lg font-extrabold text-sky-200">
                  {team.tag}
                </span>
                <h1 className="truncate text-2xl sm:text-3xl font-extrabold">
                  {team.name}
                </h1>
                <CountryBadge countryCode={team.countryCode} />
              </div>
              {team.description && (
                <p className="text-sm text-zinc-400 max-w-2xl">
                  {team.description}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasAdminAccess && (
                <OrgContextButton
                  targetHref={`/org/squads/${encodeURIComponent(team.tag)}`}
                />
              )}

              {viewer.hasPendingInvite && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      sendPlayerAction({
                        action: "respond_invite",
                        accept: true,
                      })
                    }
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    Aceitar Convite
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      sendPlayerAction({
                        action: "respond_invite",
                        accept: false,
                      })
                    }
                    className="rounded-xl border border-red-500/40 px-4 py-2 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                  >
                    Recusar
                  </button>
                </>
              )}

              {viewer.role && viewer.role !== "MASTER" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Tem certeza que deseja sair do esquadrão ${team.tag} ${team.name}?`
                      )
                    ) {
                      sendPlayerAction({ action: "leave_team" });
                    }
                  }}
                  className="rounded-xl border border-red-500/40 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                >
                  Sair do esquadrão
                </button>
              )}
            </div>
          </div>
        </header>

        {/* VISITANTE EXTERNO: apenas página principal (sem barra de abas) */}
        {!isMember ? (
          <div className="space-y-5">
            {renderStatsCards()}
            {renderRosterList()}
          </div>
        ) : (
          /* MEMBRO ACEITO / ADMIN: abas para explorar o esquadrão */
          <>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {[
                { id: "overview" as const, label: "Visão Geral" },
                { id: "roster" as const, label: `Elenco (${members.length})` },
                { id: "history" as const, label: `Histórico (${history.length})` },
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

            {activeTab === "overview" && (
              <div className="space-y-5">
                {renderStatsCards()}
                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold">Torneios Recentes</h2>
                    {history.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab("history")}
                        className="text-xs font-semibold text-emerald-400 hover:underline"
                      >
                        Ver todos →
                      </button>
                    )}
                  </div>
                  {history.length === 0 ? (
                    <p className="text-sm text-zinc-500">
                      Este esquadrão ainda não disputou nenhum torneio.
                    </p>
                  ) : (
                    <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/60">
                      {history.slice(0, 5).map((h) => (
                        <Link
                          key={h.tournamentId}
                          href={`/tournaments/${h.slug}`}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-zinc-900/70"
                        >
                          <span className="font-medium text-zinc-100">
                            {h.name}
                          </span>
                          <span className="shrink-0 text-xs text-zinc-400">
                            {h.finalPlacement
                              ? `${h.finalPlacement}º lugar`
                              : TOURNAMENT_STATUS_LABELS[h.status]}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === "roster" && renderRosterList()}

            {activeTab === "history" && (
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
                <h2 className="text-base font-bold">
                  Histórico em Torneios ({history.length})
                </h2>
                {history.length === 0 ? (
                  <p className="text-sm text-zinc-500">
                    Este esquadrão ainda não disputou nenhum torneio.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/60">
                    {history.map((h) => (
                      <Link
                        key={h.tournamentId}
                        href={`/tournaments/${h.slug}`}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-zinc-900/70"
                      >
                        <span className="font-medium text-zinc-100">
                          {h.name}
                        </span>
                        <span className="shrink-0 text-xs text-zinc-400">
                          {h.finalPlacement
                            ? `${h.finalPlacement}º lugar`
                            : TOURNAMENT_STATUS_LABELS[h.status]}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}

export default function SquadDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando esquadrão...
        </main>
      }
    >
      <SquadDetailContent />
    </Suspense>
  );
}