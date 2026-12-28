"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface LeagueListItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  countryCode: string | null;
  region: string | null;
  tournamentCount: number;
  rankedPlayersCount: number;
}

export default function LeaguesPage() {
  const router = useRouter();
  const [leagues, setLeagues] = useState<LeagueListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [region, setRegion] = useState("");
  const [countryCode, setCountryCode] = useState("BR");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLeagues = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/leagues");
      if (res.ok) {
        const json = await res.json();
        setLeagues(json.leagues ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLeagues();
  }, [loadLeagues]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/leagues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description: description || null,
          region: region || null,
          countryCode: countryCode || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Não foi possível criar a liga.");
        return;
      }
      router.push(`/leagues/${json.league.slug}`);
    } catch {
      setError("Erro de conexão ao criar liga.");
    } finally {
      setSubmitting(false);
    }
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
            <h1 className="mt-1 text-2xl font-bold">Ligas Recorrentes</h1>
            <p className="text-sm text-zinc-400">
              Agrupe edições de torneios em um ranking consolidado, com desempates e medalhas oficiais da liga.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            {showForm ? "Fechar" : "+ Criar Liga"}
          </button>
        </header>

        {showForm && (
          <form
            onSubmit={handleCreate}
            className="rounded-2xl border border-emerald-500/30 bg-zinc-900/70 p-5 space-y-4"
          >
            <h2 className="text-sm font-bold text-emerald-300">Nova Liga</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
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
                  placeholder="Ex: Liga Paranaense PvP 2026"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  País (sigla)
                </label>
                <input
                  type="text"
                  maxLength={2}
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                  placeholder="BR"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Região / Comunidade (opcional)
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  placeholder="Ex: Curitiba - PR"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Descrição curta (opcional)
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex: Temporada mensal de Great League e Copas Temáticas"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {error && (
              <p className="text-xs text-red-400">{error}</p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {submitting ? "Criando..." : "Criar Liga"}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Carregando ligas...
          </div>
        ) : leagues.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center space-y-3">
            <p className="text-zinc-300 font-medium">
              Nenhuma liga criada ainda.
            </p>
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950"
            >
              Criar a primeira liga
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {leagues.map((lg) => (
              <Link
                key={lg.id}
                href={`/leagues/${lg.slug}`}
                className="block rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 transition hover:border-emerald-500/50 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-bold text-zinc-100">{lg.name}</h2>
                  {(lg.region || lg.countryCode) && (
                    <span className="shrink-0 rounded-md bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300">
                      {[lg.region, lg.countryCode].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>

                {lg.description && (
                  <p className="text-xs text-zinc-400 line-clamp-2">
                    {lg.description}
                  </p>
                )}

                <div className="flex items-center gap-4 pt-1 text-xs text-zinc-400">
                  <span>
                    Edições:{" "}
                    <strong className="text-zinc-200">
                      {lg.tournamentCount}
                    </strong>
                  </span>
                  <span>
                    Ranqueados:{" "}
                    <strong className="text-zinc-200">
                      {lg.rankedPlayersCount}
                    </strong>
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}