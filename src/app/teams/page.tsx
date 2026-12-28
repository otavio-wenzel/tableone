"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface TeamListItem {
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

export default function TeamsPage() {
  const router = useRouter();
  const [teams, setTeams] = useState<TeamListItem[]>([]);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [loading, setLoading] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTeams = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/teams");
      if (res.ok) {
        const json = await res.json();
        setTeams(json.teams ?? []);
        setInvites(json.pendingInvites ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTeams();
  }, [loadTeams]);

  async function handleCreateTeam(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, tag }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Não foi possível criar a equipe.");
        return;
      }
      router.push(`/teams/${json.team.tag}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRespondInvite(teamTag: string, accept: boolean) {
    await fetch(`/api/teams/${teamTag}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "respond_invite", accept }),
    });
    await loadTeams();
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-5xl px-4 py-8 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-5">
          <div>
            <Link
              href="/"
              className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
            >
              ← Voltar para Table One
            </Link>
            <h1 className="mt-1 text-2xl font-bold">Equipes & Clãs</h1>
            <p className="text-sm text-zinc-400">
              Monte seu clã, convide treinadores e dispute torneios 5×5, 6×6 híbridos ou 7×7.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            {showForm ? "Fechar" : "+ Criar Equipe"}
          </button>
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
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 px-4 py-2.5 text-sm"
                >
                  <span>
                    <strong>[{inv.teamTag}]</strong> {inv.teamName} convidou você
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleRespondInvite(inv.teamTag, true)}
                      className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-zinc-950"
                    >
                      Aceitar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondInvite(inv.teamTag, false)}
                      className="rounded-lg border border-red-500/40 px-3 py-1 text-xs text-red-300"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {showForm && (
          <form
            onSubmit={handleCreateTeam}
            className="rounded-2xl border border-emerald-500/30 bg-zinc-900/70 p-5 space-y-4"
          >
            <h2 className="text-sm font-bold text-emerald-300">Nova Equipe</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-zinc-400">
                  Nome da Equipe
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={50}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Curitiba Elite PvP"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  TAG (2 a 5 letras/números)
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={5}
                  value={tag}
                  onChange={(e) => setTag(e.target.value.toUpperCase())}
                  placeholder="CWB"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm uppercase"
                />
              </div>
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-semibold text-zinc-950"
              >
                {submitting ? "Criando..." : "Criar Equipe"}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Carregando equipes...
          </div>
        ) : teams.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
            Nenhuma equipe cadastrada ainda.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {teams.map((tm) => (
              <Link
                key={tm.id}
                href={`/teams/${tm.tag}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 hover:border-emerald-500/50"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs font-bold text-sky-200">
                      [{tm.tag}]
                    </span>
                    <h2 className="text-base font-bold text-zinc-100">
                      {tm.name}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    {tm.memberCount} membro(s) ativo(s)
                  </p>
                </div>
                {tm.isMyCaptainTeam && (
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                    Capitão
                  </span>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}