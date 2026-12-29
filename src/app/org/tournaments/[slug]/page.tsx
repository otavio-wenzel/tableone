"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  BATTLE_FORMAT_LABELS,
  getBattleFormatBadgeClass,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";
import type { CatalogMove, CatalogSpecies } from "@/components/ShowSixBuilder";
import { TournamentBracketPanel } from "@/components/TournamentBracketPanel";
import { TournamentChatPanel } from "@/components/TournamentChatPanel";
import { AwardBadge } from "@/components/AwardBadge";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import type { BestAwardBadge } from "@/lib/awards-constants";
import { CountryBadge } from "@/components/CountryBadge";

interface OrgTournamentDetail {
  tournament: {
    id: string;
    leagueId?: string | null;
    name: string;
    slug: string;
    status: string;
    mode: string;
    registrationMode: string;
    maxParticipants: number | null;
    bestOf: number;
    battleFormat: string;
    isHybridFormat: boolean;
    allowMegas: boolean;
    requireShowSix: boolean;
    roundDurationMinutes: number;
    chatEnabled: boolean;
  };
  participants: Array<{
    id: string;
    playerId: string | null;
    teamId?: string | null;
    displayNick: string;
    countryCode?: string | null;
    hasAccount: boolean;
    hasShowSix: boolean;
    showSixLocked: boolean;
    bestAward?: BestAwardBadge | null;
  }>;
  viewer: {
    authenticated: boolean;
    adminRole: "MASTER" | "ADMIN" | null;
  };
}

interface TournamentAdminItem {
  userId: string;
  displayNick: string;
  role: "MASTER" | "ADMIN";
  isSelf: boolean;
}

interface MyLeagueOption {
  id: string;
  name: string;
  slug: string;
}

type OrgTournamentTab = "control" | "participants" | "chat" | "admins";

async function safeJson(res: Response) {
  const raw = await res.text();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return { error: `Erro HTTP ${res.status}.` };
  }
}

