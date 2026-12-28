"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AwardBadge } from "./AwardBadge";
import type { BestAwardBadge } from "@/lib/awards-constants";

interface NavSession {
  authenticated: boolean;
  player: {
    id: string;
    displayNick: string;
    bestAward: BestAwardBadge | null;
  } | null;
}

const NAV_ITEMS = [
  { href: "/tournaments", label: "Torneios", icon: "trophy" },
  { href: "/leagues", label: "Ligas", icon: "crown" },
  { href: "/show-six", label: "Show 6", icon: "grid" },
  { href: "/teams", label: "Equipes", icon: "shield" },
  { href: "/metagame", label: "Meta", icon: "chart" },
] as const;

function NavIcon({ name, active }: { name: string; active: boolean }) {
  const cls = `h-5 w-5 ${active ? "text-emerald-400" : "text-zinc-400"}`;

  if (name === "trophy") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    );
  }
  if (name === "crown") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" />
        <path d="M5 21h14" />
      </svg>
    );
  }
  if (name === "grid") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect width="7" height="7" x="3" y="3" rx="1.5" />
        <rect width="7" height="7" x="14" y="3" rx="1.5" />
        <rect width="7" height="7" x="14" y="14" rx="1.5" />
        <rect width="7" height="7" x="3" y="14" rx="1.5" />
      </svg>
    );
  }
  if (name === "shield") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      </svg>
    );
  }
  return (
    <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path d="M18 17V9" />
      <path d="M13 17V5" />
      <path d="M8 17v-3" />
    </svg>
  );
}

function AppNavigationBars() {
  const pathname = usePathname();
  const [session, setSession] = useState<NavSession | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : { authenticated: false, player: null }))
      .then((data) => setSession(data))
      .catch(() => setSession({ authenticated: false, player: null }));
  }, [pathname]);

  function isActive(href: string) {
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <>
      {/* TOP BAR (DESKTOP + HEADER COMPACTO MOBILE) */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <Link
            href="/"
            className="flex items-center gap-2 font-extrabold tracking-tight text-zinc-100"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500 text-xs font-black text-zinc-950">
              T1
            </span>
            <span className="text-base">
              Table <span className="text-emerald-400">One</span>
            </span>
          </Link>

          {/* MENU DESKTOP */}
          <nav className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* AÇÃO DE CONTA / PERFIL */}
          <div className="flex items-center gap-2">
            {session?.authenticated && session.player ? (
              <Link
                href={`/players/${encodeURIComponent(session.player.displayNick)}`}
                className="flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/90 px-3 py-1.5 text-xs font-semibold text-zinc-100 hover:border-emerald-500/60"
              >
                <span className="max-w-28 truncate">
                  {session.player.displayNick}
                </span>
                <AwardBadge award={session.player.bestAward} />
              </Link>
            ) : (
              <Link
                href="/login"
                className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Entrar
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* BOTTOM TAB BAR FIXA (EXCLUSIVA MOBILE) */}
      <nav
        aria-label="Navegação principal mobile"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/90 bg-zinc-950/95 backdrop-blur-md md:hidden pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition active:scale-95 ${
                  active ? "text-emerald-400" : "text-zinc-400"
                }`}
              >
                <NavIcon name={item.icon} active={active} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
      <Suspense
        fallback={
          <div className="h-14 border-b border-zinc-800/80 bg-zinc-950" />
        }
      >
        <AppNavigationBars />
      </Suspense>

      {/* Espaço extra no fundo no mobile para nada ficar escondido atrás da Bottom Bar */}
      <div className="flex-1 pb-24 md:pb-10">{children}</div>

      <footer className="hidden md:block border-t border-zinc-900 bg-zinc-950 py-5 text-center text-[11px] text-zinc-500 px-4">
        <p>
          Table One · Plataforma independente de torneios competitivos de Pokémon GO.
          Não afiliado à Niantic, Nintendo, Creatures Inc., GAME FREAK ou The Pokémon Company.
        </p>
      </footer>
    </div>
  );
}