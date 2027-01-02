"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  BATTLE_FORMAT_LABELS,
  getBattleFormatBadgeClass,
  getStageFormatLabel,
  TOURNAMENT_STATUS_LABELS,
  formatBestOfLabel,
  formatDurationMinutes,
} from "@/lib/tournament-constants";
import {
  ShowSixBuilder,
  type CatalogMove,
  type CatalogSpecies,
  type ShowSixSubmitSlot,
  type SlotDraft,
} from "@/components/ShowSixBuilder";
import { ShowSixTeamCard } from "@/components/ShowSixTeamCard";
import { TournamentBracketPanel } from "@/components/TournamentBracketPanel";
import { dispatchOpenGlobalChat } from "@/components/GlobalChatWidget";
import { SquadTournamentSignup } from "@/components/SquadTournamentSignup";
import { AwardBadge } from "@/components/AwardBadge";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import { SquadTagBadge } from "@/components/SquadTagBadge";
import type { BestAwardBadge } from "@/lib/awards-constants";
import type { BattleFormatCode } from "@/lib/battle-formats";
import { CountryBadge } from "@/components/CountryBadge";
import { METAGAME_ENABLED } from "@/lib/feature-flags";

type PublicPageTab =
  | "info"
  | "registration"
  | "bracket"
  | "participants"
  | "players"
  | "my_teams";

interface PrimarySquadRef {
  teamId: string;
  tag: string;
  name: string;
}

interface RequiredShowSixSlotItem {
  slotKey: string;
  boardNumber: number;
  coveredBoardNumbers: number[];
  battleFormat: BattleFormatCode;
  allowMegas: boolean;
  maxMegasPerTeam: number;
  allowedTags: string[];
  bannedTags: string[];
  label: string;
}

interface ShowSixSlotPokemon {
  slot: number;
  speciesId: string;
  isShadow: boolean;
  fastMoveId: string;
  chargedMove1Id: string;
  chargedMove2Id: string | null;
  chargedMove3Id: string | null;
}

interface MySlotEntryData {
  entryId: string;
  savedShowSixId: string | null;
  lockedAt: string | null;
  pokemon: ShowSixSlotPokemon[];
}

interface RosterMemberItem {
  playerId: string;
  displayNick: string;
  countryCode: string | null;
  hasAccount: boolean;
  hasShowSix?: boolean;
  showSixCount?: number;
  requiredShowSixCount?: number;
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
    description?: string | null;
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
    allowedTags?: string[];
    bannedTags?: string[];
    requireShowSix: boolean;
    showSixVisibility: string;
    showSixLockPolicy: string;
    isAtomic: boolean;
    roundDurationMinutes: number;
    chatEnabled: boolean;
    teamMatchSize?: number | null;
    teamMaxRosterSize?: number | null;
    teamLineupMode?: string | null;
    allowMultiSquadPlayer?: boolean;
    cupRulesSummary?: string | null;
    startMode?: string;
    startsAt?: string | null;
    endsAt?: string | null;
    registrationOpensAt?: string | null;
    registrationClosesAt?: string | null;
  };
  league?: {
    id: string;
    name: string;
    slug: string;
    region: string | null;
    countryCode: string | null;
  } | null;
  stages: Array<{
    id: string;
    order: number;
    name: string;
    format: string;
    maxRounds: number | null;
    autoRounds?: boolean;
    durationMinutes?: number;
    timeControlScope?: string;
    advanceCount?: number | null;
    advanceScope?: string;
  }>;
  boardConfigs: Array<{
    boardNumber: number;
    battleFormat: string;
    summary?: string;
  }>;
  requiredShowSixSlots?: RequiredShowSixSlotItem[];
  participants: Array<{
    id: string;
    playerId: string | null;
    teamId?: string | null;
    teamTag?: string | null;
    primarySquad?: PrimarySquadRef | null;
    displayNick: string;
    countryCode?: string | null;
    hasAccount: boolean;
    hasShowSix: boolean;
    showSixLocked: boolean;
    bestAward?: BestAwardBadge | null;
    disqualified?: boolean;
    rosterCount?: number;
    readyRosterCount?: number;
    missingRosterCount?: number;
    roster?: RosterMemberItem[];
  }>;
  rosterPlayers?: RosterPlayerFlat[];
  viewer: {
    authenticated: boolean;
    adminRole: "MASTER" | "ADMIN" | null;
    isRegistered: boolean;
    isInSquadRoster?: boolean;
    hasRegisteredSquad?: boolean;
    mySquadTags?: RosterPlayerSquadTag[];
    myShowSix: {
      entryId: string;
      lockedAt: string | null;
      pokemon: ShowSixSlotPokemon[];
      canChangeThisRound?: boolean;
      roundNumber?: number;
    } | null;
    myShowSixBySlotKey?: Record<string, MySlotEntryData>;
  };
}

