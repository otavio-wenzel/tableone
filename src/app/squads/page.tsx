"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";

interface SquadListItem {
  id: string;
  name: string;
  tag: string;
  memberCount: number;
  isMyCaptainTeam: boolean;
}

interface PendingInvite {
  inviteId: string;
  teamId: string;
  teamName: string;
  teamTag: string;
}

export default function SquadsPage() {
  const [squads, setSquads] = useState<SquadListItem[]>([]);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyTag, setBusyTag] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const clearToast = useCallback(() => setToast(null), []);

  const loadSquads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/squads")
      if (res.ok) {
        const json = await res.json();
        setSquads(json.teams ?? []);
        setInvites(json.pendingInvites ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSquads();
  }, [loadSquads]);

  async function handleRespondInvite(squadTag: string, accept: boolean) {
    setBusyTag(squadTag);
    try {
      const res = await fetch(`/api/squads/${encodeURIComponent(squadTag)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "respond_invite", accept }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Não foi possível responder ao convite.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? (accept ? "Convite aceito!" : "Convite recusado."),
      });
      await loadSquads();
    } finally {
      setBusyTag(null);
    }
  }

  const filteredSquads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return squads;
    return squads.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || s.tag.toLowerCase().includes(q)
    );
  }, [squads, search]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-5">
        <header className="border-b border-zinc-800 pb-4 space-y-1">
          <h1 className="text-2xl font-bold">Esquadrões</h1>
          <p className="text-sm text-zinc-400">
            Explore os esquadrões da comunidade, acompanhe elencos e responda a convites recebidos.
          </p>
        </header>

        {invites.length > 0 && (
          <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
            <h2 className="text-sm font-bold text-amber-200">
              📩 Convites Pendentes ({invites.length})
            </h2>
            <div className="space-y-2">
              {invites.map((inv) => (
                <div
                  key={inv.inviteId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/75 px-4 py-2.5 text-sm"
                >
                  <span>
                    <strong className="font-mono text-amber-200">
                      [{inv.teamTag}]
                    </strong>{" "}
                    {inv.teamName} convidou você
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyTag === inv.teamTag}
                      onClick={() => handleRespondInvite(inv.teamTag, true)}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                    >
                      Aceitar
                    </button>
                    <button
                      type="button"
                      disabled={busyTag === inv.teamTag}
                      onClick={() => handleRespondInvite(inv.teamTag, false)}
                      className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar esquadrão por nome ou TAG..."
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
            Carregando esquadrões...
          </div>
        ) : filteredSquads.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
            {search.trim()
              ? `Nenhum esquadrão encontrado para "${search.trim()}".`
              : "Nenhum esquadrão cadastrado ainda."}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredSquads.map((sq) => (
              <Link
                key={sq.id}
                href={`/squads/${encodeURIComponent(sq.tag)}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 transition hover:border-emerald-500/50"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 rounded-lg border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 font-mono text-xs font-bold text-sky-200">
                      [{sq.tag}]
                    </span>
                    <h2 className="truncate text-base font-bold text-zinc-100">
                      {sq.name}
                    </h2>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-400">
                    {sq.memberCount} membro(s) ativo(s)
                  </p>
                </div>
                <span className="shrink-0 text-xs text-zinc-500">→</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}