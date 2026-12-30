import { Suspense } from "react";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/session";
import { formatFriendCode } from "@/lib/auth/nick";
import { LogoutButton } from "@/components/LogoutButton";
import { METAGAME_ENABLED } from "@/lib/feature-flags";

async function SessionPanel() {
  const session = await getCurrentUser();

  if (!session) {
    return (
      <div className="flex flex-wrap gap-3">
        <Link
          href="/register"
          className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          Criar conta
        </Link>
        <Link
          href="/login"
          className="rounded-lg border border-zinc-700 px-5 py-2.5 text-sm font-semibold text-zinc-200 hover:border-zinc-500"
        >
          Entrar
        </Link>
      </div>
    );
  }

  const formattedCode = formatFriendCode(session.player.friendCode);

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div className="flex items-center gap-2.5">
        <Link
          href={`/players/${encodeURIComponent(session.player.displayNick)}`}
          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-sm font-medium text-emerald-200 hover:bg-emerald-500/20"
        >
          Meu Perfil
        </Link>
        <LogoutButton />
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-4xl px-4 py-12 space-y-8">
        <header className="space-y-3">
          <span className="inline-block rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold tracking-wider text-emerald-400 uppercase">
            Pokémon GO PvP
          </span>
          <h1 className="text-4xl font-extrabold tracking-tight">Table One</h1>
          <p className="max-w-xl text-zinc-400">
            Torneios solo, ligas recorrentes, confrontos por equipes, Show 6 visual e estatísticas de metagame.
          </p>
        </header>

        <Suspense
          fallback={
            <div className="h-24 rounded-2xl border border-zinc-800 bg-zinc-900/40 animate-pulse" />
          }
        >
          <SessionPanel />
        </Suspense>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/tournaments"
            className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-4 py-3 text-sm font-semibold text-emerald-200 hover:bg-emerald-500/25"
          >
            Explorar & Criar Torneios →
          </Link>
          <Link
            href="/teams"
            className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm font-medium text-zinc-200 hover:border-emerald-500/50 hover:text-white"
          >
            Meus Times →
          </Link>
          <Link
            href="/leagues"
            className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm font-medium text-zinc-200 hover:border-emerald-500/50 hover:text-white"
          >
            Ligas Recorrentes →
          </Link>
          <Link
            href="/squads"
            className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm font-medium text-zinc-200 hover:border-emerald-500/50 hover:text-white"
          >
            Esquadrões →
          </Link>
          {METAGAME_ENABLED && (
            <Link
            href="/metagame"
            className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm font-medium text-zinc-200 hover:border-emerald-500/50 hover:text-white"
          >
            Estatísticas de Metagame →
          </Link>
          )}
        </div>
      </div>
    </main>
  );
}