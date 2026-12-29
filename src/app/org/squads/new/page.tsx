"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CountrySelect } from "@/components/CountrySelect";

export default function OrgNewSquadPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateSquad(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/squads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          tag,
          countryCode: countryCode || null,
          description: description || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Não foi possível criar o esquadrão.");
        return;
      }
      router.push(`/org/squads/${encodeURIComponent(json.team.tag)}`);
    } catch {
      setError("Erro de conexão ao criar o esquadrão.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-2xl px-4 py-6 sm:py-8 space-y-6">
        <header className="border-b border-zinc-800 pb-4 space-y-1">
          <Link
            href="/org?area=squads"
            className="text-xs font-semibold uppercase tracking-wider text-amber-300 hover:underline"
          >
            ← Meus Esquadrões
          </Link>
          <h1 className="text-2xl font-extrabold">Criar Novo Esquadrão</h1>
          <p className="text-sm text-zinc-400">
            Você começa automaticamente como <strong>Master</strong> e{" "}
            <strong>Capitão</strong>, podendo convidar membros, nomear admins e transferir cargos depois.
          </p>
        </header>

        <form
          onSubmit={handleCreateSquad}
          className="rounded-2xl border border-amber-500/30 bg-zinc-900/70 p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Nome do Esquadrão
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={50}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Curitiba Elite PvP"
                className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                TAG (2 a 5 chars)
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={5}
                value={tag}
                onChange={(e) => setTag(e.target.value.toUpperCase())}
                placeholder="CWB"
                className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm uppercase text-zinc-100 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <CountrySelect
              value={countryCode}
              onChange={setCountryCode}
              labelVariant="uppercase"
              accent="amber"
            />

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Descrição curta{" "}
                <span className="font-normal normal-case tracking-normal text-zinc-500">
                  (opcional)
                </span>
              </label>
              <input
                type="text"
                maxLength={400}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex: Esquadrão focado em torneios 6×6"
                className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Link
              href="/org?area=squads"
              className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-300 hover:border-zinc-500"
            >
              Cancelar
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-amber-400 px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
            >
              {submitting ? "Criando..." : "Criar Esquadrão"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}