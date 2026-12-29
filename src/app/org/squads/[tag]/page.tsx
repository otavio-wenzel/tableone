"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AwardBadge } from "@/components/AwardBadge";
import { CountryBadge } from "@/components/CountryBadge";
import { CountrySelect } from "@/components/CountrySelect";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import type { BestAwardBadge } from "@/lib/awards-constants";
import { TOURNAMENT_STATUS_LABELS } from "@/lib/tournament-constants";

interface OrgSquadDetailData {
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
  pendingInvites: Array<{
    playerId: string;
    displayNick: string;
    countryCode: string | null;
  }>;
  history: Array<{
    tournamentId: string;
    name: string;
    slug: string;
    status: string;
    finalPlacement: number | null;
  }>;
}

type OrgSquadTab = "overview" | "roster" | "history" | "settings";

function OrgSquadManageContent() {
  const params = useParams<{ tag: string }>();
  const router = useRouter();
  const tag = params.tag;

  const [data, setData] = useState<OrgSquadDetailData | null>(null);
  const [activeTab, setActiveTab] = useState<OrgSquadTab>("overview");
  const [inviteNick, setInviteNick] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Form de configurações
  const [name, setName] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [description, setDescription] = useState("");

  const clearToast = useCallback(() => setToast(null), []);

  const loadSquad = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/squads/${encodeURIComponent(tag)}`);
      if (!res.ok) {
        setData(null);
        return;
      }
      const json: OrgSquadDetailData = await res.json();
      setData(json);
      setName(json.team.name);
      setCountryCode(json.team.countryCode ?? "");
      setDescription(json.team.description ?? "");
    } finally {
      setLoading(false);
    }
  }, [tag]);

  useEffect(() => {
    loadSquad();
  }, [loadSquad]);

  async function sendOrgAction(payload: Record<string, unknown>) {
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
        return false;
      }
      setToast({ type: "success", text: json.message ?? "Atualizado!" });
      await loadSquad();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/squads/${encodeURIComponent(tag)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          countryCode: countryCode || null,
          description: description || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Não foi possível salvar as configurações.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? "Configurações do esquadrão salvas!",
      });
      await loadSquad();
    } finally {
      setBusy(false);
    }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!inviteNick.trim()) return;
    const ok = await sendOrgAction({
      action: "invite_player",
      nick: inviteNick.trim(),
    });
    if (ok) setInviteNick("");
  }

  async function handleStepDown() {
    if (
      !window.confirm(
        "Você deixará o cargo de Admin e passará a ser um membro comum deste esquadrão. Continuar?"
      )
    ) {
      return;
    }
    const ok = await sendOrgAction({ action: "step_down_admin" });
    if (ok) {
      router.push("/org?area=squads");
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando gestão do esquadrão...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Esquadrão não encontrado.</p>
        <Link
          href="/org?area=squads"
          className="text-amber-300 underline text-sm"
        >
          Voltar para meus esquadrões
        </Link>
      </main>
    );
  }

  const { team, viewer, stats, members, pendingInvites, history } = data;
  const isMaster = viewer.role === "MASTER";
  const isAdmin = viewer.role === "ADMIN";
  const canManage = isMaster || isAdmin;

  if (!canManage) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-center space-y-4">
          <h1 className="text-lg font-bold text-red-200">Acesso Restrito</h1>
          <p className="text-sm text-zinc-300">
            Você não possui permissão ativa de Master ou Admin no esquadrão{" "}
            <strong>
              {team.tag} {team.name}
            </strong>
            .
          </p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <Link
              href={`/squads/${encodeURIComponent(team.tag)}`}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950"
            >
              Ver página pública
            </Link>
            <Link
              href="/org?area=squads"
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
            href="/org?area=squads"
            className="text-xs font-semibold uppercase tracking-wider text-amber-300 hover:underline"
          >
            ← Meus Esquadrões
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-2.5 py-0.5 font-mono text-sm font-extrabold text-amber-200">
                  {team.tag}
                </span>
                <h1 className="truncate text-2xl sm:text-3xl font-extrabold">
                  {team.name}
                </h1>
                <CountryBadge countryCode={team.countryCode} />
                <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  {viewer.role}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                {members.length} membro(s) · {pendingInvites.length} convite(s) pendente(s) · {stats.tournamentsPlayed} torneio(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <OrgContextButton
                direction="to-user"
                targetHref={`/squads/${encodeURIComponent(team.tag)}`}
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

        {/* ABAS DA ORGANIZAÇÃO DO ESQUADRÃO */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {[
            { id: "overview" as const, label: "Visão Geral" },
            {
              id: "roster" as const,
              label: `Elenco & Convites (${members.length})`,
            },
            {
              id: "history" as const,
              label: `Histórico (${history.length})`,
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

        {/* ABA 1: VISÃO GERAL */}
        {activeTab === "overview" && (
          <div className="space-y-5">
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                <p className="text-xs text-zinc-400">Membros</p>
                <p className="mt-1 text-2xl font-bold">{members.length}</p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                <p className="text-xs text-zinc-400">Convites Pendentes</p>
                <p className="mt-1 text-2xl font-bold text-amber-300">
                  {pendingInvites.length}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                <p className="text-xs text-zinc-400">Vitórias</p>
                <p className="mt-1 text-2xl font-bold text-emerald-400">
                  {stats.wins}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                <p className="text-xs text-zinc-400">Derrotas</p>
                <p className="mt-1 text-2xl font-bold text-zinc-200">
                  {stats.losses}
                </p>
              </div>
            </section>

            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold">Torneios Recentes</h2>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className="text-xs font-semibold text-amber-300 hover:underline"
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

        {/* ABA 2: ELENCO, CARGOS E CONVITES */}
        {activeTab === "roster" && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold">Convidar Treinador</h2>
                <p className="text-xs text-zinc-400">
                  O treinador precisa ter conta criada no Table One para aceitar o convite.
                </p>
              </div>

              <form onSubmit={handleInvite} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  minLength={3}
                  maxLength={15}
                  value={inviteNick}
                  onChange={(e) => setInviteNick(e.target.value)}
                  placeholder="Nick do Pokémon GO..."
                  className="flex-1 min-w-52 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !inviteNick.trim()}
                  className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                >
                  Enviar Convite
                </button>
              </form>

              {pendingInvites.length > 0 && (
                <div className="pt-2 space-y-2 border-t border-zinc-800/80">
                  <p className="text-xs font-semibold text-zinc-400">
                    Convites pendentes ({pendingInvites.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {pendingInvites.map((inv) => (
                      <span
                        key={inv.playerId}
                        className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300"
                      >
                        {inv.displayNick}
                        <CountryBadge countryCode={inv.countryCode} />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            sendOrgAction({
                              action: "remove_member",
                              playerId: inv.playerId,
                            })
                          }
                          aria-label={`Cancelar convite de ${inv.displayNick}`}
                          className="text-red-400 hover:text-red-300"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold">
                  Elenco e Cargos ({members.length})
                </h2>
                <span className="text-[11px] text-zinc-400">
                  Apenas Admins/Master veem a tag MASTER · Capitão é público
                </span>
              </div>

              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
                {members.map((m) => {
                  const canTransferCaptain =
                    (isMaster || viewer.isCaptain) && !m.isCaptain;
                  const canToggleAdmin = isMaster && m.role !== "MASTER";
                  const canTransferMaster = isMaster && m.role !== "MASTER";
                  const canRemove =
                    m.role !== "MASTER" && (isMaster || m.role === "MEMBER");

                  return (
                    <div
                      key={m.playerId}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/players/${encodeURIComponent(m.displayNick)}`}
                          className="font-semibold text-zinc-100 hover:text-amber-300"
                        >
                          {m.displayNick}
                        </Link>
                        <CountryBadge countryCode={m.countryCode} />
                        <AwardBadge award={m.bestAward} />
                        {m.isCaptain && (
                          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                            CAPITÃO
                          </span>
                        )}
                        {m.role === "MASTER" && (
                          <span className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                            MASTER
                          </span>
                        )}
                        {m.role === "ADMIN" && (
                          <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                            ADMIN
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {canToggleAdmin && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              sendOrgAction({
                                action: "set_admin",
                                playerId: m.playerId,
                                makeAdmin: m.role !== "ADMIN",
                              })
                            }
                            className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
                          >
                            {m.role === "ADMIN"
                              ? "Remover Admin"
                              : "Tornar Admin"}
                          </button>
                        )}

                        {canTransferCaptain && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Passar a capitania do esquadrão para ${m.displayNick}?`
                                )
                              ) {
                                sendOrgAction({
                                  action: "transfer_captain",
                                  newCaptainPlayerId: m.playerId,
                                });
                              }
                            }}
                            className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40"
                          >
                            Passar Capitão
                          </button>
                        )}

                        {canTransferMaster && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Transferir o cargo de MASTER para ${m.displayNick}? Você passará a ser Admin.`
                                )
                              ) {
                                sendOrgAction({
                                  action: "transfer_master",
                                  newMasterPlayerId: m.playerId,
                                });
                              }
                            }}
                            className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
                          >
                            Passar Master
                          </button>
                        )}

                        {canRemove && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Remover ${m.displayNick} do esquadrão?`
                                )
                              ) {
                                sendOrgAction({
                                  action: "remove_member",
                                  playerId: m.playerId,
                                });
                              }
                            }}
                            className="rounded-lg border border-red-500/35 px-2.5 py-1 text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                          >
                            Remover
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* ABA 3: HISTÓRICO */}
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
                    <span className="font-medium text-zinc-100">{h.name}</span>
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

        {/* ABA 4: CONFIGURAÇÕES E EDIÇÃO */}
        {activeTab === "settings" && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4 max-w-3xl">
            <div>
              <h2 className="text-base font-bold">
                Configurações do Esquadrão
              </h2>
              <p className="text-xs text-zinc-400">
                A TAG (<strong>{team.tag}</strong>) permanece fixa para preservar o link do esquadrão. A bandeira de país aparece no perfil, na classificação e nas listas internas.
              </p>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Nome do Esquadrão
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={50}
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
                  placeholder="Ex: Esquadrão focado em torneios 6×6 e ligas regionais"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                />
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

export default function OrgSquadManagePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando gestão do esquadrão...
        </main>
      }
    >
      <OrgSquadManageContent />
    </Suspense>
  );
}