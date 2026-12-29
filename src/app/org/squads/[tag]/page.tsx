"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AwardBadge } from "@/components/AwardBadge";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import type { BestAwardBadge } from "@/lib/awards-constants";

interface OrgSquadDetailData {
  team: {
    id: string;
    name: string;
    tag: string;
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
    role: "MASTER" | "ADMIN" | "MEMBER";
    isCaptain: boolean;
    bestAward: BestAwardBadge | null;
  }>;
  pendingInvites: Array<{
    playerId: string;
    displayNick: string;
  }>;
}

function OrgSquadManageContent() {
  const params = useParams<{ tag: string }>();
  const router = useRouter();
  const tag = params.tag;

  const [data, setData] = useState<OrgSquadDetailData | null>(null);
  const [inviteNick, setInviteNick] = useState("");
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

  const { team, viewer, members, pendingInvites } = data;
  const isMaster = viewer.role === "MASTER";
  const isAdmin = viewer.role === "ADMIN";
  const canManage = isMaster || isAdmin;

  // BLINDAGEM DE TELA (403)
  if (!canManage) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-center space-y-4">
          <h1 className="text-lg font-bold text-red-200">Acesso Restrito</h1>
          <p className="text-sm text-zinc-300">
            Você não possui permissão ativa de Master ou Admin no esquadrão{" "}
            <strong>[{team.tag}] {team.name}</strong>.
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

      <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-6">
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
                  [{team.tag}]
                </span>
                <h1 className="truncate text-2xl font-extrabold">
                  {team.name}
                </h1>
                <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  {viewer.role}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Painel de gestão do esquadrão — convites, membros, capitania e cargos administrativos.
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

        {/* CONVIDAR NOVOS MEMBROS */}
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
            <div className="pt-1 space-y-2 border-t border-zinc-800/80">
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

        {/* GESTÃO DO ELENCO E CARGOS */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">
              Elenco e Cargos ({members.length})
            </h2>
            <span className="text-[11px] text-zinc-400">
              Master transfere liderança · Capitão representa o esquadrão em torneios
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
                        {m.role === "ADMIN" ? "Remover Admin" : "Tornar Admin"}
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