"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  BATTLE_FORMAT_LABELS,
  getBattleFormatBadgeClass,
  STAGE_FORMAT_LABELS,
  TOURNAMENT_STATUS_LABELS,
  formatBestOfShort,
  formatDurationMinutes,
} from "@/lib/tournament-constants";
import {
  ShowSixBuilder,
  type CatalogMove,
  type CatalogSpecies,
} from "@/components/ShowSixBuilder";
import { ShowSixTeamCard } from "@/components/ShowSixTeamCard";
import { TournamentBracketPanel } from "@/components/TournamentBracketPanel";
import { dispatchOpenGlobalChat } from "@/components/GlobalChatWidget";
import { SquadTournamentSignup } from "@/components/SquadTournamentSignup";
import { AwardBadge } from "@/components/AwardBadge";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import type { BestAwardBadge } from "@/lib/awards-constants";
import type { BattleFormatCode } from "@/lib/battle-formats";
import { CountryBadge } from "@/components/CountryBadge";
import { METAGAME_ENABLED } from "@/lib/feature-flags";

type PublicPageTab = "bracket" | "participants" | "players";

interface RosterMemberItem {
  playerId: string;
  displayNick: string;
  countryCode: string | null;
  hasAccount: boolean;
  bestAward: BestAwardBadge | null;
}

interface RosterPlayerSquadTag {
  id: string;
  tag: string;
  name: string;
  disqualified: boolean;
}

interface RosterPlayerFlat extends RosterMemberItem {
  participantId: string;
  teams?: RosterPlayerSquadTag[];
  teamId: string | null;
  teamTag: string | null;
  teamName: string | null;
  squadDisqualified: boolean;
}

interface TournamentDetailResponse {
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
    battleFormat: BattleFormatCode;
    isHybridFormat: boolean;
    allowMegas: boolean;
    maxMegasPerTeam: number;
    requireShowSix: boolean;
    showSixVisibility: string;
    showSixLockPolicy: string;
    isAtomic: boolean;
    roundDurationMinutes: number;
    chatEnabled: boolean;
    teamMatchSize?: number | null;
    teamMaxRosterSize?: number | null;
    cupRulesSummary?: string | null;
  };
  stages: Array<{
    id: string;
    order: number;
    name: string;
    format: string;
    maxRounds: number | null;
  }>;
  boardConfigs: Array<{
    boardNumber: number;
    battleFormat: string;
    summary?: string;
  }>;
  participants: Array<{
    id: string;
    playerId: string | null;
    teamId?: string | null;
    teamTag?: string | null;
    displayNick: string;
    countryCode?: string | null;
    hasAccount: boolean;
    hasShowSix: boolean;
    showSixLocked: boolean;
    bestAward?: BestAwardBadge | null;
    disqualified?: boolean;
    rosterCount?: number;
    roster?: RosterMemberItem[];
  }>;
  rosterPlayers?: RosterPlayerFlat[];
  viewer: {
    authenticated: boolean;
    adminRole: "MASTER" | "ADMIN" | null;
    isRegistered: boolean;
    myShowSix: {
      entryId: string;
      lockedAt: string | null;
      pokemon: Array<{
        slot: number;
        speciesId: string;
        isShadow: boolean;
        fastMoveId: string;
        chargedMove1Id: string;
        chargedMove2Id: string | null;
        chargedMove3Id: string | null;
      }>;
      canChangeThisRound?: boolean;
      roundNumber?: number;
    } | null;
  };
}

interface SavedTeamOption {
  id: string;
  name: string;
  battleFormat: string;
  pokemon: Array<{
    slot: number;
    speciesId: string;
    isShadow: boolean;
    fastMoveId: string;
    chargedMove1Id: string;
    chargedMove2Id: string | null;
    chargedMove3Id: string | null;
  }>;
}

function getPlayerTeams(pl: RosterPlayerFlat): RosterPlayerSquadTag[] {
  if (pl.teams && pl.teams.length > 0) return pl.teams;
  if (pl.teamId && pl.teamTag) {
    return [
      {
        id: pl.teamId,
        tag: pl.teamTag,
        name: pl.teamName ?? "",
        disqualified: pl.squadDisqualified,
      },
    ];
  }
  return [];
}

