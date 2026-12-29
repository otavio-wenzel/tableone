"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import {
  BATTLE_FORMAT_LABELS,
  getBattleFormatBadgeClass,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";

interface OrgLeagueDetailData {
  league: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    countryCode: string | null;
    region: string | null;
  };
  viewer: {
    authenticated: boolean;
    adminRole: "MASTER" | "ADMIN" | null;
  };
  standings: Array<{ id: string }>;
  membersCount: number;
  admins: Array<{
    userId?: string;
    displayNick: string;
    role: "MASTER" | "ADMIN";
    isSelf: boolean;
  }>;
  tournaments: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    mode: string;
    battleFormat: string;
    isHybridFormat: boolean;
  }>;
}

function OrgLeagueManageContent() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params.slug;

  const [data, setData] = useState<OrgLeagueDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Form de edição da liga
  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [description, setDescription] = useState("");

  // Form de adicionar admin
  const [adminNick, setAdminNick] = useState("");

  const clearToast = useCallback(() => setToast(null), []);

  const loadLeague = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/leagues/${slug}`);
      if (!res.ok) {
        setData(null);
        return;
      }
      const json: OrgLeagueDetailData = await res.json();
      setData(json);
      setName(json.league.name);
      setRegion(json.league.region ?? "");
      setCountryCode(json.league.countryCode ?? "");
      setDescription(json.league.description ?? "");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadLeague();
  }, [loadLeague]);

  async function sendOrgAction(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/leagues/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro na operação." });
        return false;
      }
      setToast({ type: "success", text: json.message ?? "Atualizado!" });
      await loadLeague();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDetails(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/leagues/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          region: region || null,
          countryCode: countryCode || null,
          description: description || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Não foi possível salvar os dados.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? "Dados da liga atualizados!",
      });
      await loadLeague();
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAdmin(e: FormEvent) {
    e.preventDefault();
    if (!adminNick.trim()) return;
    const ok = await sendOrgAction({
      action: "add_admin",
      nick: adminNick.trim(),
    });
    if (ok) setAdminNick("");
  }

  async function handleStepDown() {
    if (
      !window.confirm(
        "Você deixará de administrar esta liga. Continuar?"
      )
    ) {
      return;
    }
    const ok = await sendOrgAction({ action: "step_down_admin" });
    if (ok) {
      router.push("/org?area=leagues");
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando gestão da liga...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Liga não encontrada.</p>
        <Link
          href="/org?area=leagues"
          className="text-amber-300 underline text-sm"
        >
          Voltar para minhas ligas
        </Link>
      </main>
    );
  }

  const { league, viewer, standings, membersCount, admins, tournaments } = data;
  const isMaster = viewer.adminRole === "MASTER";
  const isAdmin = viewer.adminRole === "ADMIN";

  // BLINDAGEM DE TELA (403)
  if (!viewer.adminRole) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-center space-y-4">
          <h1 className="text-lg font-bold text-red-200">Acesso Restrito</h1>
          <p className="text-sm text-zinc-300">
            Você não possui permissão ativa de administrador na liga{" "}
            <strong>{league.name}</strong>.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <Link
              href={`/leagues/${league.slug}`}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950"
            >
              Ver página pública
            </Link>
            <Link
              href="/org?area=leagues"
              className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-200"
            >
              Voltar à Organização
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-6">
        <header className="border-b border-amber-500/25 pb-5 space-y-3">
          <Link
            href="/org?area=leagues"
            className="text-xs font-semibold uppercase tracking-wider text-amber-300 hover:underline"
          >
            ← Minhas Ligas
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-extrabold truncate">
                  {league.name}
                </h1>
                <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  {viewer.adminRole}
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                {tournaments.length} torneio(s) · {membersCount} participante(s) comunitário(s) · {standings.length} ranqueado(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <OrgContextButton
                direction="to-user"
                targetHref={`/leagues/${league.slug}`}
                label="Ver como Usuário"
              />
              {isAdmin && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleStepDown}
                  className="rounded-xl border border-red-500/40 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                >
                  Deixar de ser Admin
                </button>
              )}
            </div>
          </div>
        </header>

        {/* AÇÕES RÁPIDAS DA LIGA */}
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-amber-200">
            Operações da Liga
          </h2>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href={`/org/tournaments/new?leagueId=${league.id}`}
              className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
            >
              + Nova Edição de Torneio
            </Link>
            <button
              type="button"
              disabled={busy}
              onClick={() => sendOrgAction({ action: "recalculate_standings" })}
              className="rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-40"
            >
              🔄 Recalcular Ranking
            </button>
            <button
              type="button"
              disabled={busy || standings.length === 0}
              onClick={() => {
                if (
                  window.confirm(
                    "Emitir as medalhas oficiais da liga para o Top 4 atual?"
                  )
                ) {
                  sendOrgAction({ action: "award_podium" });
                }
              }}
              className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              👑 Premiar Top 4 da Liga
            </button>
          </div>
          <p className="text-[11px] text-zinc-400">
            Por transparência comunitária, a liga registra automaticamente quem joga seus torneios e não remove participantes da lista comunitária.
          </p>
        </section>

        {/* EQUIPE DE ADMINISTRADORES */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold">
              Administradores da Liga ({admins.length})
            </h2>
            <p className="text-xs text-zinc-400">
              Admins ajudam na gestão da liga e podem vincular torneios. Permissão de torneios individuais continua independente.
            </p>
          </div>

          <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
            {admins.map((a, idx) => (
              <div
                key={a.userId ?? `${a.displayNick}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div className="flex items-center gap-2">
                  <Link
                    href={`/players/${encodeURIComponent(a.displayNick)}`}
                    className="font-semibold text-zinc-100 hover:text-amber-300"
                  >
                    {a.displayNick}
                  </Link>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      a.role === "MASTER"
                        ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                        : "border-sky-400/40 bg-sky-500/15 text-sky-200"
                    }`}
                  >
                    {a.role}
                  </span>
                  {a.isSelf && (
                    <span className="text-[11px] text-zinc-500">(você)</span>
                  )}
                </div>

                {isMaster && !a.isSelf && a.userId && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Transferir o cargo de MASTER da liga para ${a.displayNick}? Você passará a ser Admin.`
                          )
                        ) {
                          sendOrgAction({
                            action: "transfer_master",
                            newMasterUserId: a.userId,
                          });
                        }
                      }}
                      className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
                    >
                      Passar Master
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remover ${a.displayNick} da administração da liga?`
                          )
                        ) {
                          sendOrgAction({
                            action: "remove_admin",
                            userId: a.userId,
                          });
                        }
                      }}
                      className="rounded-lg border border-red-500/35 px-2.5 py-1 text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                    >
                      Remover
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {isMaster && (
            <form onSubmit={handleAddAdmin} className="flex flex-wrap gap-2 pt-1">
              <input
                type="text"
                minLength={3}
                maxLength={15}
                value={adminNick}
                onChange={(e) => setAdminNick(e.target.value)}
                placeholder="Adicionar admin pelo nick do Pokémon GO..."
                className="flex-1 min-w-52 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !adminNick.trim()}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
              >
                + Adicionar Admin
              </button>
            </form>
          )}
        </section>

        {/* EDITAR DADOS DA LIGA */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-bold">Dados da Liga</h2>

          <form onSubmit={handleSaveDetails} className="space-y-4">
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
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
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
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm uppercase text-zinc-100 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Região / Comunidade
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Descrição curta
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-amber-400 px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
              >
                {busy ? "Salvando..." : "Salvar Alterações"}
              </button>
            </div>
          </form>
        </section>

        {/* TORNEIOS VINCULADOS À LIGA */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
          <h2 className="text-base font-bold">
            Torneios Vinculados ({tournaments.length})
          </h2>

          {tournaments.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Nenhum torneio vinculado ainda. Use &ldquo;+ Nova Edição de Torneio&rdquo; acima para criar o primeiro já linkado a esta liga.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {tournaments.map((t) => (
                <Link
                  key={t.id}
                  href={`/tournaments/${t.slug}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 hover:border-amber-500/50 transition"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-zinc-100 truncate">
                      {t.name}
                    </p>
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getBattleFormatBadgeClass(
                        t.battleFormat
                      )}`}
                    >
                      {t.isHybridFormat
                        ? "Esquadrões Híbrido"
                        : BATTLE_FORMAT_LABELS[t.battleFormat] ??
                          t.battleFormat}
                    </span>
                  </div>
                  <span className="shrink-0 text-[11px] text-zinc-400">
                    {TOURNAMENT_STATUS_LABELS[t.status] ?? t.status}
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

export default function OrgLeagueManagePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando gestão da liga...
        </main>
      }
    >
      <OrgLeagueManageContent />
    </Suspense>
  );
}