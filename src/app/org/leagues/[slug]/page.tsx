"use client";

import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { AwardBadge } from "@/components/AwardBadge";
import { CountryBadge } from "@/components/CountryBadge";
import { CountrySelect } from "@/components/CountrySelect";
import { OrgContextButton } from "@/components/OrgContextButton";
import type { BestAwardBadge } from "@/lib/awards-constants";
import {
  BATTLE_FORMAT_LABELS,
  getBattleFormatBadgeClass,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";

interface OrgLeagueDetailData {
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
    teamTag: string | null;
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
    hasAccount: boolean;
    isAdmin: boolean;
    viaTournament: boolean;
    joinedAt: string;
    bestAward: BestAwardBadge | null;
  }>;
  membersCount: number;
  admins: Array<{
    userId?: string;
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
  }>;
}

type OrgLeagueTab = "standings" | "tournaments" | "community" | "settings";

function OrgLeagueManageContent() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params.slug;

  const [data, setData] = useState<OrgLeagueDetailData | null>(null);
  const [activeTab, setActiveTab] = useState<OrgLeagueTab>("standings");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [memberSearch, setMemberSearch] = useState("");
  const [adminNick, setAdminNick] = useState("");

  // Form de configurações da liga
  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [description, setDescription] = useState("");

  const clearToast = useCallback(() => setToast(null), []);

  const loadLeague = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/leagues/${slug}`);
      if (!res.ok) {
        setData(null);
        return;
      }
      const json: OrgLeagueDetailData = await res.json();
      setData(json);
      setName(json.league.name);
      setRegion(json.league.region ?? "");
      setCountryCode(json.league.countryCode ?? "");
      setDescription(json.league.description ?? "");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadLeague();
  }, [loadLeague]);

  const filteredMembers = useMemo(() => {
    const list = data?.members ?? [];
    const q = memberSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => m.displayNick.toLowerCase().includes(q));
  }, [data?.members, memberSearch]);

  async function sendOrgAction(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/leagues/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro na operação." });
        return false;
      }
      setToast({ type: "success", text: json.message ?? "Atualizado!" });
      await loadLeague();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDetails(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/leagues/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          region: region || null,
          countryCode: countryCode || null,
          description: description || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Não foi possível salvar os dados.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? "Configurações da liga salvas!",
      });
      await loadLeague();
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAdmin(e: FormEvent) {
    e.preventDefault();
    if (!adminNick.trim()) return;
    const ok = await sendOrgAction({
      action: "add_admin",
      nick: adminNick.trim(),
    });
    if (ok) setAdminNick("");
  }

  async function handleStepDown() {
    if (!window.confirm("Você deixará de administrar esta liga. Continuar?")) {
      return;
    }
    const ok = await sendOrgAction({ action: "step_down_admin" });
    if (ok) {
      router.push("/org?area=leagues");
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando gestão da liga...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Liga não encontrada.</p>
        <Link
          href="/org?area=leagues"
          className="text-amber-300 underline text-sm"
        >
          Voltar para minhas ligas
        </Link>
      </main>
    );
  }

  const { league, viewer, standings, membersCount, admins, tournaments } = data;
  const isMaster = viewer.adminRole === "MASTER";
  const isAdmin = viewer.adminRole === "ADMIN";

  if (!viewer.adminRole) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-center space-y-4">
          <h1 className="text-lg font-bold text-red-200">Acesso Restrito</h1>
          <p className="text-sm text-zinc-300">
            Você não possui permissão ativa de administrador na liga{" "}
            <strong>{league.name}</strong>.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <Link
              href={`/leagues/${league.slug}`}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950"
            >
              Ver página pública
            </Link>
            <Link
              href="/org?area=leagues"
              className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-200"
            >
              Voltar à Organização
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 space-y-5">
        <header className="border-b border-amber-500/25 pb-5 space-y-3">
          <Link
            href="/org?area=leagues"
            className="text-xs font-semibold uppercase tracking-wider text-amber-300 hover:underline"
          >
            ← Minhas Ligas
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-extrabold truncate">
                  {league.name}
                </h1>
                <CountryBadge countryCode={league.countryCode} />
                {league.region && (
                  <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300">
                    {league.region}
                  </span>
                )}
                <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  {viewer.adminRole}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                {tournaments.length} torneio(s) · {membersCount} participante(s) · {standings.length} ranqueado(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <OrgContextButton
                direction="to-user"
                targetHref={`/leagues/${league.slug}`}
                label="Ver como Usuário"
              />
              {isAdmin && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleStepDown}
                  className="rounded-xl border border-red-500/40 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                >
                  Deixar de ser Admin
                </button>
              )}
            </div>
          </div>
        </header>

        {/* ABAS DA ORGANIZAÇÃO DA LIGA */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {[
            { id: "standings" as const, label: `Ranking (${standings.length})` },
            {
              id: "tournaments" as const,
              label: `Torneios (${tournaments.length})`,
            },
            {
              id: "community" as const,
              label: `Participantes (${membersCount})`,
            },
            { id: "settings" as const, label: "Configurações" },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* ABA 1: RANKING GERAL (RECÁLCULO AUTOMÁTICO AO FINALIZAR TORNEIOS) */}
        {activeTab === "standings" && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Ranking Geral da Liga</h2>
                <p className="text-xs text-zinc-400">
                  Recalculado automaticamente sempre que um torneio vinculado à liga é finalizado (3 pts/vitória + pódio).
                </p>
              </div>

              <button
                type="button"
                disabled={busy || standings.length === 0}
                onClick={() => {
                  if (
                    window.confirm(
                      "Emitir as medalhas oficiais da liga para o Top 4 atual?"
                    )
                  ) {
                    sendOrgAction({ action: "award_podium" });
                  }
                }}
                className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
              >
                👑 Premiar Top 4 da Liga
              </button>
            </div>

            {standings.length === 0 ? (
              <p className="text-sm text-zinc-500">
                Ainda não há resultados consolidados. Finalize o primeiro torneio vinculado a esta liga para gerar o ranking automaticamente.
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
                              className="font-semibold text-zinc-100 hover:text-amber-300"
                            >
                              {row.displayName}
                            </Link>
                          ) : row.teamTag ? (
                            <Link
                              href={`/squads/${encodeURIComponent(row.teamTag)}`}
                              className="font-semibold text-zinc-100 hover:text-amber-300"
                            >
                              {row.displayName}
                            </Link>
                          ) : (
                            <span className="font-semibold">
                              {row.displayName}
                            </span>
                          )}
                          <CountryBadge countryCode={row.countryCode} />
                          <AwardBadge award={row.bestAward} />
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-bold text-amber-300">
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

        {/* ABA 2: TORNEIOS DA LIGA */}
        {activeTab === "tournaments" && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">
                  Torneios da Liga ({tournaments.length})
                </h2>
                <p className="text-xs text-zinc-400">
                  Ao finalizar qualquer torneio aqui, os resultados atualizam o ranking desta liga automaticamente.
                </p>
              </div>

              <Link
                href={`/org/tournaments/new?leagueId=${league.id}`}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
              >
                + Nova Edição de Torneio
              </Link>
            </div>

            {tournaments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">
                Nenhum torneio vinculado ainda. Clique em &ldquo;+ Nova Edição de Torneio&rdquo; para criar o primeiro já linkado a esta liga.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {tournaments.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tournaments/${t.slug}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 hover:border-amber-500/50 transition"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <p className="font-semibold text-zinc-100 truncate">
                        {t.name}
                      </p>
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getBattleFormatBadgeClass(
                          t.battleFormat
                        )}`}
                      >
                        {t.isHybridFormat
                          ? "Esquadrões Híbrido"
                          : BATTLE_FORMAT_LABELS[t.battleFormat] ??
                            t.battleFormat}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-300">
                      {TOURNAMENT_STATUS_LABELS[t.status] ?? t.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ABA 3: PARTICIPANTES E ORGANIZADORES */}
        {activeTab === "community" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold">
                    Participantes ({membersCount})
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Registro comunitário permanente — participantes não são removidos por transparência.
                  </p>
                </div>
              </div>

              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Buscar participante por nick..."
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />

              {filteredMembers.length === 0 ? (
                <p className="text-sm text-zinc-500 py-2">
                  {memberSearch.trim()
                    ? `Nenhum participante encontrado para "${memberSearch.trim()}".`
                    : "Nenhum participante registrado ainda."}
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
                  {filteredMembers.map((m) => (
                    <div
                      key={m.playerId}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Link
                          href={`/players/${encodeURIComponent(m.displayNick)}`}
                          className="font-semibold text-zinc-100 hover:text-amber-300 truncate"
                        >
                          {m.displayNick}
                        </Link>
                        <CountryBadge countryCode={m.countryCode} />
                        <AwardBadge award={m.bestAward} />
                        {m.isAdmin && (
                          <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                            ADMIN
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 text-[11px]">
                        <span className="text-zinc-500">
                          {m.viaTournament ? "Via torneio" : "Comunidade"}
                        </span>

                        {isMaster && !m.isAdmin && m.hasAccount && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Promover ${m.displayNick} para administrador da liga?`
                                )
                              ) {
                                sendOrgAction({
                                  action: "add_admin",
                                  nick: m.displayNick,
                                });
                              }
                            }}
                            className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
                          >
                            Promover a Admin
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4 h-fit">
              <div>
                <h2 className="text-base font-bold">
                  Organizadores ({admins.length})
                </h2>
                <p className="text-xs text-zinc-400">
                  Apenas a equipe organizadora vê quem é Master. Participantes e visitantes veem somente Admin.
                </p>
              </div>

              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
                {admins.map((a, idx) => (
                  <div
                    key={a.userId ?? `${a.displayNick}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Link
                        href={`/players/${encodeURIComponent(a.displayNick)}`}
                        className="font-semibold text-zinc-100 hover:text-amber-300 truncate"
                      >
                        {a.displayNick}
                      </Link>
                      <CountryBadge countryCode={a.countryCode} />
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          a.role === "MASTER"
                            ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                            : "border-sky-400/40 bg-sky-500/15 text-sky-200"
                        }`}
                      >
                        {a.role}
                      </span>
                      {a.isSelf && (
                        <span className="text-[11px] text-zinc-500">(você)</span>
                      )}
                    </div>

                    {isMaster && !a.isSelf && a.userId && (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Transferir o cargo de MASTER da liga para ${a.displayNick}? Você passará a ser Admin.`
                              )
                            ) {
                              sendOrgAction({
                                action: "transfer_master",
                                newMasterUserId: a.userId,
                              });
                            }
                          }}
                          className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
                        >
                          Passar Master
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Remover ${a.displayNick} da administração da liga?`
                              )
                            ) {
                              sendOrgAction({
                                action: "remove_admin",
                                userId: a.userId,
                              });
                            }
                          }}
                          className="rounded-lg border border-red-500/35 px-2 py-1 text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                        >
                          Remover
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {isMaster && (
                <form onSubmit={handleAddAdmin} className="space-y-2 pt-1">
                  <label className="block text-[11px] font-medium text-zinc-400">
                    Convidar / adicionar admin pelo nick do Pokémon GO
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      minLength={3}
                      maxLength={15}
                      value={adminNick}
                      onChange={(e) => setAdminNick(e.target.value)}
                      placeholder="Nick do treinador..."
                      className="flex-1 min-w-40 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busy || !adminNick.trim()}
                      className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                    >
                      + Adicionar
                    </button>
                  </div>
                </form>
              )}
            </section>
          </div>
        )}

        {/* ABA 4: CONFIGURAÇÕES E EDIÇÃO */}
        {activeTab === "settings" && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4 max-w-3xl">
            <div>
              <h2 className="text-base font-bold">Configurações da Liga</h2>
              <p className="text-xs text-zinc-400">
                Atualize a identidade pública da liga. A bandeira de país aparece apenas no perfil, ranking e listas internas.
              </p>
            </div>

            <form onSubmit={handleSaveDetails} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Nome da Liga
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <CountrySelect
                  value={countryCode}
                  onChange={setCountryCode}
                  accent="amber"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Região / Comunidade{" "}
                    <span className="text-zinc-500">(opcional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="Ex: Curitiba - PR"
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Descrição curta{" "}
                    <span className="text-zinc-500">(opcional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-amber-400 px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                >
                  {busy ? "Salvando..." : "Salvar Alterações"}
                </button>
              </div>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}

export default function OrgLeagueManagePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando gestão da liga...
        </main>
      }
    >
      <OrgLeagueManageContent />
    </Suspense>
  );
}