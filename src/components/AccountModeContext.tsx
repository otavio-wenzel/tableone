"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { BestAwardBadge } from "@/lib/awards-constants";
import {
  DEFAULT_USER_PREFERENCES,
  parseUserPreferences,
  type UserPreferences,
} from "@/lib/user-preferences";

export type AccountMode = "USER" | "ORG";

export interface NavPlayer {
  id: string;
  displayNick: string;
  bestAward: BestAwardBadge | null;
}

export interface NavSessionState {
  authenticated: boolean;
  loading: boolean;
  player: NavPlayer | null;
  preferences: UserPreferences;
}

interface PendingSwitch {
  targetMode: AccountMode;
  redirectTo?: string;
}

interface AccountModeContextValue {
  mode: AccountMode;
  session: NavSessionState;
  requestModeSwitch: (targetMode: AccountMode, redirectTo?: string) => void;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  updatePreferences: (patch: {
    skipOrgModeConfirm?: boolean;
    chatBubbleVisible?: boolean;
    chatsEnabled?: boolean;
    muteTournamentId?: string;
    unmuteTournamentId?: string;
  }) => Promise<void>;
}

const MODE_STORAGE_KEY = "tableone_account_mode";

const AccountModeContext = createContext<AccountModeContextValue | null>(null);