interface SavedTeamOption {
  id: string;
  name: string;
  battleFormat: string;
  pokemon: ShowSixSlotPokemon[];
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

function toSlotDrafts(pokemon: ShowSixSlotPokemon[]): SlotDraft[] {
  return pokemon.map((p) => ({
    slot: p.slot,
    speciesId: p.speciesId,
    isShadow: p.isShadow,
    fastMoveId: p.fastMoveId,
    chargedMove1Id: p.chargedMove1Id,
    chargedMove2Id: p.chargedMove2Id ?? "",
  }));
}

function formatDateTimePt(iso: string | null | undefined): string {
  if (!iso) return "Não definido";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Não definido";
  return d.toLocaleString("pt-BR");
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

  const [pageTab, setPageTab] = useState<PublicPageTab>("info");
  const [tabInitialized, setTabInitialized] = useState(false);
  const [playerSearch, setPlayerSearch] = useState("");
  const [squadFilter, setSquadFilter] = useState("ALL");

  const [activeSlotKey, setActiveSlotKey] = useState<string | null>(null);
  const [preStartEditor, setPreStartEditor] = useState<
    "closed" | "saved" | "builder_edit" | "builder_new"
  >("closed");
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [saveToLibrary, setSaveToLibrary] = useState(true);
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
          const isPreStartNow =
            tJson.tournament.status === "DRAFT" ||
            tJson.tournament.status === "REGISTRATION_OPEN";
          const isCompeting = Boolean(
            tJson.viewer.isRegistered ||
              tJson.viewer.isInSquadRoster ||
              tJson.viewer.hasRegisteredSquad
          );
          const hasRegistrationTab =
            isPreStartNow &&
            (tJson.tournament.registrationMode === "OPEN_SIGNUP" || isCompeting);

          if (started) {
            setPageTab(isCompeting ? "bracket" : "info");
          } else if (isCompeting && hasRegistrationTab) {
            setPageTab("registration");
          } else {
            setPageTab("info");
          }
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

  const requiredSlots = useMemo(
    () => data?.requiredShowSixSlots ?? [],
    [data?.requiredShowSixSlots]
  );

  const activeSlotObj = useMemo(
    () =>
      requiredSlots.find((s) => s.slotKey === activeSlotKey) ??
      requiredSlots[0] ??
      null,
    [requiredSlots, activeSlotKey]
  );

  const sortedSavedTeamsForActiveSlot = useMemo(() => {
    if (!activeSlotObj) return savedTeams;
    return [...savedTeams].sort((a, b) => {
      const aMatch = a.battleFormat === activeSlotObj.battleFormat ? 0 : 1;
      const bMatch = b.battleFormat === activeSlotObj.battleFormat ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [savedTeams, activeSlotObj]);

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

  function openSlotEditor(
    slotKey: string,
    mode: "saved" | "builder_edit" | "builder_new"
  ) {
    if (activeSlotKey === slotKey && preStartEditor === mode) {
      setPreStartEditor("closed");
      return;
    }
    setActiveSlotKey(slotKey);
    setPreStartEditor(mode);

    const slot = requiredSlots.find((s) => s.slotKey === slotKey);
    if (slot && savedTeams.length > 0) {
      const bestMatch = savedTeams.find(
        (t) => t.battleFormat === slot.battleFormat
      );
      if (bestMatch) setSelectedTeamId(bestMatch.id);
    }
  }

  async function handleSelfSignup() {
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "self_signup" }),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao se inscrever.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.needsShowSixRegistration
          ? "Inscrição confirmada! Agora cadastre seu Time Show 6 na aba Meu Time antes do início do torneio."
          : "Inscrição confirmada com sucesso!",
      });
      if (json.needsShowSixRegistration && requiredSlots[0]) {
        setPageTab("my_teams");
        openSlotEditor(
          requiredSlots[0].slotKey,
          savedTeams.length > 0 ? "saved" : "builder_new"
        );
      }
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleRegisterSavedTeam(slotKey: string) {
    if (!selectedTeamId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/show-six`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          savedShowSixId: selectedTeamId,
          slotKey,
        }),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao registrar o time.",
        });
        return;
      }
      setPreStartEditor("closed");
      setToast({
        type: "success",
        text: json.message ?? "Time Show 6 registrado!",
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveBuilderTeam(
    slotKey: string,
    slots: ShowSixSubmitSlot[]
  ) {
    if (saveToLibrary && newTeamName.trim().length < 2) {
      return {
        ok: false,
        errors: [
          "Informe um nome com pelo menos 2 caracteres para salvar na sua biblioteca.",
        ],
      };
    }

    const res = await fetch(`/api/tournaments/${slug}/show-six`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        team: slots,
        saveToLibrary,
        teamName: saveToLibrary ? newTeamName.trim() : undefined,
        slotKey,
      }),
    });

    const json = await safeJson(res);
    if (!res.ok) {
      return {
        ok: false,
        errors: json.errors ?? [
          json.error ?? "Não foi possível salvar o time.",
        ],
      };
    }

    setNewTeamName("");
    setPreStartEditor("closed");
    setToast({
      type: "success",
      text: json.message ?? "Time Show 6 salvo com sucesso!",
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
      setPreStartEditor("closed");
      setToast({ type: "success", text: "Inscrição cancelada." });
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

  const { tournament, league, stages, boardConfigs, participants, viewer } =
    data;
  const rosterPlayers = data.rosterPlayers ?? [];
  const isTeamMode = tournament.mode === "TEAM";
  const isPreStart =
    tournament.status === "DRAFT" || tournament.status === "REGISTRATION_OPEN";
  const showBracket =
    tournament.status === "IN_PROGRESS" || tournament.status === "COMPLETED";

  const requiresFixedShowSix = Boolean(
    tournament.requireShowSix &&
      tournament.showSixLockPolicy === "FIXED_TOURNAMENT"
  );
  const isPerRoundShowSix = Boolean(
    tournament.requireShowSix && tournament.showSixLockPolicy === "PER_ROUND"
  );

  const viewerIsPlayerInTournament = isTeamMode
    ? Boolean(viewer.isInSquadRoster)
    : viewer.isRegistered;

  const isViewerParticipantOrManager = Boolean(
    viewerIsPlayerInTournament || viewer.hasRegisteredSquad
  );

  const showRegistrationTab = Boolean(
    isPreStart &&
      (tournament.registrationMode === "OPEN_SIGNUP" ||
        isViewerParticipantOrManager)
  );

  const showMyTeamsTab = Boolean(
    viewerIsPlayerInTournament &&
      tournament.requireShowSix &&
      (requiresFixedShowSix || showBracket)
  );

  const mySlotsMap = viewer.myShowSixBySlotKey ?? {};
  const registeredSlotCount = requiredSlots.filter((s) =>
    Boolean(mySlotsMap[s.slotKey])
  ).length;
  const hasAtLeastOneFixedTeam = registeredSlotCount >= 1;

  const needsUrgentTeamAlert = Boolean(
    isPreStart &&
      requiresFixedShowSix &&
      viewerIsPlayerInTournament &&
      requiredSlots.length > 0 &&
      !hasAtLeastOneFixedTeam
  );

  const myTeamsTabLabel =
    requiredSlots.length > 1 || isPerRoundShowSix ? "Meus Times" : "Meu Time";

  const renderMyFixedShowSixSlots = (editable: boolean) => (
    <div className="space-y-4">
      {editable &&
        isTeamMode &&
        requiredSlots.length > 1 &&
        hasAtLeastOneFixedTeam && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            ✔ Você já registrou{" "}
            <strong>
              {registeredSlotCount} de {requiredSlots.length}
            </strong>{" "}
            modalidade(s) e está liberado! Cadastre os outros metas abaixo apenas se quiser jogar em mesas de outras categorias.
          </div>
        )}

      {!editable && !hasAtLeastOneFixedTeam && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
          Você não cadastrou nenhum Time Show 6 antes do início do torneio. Como este torneio usa time fixo, não é mais possível cadastrar times e qualquer mesa em que for escalado resultará em W.O. automático.
        </div>
      )}

      {requiredSlots.map((slot) => {
        const entry = mySlotsMap[slot.slotKey] ?? null;
        if (!editable && !entry) return null;

        const isEditingThisSlot =
          editable &&
          activeSlotKey === slot.slotKey &&
          preStartEditor !== "closed";

        return (
          <div
            key={slot.slotKey}
            className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-xs font-bold text-zinc-100">
                  {requiredSlots.length > 1
                    ? slot.label
                    : `Show 6 · ${slot.label}`}
                </span>
                {entry ? (
                  <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    {entry.lockedAt ? "🔒 Travado" : "✔ Cadastrado"}
                  </span>
                ) : hasAtLeastOneFixedTeam ? (
                  <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                    Opcional (outro meta)
                  </span>
                ) : (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                    ⚠ Pendente
                  </span>
                )}
              </div>

              {editable && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => openSlotEditor(slot.slotKey, "saved")}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      isEditingThisSlot && preStartEditor === "saved"
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                        : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-emerald-500/60"
                    }`}
                  >
                    {entry
                      ? "Trocar time salvo"
                      : `Usar time salvo (${savedTeams.length})`}
                  </button>

                  {entry && (
                    <button
                      type="button"
                      onClick={() =>
                        openSlotEditor(slot.slotKey, "builder_edit")
                      }
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        isEditingThisSlot && preStartEditor === "builder_edit"
                          ? "border-sky-400 bg-sky-500/20 text-sky-200"
                          : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-sky-500/60"
                      }`}
                    >
                      ✏️ Editar time atual
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openSlotEditor(slot.slotKey, "builder_new")}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      isEditingThisSlot && preStartEditor === "builder_new"
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                        : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-emerald-500/60"
                    }`}
                  >
                    + Montar novo time
                  </button>
                </div>
              )}
            </div>

