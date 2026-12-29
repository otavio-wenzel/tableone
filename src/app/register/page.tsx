"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CountrySelect } from "@/components/CountrySelect";

export default function RegisterPage() {
  const router = useRouter();
  const [nick, setNick] = useState("");
  const [email, setEmail] = useState("");
  const [friendCode, setFriendCode] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nick,
          email,
          friendCode: friendCode || undefined,
          countryCode: countryCode || undefined,
          password,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Não foi possível criar a conta.");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("Erro de conexão ao tentar criar a conta.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-xl">
        <div className="mb-6">
          <Link href="/" className="text-sm font-semibold tracking-wider text-emerald-400 uppercase">
            Table One
          </Link>
          <h1 className="mt-1 text-2xl font-bold">Criar conta de Treinador</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Use seu nick exato do Pokémon GO para vincular automaticamente seus torneios anteriores.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-300">
              Nick do Pokémon GO
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={15}
              value={nick}
              onChange={(e) => setNick(e.target.value)}
              placeholder="Ex: AshCuritiba"
              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300">
              E-mail
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@email.com"
              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300">
              Código de Amizade <span className="text-zinc-500">(opcional)</span>
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={friendCode}
              onChange={(e) => setFriendCode(e.target.value)}
              placeholder="1234 5678 9012"
              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <CountrySelect onChange={setCountryCode} value={countryCode}/>

          <div>
            <label className="block text-sm font-medium text-zinc-300">
              Senha
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caracteres"
              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {loading ? "Criando conta..." : "Criar conta"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-zinc-400">
          Já tem conta?{" "}
          <Link href="/login" className="font-medium text-emerald-400 hover:underline">
            Entrar
          </Link>
        </p>
      </div>
    </main>
  );
}