export function AccountModeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const [mode, setMode] = useState<AccountMode>("USER");
  const [session, setSession] = useState<NavSessionState>({
    authenticated: false,
    loading: true,
    player: null,
    preferences: { ...DEFAULT_USER_PREFERENCES },
  });

  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitch | null>(
    null
  );
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [savingPref, setSavingPref] = useState(false);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me");
      if (!res.ok) {
        setSession({
          authenticated: false,
          loading: false,
          player: null,
          preferences: { ...DEFAULT_USER_PREFERENCES },
        });
        setMode("USER");
        return;
      }

      const data = await res.json();
      if (!data.authenticated || !data.player) {
        setSession({
          authenticated: false,
          loading: false,
          player: null,
          preferences: { ...DEFAULT_USER_PREFERENCES },
        });
        setMode("USER");
        return;
      }

      const rawPrefs = data.preferences ?? data.player?.preferences ?? null;
      setSession({
        authenticated: true,
        loading: false,
        player: {
          id: data.player.id,
          displayNick: data.player.displayNick,
          bestAward: data.player.bestAward ?? null,
        },
        preferences: parseUserPreferences(rawPrefs),
      });
    } catch {
      setSession({
        authenticated: false,
        loading: false,
        player: null,
        preferences: { ...DEFAULT_USER_PREFERENCES },
      });
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [pathname, refreshSession]);

  // Sincroniza modo salvo localmente e garante modo ORG ao abrir rotas /org diretamente
  useEffect(() => {
    if (!session.authenticated) {
      setMode("USER");
      return;
    }

    if (pathname.startsWith("/org")) {
      setMode("ORG");
      try {
        window.localStorage.setItem(MODE_STORAGE_KEY, "ORG");
      } catch {
        // ignora ambientes sem storage
      }
      return;
    }

    try {
      const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === "ORG" || saved === "USER") {
        setMode(saved);
      }
    } catch {
      // ignora
    }
  }, [pathname, session.authenticated]);

  const executeSwitch = useCallback(
    (targetMode: AccountMode, redirectTo?: string) => {
      setMode(targetMode);
      try {
        window.localStorage.setItem(MODE_STORAGE_KEY, targetMode);
      } catch {
        // ignora
      }

      if (redirectTo) {
        router.push(redirectTo);
      } else if (targetMode === "ORG") {
        router.push("/org");
      } else if (pathname.startsWith("/org")) {
        router.push("/tournaments");
      }
    },
    [pathname, router]
  );

  const requestModeSwitch = useCallback(
    (targetMode: AccountMode, redirectTo?: string) => {
      if (!session.authenticated) {
        router.push("/login");
        return;
      }

      if (targetMode === mode) {
        if (redirectTo) router.push(redirectTo);
        return;
      }

      if (session.preferences.skipOrgModeConfirm) {
        executeSwitch(targetMode, redirectTo);
        return;
      }

      setDontShowAgain(false);
      setPendingSwitch({ targetMode, redirectTo });
    },
    [
      session.authenticated,
      session.preferences.skipOrgModeConfirm,
      mode,
      executeSwitch,
      router,
    ]
  );

  async function handleConfirmSwitch() {
    if (!pendingSwitch) return;
    const { targetMode, redirectTo } = pendingSwitch;

    if (dontShowAgain) {
      setSavingPref(true);
      try {
        await fetch("/api/auth/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ skipOrgModeConfirm: true }),
        });
        setSession((prev) => ({
          ...prev,
          preferences: { ...prev.preferences, skipOrgModeConfirm: true },
        }));
      } catch {
        // segue a troca mesmo se falhar salvar a preferência
      } finally {
        setSavingPref(false);
      }
    }

    setPendingSwitch(null);
    executeSwitch(targetMode, redirectTo);
  }

  const updatePreferences = useCallback(
    async (patch: {
      skipOrgModeConfirm?: boolean;
      chatBubbleVisible?: boolean;
      chatsEnabled?: boolean;
      muteTournamentId?: string;
      unmuteTournamentId?: string;
    }) => {
      if (!session.authenticated) return;
      try {
        const res = await fetch("/api/auth/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          const json = await res.json();
          if (json.preferences) {
            setSession((prev) => ({
              ...prev,
              preferences: parseUserPreferences(json.preferences),
            }));
          }
        }
      } catch {
        // silencia erro de rede transitório
      }
    },
    [session.authenticated]
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setMode("USER");
    try {
      window.localStorage.removeItem(MODE_STORAGE_KEY);
    } catch {
      // ignora
    }
    setSession({
      authenticated: false,
      loading: false,
      player: null,
      preferences: { ...DEFAULT_USER_PREFERENCES },
    });
    router.push("/");
    router.refresh();
  }, [router]);

  const switchingToOrg = pendingSwitch?.targetMode === "ORG";

  return (
    <AccountModeContext.Provider
      value={{ mode, session, requestModeSwitch, refreshSession, logout, updatePreferences }}
    >
      {children}

      {/* JANELINHA DE CONFIRMAÇÃO DE TROCA DE MODO */}
      {pendingSwitch && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => !savingPref && setPendingSwitch(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-950 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-base ${
                  switchingToOrg
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {switchingToOrg ? "⚙" : "🎮"}
              </span>
              <div>
                <h2 className="text-base font-bold text-zinc-100">
                  {switchingToOrg
                    ? "Entrar no Modo Organização"
                    : "Voltar ao Modo Usuário"}
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Troca de ambiente da conta
                </p>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-zinc-300">
              {switchingToOrg
                ? "Você está prestes a mudar para o modo Organização, onde poderá criar e gerenciar Ligas, Torneios e Esquadrões nos quais possui permissão de administrador."
                : "Você está prestes a voltar para o modo Usuário. Neste ambiente você navega e participa das competições normalmente, sem controles administrativos de Ligas, Torneios ou Esquadrões."}
            </p>

            <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              <span>Não mostrar esta confirmação novamente</span>
            </label>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={savingPref}
                onClick={() => setPendingSwitch(null)}
                className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-300 hover:border-zinc-500 hover:text-white disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingPref}
                onClick={handleConfirmSwitch}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-40 ${
                  switchingToOrg
                    ? "bg-amber-400 hover:bg-amber-300"
                    : "bg-emerald-500 hover:bg-emerald-400"
                }`}
              >
                {savingPref ? "Aplicando..." : "Continuar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AccountModeContext.Provider>
  );
}

export function useAccountMode() {
  const ctx = useContext(AccountModeContext);
  if (!ctx) {
    throw new Error("useAccountMode deve ser usado dentro de AccountModeProvider.");
  }
  return ctx;
}