function OrgTournamentManageContent() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params.slug;

  const [data, setData] = useState<OrgTournamentDetail | null>(null);
  const [catalog, setCatalog] = useState<{
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null>(null);
  const [admins, setAdmins] = useState<TournamentAdminItem[]>([]);
  const [myLeagues, setMyLeagues] = useState<MyLeagueOption[]>([]);
  const [selectedLeagueId, setSelectedLeagueId] = useState("");

  const [activeTab, setActiveTab] = useState<OrgTournamentTab>("control");
  const [manualNicks, setManualNicks] = useState("");
  const [newAdminNick, setNewAdminNick] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const clearToast = useCallback(() => setToast(null), []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, cRes, aRes, lRes] = await Promise.all([
        fetch(`/api/tournaments/${slug}`),
        fetch("/api/catalog"),
        fetch(`/api/tournaments/${slug}/admins`),
        fetch("/api/leagues?mine=1"),
      ]);

      if (tRes.ok) {
        const tJson: OrgTournamentDetail = await tRes.json();
        setData(tJson);
        setSelectedLeagueId(tJson.tournament.leagueId ?? "");
      } else {
        setData(null);
      }

      if (cRes.ok) setCatalog(await cRes.json());
      if (aRes.ok) {
        const aJson = await aRes.json();
        setAdmins(aJson.admins ?? []);
      }
      if (lRes.ok) {
        const lJson = await lRes.json();
        setMyLeagues(lJson.leagues ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handlePatchTournament(
    payload: Record<string, unknown>,
    successMsg: string
  ) {
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao atualizar torneio.",
        });
        return;
      }
      setToast({ type: "success", text: successMsg });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleManualAdd(e: FormEvent) {
    e.preventDefault();
    const nicks = manualNicks
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (nicks.length === 0) return;

    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "manual_add", nicks }),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao adicionar jogadores.",
        });
        return;
      }

      const summary = [
        json.added?.length ? `Adicionados: ${json.added.join(", ")}` : null,
        json.skipped?.length ? `Ignorados: ${json.skipped.join(", ")}` : null,
      ]
        .filter(Boolean)
        .join(" | ");

      setManualNicks("");
      setToast({ type: "success", text: summary || "Lista atualizada!" });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveParticipant(participantId: string, nick: string) {
    if (!window.confirm(`Remover "${nick}" deste torneio?`)) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/participants?participantId=${participantId}`,
        { method: "DELETE" }
      );
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao remover participante.",
        });
        return;
      }
      setToast({ type: "success", text: `${nick} removido do torneio.` });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function sendAdminAction(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/admins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro na operação." });
        return false;
      }
      setToast({ type: "success", text: json.message ?? "Atualizado!" });
      await loadAll();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAdmin(e: FormEvent) {
    e.preventDefault();
    if (!newAdminNick.trim()) return;
    const ok = await sendAdminAction({
      action: "add_admin",
      nick: newAdminNick.trim(),
    });
    if (ok) setNewAdminNick("");
  }

  async function handleStepDown() {
    if (
      !window.confirm(
        "Você deixará a administração deste torneio. Continuar?"
      )
    ) {
      return;
    }
    const ok = await sendAdminAction({ action: "step_down_admin" });
    if (ok) {
      router.push("/org?area=tournaments");
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando gestão do torneio...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Torneio não encontrado.</p>
        <Link
          href="/org?area=tournaments"
          className="text-amber-300 underline text-sm"
        >
          Voltar para meus torneios
        </Link>
      </main>
    );
  }

  const { tournament, participants, viewer } = data;
  const isMaster = viewer.adminRole === "MASTER";
  const isAdmin = viewer.adminRole === "ADMIN";

  // BLINDAGEM DE TELA (403)
  if (!viewer.adminRole) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-center space-y-4">
          <h1 className="text-lg font-bold text-red-200">Acesso Restrito</h1>
          <p className="text-sm text-zinc-300">
            Você não possui permissão ativa de administrador no torneio{" "}
            <strong>{tournament.name}</strong>.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <Link
              href={`/tournaments/${tournament.slug}`}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950"
            >
              Ver página do torneio
            </Link>
            <Link
              href="/org?area=tournaments"
              className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-200"
            >
              Voltar à Organização
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const canEditParticipants =
    tournament.status === "DRAFT" || tournament.status === "REGISTRATION_OPEN";
  const showBracket =
    tournament.status === "IN_PROGRESS" || tournament.status === "COMPLETED";

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 space-y-5">
        <header className="border-b border-amber-500/25 pb-5 space-y-3">
          <Link
            href="/org?area=tournaments"
            className="text-xs font-semibold uppercase tracking-wider text-amber-300 hover:underline"
          >
            ← Meus Torneios
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-extrabold truncate">
                  {tournament.name}
                </h1>
                <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  {viewer.adminRole}
                </span>
                <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-[11px] font-medium text-zinc-200">
                  {TOURNAMENT_STATUS_LABELS[tournament.status] ??
                    tournament.status}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  className={`rounded-full border px-2 py-0.5 font-semibold ${getBattleFormatBadgeClass(
                    tournament.battleFormat
                  )}`}
                >
                  {tournament.isHybridFormat
                    ? "Esquadrões Híbrido"
                    : BATTLE_FORMAT_LABELS[tournament.battleFormat] ??
                      tournament.battleFormat}
                </span>
                <span className="text-zinc-400">
                  · {participants.length} inscrito(s) · MD{tournament.bestOf}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <OrgContextButton
                direction="to-user"
                targetHref={`/tournaments/${tournament.slug}`}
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

        {/* ABAS DO PAINEL DE GESTÃO */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {[
            { id: "control" as const, label: "Controle & Chaves" },
            {
              id: "participants" as const,
              label: `Participantes (${participants.length})`,
            },
            { id: "chat" as const, label: "Chat" },
            {
              id: "admins" as const,
              label: `Equipe & Liga (${admins.length})`,
            },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* ABA 1: CONTROLE DE STATUS E CHAVES (isAdmin={true}) */}
        {activeTab === "control" && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-bold text-amber-200">
                Controle de Ciclo do Torneio
              </h2>

              <div className="flex flex-wrap gap-2">
                {tournament.status === "DRAFT" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handlePatchTournament(
                        { status: "REGISTRATION_OPEN" },
                        "Inscrições abertas!"
                      )
                    }
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    Abrir Inscrições
                  </button>
                )}

                {tournament.status === "REGISTRATION_OPEN" && (
                  <button
                    type="button"
                    disabled={busy || participants.length < 2}
                    onClick={() =>
                      handlePatchTournament(
                        { status: "IN_PROGRESS" },
                        "Torneio iniciado e Rodada 1 gerada!"
                      )
                    }
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                  >
                    Iniciar Torneio (Travar Show 6)
                  </button>
                )}

                {tournament.status === "IN_PROGRESS" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Encerrar manualmente este torneio agora?"
                        )
                      ) {
                        handlePatchTournament(
                          { status: "COMPLETED" },
                          "Torneio encerrado!"
                        );
                      }
                    }}
                    className="rounded-xl bg-sky-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-sky-300 disabled:opacity-40"
                  >
                    Encerrar Torneio
                  </button>
                )}

                {tournament.status !== "COMPLETED" &&
                  tournament.status !== "CANCELLED" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Cancelar este torneio? Esta ação interrompe o andamento."
                          )
                        ) {
                          handlePatchTournament(
                            { status: "CANCELLED" },
                            "Torneio cancelado."
                          );
                        }
                      }}
                      className="rounded-xl border border-red-500/40 px-3.5 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                    >
                      Cancelar Torneio
                    </button>
                  )}

                {tournament.requireShowSix && showBracket && (
                  <Link
                    href={`/metagame?tournament=${encodeURIComponent(
                      tournament.slug
                    )}`}
                    className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
                  >
                    📊 Ver Metagame
                  </Link>
                )}
              </div>
            </section>

            {showBracket ? (
              <TournamentBracketPanel
                slug={tournament.slug}
                bestOf={tournament.bestOf}
                tournamentStatus={tournament.status}
                tournamentMode={tournament.mode}
                isAdmin={true}
                catalog={catalog}
                onTournamentUpdated={loadAll}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-8 text-center text-sm text-zinc-500">
                As chaves e controles de rodada aparecem aqui assim que o torneio for iniciado (mínimo 2 inscritos).
              </div>
            )}
          </div>
        )}

        {/* ABA 2: GESTÃO DE PARTICIPANTES */}
        {activeTab === "participants" && (
          <div className="space-y-5">
            {canEditParticipants && tournament.mode === "SOLO" && (
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
                <h2 className="text-base font-bold">
                  Adicionar Jogadores Manualmente
                </h2>
                <form onSubmit={handleManualAdd} className="space-y-2.5">
                  <textarea
                    rows={3}
                    value={manualNicks}
                    onChange={(e) => setManualNicks(e.target.value)}
                    placeholder={
                      "Informe 1 nick do Pokémon GO por linha ou separados por vírgula..."
                    }
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy || !manualNicks.trim()}
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                  >
                    + Adicionar à Lista
                  </button>
                </form>
              </section>
            )}

            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
              <h2 className="text-base font-bold">
                Inscritos ({participants.length}
                {tournament.maxParticipants
                  ? `/${tournament.maxParticipants}`
                  : ""}
                )
              </h2>

              {participants.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  Nenhum participante inscrito ainda.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
                  {participants.map((p, idx) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="w-6 text-xs font-mono text-zinc-500">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold text-zinc-100">
                          {p.displayNick}
                          <CountryBadge countryCode={p.countryCode}/>
                        </span>
                        <AwardBadge award={p.bestAward ?? null} />
                        {!p.hasAccount && !p.teamId && (
                          <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                            Sem conta
                          </span>
                        )}
                        {p.hasShowSix && (
                          <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300">
                            {p.showSixLocked
                              ? "🔒 Show 6 travado"
                              : "✔ Show 6 enviado"}
                          </span>
                        )}
                      </div>

                      {canEditParticipants && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleRemoveParticipant(p.id, p.displayNick)
                          }
                          className="rounded-lg border border-red-500/35 px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ABA 3: CHAT E MODERAÇÃO */}
        {activeTab === "chat" && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-zinc-100">
                  Chat do Torneio
                </h2>
                <p className="text-xs text-zinc-400">
                  Ative para os participantes combinarem batalhas e trocarem códigos de amizade.
                </p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handlePatchTournament(
                    { chatEnabled: !tournament.chatEnabled },
                    tournament.chatEnabled
                      ? "Chat desativado."
                      : "Chat ativado!"
                  )
                }
                className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition disabled:opacity-40 ${
                  tournament.chatEnabled
                    ? "border-red-500/40 bg-red-500/10 text-red-200 hover:bg-red-500/20"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                }`}
              >
                {tournament.chatEnabled ? "Desativar Chat" : "Ativar Chat"}
              </button>
            </section>

            {tournament.chatEnabled && (
              <TournamentChatPanel slug={tournament.slug} />
            )}
          </div>
        )}

        {/* ABA 4: EQUIPE DE ADMINS E VÍNCULO COM LIGA */}
        {activeTab === "admins" && (
          <div className="space-y-5">
            {/* VÍNCULO COM LIGA (EXCLUSIVO MASTER DO TORNEIO E APENAS LIGAS ONDE É ADMIN) */}
            {isMaster && (
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
                <div>
                  <h2 className="text-base font-bold">Vínculo com Liga</h2>
                  <p className="text-xs text-zinc-400">
                    Vincule este torneio a uma liga onde você possui permissão de administrador.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={selectedLeagueId}
                    onChange={(e) => setSelectedLeagueId(e.target.value)}
                    className="flex-1 min-w-56 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  >
                    <option value="">Torneio avulso (sem liga)</option>
                    {myLeagues.map((lg) => (
                      <option key={lg.id} value={lg.id}>
                        {lg.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={
                      busy ||
                      selectedLeagueId === (tournament.leagueId ?? "")
                    }
                    onClick={() =>
                      handlePatchTournament(
                        { leagueId: selectedLeagueId || null },
                        selectedLeagueId
                          ? "Torneio vinculado à liga!"
                          : "Torneio desvinculado da liga."
                      )
                    }
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                  >
                    Salvar Vínculo
                  </button>
                </div>
              </section>
            )}

            {/* EQUIPE DE ADMINISTRADORES DO TORNEIO */}
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold">
                  Administradores do Torneio ({admins.length})
                </h2>
                <p className="text-xs text-zinc-400">
                  Apenas usuários listados aqui podem operar chaves, participantes e resultados deste torneio.
                </p>
              </div>

              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
                {admins.map((a) => (
                  <div
                    key={a.userId}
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
                        <span className="text-[11px] text-zinc-500">
                          (você)
                        </span>
                      )}
                    </div>

                    {isMaster && !a.isSelf && (
                      <div className="flex flex-wrap gap-2 text-xs">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Transferir o cargo de MASTER deste torneio para ${a.displayNick}? Você passará a ser Admin.`
                              )
                            ) {
                              sendAdminAction({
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
                                `Remover ${a.displayNick} da administração deste torneio?`
                              )
                            ) {
                              sendAdminAction({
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
                <form
                  onSubmit={handleAddAdmin}
                  className="flex flex-wrap gap-2 pt-1"
                >
                  <input
                    type="text"
                    minLength={3}
                    maxLength={15}
                    value={newAdminNick}
                    onChange={(e) => setNewAdminNick(e.target.value)}
                    placeholder="Adicionar admin pelo nick do Pokémon GO..."
                    className="flex-1 min-w-52 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy || !newAdminNick.trim()}
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                  >
                    + Adicionar Admin
                  </button>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}

export default function OrgTournamentManagePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando gestão do torneio...
        </main>
      }
    >
      <OrgTournamentManageContent />
    </Suspense>
  );
}