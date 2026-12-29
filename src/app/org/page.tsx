"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  BATTLE_FORMAT_LABELS,
  getBattleFormatBadgeClass,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";

interface OrgLeagueItem {
  id: string;
  name: string;
  slug: string;
  region: string | null;
  role: "MASTER" | "ADMIN";
  membersCount: number;
  tournamentsCount: number;
}

interface OrgTournamentItem {
  id: string;
  name: string;
  slug: string;
  status: string;
  mode: "SOLO" | "TEAM";
  battleFormat: string;
  leagueId: string | null;
  role: "MASTER" | "ADMIN";
  participantsCount: number;
}

interface OrgSquadItem {
  id: string;
  name: string;
  tag: string;
  role: "MASTER" | "ADMIN" | "MEMBER";
  isCaptain: boolean;
  membersCount: number;
  pendingInvitesCount: number;
}

interface OrgOverviewData {
  leagues: OrgLeagueItem[];
  tournaments: OrgTournamentItem[];
  squads: OrgSquadItem[];
}

type TournamentModuleTab = "recent" | "active" | "finished";

function isActiveTournamentStatus(status: string): boolean {
  return (
    status === "DRAFT" ||
    status === "REGISTRATION_OPEN" ||
    status === "IN_PROGRESS"
  );
}

function isFinishedTournamentStatus(status: string): boolean {
  return status === "COMPLETED" || status === "CANCELLED";
}

function getStatusBadgeClass(status: string): string {
  if (status === "IN_PROGRESS") {
    return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
  }
  if (status === "REGISTRATION_OPEN") {
    return "border-sky-500/40 bg-sky-500/15 text-sky-300";
  }
  if (status === "CANCELLED") {
    return "border-red-500/40 bg-red-500/10 text-red-300";
  }
  return "border-zinc-700 bg-zinc-950 text-zinc-300";
}

function RoleBadge({ role }: { role: string }) {
  if (role === "MASTER") {
    return (
      <span className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
        MASTER
      </span>
    );
  }
  return (
    <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
      ADMIN
    </span>
  );
}

function TournamentCard({ t }: { t: OrgTournamentItem }) {
  return (
    <Link
      href={`/org/tournaments/${t.slug}`}
      className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 hover:border-amber-500/50 transition space-y-2.5 block"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-bold text-zinc-100 leading-snug">{t.name}</h3>
        <RoleBadge role={t.role} />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span
          className={`rounded-full border px-2 py-0.5 font-semibold ${getBattleFormatBadgeClass(
            t.battleFormat
          )}`}
        >
          {BATTLE_FORMAT_LABELS[t.battleFormat] ?? t.battleFormat}
        </span>
        <span
          className={`rounded-full border px-2 py-0.5 font-medium ${getStatusBadgeClass(
            t.status
          )}`}
        >
          {TOURNAMENT_STATUS_LABELS[t.status] ?? t.status}
        </span>
        <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-400">
          {t.mode === "TEAM" ? "Esquadrões" : "Solo"} · {t.participantsCount}{" "}
          inscritos
        </span>
      </div>
    </Link>
  );
}

function LeagueCard({ l }: { l: OrgLeagueItem }) {
  return (
    <Link
      href={`/org/leagues/${l.slug}`}
      className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 hover:border-amber-500/50 transition space-y-2 block"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-bold text-zinc-100 truncate">{l.name}</h3>
          {l.region && <p className="text-xs text-zinc-400">{l.region}</p>}
        </div>
        <RoleBadge role={l.role} />
      </div>

      <div className="flex flex-wrap gap-2 text-[11px] text-zinc-400">
        <span>{l.tournamentsCount} torneio(s)</span>
        <span>·</span>
        <span>{l.membersCount} participante(s)</span>
      </div>
    </Link>
  );
}

function SquadCard({ s }: { s: OrgSquadItem }) {
  return (
    <Link
      href={`/org/squads/${encodeURIComponent(s.tag)}`}
      className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 hover:border-amber-500/50 transition space-y-2 block"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-200">
            [{s.tag}]
          </span>
          <h3 className="font-bold text-zinc-100 truncate">{s.name}</h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {s.isCaptain && (
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
              CAP
            </span>
          )}
          <RoleBadge role={s.role} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-[11px] text-zinc-400">
        <span>{s.membersCount} membro(s)</span>
        {s.pendingInvitesCount > 0 && (
          <>
            <span>·</span>
            <span className="text-amber-300">
              {s.pendingInvitesCount} convite(s) pendente(s)
            </span>
          </>
        )}
      </div>
    </Link>
  );
}

