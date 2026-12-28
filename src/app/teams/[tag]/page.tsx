"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AwardBadge } from "@/components/AwardBadge";
import type { BestAwardBadge } from "@/lib/awards-constants";
import { TOURNAMENT_STATUS_LABELS } from "@/lib/tournament-constants";

interface TeamDetailData {
  team: {
    id: string;
    name: string;
    tag: string;
    logoUrl: string | null;
  };
  viewer: {
    authenticated: boolean;
    role: "CAPTAIN" | "MEMBER" | null;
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
    role: "CAPTAIN" | "MEMBER";
    bestAward: BestAwardBadge | null;
  }>;
  pendingInvites: Array<{
    playerId: string;
    displayNick: string;
  }>;
  history: Array<{
    tournamentId: string;
    name: string;
    slug: string;
    status: string;
    finalPlacement: number | null;
  }>;
}

function TeamDetailContent() {
  const params = useParams<{ tag: string }>();
  const tag = params.tag;

  const [data, setData] = useState<TeamDetailData | null>(null);
  const [inviteNick, setInviteNick] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadTeam = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(tag)}`);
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
    loadTeam();
  }, [loadTeam]);

  async function sendAction(payload: Record<string, unknown>) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(tag)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: json.error ?? "Erro na operação." });
        return false;
      }
      setNotice({ type: "ok", text: json.message ?? "Atualizado!" });
      await loadTeam();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!inviteNick.trim()) return;
    const ok = await sendAction({
      action: "invite_player",
      nick: inviteNick.trim(),
    });
    if (ok) setInviteNick("");
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando equipe...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Equipe não encontrada.</p>
        <Link href="/teams" className="text-emerald-400 underline text-sm">
          Voltar para equipes
        </Link>
      </main>
    );
  }

  const { team, viewer, stats, members, pendingInvites, history } = data;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-5xl px-4 py-8 space-y-6">
        <header className="border-b border-zinc-800 pb-5 space-y-3">
          <Link
            href="/teams"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Todas as Equipes
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-lg font-extrabold text-sky-200">
                [{team.tag}]
              </span>
              <h1 className="text-3xl font-extrabold">{team.name}</h1>
            </div>

            {viewer.hasPendingInvite && (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    sendAction({ action: "respond_invite", accept: true })
                  }
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950"
                >
                  Aceitar Convite
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    sendAction({ action: "respond_invite", accept: false })
                  }
                  className="rounded-xl border border-red-500/40 px-4 py-2 text-xs text-red-300"
                >
                  Recusar
                </button>
              </div>
            )}

            {viewer.role && (
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAction({ action: "leave_team" })}
                className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
              >
                Sair da equipe
              </button>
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

        <section className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">Torneios</p>
            <p className="mt-1 text-2xl font-bold">{stats.tournamentsPlayed}</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">Confrontos Vencidos</p>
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

        {/* ELENCO + CONTROLES DO CAPITÃO */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <h2 className="text-base font-bold">
            Elenco Ativo ({members.length})
          </h2>

          <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
            {members.map((m) => (
              <div
                key={m.playerId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div className="flex items-center gap-2">
                  <Link
                    href={`/players/${encodeURIComponent(m.displayNick)}`}
                    className="font-semibold text-zinc-100 hover:text-emerald-300"
                  >
                    {m.displayNick}
                  </Link>
                  <AwardBadge award={m.bestAward} />
                  {m.role === "CAPTAIN" && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                      CAPITÃO
                    </span>
                  )}
                </div>

                {viewer.role === "CAPTAIN" && m.role !== "CAPTAIN" && (
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        sendAction({
                          action: "transfer_captain",
                          newCaptainPlayerId: m.playerId,
                        })
                      }
                      className="text-amber-300 hover:underline"
                    >
                      Passar capitania
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        sendAction({
                          action: "remove_member",
                          playerId: m.playerId,
                        })
                      }
                      className="text-red-400 hover:underline"
                    >
                      Remover
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {viewer.role === "CAPTAIN" && (
            <form onSubmit={handleInvite} className="flex flex-wrap gap-2 pt-2">
              <input
                type="text"
                minLength={3}
                maxLength={15}
                value={inviteNick}
                onChange={(e) => setInviteNick(e.target.value)}
                placeholder="Convidar treinador pelo nick do Pokémon GO..."
                className="flex-1 min-w-56 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy || !inviteNick.trim()}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-40"
              >
                Enviar Convite
              </button>
            </form>
          )}

          {pendingInvites.length > 0 && (
            <div className="pt-2 space-y-1.5">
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
                      onClick={() =>
                        sendAction({
                          action: "remove_member",
                          playerId: inv.playerId,
                        })
                      }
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

        {/* HISTÓRICO DE TORNEIOS DA EQUIPE */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
          <h2 className="text-base font-bold">Histórico em Torneios</h2>
          {history.length === 0 ? (
            <p className="text-sm text-zinc-500">
              A equipe ainda não disputou nenhum torneio.
            </p>
          ) : (
            <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/60">
              {history.map((h) => (
                <Link
                  key={h.tournamentId}
                  href={`/tournaments/${h.slug}`}
                  className="flex items-center justify-between px-4 py-3 text-sm hover:bg-zinc-900/70"
                >
                  <span>{h.name}</span>
                  <span className="text-xs text-zinc-400">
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
    </main>
  );
}

export default function TeamDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando equipe...
        </main>
      }
    >
      <TeamDetailContent />
    </Suspense>
  );
}