            {entry && catalog && !isEditingThisSlot && (
              <ShowSixTeamCard
                slots={entry.pokemon}
                speciesMap={speciesMap}
                movesMap={catalog.moves}
                compact
              />
            )}

            {isEditingThisSlot && preStartEditor === "saved" && (
              <div className="space-y-3 border-t border-zinc-800 pt-3">
                {sortedSavedTeamsForActiveSlot.length === 0 ? (
                  <p className="text-xs text-amber-300">
                    Você ainda não tem times salvos. Clique em &ldquo;+ Montar novo time&rdquo;.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedTeamId}
                        onChange={(e) => setSelectedTeamId(e.target.value)}
                        className="flex-1 min-w-52 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                      >
                        {sortedSavedTeamsForActiveSlot.map((team) => (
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
                        onClick={() => handleRegisterSavedTeam(slot.slotKey)}
                        className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                      >
                        {busy ? "Salvando..." : "Usar Este Time"}
                      </button>
                    </div>

                    {selectedSavedTeam && catalog && (
                      <ShowSixTeamCard
                        slots={selectedSavedTeam.pokemon}
                        speciesMap={speciesMap}
                        movesMap={catalog.moves}
                        compact
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {isEditingThisSlot &&
              (preStartEditor === "builder_edit" ||
                preStartEditor === "builder_new") &&
              catalog && (
                <div className="space-y-3 border-t border-zinc-800 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveToLibrary}
                        onChange={(e) => setSaveToLibrary(e.target.checked)}
                        className="h-3.5 w-3.5 accent-emerald-500"
                      />
                      <span>Salvar também na minha biblioteca de times</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setPreStartEditor("closed")}
                      className="text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      Cancelar ✕
                    </button>
                  </div>

                  {saveToLibrary && (
                    <input
                      type="text"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder={`Ex: ${tournament.name.slice(0, 26)}`}
                      maxLength={60}
                      className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  )}

                  <ShowSixBuilder
                    key={`${slot.slotKey}-${preStartEditor}`}
                    catalog={catalog}
                    initialSlots={
                      preStartEditor === "builder_edit" && entry
                        ? toSlotDrafts(entry.pokemon)
                        : undefined
                    }
                    battleFormat={slot.battleFormat}
                    allowedTags={slot.allowedTags}
                    bannedTags={slot.bannedTags}
                    allowMegas={slot.allowMegas}
                    maxMegasPerTeam={slot.maxMegasPerTeam}
                    enforceSpeciesClause={true}
                    submitLabel={
                      preStartEditor === "builder_edit"
                        ? "Salvar Alterações do Time"
                        : "Confirmar Time no Torneio"
                    }
                    onSave={(slotsPayload) =>
                      handleSaveBuilderTeam(slot.slotKey, slotsPayload)
                    }
                  />
                </div>
              )}
          </div>
        );
      })}
    </div>
  );

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 pb-24 md:pb-8">
      <ActionToast toast={toast} onClose={clearToast} />

      <div className="mx-auto max-w-6xl px-4 py-5 sm:py-7 space-y-5">
        {/* TOPO LIMPO E ORGANIZADO */}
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

          {/* ABAS PRINCIPAIS DA PÁGINA */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
            <button
              type="button"
              onClick={() => setPageTab("info")}
              className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                pageTab === "info"
                  ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                  : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Informações
            </button>

            {showRegistrationTab && (
              <button
                type="button"
                onClick={() => setPageTab("registration")}
                className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  pageTab === "registration"
                    ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {isViewerParticipantOrManager ? "Inscrição ✔" : "Inscrição"}
              </button>
            )}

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

            {showMyTeamsTab && (
              <button
                type="button"
                onClick={() => setPageTab("my_teams")}
                className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  pageTab === "my_teams"
                    ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                    : needsUrgentTeamAlert
                    ? "border-amber-400/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {myTeamsTabLabel}
                {needsUrgentTeamAlert
                  ? " ⚠"
                  : requiresFixedShowSix && requiredSlots.length > 1
                  ? ` (${registeredSlotCount}/${requiredSlots.length})`
                  : ""}
              </button>
            )}
          </div>
        </header>

        {/* ALERTA DE PENDÊNCIA PÓS-INSCRIÇÃO */}
        {needsUrgentTeamAlert && (
          <div className="rounded-2xl border border-amber-400/60 bg-amber-500/15 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-amber-200">
                ⚠ Cadastre{" "}
                {isTeamMode && requiredSlots.length > 1
                  ? "pelo menos 1 Time Show 6"
                  : "seu Time Show 6"}{" "}
                antes do início do torneio!
              </p>
              <p className="text-xs text-amber-100/90">
                {isTeamMode
                  ? "Você faz parte do elenco inscrito neste torneio de Show 6 fixo. Se o torneio iniciar sem nenhum time cadastrado, você não poderá mais cadastrar depois e qualquer mesa em que for escalado será W.O. automático."
                  : "Sua inscrição está confirmada, mas este torneio usa Show 6 fixo. Jogadores sem time cadastrado serão removidos automaticamente quando o torneio iniciar."}
              </p>
            </div>
            {(pageTab !== "my_teams" || preStartEditor === "closed") &&
              requiredSlots[0] && (
                <button
                  type="button"
                  onClick={() => {
                    setPageTab("my_teams");
                    openSlotEditor(
                      requiredSlots[0].slotKey,
                      savedTeams.length > 0 ? "saved" : "builder_new"
                    );
                  }}
                  className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
                >
                  Cadastrar Time Agora
                </button>
              )}
          </div>
        )}

        {/* ABA: INFORMAÇÕES DO TORNEIO */}
        {pageTab === "info" && (
          <section className="space-y-4">
            {/* DESCRIÇÃO DO TORNEIO (EXIBIDA SOMENTE AQUI, NÃO NO CARD) */}
            {tournament.description && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-1.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Sobre o Torneio
                </h2>
                <p className="text-sm text-zinc-200 whitespace-pre-wrap leading-relaxed">
                  {tournament.description}
                </p>
              </div>
            )}

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Vínculo com Liga
                </p>
                {league ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-200">
                      👑 Liga Oficial
                    </span>
                    <Link
                      href={`/leagues/${league.slug}`}
                      className="text-sm sm:text-base font-bold text-zinc-100 hover:text-amber-300 transition"
                    >
                      {league.name} →
                    </Link>
                    <CountryBadge countryCode={league.countryCode} />
                    {league.region && (
                      <span className="text-xs text-zinc-400">
                        · {league.region}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-zinc-700 bg-zinc-950 px-2.5 py-0.5 text-xs font-semibold text-zinc-300">
                      Torneio Avulso
                    </span>
                    <span className="text-xs text-zinc-400">
                      Não vinculado a nenhuma liga.
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {showRegistrationTab && (
                  <button
                    type="button"
                    onClick={() => setPageTab("registration")}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                  >
                    {isViewerParticipantOrManager
                      ? "Gerenciar Inscrição →"
                      : "Inscrever-se →"}
                  </button>
                )}
                {showBracket && (
                  <button
                    type="button"
                    onClick={() => setPageTab("bracket")}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                  >
                    Ver Chaves &amp; Classificação →
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Modalidade e Regras
                </h2>

                <div className="flex flex-wrap gap-1.5 text-xs">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 font-semibold ${getBattleFormatBadgeClass(
                      tournament.battleFormat
                    )}`}
                  >
                    {tournament.isHybridFormat
                      ? "Híbrido"
                      : BATTLE_FORMAT_LABELS[tournament.battleFormat] ??
                        tournament.battleFormat}
                  </span>
                  <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-zinc-200">
                    {isTeamMode ? "Esquadrões" : "Solo"}
                  </span>
                  <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-zinc-200">
                    {formatBestOfLabel(tournament.bestOf)}
                  </span>
                  <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-zinc-200">
                    {tournament.allowMegas
                      ? "Mega Permitida (1)"
                      : "Sem Megas"}
                  </span>
                </div>

                {tournament.cupRulesSummary && (
                  <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                    <strong>Regras da Copa:</strong>{" "}
                    {tournament.cupRulesSummary}
                  </p>
                )}

                <dl className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                    <dt className="text-[10px] uppercase text-zinc-500">
                      Time Show 6
                    </dt>
                    <dd className="mt-0.5 font-semibold text-zinc-200">
                      {!tournament.requireShowSix
                        ? "Sem Show 6"
                        : tournament.showSixLockPolicy === "FIXED_TOURNAMENT"
                        ? "Com Show 6 (Fixo)"
                        : "Com Show 6 (Por rodada)"}
                    </dd>
                  </div>

                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                    <dt className="text-[10px] uppercase text-zinc-500">
                      Visibilidade Show 6
                    </dt>
                    <dd className="mt-0.5 font-semibold text-zinc-200">
                      {!tournament.requireShowSix
                        ? "—"
                        : tournament.showSixVisibility === "PUBLIC"
                        ? "Público após início"
                        : "Apenas jogadores do confronto"}
                    </dd>
                  </div>

                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                    <dt className="text-[10px] uppercase text-zinc-500">
                      Inscrições
                    </dt>
                    <dd className="mt-0.5 font-semibold text-zinc-200">
                      {participants.length}
                      {tournament.maxParticipants
                        ? ` / ${tournament.maxParticipants} vagas`
                        : " inscritos (livre)"}
                    </dd>
                  </div>

                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                    <dt className="text-[10px] uppercase text-zinc-500">
                      Duração Base
                    </dt>
                    <dd className="mt-0.5 font-semibold text-zinc-200">
                      {formatDurationMinutes(tournament.roundDurationMinutes)}
                    </dd>
                  </div>

                  {isTeamMode && (
                    <div className="col-span-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5 space-y-1">
                      <dt className="text-[10px] uppercase text-zinc-500">
                        Regras de Esquadrão
                      </dt>
                      <dd className="font-semibold text-zinc-200">
                        {tournament.teamMatchSize ?? 6} titulares por confronto ·
                        elenco de até {tournament.teamMaxRosterSize ?? 10}{" "}
                        jogadores
                      </dd>
                      <p className="text-[11px] text-zinc-400">
                        {tournament.allowMultiSquadPlayer
                          ? "Jogador pode atuar por mais de um esquadrão (em confronto direto, quem escalar primeiro fixa o jogador)."
                          : "Cada jogador pode atuar por apenas 1 esquadrão neste torneio."}
                      </p>
                    </div>
                  )}
                </dl>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
                <div className="space-y-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Estrutura de Fases ({stages.length})
                  </h2>
                  <div className="space-y-2">
                    {stages.map((st, idx) => (
                      <div
                        key={st.id}
                        className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs space-y-0.5"
                      >
                        <p className="font-bold text-zinc-100">
                          Fase {st.order}: {st.name}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {getStageFormatLabel(st.format, stages.length, idx)}
                          {st.maxRounds ? ` · ${st.maxRounds} rodadas` : ""}
                          {st.durationMinutes
                            ? ` · ${formatDurationMinutes(st.durationMinutes)}`
                            : ""}
                          {st.advanceCount && idx < stages.length - 1
                            ? ` · Classificam ${st.advanceCount}${
                                st.advanceScope === "PER_GROUP"
                                  ? "/grupo"
                                  : " no geral"
                              }`
                            : ""}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {(tournament.registrationOpensAt ||
                  tournament.registrationClosesAt ||
                  tournament.startsAt ||
                  tournament.endsAt) && (
                  <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                      Agenda
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      {tournament.registrationOpensAt && (
                        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1.5">
                          <span className="text-zinc-500 block">
                            Abertura inscrições
                          </span>
                          <span className="font-semibold text-zinc-200">
                            {formatDateTimePt(tournament.registrationOpensAt)}
                          </span>
                        </div>
                      )}
                      {tournament.registrationClosesAt && (
                        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1.5">
                          <span className="text-zinc-500 block">
                            Fechamento inscrições
                          </span>
                          <span className="font-semibold text-zinc-200">
                            {formatDateTimePt(tournament.registrationClosesAt)}
                          </span>
                        </div>
                      )}
                      {tournament.startsAt && (
                        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1.5">
                          <span className="text-zinc-500 block">Início</span>
                          <span className="font-semibold text-zinc-200">
                            {formatDateTimePt(tournament.startsAt)}
                          </span>
                        </div>
                      )}
                      {tournament.endsAt && (
                        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1.5">
                          <span className="text-zinc-500 block">
                            Prazo final
                          </span>
                          <span className="font-semibold text-zinc-200">
                            {formatDateTimePt(tournament.endsAt)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {tournament.isHybridFormat && boardConfigs.length > 0 && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Configuração das Mesas (Híbrido)
                </h2>
                <div className="flex flex-wrap gap-2 text-xs">
                  {boardConfigs.map((b) => (
                    <span
                      key={b.boardNumber}
                      className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-sky-200"
                    >
                      <strong>Mesa {b.boardNumber}:</strong>{" "}
                      {b.summary ??
                        BATTLE_FORMAT_LABELS[b.battleFormat] ??
                        b.battleFormat}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* ABA: INSCRIÇÃO */}
        {pageTab === "registration" && showRegistrationTab && (
          <div className="space-y-4">
            {tournament.registrationMode === "OPEN_SIGNUP" && (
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
                    canRegisterNew={tournament.status === "REGISTRATION_OPEN"}
                    registeredParticipants={participants}
                    onRegistered={loadAll}
                  />
                ) : !viewer.isRegistered ? (
                  <div className="space-y-3">
                    <p className="text-xs text-zinc-300">
                      {!tournament.requireShowSix
                        ? "Clique abaixo para garantir sua vaga neste torneio."
                        : tournament.showSixLockPolicy === "FIXED_TOURNAMENT"
                        ? "Inscreva-se primeiro para garantir sua vaga. Depois você poderá cadastrar, trocar ou editar seu Time Show 6 na aba Meu Time até o torneio iniciar."
                        : "Inscreva-se agora — como este torneio permite trocar de time por rodada, você registrará seu Show 6 diretamente dentro de cada confronto após o início."}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSelfSignup}
                      className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                    >
                      {busy ? "Inscrevendo..." : "Confirmar Inscrição"}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm text-emerald-300 font-semibold">
                        ✔ Você está inscrito neste torneio.
                      </p>
                      {requiresFixedShowSix && (
                        <p className="text-xs text-zinc-400">
                          {hasAtLeastOneFixedTeam
                            ? "Seu Time Show 6 já está cadastrado (você pode editá-lo na aba Meu Time até o torneio iniciar)."
                            : "Você ainda precisa cadastrar seu Time Show 6 antes do início do torneio."}
                        </p>
                      )}
                      {isPerRoundShowSix && (
                        <p className="text-xs text-zinc-400">
                          Este torneio usa Show 6 por rodada: assim que iniciar, abra o seu confronto para registrar e revelar o time da rodada.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {showMyTeamsTab && (
                        <button
                          type="button"
                          onClick={() => setPageTab("my_teams")}
                          className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                        >
                          {hasAtLeastOneFixedTeam
                            ? `Ver / Editar ${myTeamsTabLabel} →`
                            : `Cadastrar ${myTeamsTabLabel} →`}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSelfWithdraw}
                        className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                      >
                        Cancelar inscrição
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {viewerIsPlayerInTournament && requiresFixedShowSix && isTeamMode && (
              <div className="rounded-2xl border border-emerald-500/35 bg-zinc-900/60 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <p className="font-bold text-emerald-200">
                    Você faz parte do elenco inscrito neste torneio (
                    {(viewer.mySquadTags ?? [])
                      .map((t) => `${t.tag} ${t.name}`)
                      .join(", ")}
                    )
                  </p>
                  <p className="text-zinc-400">
                    {hasAtLeastOneFixedTeam
                      ? `${registeredSlotCount} de ${requiredSlots.length} modalidade(s) cadastrada(s).`
                      : "Acesse a aba Meus Times para registrar seu Show 6 antes do início."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPageTab("my_teams")}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                >
                  Abrir {myTeamsTabLabel} →
                </button>
              </div>
            )}
          </div>
        )}

        {/* ABA: CHAVES, CONFRONTOS E CLASSIFICAÇÃO */}
        {pageTab === "bracket" && showBracket && (
          <TournamentBracketPanel
            slug={tournament.slug}
            bestOf={tournament.bestOf}
            tournamentStatus={tournament.status}
            tournamentMode={tournament.mode}
            isAdmin={false}
            catalog={catalog}
            onTournamentUpdated={loadAll}
          />
        )}

        {/* ABA: ESQUADRÕES (OU PARTICIPANTES SOLO) */}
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
                  <div key={p.id} className="px-4 py-3 text-sm space-y-2">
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
                          <>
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
                            {p.primarySquad && (
                              <SquadTagBadge
                                tag={p.primarySquad.tag}
                                name={p.primarySquad.name}
                              />
                            )}
                          </>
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

                        {isTeamMode && requiresFixedShowSix && (
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                              (p.missingRosterCount ?? 0) === 0
                                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                                : "bg-amber-500/10 border-amber-500/35 text-amber-200"
                            }`}
                          >
                            {(p.missingRosterCount ?? 0) === 0
                              ? `✔ Show 6 (${p.readyRosterCount ?? 0}/${p.rosterCount ?? 0})`
                              : `⏳ Show 6 (${p.readyRosterCount ?? 0}/${p.rosterCount ?? 0})`}
                          </span>
                        )}

                        {!isTeamMode && requiresFixedShowSix && (
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] ${
                              p.hasShowSix
                                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                                : "bg-amber-500/10 border-amber-500/30 text-amber-300"
                            }`}
                          >
                            {p.hasShowSix
                              ? p.showSixLocked
                                ? "🔒 Show 6 travado"
                                : "✔ Show 6 enviado"
                              : "⏳ Sem Show 6"}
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
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition ${
                              requiresFixedShowSix
                                ? m.hasShowSix
                                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400"
                                  : "border-amber-500/35 bg-amber-500/10 text-amber-200 hover:border-amber-400"
                                : "border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-200"
                            }`}
                          >
                            {requiresFixedShowSix && (
                              <span className="text-[9px]">
                                {m.hasShowSix ? "✔" : "⏳"}
                              </span>
                            )}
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

        {/* ABA: JOGADORES INDIVIDUAIS DO TORNEIO DE ESQUADRÕES */}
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

                      <div className="flex flex-wrap items-center gap-1.5">
                        {requiresFixedShowSix && (
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                              pl.hasShowSix
                                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                                : "border-amber-500/35 bg-amber-500/10 text-amber-200"
                            }`}
                          >
                            {pl.hasShowSix
                              ? (pl.requiredShowSixCount ?? 1) > 1
                                ? `✔ ${pl.showSixCount ?? 1}/${pl.requiredShowSixCount}`
                                : "✔ Show 6"
                              : "⏳ Sem Show 6"}
                          </span>
                        )}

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
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ABA DEDICADA: MEU TIME / MEUS TIMES */}
        {pageTab === "my_teams" && showMyTeamsTab && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-base font-bold text-emerald-200">
                  {requiresFixedShowSix
                    ? requiredSlots.length > 1
                      ? "Meus Times Show 6 no Torneio (Fixos)"
                      : "Meu Time Show 6 no Torneio (Fixo)"
                    : "Meu Time Show 6 da Rodada"}
                </h2>
                <p className="text-xs text-zinc-400">
                  {requiresFixedShowSix
                    ? isPreStart
                      ? isTeamMode && requiredSlots.length > 1
                        ? "Cadastre pelo menos 1 modalidade antes do início (você pode editar ou adicionar outros metas até o torneio iniciar)."
                        : "Você pode cadastrar, trocar ou editar seu time livremente até o torneio iniciar."
                      : "O torneio já iniciou — seus times fixos estão travados para todo o campeonato."
                    : "Este torneio usa troca de Show 6 por rodada. Cadastre, edite e revele seu time diretamente na janela do seu confronto."}
                </p>
              </div>

              {!isPreStart && requiresFixedShowSix && hasAtLeastOneFixedTeam && (
                <span className="rounded-full bg-amber-500/15 border border-amber-500/40 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  🔒 Travado para o torneio
                </span>
              )}
            </div>

            {requiresFixedShowSix ? (
              renderMyFixedShowSixSlots(isPreStart)
            ) : (
              <div className="space-y-3">
                {viewer.myShowSix && catalog ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-200">
                        Time atual{" "}
                        {viewer.myShowSix.roundNumber
                          ? `— Rodada ${viewer.myShowSix.roundNumber}`
                          : ""}
                      </span>
                      {viewer.myShowSix.lockedAt && (
                        <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200">
                          🔒 Revelado / Travado
                        </span>
                      )}
                    </div>
                    <ShowSixTeamCard
                      slots={viewer.myShowSix.pokemon}
                      speciesMap={speciesMap}
                      movesMap={catalog.moves}
                      compact
                    />
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-4 text-xs text-zinc-400">
                    Nenhum time registrado para a rodada atual ainda. Abra o seu confronto na aba{" "}
                    <strong>Chaves &amp; Classificação</strong> para registrar seu Show 6 e clicar em{" "}
                    <strong>Revelar Times</strong>.
                  </p>
                )}

                {showBracket && (
                  <button
                    type="button"
                    onClick={() => setPageTab("bracket")}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                  >
                    Ir para meu confronto em Chaves &amp; Classificação →
                  </button>
                )}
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