async function safeJson(res: Response) {
  const raw = await res.text();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return { error: `Erro HTTP ${res.status}.` };
  }
}

function TournamentDetailContent() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [data, setData] = useState<TournamentDetailResponse | null>(null);
  const [savedTeams, setSavedTeams] = useState<SavedTeamOption[]>([]);
  const [catalog, setCatalog] = useState<{
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null>(null);

  const [pageTab, setPageTab] = useState<PublicPageTab>("bracket");
  const [tabInitialized, setTabInitialized] = useState(false);
  const [playerSearch, setPlayerSearch] = useState("");
  const [squadFilter, setSquadFilter] = useState("ALL");

  const [signupTeamTab, setSignupTeamTab] = useState<"saved" | "new">("saved");
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [newTeamName, setNewTeamName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const clearToast = useCallback(() => setToast(null), []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, cRes, sRes] = await Promise.all([
        fetch(`/api/tournaments/${slug}`),
        fetch("/api/catalog"),
        fetch("/api/teams"),
      ]);

      if (tRes.ok) {
        const tJson: TournamentDetailResponse = await tRes.json();
        setData(tJson);
        if (!tabInitialized) {
          const started =
            tJson.tournament.status === "IN_PROGRESS" ||
            tJson.tournament.status === "COMPLETED";
          setPageTab(started ? "bracket" : "participants");
          setTabInitialized(true);
        }
      } else {
        setData(null);
      }
      if (cRes.ok) {
        setCatalog(await cRes.json());
      }
      if (sRes.ok) {
        const sJson = await sRes.json();
        const list: SavedTeamOption[] = sJson.teams ?? [];
        setSavedTeams(list);
        if (list.length > 0) {
          setSelectedTeamId((prev) => prev || list[0].id);
        } else {
          setSignupTeamTab("new");
        }
      }
    } finally {
      setLoading(false);
    }
  }, [slug, tabInitialized]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const speciesMap = useMemo(
    () => new Map((catalog?.species ?? []).map((s) => [s.id, s])),
    [catalog]
  );

  const selectedSavedTeam = useMemo(
    () => savedTeams.find((t) => t.id === selectedTeamId) ?? null,
    [savedTeams, selectedTeamId]
  );

  const filteredRosterPlayers = useMemo(() => {
    const list = data?.rosterPlayers ?? [];
    const q = playerSearch.trim().toLowerCase();
    return list.filter((pl) => {
      const teams = getPlayerTeams(pl);
      if (
        squadFilter !== "ALL" &&
        !teams.some((t) => t.id === squadFilter)
      ) {
        return false;
      }
      if (
        q &&
        !pl.displayNick.toLowerCase().includes(q) &&
        !teams.some(
          (t) =>
            t.tag.toLowerCase().includes(q) ||
            t.name.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [data?.rosterPlayers, playerSearch, squadFilter]);

  async function handleSelfSignup() {
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "self_signup",
          savedShowSixId: data?.tournament.requireShowSix
            ? selectedTeamId || undefined
            : undefined,
        }),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao se inscrever.",
        });
        return;
      }
      setToast({ type: "success", text: "Inscrição confirmada com sucesso!" });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSignupWithNewTeam(
    payload: Array<{
      slot: number;
      speciesId: string;
      isShadow: boolean;
      fastMoveId: string;
      chargedMove1Id: string;
      chargedMove2Id: string | null;
    }>
  ) {
    if (newTeamName.trim().length < 2) {
      return {
        ok: false,
        errors: [
          "Informe um nome com pelo menos 2 caracteres para salvar o time.",
        ],
      };
    }

    const res = await fetch(`/api/tournaments/${slug}/participants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "self_signup_new_team",
        teamName: newTeamName.trim(),
        team: payload,
      }),
    });

    const json = await safeJson(res);
    if (!res.ok) {
      return {
        ok: false,
        errors: json.errors ?? [
          json.error ?? "Não foi possível inscrever o time.",
        ],
      };
    }

    setNewTeamName("");
    setToast({
      type: "success",
      text: "Time salvo na sua biblioteca e inscrição confirmada!",
    });
    await loadAll();
    return { ok: true };
  }

  async function handleSelfWithdraw() {
    if (!window.confirm("Deseja cancelar sua inscrição neste torneio?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "DELETE",
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao cancelar inscrição.",
        });
        return;
      }
      setToast({ type: "success", text: "Inscrição cancelada." });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSwapRoundTeam() {
    if (!selectedTeamId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/show-six`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ savedShowSixId: selectedTeamId }),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao trocar time.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? "Time atualizado!",
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando torneio...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Torneio não encontrado.</p>
        <Link href="/tournaments" className="text-emerald-400 underline text-sm">
          Voltar para torneios
        </Link>
      </main>
    );
  }

  const { tournament, stages, boardConfigs, participants, viewer } = data;
  const rosterPlayers = data.rosterPlayers ?? [];
  const isTeamMode = tournament.mode === "TEAM";
  const primaryStage = stages[0];
  const showBracket =
    tournament.status === "IN_PROGRESS" || tournament.status === "COMPLETED";

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-6xl px-4 py-5 sm:py-7 space-y-5">
        {/* CABEÇALHO COMPACTO + ABAS PRINCIPAIS */}
        <header className="border-b border-zinc-800 pb-4 space-y-3">
          <Link
            href="/tournaments"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Todos os Torneios
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-extrabold">
                {tournament.name}
              </h1>
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                {TOURNAMENT_STATUS_LABELS[tournament.status] ??
                  tournament.status}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {viewer.adminRole && (
                <OrgContextButton
                  targetHref={`/org/tournaments/${tournament.slug}`}
                />
              )}

              {tournament.chatEnabled &&
                viewer.authenticated &&
                tournament.status !== "COMPLETED" &&
                tournament.status !== "CANCELLED" && (
                  <button
                    type="button"
                    onClick={() => dispatchOpenGlobalChat(tournament.slug)}
                    className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                  >
                    💬 Chat
                  </button>
                )}

              {METAGAME_ENABLED &&
                tournament.requireShowSix &&
                (tournament.status === "IN_PROGRESS" ||
                  tournament.status === "COMPLETED") && (
                  <Link
                    href={`/metagame?tournamentId=${encodeURIComponent(
                      tournament.id
                    )}`}
                    className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
                  >
                    📊 Metagame
                  </Link>
                )}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs text-zinc-300">
            <span
              className={`rounded-full border px-2.5 py-0.5 font-semibold ${getBattleFormatBadgeClass(
                tournament.battleFormat
              )}`}
            >
              {tournament.isHybridFormat
                ? "Esquadrões Híbrido"
                : BATTLE_FORMAT_LABELS[tournament.battleFormat] ??
                  tournament.battleFormat}
            </span>
            {primaryStage && (
              <span className="rounded-full bg-zinc-900 border border-zinc-800 px-2.5 py-0.5">
                {STAGE_FORMAT_LABELS[primaryStage.format]}
                {primaryStage.maxRounds
                  ? ` (${primaryStage.maxRounds} rodadas)`
                  : ""}
              </span>
            )}
            <span className="rounded-full bg-zinc-900 border border-zinc-800 px-2.5 py-0.5">
              {formatBestOfShort(tournament.bestOf)} ·{" "}
              {formatDurationMinutes(tournament.roundDurationMinutes)}
            </span>
            <span className="rounded-full bg-zinc-900 border border-zinc-800 px-2.5 py-0.5">
              {tournament.allowMegas ? "Mega Permitida (1)" : "Sem Megas"}
            </span>
            <span className="rounded-full bg-zinc-900 border border-zinc-800 px-2.5 py-0.5">
              {tournament.requireShowSix
                ? tournament.showSixLockPolicy === "FIXED_TOURNAMENT"
                  ? "Show 6 Fixo"
                  : "Show 6 por Rodada"
                : "Sem Show 6"}
            </span>
          </div>

          {tournament.cupRulesSummary && (
            <p className="text-xs text-emerald-300">
              Regras da Copa: {tournament.cupRulesSummary}
            </p>
          )}

          {tournament.isHybridFormat && boardConfigs.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-0.5 text-xs">
              {boardConfigs.map((b) => (
                <span
                  key={b.boardNumber}
                  className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-sky-200"
                >
                  Mesa {b.boardNumber}:{" "}
                  {b.summary ??
                    BATTLE_FORMAT_LABELS[b.battleFormat] ??
                    b.battleFormat}
                </span>
              ))}
            </div>
          )}

          {/* ABAS PRINCIPAIS DA PÁGINA */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
            {showBracket && (
              <button
                type="button"
                onClick={() => setPageTab("bracket")}
                className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  pageTab === "bracket"
                    ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Chaves &amp; Classificação
              </button>
            )}

            <button
              type="button"
              onClick={() => setPageTab("participants")}
              className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                pageTab === "participants"
                  ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                  : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {isTeamMode
                ? `Esquadrões (${participants.length})`
                : `Participantes (${participants.length})`}
            </button>

            {isTeamMode && (
              <button
                type="button"
                onClick={() => setPageTab("players")}
                className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  pageTab === "players"
                    ? "border-sky-400/70 bg-sky-500/15 text-sky-200"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Jogadores ({rosterPlayers.length})
              </button>
            )}
          </div>
        </header>

        {/* PAINEL DE INSCRIÇÃO (SOLO OU ESQUADRÃO) */}
        {tournament.status === "REGISTRATION_OPEN" &&
          tournament.registrationMode === "OPEN_SIGNUP" && (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5 space-y-4">
              <h2 className="text-base font-bold">
                {isTeamMode ? "Inscrição de Esquadrão" : "Sua Inscrição"}
              </h2>

              {!viewer.authenticated ? (
                <p className="text-sm text-zinc-400">
                  <Link href="/login" className="text-emerald-400 underline">
                    Entre na sua conta
                  </Link>{" "}
                  para se inscrever neste torneio.
                </p>
              ) : isTeamMode ? (
                <SquadTournamentSignup
                  slug={tournament.slug}
                  minRoster={tournament.teamMatchSize ?? 1}
                  maxRoster={tournament.teamMaxRosterSize ?? 10}
                  onRegistered={loadAll}
                />
              ) : viewer.isRegistered ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-emerald-300 font-medium">
                      ✔ Você está inscrito neste torneio.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSelfWithdraw}
                      className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                    >
                      Cancelar inscrição
                    </button>
                  </div>

                  {viewer.myShowSix && catalog && (
                    <ShowSixTeamCard
                      slots={viewer.myShowSix.pokemon}
                      speciesMap={speciesMap}
                      movesMap={catalog.moves}
                      compact
                    />
                  )}
                </div>
              ) : !tournament.requireShowSix ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSelfSignup}
                  className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  {busy ? "Inscrevendo..." : "Confirmar Inscrição"}
                </button>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSignupTeamTab("saved")}
                      className={`rounded-lg px-3.5 py-2 text-xs font-semibold border transition ${
                        signupTeamTab === "saved"
                          ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                          : "border-zinc-700 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      Usar time salvo ({savedTeams.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSignupTeamTab("new")}
                      className={`rounded-lg px-3.5 py-2 text-xs font-semibold border transition ${
                        signupTeamTab === "new"
                          ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                          : "border-zinc-700 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      + Criar novo time agora
                    </button>
                  </div>

                  {signupTeamTab === "saved" ? (
                    <div className="space-y-4">
                      {savedTeams.length === 0 ? (
                        <p className="text-sm text-amber-300">
                          Você ainda não tem times salvos. Use a aba &ldquo;+ Criar novo time agora&rdquo;.
                        </p>
                      ) : (
                        <>
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              Escolha um Time Show 6 da sua biblioteca
                            </label>
                            <select
                              value={selectedTeamId}
                              onChange={(e) => setSelectedTeamId(e.target.value)}
                              className="mt-1.5 w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                            >
                              {savedTeams.map((team) => (
                                <option key={team.id} value={team.id}>
                                  {team.name} (
                                  {BATTLE_FORMAT_LABELS[team.battleFormat] ??
                                    team.battleFormat}
                                  )
                                </option>
                              ))}
                            </select>
                          </div>

                          {selectedSavedTeam && catalog && (
                            <ShowSixTeamCard
                              slots={selectedSavedTeam.pokemon}
                              speciesMap={speciesMap}
                              movesMap={catalog.moves}
                              compact
                            />
                          )}

                          <button
                            type="button"
                            disabled={busy || !selectedTeamId}
                            onClick={handleSelfSignup}
                            className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                          >
                            {busy
                              ? "Inscrevendo..."
                              : "Confirmar Inscrição com Este Time"}
                          </button>
                        </>
                      )}
                    </div>
                  ) : (
                    catalog && (
                      <div className="space-y-4">
                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                            Nome do Time (será salvo também na sua biblioteca)
                          </label>
                          <input
                            type="text"
                            value={newTeamName}
                            onChange={(e) => setNewTeamName(e.target.value)}
                            placeholder={`Ex: ${tournament.name.slice(0, 30)}`}
                            maxLength={60}
                            className="mt-1.5 w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>

                        <ShowSixBuilder
                          catalog={catalog}
                          battleFormat={tournament.battleFormat}
                          allowMegas={tournament.allowMegas}
                          maxMegasPerTeam={tournament.maxMegasPerTeam}
                          enforceSpeciesClause={true}
                          submitLabel="Salvar Time e Confirmar Inscrição"
                          onSave={handleSignupWithNewTeam}
                        />
                      </div>
                    )
                  )}
                </div>
              )}
            </section>
          )}

        {/* ABA 1: CHAVES, CONFRONTOS E CLASSIFICAÇÃO */}
        {pageTab === "bracket" && showBracket && (
          <div className="space-y-5">
            {/* MEU SHOW 6 NO SOLO QUANDO EM ANDAMENTO */}
            {!isTeamMode &&
              tournament.status !== "REGISTRATION_OPEN" &&
              viewer.myShowSix &&
              catalog && (
                <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold">
                        Seu Time Show 6 Registrado
                      </h2>
                      {viewer.myShowSix.roundNumber ? (
                        <span className="rounded-full border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                          Rodada {viewer.myShowSix.roundNumber}
                        </span>
                      ) : null}
                    </div>
                    {viewer.myShowSix.lockedAt && (
                      <span className="rounded-full bg-amber-500/15 border border-amber-500/40 px-2.5 py-0.5 text-[11px] text-amber-300">
                        🔒 Travado
                      </span>
                    )}
                  </div>

                  <ShowSixTeamCard
                    slots={viewer.myShowSix.pokemon}
                    speciesMap={speciesMap}
                    movesMap={catalog.moves}
                    compact
                  />

                  {viewer.myShowSix.canChangeThisRound &&
                    savedTeams.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-zinc-800">
                        <select
                          value={selectedTeamId}
                          onChange={(e) => setSelectedTeamId(e.target.value)}
                          className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs"
                        >
                          {savedTeams.map((team) => (
                            <option key={team.id} value={team.id}>
                              {team.name} (
                              {BATTLE_FORMAT_LABELS[team.battleFormat] ??
                                team.battleFormat}
                              )
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy || !selectedTeamId}
                          onClick={handleSwapRoundTeam}
                          className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                        >
                          {busy ? "Atualizando..." : "Usar este time na rodada"}
                        </button>
                      </div>
                    )}
                </section>
              )}

            <TournamentBracketPanel
              slug={tournament.slug}
              bestOf={tournament.bestOf}
              tournamentStatus={tournament.status}
              tournamentMode={tournament.mode}
              isAdmin={false}
              catalog={catalog}
              onTournamentUpdated={loadAll}
            />
          </div>
        )}

        {/* ABA 2: ESQUADRÕES (OU PARTICIPANTES SOLO) */}
        {pageTab === "participants" && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
            <h2 className="text-sm font-bold">
              {isTeamMode ? "Esquadrões Inscritos" : "Participantes"} (
              {participants.length}
              {tournament.maxParticipants
                ? `/${tournament.maxParticipants}`
                : ""}
              )
            </h2>

            {participants.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Nenhum {isTeamMode ? "esquadrão" : "participante"} inscrito ainda.
              </p>
            ) : (
              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
                {participants.map((p, idx) => (
                  <div
                    key={p.id}
                    className="px-4 py-3 text-sm space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-6 text-xs font-mono text-zinc-500">
                          #{idx + 1}
                        </span>
                        {p.teamTag ? (
                          <Link
                            href={`/squads/${encodeURIComponent(p.teamTag)}`}
                            className={`inline-flex items-center gap-1.5 font-semibold hover:text-emerald-300 ${
                              p.disqualified
                                ? "text-zinc-500 line-through"
                                : "text-zinc-100"
                            }`}
                          >
                            <span>{p.displayNick}</span>
                            <CountryBadge countryCode={p.countryCode} />
                          </Link>
                        ) : (
                          <Link
                            href={`/players/${encodeURIComponent(p.displayNick)}`}
                            className={`inline-flex items-center gap-1.5 font-semibold hover:text-emerald-300 ${
                              p.disqualified
                                ? "text-zinc-500 line-through"
                                : "text-zinc-100"
                            }`}
                          >
                            <span>{p.displayNick}</span>
                            <CountryBadge countryCode={p.countryCode} />
                          </Link>
                        )}
                        <AwardBadge award={p.bestAward ?? null} />
                        {!p.hasAccount && !p.teamId && (
                          <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                            Sem conta
                          </span>
                        )}
                        {p.disqualified && (
                          <span className="rounded border border-red-500/35 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                            DQ
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {isTeamMode && (
                          <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400">
                            {p.rosterCount ?? 0} jogador(es)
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
                    </div>

                    {isTeamMode && p.roster && p.roster.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pl-8">
                        {p.roster.map((m) => (
                          <Link
                            key={m.playerId}
                            href={`/players/${encodeURIComponent(m.displayNick)}`}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/70 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-200"
                          >
                            <span>{m.displayNick}</span>
                            <CountryBadge countryCode={m.countryCode} />
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ABA 3: JOGADORES INDIVIDUAIS DO TORNEIO DE ESQUADRÕES */}
        {pageTab === "players" && isTeamMode && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-sky-200">
                Jogadores Individuais no Torneio ({rosterPlayers.length})
              </h2>
              {showBracket && (
                <button
                  type="button"
                  onClick={() => setPageTab("bracket")}
                  className="text-xs font-semibold text-emerald-400 hover:underline"
                >
                  Ver Ranking Individual em Chaves &amp; Classificação →
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={playerSearch}
                onChange={(e) => setPlayerSearch(e.target.value)}
                placeholder="Buscar jogador ou esquadrão..."
                className="flex-1 min-w-44 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
              />
              {participants.length > 1 && (
                <select
                  value={squadFilter}
                  onChange={(e) => setSquadFilter(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 focus:border-sky-500 focus:outline-none"
                >
                  <option value="ALL">Todos os Esquadrões</option>
                  {participants.map(
                    (p) =>
                      p.teamId && (
                        <option key={p.teamId} value={p.teamId}>
                          {p.displayNick}
                        </option>
                      )
                  )}
                </select>
              )}
            </div>

            {filteredRosterPlayers.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Nenhum jogador encontrado.
              </p>
            ) : (
              <div className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800 bg-zinc-950/50">
                {filteredRosterPlayers.map((pl, idx) => {
                  const plTeams = getPlayerTeams(pl);
                  return (
                    <div
                      key={pl.playerId}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs sm:text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-6 text-xs font-mono text-zinc-500">
                          #{idx + 1}
                        </span>
                        <Link
                          href={`/players/${encodeURIComponent(pl.displayNick)}`}
                          className={`inline-flex items-center gap-1.5 font-semibold hover:text-emerald-300 ${
                            pl.squadDisqualified
                              ? "text-zinc-500 line-through"
                              : "text-zinc-100"
                          }`}
                        >
                          <span>{pl.displayNick}</span>
                          <CountryBadge countryCode={pl.countryCode} />
                        </Link>
                        <AwardBadge award={pl.bestAward} />
                      </div>

                      {plTeams.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {plTeams.map((tm) => (
                            <Link
                              key={tm.id}
                              href={`/squads/${encodeURIComponent(tm.tag)}`}
                              title={tm.name}
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                                tm.disqualified
                                  ? "border-red-500/30 bg-red-500/10 text-red-300 line-through"
                                  : "border-zinc-800 bg-zinc-900 text-sky-200 hover:border-sky-500/50"
                              }`}
                            >
                              {tm.tag}
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

export default function TournamentDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando torneio...
        </main>
      }
    >
      <TournamentDetailContent />
    </Suspense>
  );
}