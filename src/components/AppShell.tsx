"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { AwardBadge } from "./AwardBadge";
import { AccountModeProvider, useAccountMode } from "./AccountModeContext";
import {
  dispatchOpenGlobalChat,
  GlobalChatWidget,
} from "./GlobalChatWidget";

const USER_NAV_ITEMS = [
  { href: "/tournaments", label: "Torneios", icon: "trophy" },
  { href: "/leagues", label: "Ligas", icon: "crown" },
  { href: "/teams", label: "Times", icon: "grid" },
  { href: "/squads", label: "Esquadrões", icon: "shield" },
  { href: "/metagame", label: "Meta", icon: "chart" },
] as const;

const ORG_NAV_ITEMS = [
  { href: "/org", area: "all", label: "Painel", icon: "briefcase" },
  { href: "/org?area=tournaments", area: "tournaments", label: "Torneios", icon: "trophy" },
  { href: "/org?area=leagues", area: "leagues", label: "Ligas", icon: "crown" },
  { href: "/org?area=squads", area: "squads", label: "Esquadrões", icon: "shield" },
] as const;

function NavIcon({
  name,
  active,
  isOrg,
}: {
  name: string;
  active: boolean;
  isOrg: boolean;
}) {
  const activeColor = isOrg ? "text-amber-400" : "text-emerald-400";
  const cls = `h-5 w-5 ${active ? activeColor : "text-zinc-400"}`;

  if (name === "briefcase") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect width="20" height="14" x="2" y="7" rx="2" />
        <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
      </svg>
    );
  }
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
  const searchParams = useSearchParams();
  const { mode, session, requestModeSwitch, updatePreferences, logout } =
  useAccountMode();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isOrg = session.authenticated && mode === "ORG";
  const currentOrgArea = searchParams.get("area") ?? "all";

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname, searchParams, mode]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen]);

  function isUserItemActive(href: string) {
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  function isOrgItemActive(area: string) {
    if (!pathname.startsWith("/org")) return false;
    if (pathname === "/org") return currentOrgArea === area;
    if (area === "tournaments") return pathname.startsWith("/org/tournaments");
    if (area === "leagues") return pathname.startsWith("/org/leagues");
    if (area === "squads") return pathname.startsWith("/org/squads");
    return false;
  }

  return (
    <>
      {/* TOP BAR (DESKTOP + HEADER COMPACTO MOBILE) */}
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-md transition-colors ${
          isOrg
            ? "border-amber-500/40 bg-zinc-950/90"
            : "border-zinc-800/80 bg-zinc-950/85"
        }`}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <Link
            href={isOrg ? "/org" : "/"}
            className="flex items-center gap-2 font-extrabold tracking-tight text-zinc-100"
          >
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-lg text-xs font-black text-zinc-950 ${
                isOrg ? "bg-amber-400" : "bg-emerald-500"
              }`}
            >
              T1
            </span>
            <span className="text-base">
              Table{" "}
              <span className={isOrg ? "text-amber-400" : "text-emerald-400"}>
                One
              </span>
            </span>
          </Link>

          {/* MENU DESKTOP */}
          <nav className="hidden md:flex items-center gap-1">
            {isOrg
              ? ORG_NAV_ITEMS.map((item) => {
                  const active = isOrgItemActive(item.area);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                        active
                          ? "bg-amber-500/15 text-amber-300"
                          : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })
              : USER_NAV_ITEMS.map((item) => {
                  const active = isUserItemActive(item.href);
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

          {/* BOTÃO DA CONTA / MENU DROPDOWN */}
          <div className="relative flex items-center gap-2" ref={menuRef}>
            {session.authenticated && session.player ? (
              <>
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    isOrg
                      ? "border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                      : "border-zinc-700 bg-zinc-900/90 text-zinc-100 hover:border-emerald-500/60"
                  }`}
                >
                  {isOrg ? (
                    <>
                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                      <span>Organização</span>
                    </>
                  ) : (
                    <>
                      <span className="max-w-28 truncate">
                        {session.player.displayNick}
                      </span>
                      <AwardBadge award={session.player.bestAward} />
                    </>
                  )}
                  <span className="text-[10px] opacity-70">▾</span>
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-2 z-50 w-56 max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-700 bg-zinc-950 p-1.5 shadow-2xl"
                  >
                    {isOrg ? (
                      <>
                        {/* 1ª opção no Modo Organização: voltar ao nome de usuário */}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            requestModeSwitch(
                              "USER",
                              pathname.startsWith("/org")
                                ? "/tournaments"
                                : undefined
                            );
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-emerald-300 hover:bg-zinc-900"
                        >
                          <div className="min-w-0">
                            <p className="truncate">
                              {session.player.displayNick}
                            </p>
                            <p className="text-[10px] font-normal text-zinc-400">
                              Voltar ao modo usuário
                            </p>
                          </div>
                          <span>🎮</span>
                        </button>

                        {/* Perfil continua independente */}
                        <Link
                          href={`/players/${encodeURIComponent(
                            session.player.displayNick
                          )}`}
                          role="menuitem"
                          onClick={() => setMenuOpen(false)}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-900"
                        >
                          <span>Perfil</span>
                          <span className="text-zinc-500">→</span>
                        </Link>
                      </>
                    ) : (
                      <>
                        {/* 1ª opção no Modo Usuário: Perfil */}
                        <Link
                          href={`/players/${encodeURIComponent(
                            session.player.displayNick
                          )}`}
                          role="menuitem"
                          onClick={() => setMenuOpen(false)}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-900"
                        >
                          <span>Perfil</span>
                          <span className="text-zinc-500">→</span>
                        </Link>

                        {/* 2ª opção: Organização */}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            requestModeSwitch("ORG", "/org");
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-amber-300 hover:bg-zinc-900"
                        >
                          <div>
                            <p>Organização</p>
                            <p className="text-[10px] font-normal text-zinc-400">
                              Ligas, torneios e esquadrões
                            </p>
                          </div>
                          <span>⚙</span>
                        </button>
                      </>
                    )}

                    <div className="my-1 border-t border-zinc-800/90" />

                    <div className="px-2 py-1 space-y-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          dispatchOpenGlobalChat();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-900"
                      >
                        <span>💬 Abrir Chats</span>
                        <span className="text-zinc-500">→</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() =>
                          updatePreferences({
                            chatBubbleVisible: !session.preferences.chatBubbleVisible,
                          })
                        }
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900"
                      >
                        <span>Balão flutuante</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            session.preferences.chatBubbleVisible &&
                            session.preferences.chatsEnabled
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-zinc-800 text-zinc-400"
                          }`}
                        >
                          {session.preferences.chatBubbleVisible &&
                          session.preferences.chatsEnabled
                            ? "Ativo"
                            : "Oculto"}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() =>
                          updatePreferences({
                            chatsEnabled: !session.preferences.chatsEnabled,
                          })
                        }
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900"
                      >
                        <span>Chats em geral</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            session.preferences.chatsEnabled
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-red-500/20 text-red-300"
                          }`}
                        >
                          {session.preferences.chatsEnabled ? "Ligado" : "Desligado"}
                        </span>
                      </button>
                    </div>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        logout();
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-medium text-red-300 hover:bg-red-500/10"
                    >
                      <span>Sair</span>
                      <span>↪</span>
                    </button>
                  </div>
                )}
              </>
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
        className={`fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur-md md:hidden pb-[env(safe-area-inset-bottom)] ${
          isOrg
            ? "border-amber-500/40 bg-zinc-950/95"
            : "border-zinc-800 bg-zinc-950/95"
        }`}
      >
        <div className="flex h-16 items-stretch">
          {isOrg
            ? ORG_NAV_ITEMS.map((item) => {
                const active = isOrgItemActive(item.area);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex flex-1 min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-semibold transition active:scale-95 ${
                      active ? "text-amber-400" : "text-zinc-400"
                    }`}
                  >
                    <NavIcon name={item.icon} active={active} isOrg />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })
            : USER_NAV_ITEMS.map((item) => {
                const active = isUserItemActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex flex-1 min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-semibold transition active:scale-95 ${
                      active ? "text-emerald-400" : "text-zinc-400"
                    }`}
                  >
                    <NavIcon name={item.icon} active={active} isOrg={false} />
                    <span className="truncate">{item.label}</span>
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
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 text-zinc-100">{children}</div>
      }
    >
      <AccountModeProvider>
        <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
          <AppNavigationBars />

          {/* Espaço extra no fundo no mobile para nada ficar escondido atrás da Bottom Bar */}
          <div className="flex-1 pb-24 md:pb-10">{children}</div>

          <footer className="hidden md:block border-t border-zinc-900 bg-zinc-950 py-5 text-center text-[11px] text-zinc-500 px-4">
            <p>
              Table One · Plataforma independente de torneios competitivos de Pokémon GO.
              Não afiliado à Niantic, Nintendo, Creatures Inc., GAME FREAK ou The Pokémon Company.
            </p>
          </footer>
        </div>
        <GlobalChatWidget />
      </AccountModeProvider>
    </Suspense>
  );
}