function OrgHubContent() {
  const searchParams = useSearchParams();
  const area = searchParams.get("area") ?? "all";

  const [data, setData] = useState<OrgOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [tournamentModule, setTournamentModule] =
    useState<TournamentModuleTab>("recent");

  useEffect(() => {
    setSearch("");
  }, [area]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/org/overview");
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error ?? "Não foi possível carregar sua organização.");
        return;
      }
      setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const query = search.trim().toLowerCase();
  const hasQuery = query.length > 0;

  const allTournaments = data?.tournaments ?? [];
  const allLeagues = data?.leagues ?? [];
  const allSquads = data?.squads ?? [];

  const activeTournaments = useMemo(
    () => allTournaments.filter((t) => isActiveTournamentStatus(t.status)),
    [allTournaments]
  );

  const finishedTournaments = useMemo(
    () => allTournaments.filter((t) => isFinishedTournamentStatus(t.status)),
    [allTournaments]
  );

  // Listas filtradas pela busca
  const searchedTournaments = useMemo(() => {
    const base =
      area === "tournaments"
        ? tournamentModule === "active"
          ? activeTournaments
          : tournamentModule === "finished"
          ? finishedTournaments
          : allTournaments
        : hasQuery
        ? allTournaments
        : activeTournaments.slice(0, 4);

    if (!hasQuery) return base;
    return base.filter((t) => t.name.toLowerCase().includes(query));
  }, [
    area,
    tournamentModule,
    activeTournaments,
    finishedTournaments,
    allTournaments,
    hasQuery,
    query,
  ]);

  const searchedLeagues = useMemo(() => {
    const base =
      area === "leagues" || hasQuery ? allLeagues : allLeagues.slice(0, 4);
    if (!hasQuery) return base;
    return base.filter(
      (l) =>
        l.name.toLowerCase().includes(query) ||
        (l.region?.toLowerCase().includes(query) ?? false)
    );
  }, [area, allLeagues, hasQuery, query]);

  const searchedSquads = useMemo(() => {
    const base =
      area === "squads" || hasQuery ? allSquads : allSquads.slice(0, 4);
    if (!hasQuery) return base;
    return base.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        s.tag.toLowerCase().includes(query)
    );
  }, [area, allSquads, hasQuery, query]);

  const showOverview = area === "all";
  const showTournaments = area === "all" || area === "tournaments";
  const showLeagues = area === "all" || area === "leagues";
  const showSquads = area === "all" || area === "squads";

  const searchPlaceholder =
    area === "tournaments"
      ? "Pesquisar torneio por nome..."
      : area === "leagues"
      ? "Pesquisar liga por nome ou região..."
      : area === "squads"
      ? "Pesquisar esquadrão por nome ou TAG..."
      : "Pesquisar torneios, ligas ou esquadrões por nome...";

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-6xl px-4 py-5 sm:py-8 space-y-5">
        {/* BANNER COMPLETO SOMENTE NO PAINEL / VISÃO GERAL */}
        {showOverview && (
          <header className="rounded-2xl border border-amber-500/35 bg-gradient-to-br from-amber-500/10 via-zinc-900/70 to-zinc-950 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-200">
                  ⚙ Ambiente de Organização
                </span>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-zinc-100">
                  Central de Gestão
                </h1>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link
                  href="/org/tournaments/new"
                  className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
                >
                  + Novo Torneio
                </Link>
                <Link
                  href="/org/leagues/new"
                  className="rounded-xl border border-amber-400/40 bg-zinc-950/70 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/10"
                >
                  + Nova Liga
                </Link>
                <Link
                  href="/org/squads/new"
                  className="rounded-xl border border-zinc-700 bg-zinc-950/70 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-500"
                >
                  + Novo Esquadrão
                </Link>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-zinc-300 max-w-3xl leading-relaxed">
              Aqui você cria e administra <strong>Torneios</strong> (chaves,
              regras, resultados e chat), <strong>Ligas</strong> (espelho
              comunitário, rankings e admins) e <strong>Esquadrões</strong>{" "}
              (convites, membros, capitão e cargos). Para voltar a navegar
              apenas como jogador, clique em{" "}
              <strong className="text-amber-200">Organização</strong> no topo.
            </p>
          </header>
        )}

        {/* ABAS DE NAVEGAÇÃO RÁPIDA (NO DESKTOP SÓ NA VISÃO GERAL; NO MOBILE EM TODAS) */}
        <div
          className={`${
            showOverview ? "flex" : "flex md:hidden"
          } items-center gap-2 overflow-x-auto no-scrollbar pb-1`}
        >
          {[
            { id: "all", label: "Visão Geral", href: "/org" },
            {
              id: "tournaments",
              label: `Torneios (${allTournaments.length})`,
              href: "/org?area=tournaments",
            },
            {
              id: "leagues",
              label: `Ligas (${allLeagues.length})`,
              href: "/org?area=leagues",
            },
            {
              id: "squads",
              label: `Esquadrões (${allSquads.length})`,
              href: "/org?area=squads",
            },
          ].map((tab) => {
            const active = area === tab.id;
            return (
              <Link
                key={tab.id}
                href={tab.href}
                className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        {/* CAMPO DE PESQUISA EM TODAS AS ABAS */}
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/70 focus:outline-none"
          />
          {hasQuery && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Limpar pesquisa"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              ✕
            </button>
          )}
        </div>

        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Carregando seus torneios, ligas e esquadrões...
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-sm text-red-200">
            {error}
          </div>
        ) : (
          <div className="space-y-6">
            {/* TORNEIOS QUE ADMINISTRO */}
            {showTournaments && (
              <section className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-zinc-100">
                      {showOverview && !hasQuery
                        ? "Torneios Ativos Recentes"
                        : "Meus Torneios Administrados"}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      {showOverview && !hasQuery
                        ? "Os 4 torneios em aberto ou em andamento mais recentes."
                        : "Apenas torneios onde você possui permissão ativa de administrador."}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {showOverview && allTournaments.length > 0 && (
                      <Link
                        href="/org?area=tournaments"
                        className="text-xs font-medium text-zinc-400 hover:text-zinc-100"
                      >
                        Ver todos →
                      </Link>
                    )}
                    <Link
                      href="/org/tournaments/new"
                      className="text-xs font-semibold text-amber-300 hover:underline"
                    >
                      + Criar torneio
                    </Link>
                  </div>
                </div>

                {/* 3 MÓDULOS NA PÁGINA DE TORNEIOS: RECENTES / EM ANDAMENTO / ENCERRADOS */}
                {area === "tournaments" && (
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                    {[
                      {
                        id: "recent" as const,
                        label: `Recentes (${allTournaments.length})`,
                      },
                      {
                        id: "active" as const,
                        label: `Em Andamento (${activeTournaments.length})`,
                      },
                      {
                        id: "finished" as const,
                        label: `Encerrados (${finishedTournaments.length})`,
                      },
                    ].map((mod) => {
                      const active = tournamentModule === mod.id;
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => setTournamentModule(mod.id)}
                          className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                            active
                              ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                              : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                          }`}
                        >
                          {mod.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {searchedTournaments.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center text-xs text-zinc-500 space-y-2">
                    <p>
                      {hasQuery
                        ? `Nenhum torneio encontrado para "${search.trim()}".`
                        : showOverview
                        ? "Nenhum torneio ativo no momento."
                        : tournamentModule === "active"
                        ? "Nenhum torneio aberto ou em andamento."
                        : tournamentModule === "finished"
                        ? "Nenhum torneio encerrado ainda."
                        : "Você ainda não administra nenhum torneio."}
                    </p>
                    {showOverview && !hasQuery && finishedTournaments.length > 0 && (
                      <Link
                        href="/org?area=tournaments"
                        className="inline-block text-amber-300 hover:underline"
                      >
                        Ver {finishedTournaments.length} torneio(s) encerrado(s) →
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {searchedTournaments.map((t) => (
                      <TournamentCard key={t.id} t={t} />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* LIGAS QUE ADMINISTRO */}
            {showLeagues && (
              <section className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-zinc-100">
                      {showOverview && !hasQuery
                        ? "Ligas Administradas"
                        : "Minhas Ligas Administradas"}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      {showOverview && !hasQuery
                        ? "Até 4 ligas ativas mais recentes sob sua gestão."
                        : "Confederações comunitárias onde você possui permissão de administrador."}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {showOverview && allLeagues.length > 4 && (
                      <Link
                        href="/org?area=leagues"
                        className="text-xs font-medium text-zinc-400 hover:text-zinc-100"
                      >
                        Ver todas →
                      </Link>
                    )}
                    <Link
                      href="/org/leagues/new"
                      className="text-xs font-semibold text-amber-300 hover:underline"
                    >
                      + Criar liga
                    </Link>
                  </div>
                </div>

                {searchedLeagues.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center text-xs text-zinc-500">
                    {hasQuery
                      ? `Nenhuma liga encontrada para "${search.trim()}".`
                      : "Você ainda não administra nenhuma liga."}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {searchedLeagues.map((l) => (
                      <LeagueCard key={l.id} l={l} />
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* ESQUADRÕES QUE ADMINISTRO */}
            {showSquads && (
              <section className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-zinc-100">
                      {showOverview && !hasQuery
                        ? "Esquadrões Administrados"
                        : "Meus Esquadrões Administrados"}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      {showOverview && !hasQuery
                        ? "Até 4 esquadrões ativos mais recentes sob sua gestão."
                        : "Esquadrões onde você possui cargo de Master ou Admin."}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {showOverview && allSquads.length > 4 && (
                      <Link
                        href="/org?area=squads"
                        className="text-xs font-medium text-zinc-400 hover:text-zinc-100"
                      >
                        Ver todos →
                      </Link>
                    )}
                    <Link
                      href="/org/squads/new"
                      className="text-xs font-semibold text-amber-300 hover:underline"
                    >
                      + Criar esquadrão
                    </Link>
                  </div>
                </div>

                {searchedSquads.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center text-xs text-zinc-500">
                    {hasQuery
                      ? `Nenhum esquadrão encontrado para "${search.trim()}".`
                      : "Você ainda não administra nenhum esquadrão."}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {searchedSquads.map((s) => (
                      <SquadCard key={s.id} s={s} />
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

export default function OrgHubPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando central de organização...
        </main>
      }
    >
      <OrgHubContent />
    </Suspense>
  );
}