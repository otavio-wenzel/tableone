"use client";

import {
  FormEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  BATTLE_FORMAT_LABELS,
  BEST_OF_OPTIONS,
  computeRecommendedSwissRounds,
  formatBestOfShort,
  formatDurationMinutes,
  getAllowedStageFormats,
  getBattleFormatBadgeClass,
  getStageFormatLabel,
  TOURNAMENT_STATUS_LABELS,
  type StageFormatCode,
} from "@/lib/tournament-constants";
import type { CatalogMove, CatalogSpecies } from "@/components/ShowSixBuilder";
import { TournamentBracketPanel } from "@/components/TournamentBracketPanel";
import { dispatchOpenGlobalChat } from "@/components/GlobalChatWidget";
import { AwardBadge } from "@/components/AwardBadge";
import { CountryBadge } from "@/components/CountryBadge";
import { SquadTagBadge } from "@/components/SquadTagBadge";
import { ActionToast, type ToastMessage } from "@/components/ActionToast";
import { OrgContextButton } from "@/components/OrgContextButton";
import type { BestAwardBadge } from "@/lib/awards-constants";

type OrgTab = "control" | "participants" | "settings";
type TimeUnit = "MINUTES" | "HOURS" | "DAYS";

const DURATION_PRESETS: ReadonlyArray<{
  label: string;
  value: number;
  unit: TimeUnit;
}> = [
  { label: "30 min", value: 30, unit: "MINUTES" },
  { label: "1 dia", value: 1, unit: "DAYS" },
  { label: "3 dias", value: 3, unit: "DAYS" },
  { label: "7 dias", value: 7, unit: "DAYS" },
];

interface PrimarySquadRef {
  teamId: string;
  tag: string;
  name: string;
}

interface StageDetail {
  id: string;
  order: number;
  name: string;
  format: StageFormatCode;
  autoRounds: boolean;
  maxRounds: number | null;
  groupCount: number | null;
  playersPerGroup: number | null;
  advanceCount: number | null;
  advanceScope: "OVERALL" | "PER_GROUP";
  timeControlScope: "PER_ROUND" | "PER_STAGE";
  durationMinutes: number;
  releaseAllRoundsAtOnce: boolean;
  matchCount: number;
}

interface OpenRoundItem {
  stageId: string;
  stageOrder: number;
  stageName: string;
  roundNumber: number;
  openMatchesCount: number;
  deadlineAt: string | null;
}

interface RosterPlayerSquadTag {
  id: string;
  tag: string;
  name: string;
  disqualified: boolean;
}

interface TournamentDetailData {
  tournament: {
    id: string;
    leagueId: string | null;
    name: string;
    description?: string | null;
    slug: string;
    status: string;
    mode: string;
    registrationMode: "OPEN_SIGNUP" | "MANUAL_ONLY";
    seedingMode: "RANDOM" | "MANUAL" | "LEAGUE_RANK";
    maxParticipants: number | null;
    bestOf: number;
    battleFormat: string;
    isHybridFormat: boolean;
    allowMegas: boolean;
    allowMultiSquadPlayer?: boolean;
    teamMatchSize?: number | null;
    cupRulesSummary: string | null;
    requireShowSix: boolean;
    showSixVisibility: "OPPONENT_ONLY" | "PUBLIC";
    showSixLockPolicy: "FIXED_TOURNAMENT" | "PER_ROUND";
    isAtomic: boolean;
    autoAdvanceRound: boolean;
    autoAdvancePhase: boolean;
    chatEnabled: boolean;
    chatExpiresAt: string | null;
    startMode: "MANUAL" | "AUTOMATIC";
    startsAt: string | null;
    endsAt: string | null;
    registrationOpensAt: string | null;
    registrationClosesAt: string | null;
  };
  activeStage: {
    id: string;
    order: number;
    name: string;
    format: string;
    durationMinutes?: number;
    currentRound: number;
  } | null;
  openRounds?: OpenRoundItem[];
  stages: StageDetail[];
  boardConfigs: Array<{
    boardNumber: number;
    battleFormat: string;
    summary: string;
  }>;
  participants: Array<{
    id: string;
    playerId: string | null;
    teamId: string | null;
    teamTag: string | null;
    primarySquad?: PrimarySquadRef | null;
    displayNick: string;
    countryCode: string | null;
    hasAccount: boolean;
    hasShowSix: boolean;
    showSixLocked: boolean;
    disqualified: boolean;
    bestAward: BestAwardBadge | null;
    rosterCount?: number;
    readyRosterCount?: number;
    missingRosterCount?: number;
    roster?: Array<{
      playerId: string;
      displayNick: string;
      countryCode: string | null;
      hasShowSix?: boolean;
    }>;
  }>;
  missingShowSixCount?: number;
  viewer: {
    authenticated: boolean;
    adminRole: "MASTER" | "ADMIN" | null;
  };
  rosterPlayers?: Array<{
    playerId: string;
    displayNick: string;
    countryCode: string | null;
    hasAccount: boolean;
    hasShowSix?: boolean;
    showSixCount?: number;
    requiredShowSixCount?: number;
    bestAward: BestAwardBadge | null;
    participantId: string;
    teams?: RosterPlayerSquadTag[];
    teamId: string | null;
    teamTag: string | null;
    teamName: string | null;
    squadDisqualified: boolean;
  }>;
}

interface TournamentAdminRow {
  userId: string;
  displayNick: string;
  role: "MASTER" | "ADMIN";
  isSelf: boolean;
}

interface ManagedLeagueOption {
  id: string;
  name: string;
}

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function toIsoOrNull(localStr: string): string | null {
  if (!localStr.trim()) return null;
  const d = new Date(localStr);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function splitMinutesToUnit(totalMinutes: number): {
  value: number;
  unit: TimeUnit;
} {
  if (totalMinutes >= 1440 && totalMinutes % 1440 === 0) {
    return { value: totalMinutes / 1440, unit: "DAYS" };
  }
  if (totalMinutes >= 60 && totalMinutes % 60 === 0) {
    return { value: totalMinutes / 60, unit: "HOURS" };
  }
  return { value: Math.max(5, totalMinutes), unit: "MINUTES" };
}

function unitToMinutes(value: number, unit: TimeUnit): number {
  const safe = Math.max(1, Math.floor(value || 1));
  if (unit === "DAYS") return safe * 1440;
  if (unit === "HOURS") return safe * 60;
  return Math.max(5, safe);
}

function shiftLocalDateTime(localStr: string, addHours: number): string {
  const base = localStr ? new Date(localStr) : new Date();
  const ref = Number.isNaN(base.getTime()) ? new Date() : base;
  return toLocalDateTimeInput(
    new Date(ref.getTime() + addHours * 60 * 60 * 1000).toISOString()
  );
}

function OrgTournamentManageContent() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params.slug;

  const [tab, setTab] = useState<OrgTab>("control");
  const [data, setData] = useState<TournamentDetailData | null>(null);
  const [admins, setAdmins] = useState<TournamentAdminRow[]>([]);
  const [myLeagues, setMyLeagues] = useState<ManagedLeagueOption[]>([]);
  const [catalog, setCatalog] = useState<{
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [bracketRefreshKey, setBracketRefreshKey] = useState(0);

  const [manualNicks, setManualNicks] = useState("");
  const [dqTarget, setDqTarget] = useState<{
    id: string;
    displayNick: string;
  } | null>(null);
  const [showSixFilter, setShowSixFilter] = useState<
    "ALL" | "READY" | "MISSING"
  >("ALL");

  const [orgParticipantView, setOrgParticipantView] = useState<
    "squads" | "players"
  >("squads");
  const [orgPlayerSearch, setOrgPlayerSearch] = useState("");
  const [orgSquadFilter, setOrgSquadFilter] = useState("ALL");

  // Configurações gerais editáveis
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editBestOf, setEditBestOf] = useState(3);
  const [editRegMode, setEditRegMode] = useState<"OPEN_SIGNUP" | "MANUAL_ONLY">(
    "OPEN_SIGNUP"
  );
  const [editSeeding, setEditSeeding] = useState<
    "RANDOM" | "MANUAL" | "LEAGUE_RANK"
  >("RANDOM");
  const [editMaxParticipants, setEditMaxParticipants] = useState("");
  const [editRequireShowSix, setEditRequireShowSix] = useState(true);
  const [editVisibility, setEditVisibility] = useState<
    "OPPONENT_ONLY" | "PUBLIC"
  >("OPPONENT_ONLY");
  const [editLockPolicy, setEditLockPolicy] = useState<
    "FIXED_TOURNAMENT" | "PER_ROUND"
  >("FIXED_TOURNAMENT");
  const [editAllowMultiSquad, setEditAllowMultiSquad] = useState(false);
  const [editAutoAdvance, setEditAutoAdvance] = useState(false);
  const [editChatEnabled, setEditChatEnabled] = useState(false);
  const [editStartMode, setEditStartMode] = useState<"MANUAL" | "AUTOMATIC">(
    "MANUAL"
  );
  const [editStartsAt, setEditStartsAt] = useState("");
  const [editEndsAt, setEditEndsAt] = useState("");
  const [editRegOpensAt, setEditRegOpensAt] = useState("");
  const [editRegClosesAt, setEditRegClosesAt] = useState("");
  const [editLeagueId, setEditLeagueId] = useState("");

  // Prazos de rodadas em andamento + duração da fase ativa
  const [roundDeadlineDrafts, setRoundDeadlineDrafts] = useState<
    Record<string, string>
  >({});
  const [activeDurationValue, setActiveDurationValue] = useState(1);
  const [activeDurationUnit, setActiveDurationUnit] =
    useState<TimeUnit>("DAYS");

  // Edição de fase futura
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [stageDraft, setStageDraft] = useState<{
    name: string;
    format: StageFormatCode;
    autoRounds: boolean;
    maxRounds: number;
    playersPerGroup: number;
    advanceCount: number;
    advanceScope: "OVERALL" | "PER_GROUP";
    timeControlScope: "PER_ROUND" | "PER_STAGE";
    durationValue: number;
    durationUnit: TimeUnit;
  } | null>(null);

  const [newAdminNick, setNewAdminNick] = useState("");

  const clearToast = useCallback(() => setToast(null), []);

  const syncSettingsFromData = useCallback((json: TournamentDetailData) => {
    const t = json.tournament;
    setEditName(t.name);
    setEditDescription(t.description ?? "");
    setEditBestOf(t.bestOf);
    setEditRegMode(t.registrationMode);
    setEditSeeding(t.seedingMode);
    setEditMaxParticipants(t.maxParticipants ? String(t.maxParticipants) : "");
    setEditRequireShowSix(t.requireShowSix);
    setEditVisibility(t.showSixVisibility);
    setEditLockPolicy(t.showSixLockPolicy);
    setEditAllowMultiSquad(Boolean(t.allowMultiSquadPlayer));
    setEditAutoAdvance(t.autoAdvanceRound || t.autoAdvancePhase);
    setEditChatEnabled(t.chatEnabled);
    setEditStartMode(t.startMode);
    setEditStartsAt(toLocalDateTimeInput(t.startsAt));
    setEditEndsAt(toLocalDateTimeInput(t.endsAt));
    setEditRegOpensAt(toLocalDateTimeInput(t.registrationOpensAt));
    setEditRegClosesAt(toLocalDateTimeInput(t.registrationClosesAt));
    setEditLeagueId(t.leagueId ?? "");

    const drafts: Record<string, string> = {};
    for (const r of json.openRounds ?? []) {
      drafts[`${r.stageId}:${r.roundNumber}`] = toLocalDateTimeInput(
        r.deadlineAt
      );
    }
    setRoundDeadlineDrafts(drafts);

    if (json.activeStage?.durationMinutes) {
      const sp = splitMinutesToUnit(json.activeStage.durationMinutes);
      setActiveDurationValue(sp.value);
      setActiveDurationUnit(sp.unit);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, aRes, lRes, cRes] = await Promise.all([
        fetch(`/api/tournaments/${slug}`),
        fetch(`/api/tournaments/${slug}/admins`),
        fetch("/api/leagues?mine=1"),
        fetch("/api/catalog"),
      ]);

      if (tRes.ok) {
        const tJson: TournamentDetailData = await tRes.json();
        setData(tJson);
        syncSettingsFromData(tJson);
      } else {
        setData(null);
      }

      if (aRes.ok) {
        const aJson = await aRes.json();
        setAdmins(aJson.admins ?? []);
      }

      if (lRes.ok) {
        const lJson = await lRes.json();
        setMyLeagues(lJson.leagues ?? []);
      }

      if (cRes.ok) {
        setCatalog(await cRes.json());
      }
    } finally {
      setLoading(false);
    }
  }, [slug, syncSettingsFromData]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeStageIsRoundRobin = useMemo(
    () => data?.activeStage?.format === "ROUND_ROBIN",
    [data?.activeStage?.format]
  );

  const filteredSoloOrTeamParticipants = useMemo(() => {
    const list = data?.participants ?? [];
    if (showSixFilter === "READY") return list.filter((p) => p.hasShowSix);
    if (showSixFilter === "MISSING") return list.filter((p) => !p.hasShowSix);
    return list;
  }, [data?.participants, showSixFilter]);

  const filteredRosterPlayers = useMemo(() => {
    const list = data?.rosterPlayers ?? [];
    const q = orgPlayerSearch.trim().toLowerCase();
    return list.filter((pl) => {
      if (showSixFilter === "READY" && !pl.hasShowSix) return false;
      if (showSixFilter === "MISSING" && pl.hasShowSix) return false;

      const teams =
        pl.teams && pl.teams.length > 0
          ? pl.teams
          : pl.teamId && pl.teamTag
          ? [
              {
                id: pl.teamId,
                tag: pl.teamTag,
                name: pl.teamName ?? "",
                disqualified: pl.squadDisqualified,
              },
            ]
          : [];

      if (
        orgSquadFilter !== "ALL" &&
        !teams.some((t) => t.id === orgSquadFilter)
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
  }, [data?.rosterPlayers, orgPlayerSearch, orgSquadFilter, showSixFilter]);

  async function handleStatusChange(nextStatus: string) {
    if (
      nextStatus === "CANCELLED" &&
      !window.confirm("Tem certeza que deseja cancelar este torneio?")
    ) {
      return;
    }

    const missing = data?.missingShowSixCount ?? 0;
    const isTeam = data?.tournament.mode === "TEAM";
    if (
      nextStatus === "IN_PROGRESS" &&
      missing > 0 &&
      !window.confirm(
        isTeam
          ? `Atenção: ${missing} jogador(es) dos elencos estão sem nenhum Time Show 6 cadastrado. Eles permanecerão no torneio, mas não poderão cadastrar time depois e sofrerão W.O. automático se forem escalados. Deseja iniciar agora?`
          : `Atenção: ${missing} inscrito(s) ainda NÃO cadastraram o Time Show 6 e serão removidos automaticamente antes de gerar as chaves. Deseja iniciar mesmo assim?`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro ao mudar status." });
        return;
      }
      setToast({
        type: "success",
        text:
          json.message ??
          `Status alterado para ${TOURNAMENT_STATUS_LABELS[nextStatus] ?? nextStatus}!`,
      });
      await loadAll();
      setBracketRefreshKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function handleGlobalBracketAction(
    action: "generate_next" | "finalize_tournament"
  ) {
    if (
      action === "finalize_tournament" &&
      !window.confirm(
        "Deseja finalizar este torneio agora? As colocações finais e o pódio oficial serão consolidados."
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/matches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro na operação." });
        return;
      }
      setToast({ type: "success", text: json.message ?? "Atualizado!" });
      await loadAll();
      setBracketRefreshKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function handleManualAdd(e: FormEvent) {
    e.preventDefault();
    const nicks = manualNicks
      .split(/[\n,;]+/)
      .map((n) => n.trim())
      .filter(Boolean);
    if (nicks.length === 0) return;

    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "manual_add", nicks }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro ao adicionar." });
        return;
      }
      setManualNicks("");
      const addedCount = (json.added ?? []).length;
      const skippedCount = (json.skipped ?? []).length;
      setToast({
        type: "success",
        text: `${addedCount} adicionado(s)${
          skippedCount > 0 ? ` · ${skippedCount} ignorado(s)` : ""
        }.`,
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveBeforeStart(participantId: string, nick: string) {
    if (!window.confirm(`Remover "${nick}" da lista de inscritos?`)) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/participants?participantId=${encodeURIComponent(
          participantId
        )}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro ao remover." });
        return;
      }
      setToast({ type: "success", text: `${nick} removido da inscrição.` });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDisqualify() {
    if (!dqTarget) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "disqualify",
          participantId: dqTarget.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Não foi possível desqualificar.",
        });
        return;
      }
      setDqTarget(null);
      setToast({
        type: "success",
        text: json.message ?? "Participante desqualificado.",
      });
      await loadAll();
      setBracketRefreshKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    const isPreStart =
      data.tournament.status === "DRAFT" ||
      data.tournament.status === "REGISTRATION_OPEN";
    const isEnded =
      data.tournament.status === "COMPLETED" ||
      data.tournament.status === "CANCELLED";

    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        description: editDescription.trim() || null,
      };

      if (!isEnded) {
        payload.endsAt = toIsoOrNull(editEndsAt);
        payload.chatEnabled = editChatEnabled;
        payload.autoAdvanceRound = data.tournament.isAtomic
          ? true
          : editAutoAdvance;
        payload.autoAdvancePhase = data.tournament.isAtomic
          ? true
          : editAutoAdvance;
      }

      if (isPreStart) {
        payload.name = editName;
        payload.bestOf = editBestOf;
        payload.registrationMode = editRegMode;
        payload.registrationOpensAt = toIsoOrNull(editRegOpensAt);
        payload.registrationClosesAt = toIsoOrNull(editRegClosesAt);
        payload.seedingMode = editSeeding;
        payload.maxParticipants = editMaxParticipants
          ? Number(editMaxParticipants)
          : null;
        payload.requireShowSix = editRequireShowSix;
        payload.showSixVisibility = editVisibility;
        payload.showSixLockPolicy = editLockPolicy;
        payload.startMode = editStartMode;
        payload.startsAt = toIsoOrNull(editStartsAt);
        if (data.tournament.mode === "TEAM") {
          payload.allowMultiSquadPlayer = editAllowMultiSquad;
        }
      }

      const res = await fetch(`/api/tournaments/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao salvar configurações.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? "Configurações salvas!",
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRoundDeadline(stageId: string, roundNumber: number) {
    const key = `${stageId}:${roundNumber}`;
    const iso = toIsoOrNull(roundDeadlineDrafts[key] ?? "");
    if (!iso) {
      setToast({
        type: "error",
        text: "Informe uma data e hora válidas para o prazo da rodada.",
      });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roundDeadlineUpdate: { stageId, roundNumber, deadlineAt: iso },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao atualizar prazo da rodada.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? "Prazo da rodada atualizado!",
      });
      await loadAll();
      setBracketRefreshKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveActiveStageDuration() {
    if (!data?.activeStage) return;
    const durationMinutes = unitToMinutes(
      activeDurationValue,
      activeDurationUnit
    );
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activeStageDurationUpdate: {
            stageId: data.activeStage.id,
            durationMinutes,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao atualizar duração padrão.",
        });
        return;
      }
      setToast({
        type: "success",
        text: json.message ?? "Duração padrão das próximas rodadas atualizada!",
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveLeagueLink() {
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leagueId: editLeagueId || null }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao atualizar vínculo com liga.",
        });
        return;
      }
      setToast({ type: "success", text: "Vínculo com liga atualizado!" });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  function openStageEditor(st: StageDetail) {
    const sp = splitMinutesToUnit(st.durationMinutes);
    setEditingStageId(st.id);
    setStageDraft({
      name: st.name,
      format: st.format,
      autoRounds: st.autoRounds,
      maxRounds: st.maxRounds ?? 4,
      playersPerGroup: st.playersPerGroup ?? 4,
      advanceCount: st.advanceCount ?? 2,
      advanceScope: st.advanceScope,
      timeControlScope: st.timeControlScope,
      durationValue: sp.value,
      durationUnit: sp.unit,
    });
  }

  async function handleSaveStageUpdate() {
    if (!editingStageId || !stageDraft) return;
    setBusy(true);
    try {
      const durationMinutes = unitToMinutes(
        stageDraft.durationValue,
        stageDraft.durationUnit
      );

      const res = await fetch(`/api/tournaments/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stageUpdate: {
            stageId: editingStageId,
            name: stageDraft.name,
            format: stageDraft.format,
            autoRounds: stageDraft.autoRounds,
            maxRounds: stageDraft.maxRounds,
            playersPerGroup: stageDraft.playersPerGroup,
            advanceCount: stageDraft.advanceCount,
            advanceScope: stageDraft.advanceScope,
            timeControlScope: stageDraft.timeControlScope,
            durationMinutes,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error ?? "Erro ao atualizar fase.",
        });
        return;
      }
      setEditingStageId(null);
      setStageDraft(null);
      setToast({ type: "success", text: json.message ?? "Fase atualizada!" });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminAction(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/admins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error ?? "Erro na operação." });
        return;
      }
      setNewAdminNick("");
      setToast({ type: "success", text: json.message ?? "Atualizado!" });
      if (body.action === "step_down_admin") {
        router.push("/org?area=tournaments");
        return;
      }
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando painel do torneio...
      </main>
    );
  }

  if (!data || !data.viewer.adminRole) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-lg font-bold text-amber-300">Acesso Restrito</p>
        <p className="text-sm text-zinc-400">
          Apenas administradores ativos deste torneio podem acessar este painel.
        </p>
        <Link
          href="/org?area=tournaments"
          className="inline-block rounded-xl border border-zinc-700 px-4 py-2 text-xs text-zinc-200"
        >
          ← Voltar para Meus Torneios
        </Link>
      </main>
    );
  }

  const { tournament, stages, boardConfigs, participants, viewer } = data;
  const rosterPlayers = data.rosterPlayers ?? [];
  const openRounds = data.openRounds ?? [];
  const isTeamMode = tournament.mode === "TEAM";
  const isMaster = viewer.adminRole === "MASTER";
  const isPreStart =
    tournament.status === "DRAFT" || tournament.status === "REGISTRATION_OPEN";
  const isInProgress = tournament.status === "IN_PROGRESS";
  const isCompleted = tournament.status === "COMPLETED";
  const isEnded = isCompleted || tournament.status === "CANCELLED";

  const tracksFixedShowSix =
    tournament.requireShowSix &&
    tournament.showSixLockPolicy === "FIXED_TOURNAMENT";

  const readySoloCount = !isTeamMode
    ? participants.filter((p) => p.hasShowSix).length
    : 0;
  const readyRosterPlayersCount = isTeamMode
    ? rosterPlayers.filter((pl) => pl.hasShowSix).length
    : 0;

  const missingShowSixCount =
    data.missingShowSixCount ??
    (!tracksFixedShowSix
      ? 0
      : isTeamMode
      ? rosterPlayers.filter((pl) => !pl.hasShowSix).length
      : participants.filter((p) => !p.hasShowSix).length);

  const canStartTournament = isTeamMode
    ? participants.length >= 2
    : tracksFixedShowSix
    ? readySoloCount >= 2
    : participants.length >= 2;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 pb-24 md:pb-8">
      <ActionToast toast={toast} onClose={clearToast} />

      {dqTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-zinc-900 p-5 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-red-300">
                Desqualificar {dqTarget.displayNick}?
              </h3>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {activeStageIsRoundRobin ? (
                  <>
                    Na fase atual (<strong>Grupos / Pontos Corridos</strong>),{" "}
                    <strong>todos os confrontos</strong> deste participante
                    serão definidos como derrota por W.O., concedendo vitória
                    técnica (2 pts) aos adversários.
                  </>
                ) : (
                  <>
                    Na fase atual (
                    <strong>
                      {getStageFormatLabel(data.activeStage?.format ?? "SWISS")}
                    </strong>
                    ), a derrota por W.O. será aplicada{" "}
                    <strong>
                      apenas no confronto em aberto (ou no último confronto com
                      resultado reportado)
                    </strong>
                    , concedendo vitória técnica (2 pts) ao adversário e
                    removendo o participante das próximas rodadas.
                  </>
                )}
              </p>
              <p className="text-[11px] text-zinc-500">
                Esta ação não pode ser desfeita.
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDqTarget(null)}
                className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-300 hover:border-zinc-500"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmDisqualify}
                className="rounded-xl bg-red-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-red-400 disabled:opacity-40"
              >
                {busy ? "Desqualificando..." : "Confirmar Desqualificação"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-6xl px-4 py-5 sm:py-7 space-y-5">
        {/* CABEÇALHO COMPACTO E HARMONIOSO */}
        <header className="border-b border-amber-500/25 pb-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-3xl font-extrabold truncate">
                  {tournament.name}
                </h1>
                <span className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  {viewer.adminRole}
                </span>
                <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-200">
                  {TOURNAMENT_STATUS_LABELS[tournament.status] ??
                    tournament.status}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                <span
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getBattleFormatBadgeClass(
                    tournament.battleFormat
                  )}`}
                >
                  {tournament.isHybridFormat
                    ? "Híbrido"
                    : BATTLE_FORMAT_LABELS[tournament.battleFormat] ??
                      tournament.battleFormat}
                </span>
                <span>
                  · {participants.length}{" "}
                  {isTeamMode ? "esquadrão(ões)" : "inscrito(s)"}
                </span>
                <span>· {formatBestOfShort(tournament.bestOf)}</span>
                {tournament.cupRulesSummary && (
                  <span className="text-emerald-300">
                    · {tournament.cupRulesSummary}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {tournament.chatEnabled && !isEnded && (
                <button
                  type="button"
                  onClick={() => dispatchOpenGlobalChat(tournament.slug)}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                >
                  💬 Chat
                </button>
              )}

              <OrgContextButton
                direction="to-user"
                targetHref={`/tournaments/${tournament.slug}`}
                label="Ver como Usuário"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
            {[
              { id: "control" as const, label: "Controle & Chaves" },
              {
                id: "participants" as const,
                label: isTeamMode
                  ? tracksFixedShowSix && isPreStart && missingShowSixCount > 0
                    ? `Esquadrões (${participants.length} · ${missingShowSixCount} sem time)`
                    : `Esquadrões & Jogadores (${participants.length})`
                  : tracksFixedShowSix && isPreStart && missingShowSixCount > 0
                  ? `Participantes (${participants.length} · ${missingShowSixCount} sem time)`
                  : `Participantes (${participants.length})`,
              },
              { id: "settings" as const, label: "Configurações" },
            ].map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "border-amber-400/70 bg-amber-500/15 text-amber-200"
                      : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* ABA 1: CONTROLE & CHAVES (AÇÕES GLOBAIS UNIFICADAS E LIMPAS) */}
        {tab === "control" && (
          <div className="space-y-4">
            {/* PAINEL UNIFICADO DE CONTROLE GLOBAL DO TORNEIO */}
            {!isEnded ? (
              <div className="rounded-2xl border border-amber-500/30 bg-zinc-900/70 p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-200">
                      Ações do Torneio
                    </p>
                    <p className="text-xs text-zinc-400">
                      {isPreStart
                        ? "Ao iniciar, o chaveamento da Fase 1 é gerado automaticamente e as regras estruturais travam."
                        : "Avance rodadas/fases manualmente, finalize ou cancele. Ao encerrar a última rodada/final, o torneio finaliza automaticamente."}
                    </p>
                  </div>

                  {/* BOTÕES GLOBAIS AGRUPADOS */}
                  <div className="flex flex-wrap items-center gap-2">
                    {tournament.status === "DRAFT" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStatusChange("REGISTRATION_OPEN")}
                        className="rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
                      >
                        Abrir Inscrições
                      </button>
                    )}

                    {isPreStart && (
                      <button
                        type="button"
                        disabled={busy || !canStartTournament}
                        onClick={() => handleStatusChange("IN_PROGRESS")}
                        className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                      >
                        ▶ Iniciar Torneio
                      </button>
                    )}

                    {isInProgress && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleGlobalBracketAction("generate_next")
                          }
                          className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                        >
                          Avançar Rodada / Fase
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleGlobalBracketAction("finalize_tournament")
                          }
                          className="rounded-xl border border-sky-400/50 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
                        >
                          🏆 Finalizar
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStatusChange("CANCELLED")}
                      className="rounded-xl border border-red-500/40 bg-red-500/5 px-3.5 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/15 disabled:opacity-40"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>

                {/* RESUMO COMPACTO DAS MESAS HÍBRIDAS DENTRO DO BLOCO DE CONTROLE */}
                {tournament.isHybridFormat && boardConfigs.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-t border-zinc-800/80 pt-2.5 text-[11px]">
                    {boardConfigs.map((b) => (
                      <span
                        key={b.boardNumber}
                        className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-sky-200"
                      >
                        <strong>M{b.boardNumber}:</strong> {b.summary}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : isCompleted ? (
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 space-y-0.5">
                <p className="font-bold">✔ Torneio Finalizado</p>
                <p className="text-emerald-100/85">
                  Em caso de irregularidade, você ainda pode corrigir qualquer placar nas rodadas ou mesas abaixo — a classificação final, o pódio e o ranking da liga serão reavaliados automaticamente.
                </p>
              </div>
            ) : null}

            {/* RESUMO DE SHOW 6 FIXO PRÉ-INÍCIO */}
            {isPreStart && tracksFixedShowSix && participants.length > 0 && (
              <div
                className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                  missingShowSixCount > 0
                    ? "border-amber-500/40 bg-amber-500/10"
                    : "border-emerald-500/35 bg-emerald-500/10"
                }`}
              >
                <div className="space-y-0.5 text-xs">
                  <p
                    className={`font-bold ${
                      missingShowSixCount > 0
                        ? "text-amber-200"
                        : "text-emerald-200"
                    }`}
                  >
                    {isTeamMode
                      ? `Status dos Times Show 6: ${readyRosterPlayersCount} de ${rosterPlayers.length} jogador(es) com ao menos 1 time cadastrado`
                      : `Status dos Times Show 6: ${readySoloCount} de ${participants.length} cadastrado(s)`}
                    {missingShowSixCount > 0
                      ? ` · ${missingShowSixCount} sem nenhum time`
                      : " — Todos liberados!"}
                  </p>
                  {missingShowSixCount > 0 && (
                    <p className="text-zinc-300">
                      {isTeamMode
                        ? "Você pode iniciar o torneio a qualquer momento (ou estender a data de início em Configurações). Jogadores sem nenhum Show 6 permanecem no elenco, não poderão cadastrar depois e sofrerão W.O. automático se escalados."
                        : "Jogadores sem Show 6 serão rejeitados automaticamente ao iniciar o torneio. Use o chat para marcar quem ainda está pendente."}
                    </p>
                  )}
                </div>

                {missingShowSixCount > 0 && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowSixFilter("MISSING");
                        if (isTeamMode) setOrgParticipantView("players");
                        setTab("participants");
                      }}
                      className="rounded-xl border border-amber-400/50 bg-zinc-950/70 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/15"
                    >
                      Ver sem time ({missingShowSixCount})
                    </button>
                    {tournament.chatEnabled && (
                      <button
                        type="button"
                        onClick={() => dispatchOpenGlobalChat(tournament.slug)}
                        className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300"
                      >
                        💬 Avisar no Chat
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {isInProgress || isCompleted ? (
              <TournamentBracketPanel
                slug={tournament.slug}
                bestOf={tournament.bestOf}
                tournamentStatus={tournament.status}
                tournamentMode={tournament.mode}
                isAdmin={true}
                hideAdminStageActions={true}
                refreshKey={bracketRefreshKey}
                catalog={catalog}
                onTournamentUpdated={loadAll}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-8 text-center text-xs text-zinc-500">
                As chaves e grupos aparecerão aqui assim que você iniciar o torneio (mínimo de 2{" "}
                {isTeamMode
                  ? "esquadrões inscritos"
                  : tracksFixedShowSix
                  ? "inscritos com Show 6 cadastrado"
                  : "inscritos"}
                ).
              </div>
            )}
          </div>
        )}

        {/* ABA 2: PARTICIPANTES */}
        {tab === "participants" && (
          <div className="space-y-5">
            {isPreStart && tournament.mode === "SOLO" && (
              <form
                onSubmit={handleManualAdd}
                className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
              >
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Adicionar Participantes Manualmente
                </h2>
                <textarea
                  rows={2}
                  value={manualNicks}
                  onChange={(e) => setManualNicks(e.target.value)}
                  placeholder="Digite um ou mais nicks separados por vírgula ou quebra de linha..."
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-400 focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy || !manualNicks.trim()}
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                  >
                    + Adicionar à Lista
                  </button>
                </div>
              </form>
            )}

            {isTeamMode && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOrgParticipantView("squads")}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      orgParticipantView === "squads"
                        ? "border-amber-400/70 bg-amber-500/15 text-amber-200"
                        : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Esquadrões ({participants.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrgParticipantView("players")}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      orgParticipantView === "players"
                        ? "border-sky-400/70 bg-sky-500/15 text-sky-200"
                        : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Jogadores Individuais ({rosterPlayers.length})
                  </button>
                </div>
              </div>
            )}

            {!(isTeamMode && orgParticipantView === "players") ? (
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold">
                    {isTeamMode ? "Esquadrões Inscritos" : "Inscritos"} (
                    {participants.length}
                    {tournament.maxParticipants
                      ? `/${tournament.maxParticipants}`
                      : ""}
                    )
                  </h2>

                  {tracksFixedShowSix && !isTeamMode && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        {
                          id: "ALL" as const,
                          label: `Todos (${participants.length})`,
                        },
                        {
                          id: "READY" as const,
                          label: `Com Show 6 (${readySoloCount})`,
                        },
                        {
                          id: "MISSING" as const,
                          label: `Sem Show 6 (${missingShowSixCount})`,
                        },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setShowSixFilter(f.id)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            showSixFilter === f.id
                              ? f.id === "MISSING"
                                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                                : "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                              : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {isInProgress && (
                    <span className="text-[11px] text-zinc-500">
                      Após iniciar, participantes não são excluídos — use Desqualificar para preservar o histórico.
                    </span>
                  )}
                </div>

                {filteredSoloOrTeamParticipants.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4 text-center">
                    Nenhum {isTeamMode ? "esquadrão" : "participante"} encontrado para este filtro.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800 bg-zinc-950/60">
                    {filteredSoloOrTeamParticipants.map((p, idx) => (
                      <div
                        key={p.id}
                        className="px-3.5 py-2.5 space-y-2 text-xs sm:text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="w-6 font-mono text-xs text-zinc-500">
                              #{idx + 1}
                            </span>
                            <span
                              className={`font-semibold ${
                                p.disqualified
                                  ? "text-zinc-500 line-through"
                                  : "text-zinc-100"
                              }`}
                            >
                              {p.displayNick}
                            </span>
                            <CountryBadge countryCode={p.countryCode} />
                            {!isTeamMode && p.primarySquad && (
                              <SquadTagBadge
                                tag={p.primarySquad.tag}
                                name={p.primarySquad.name}
                              />
                            )}
                            <AwardBadge award={p.bestAward} />
                            {!p.hasAccount && !p.teamId && (
                              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                Sem conta
                              </span>
                            )}
                            {p.disqualified && (
                              <span className="rounded bg-red-500/20 border border-red-500/35 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                                DESQUALIFICADO
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isTeamMode && (
                              <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400">
                                {p.rosterCount ?? 0} jogador(es)
                              </span>
                            )}

                            {isTeamMode && tracksFixedShowSix && (
                              <span
                                className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                  (p.missingRosterCount ?? 0) === 0
                                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                    : "border-amber-500/40 bg-amber-500/15 text-amber-200"
                                }`}
                              >
                                {(p.missingRosterCount ?? 0) === 0
                                  ? `✔ Show 6 (${p.readyRosterCount ?? 0}/${p.rosterCount ?? 0})`
                                  : `⚠ Show 6 (${p.readyRosterCount ?? 0}/${p.rosterCount ?? 0})`}
                              </span>
                            )}

                            {!isTeamMode && tracksFixedShowSix && (
                              <span
                                className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                  p.hasShowSix
                                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                    : "border-amber-500/40 bg-amber-500/15 text-amber-200"
                                }`}
                              >
                                {p.hasShowSix
                                  ? p.showSixLocked
                                    ? "🔒 Show 6"
                                    : "✔ Show 6"
                                  : "⚠ Sem Show 6"}
                              </span>
                            )}

                            {isPreStart && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleRemoveBeforeStart(p.id, p.displayNick)
                                }
                                className="rounded-lg border border-red-500/35 px-2.5 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                              >
                                Remover
                              </button>
                            )}

                            {isInProgress && !p.disqualified && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setDqTarget({
                                    id: p.id,
                                    displayNick: p.displayNick,
                                  })
                                }
                                className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20"
                              >
                                Desqualificar
                              </button>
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
                                  tracksFixedShowSix
                                    ? m.hasShowSix
                                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400"
                                      : "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:border-amber-400"
                                    : "border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-amber-400/40 hover:text-amber-200"
                                }`}
                              >
                                {tracksFixedShowSix && (
                                  <span className="text-[9px]">
                                    {m.hasShowSix ? "✔" : "⚠"}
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
            ) : (
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-sky-200">
                    Jogadores Individuais ({rosterPlayers.length})
                  </h2>

                  {tracksFixedShowSix && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        {
                          id: "ALL" as const,
                          label: `Todos (${rosterPlayers.length})`,
                        },
                        {
                          id: "READY" as const,
                          label: `Com Show 6 (${readyRosterPlayersCount})`,
                        },
                        {
                          id: "MISSING" as const,
                          label: `Sem Show 6 (${missingShowSixCount})`,
                        },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setShowSixFilter(f.id)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            showSixFilter === f.id
                              ? f.id === "MISSING"
                                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                                : "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                              : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={orgPlayerSearch}
                    onChange={(e) => setOrgPlayerSearch(e.target.value)}
                    placeholder="Buscar por nick ou esquadrão..."
                    className="flex-1 min-w-44 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
                  />
                  {participants.length > 1 && (
                    <select
                      value={orgSquadFilter}
                      onChange={(e) => setOrgSquadFilter(e.target.value)}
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
                  <div className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800 bg-zinc-950/60">
                    {filteredRosterPlayers.map((pl, idx) => {
                      const plTeams =
                        pl.teams && pl.teams.length > 0
                          ? pl.teams
                          : pl.teamId && pl.teamTag
                          ? [
                              {
                                id: pl.teamId,
                                tag: pl.teamTag,
                                name: pl.teamName ?? "",
                                disqualified: pl.squadDisqualified,
                              },
                            ]
                          : [];

                      return (
                        <div
                          key={pl.playerId}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs sm:text-sm"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="w-6 font-mono text-xs text-zinc-500">
                              #{idx + 1}
                            </span>
                            <Link
                              href={`/players/${encodeURIComponent(pl.displayNick)}`}
                              className={`font-semibold hover:text-emerald-300 ${
                                pl.squadDisqualified
                                  ? "text-zinc-500 line-through"
                                  : "text-zinc-100"
                              }`}
                            >
                              {pl.displayNick}
                            </Link>
                            <CountryBadge countryCode={pl.countryCode} />
                            <AwardBadge award={pl.bestAward} />
                            {!pl.hasAccount && (
                              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                Sem conta
                              </span>
                            )}
                            {pl.squadDisqualified && (
                              <span className="rounded border border-red-500/35 bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                                DQ
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {tracksFixedShowSix && (
                              <span
                                className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                  pl.hasShowSix
                                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                    : "border-amber-500/40 bg-amber-500/15 text-amber-200"
                                }`}
                              >
                                {pl.hasShowSix
                                  ? (pl.requiredShowSixCount ?? 1) > 1
                                    ? `✔ ${pl.showSixCount ?? 1}/${pl.requiredShowSixCount}`
                                    : "✔ Show 6"
                                  : "⚠ Sem Show 6"}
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
          </div>
        )}

        {/* ABA 3: CONFIGURAÇÕES UNIFICADAS */}
        {tab === "settings" && (
          <div className="space-y-6">
            {/* A. PRAZOS DO TORNEIO E RODADAS EM ANDAMENTO */}
            {isInProgress && (
              <section className="rounded-2xl border border-amber-500/35 bg-zinc-900/70 p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-amber-200">
                    ⏱ Prazos do Torneio e Rodadas em Andamento
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Estenda ou ajuste o prazo de qualquer rodada em aberto em caso de imprevisto, ou altere a duração padrão das próximas rodadas da fase atual.
                  </p>
                </div>

                {openRounds.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-500">
                    Nenhuma rodada com partidas em aberto no momento.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {openRounds.map((r) => {
                      const key = `${r.stageId}:${r.roundNumber}`;
                      const draftVal = roundDeadlineDrafts[key] ?? "";

                      return (
                        <div
                          key={key}
                          className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <p className="text-xs font-bold text-zinc-100">
                              Fase {r.stageOrder} ({r.stageName}) · Rodada{" "}
                              {r.roundNumber}
                            </p>
                            <p className="text-[11px] text-zinc-400">
                              {r.openMatchesCount} partida(s) em aberto
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="datetime-local"
                              value={draftVal}
                              onChange={(e) =>
                                setRoundDeadlineDrafts((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              }
                              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 [color-scheme:dark]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setRoundDeadlineDrafts((prev) => ({
                                  ...prev,
                                  [key]: shiftLocalDateTime(prev[key] ?? "", 2),
                                }))
                              }
                              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-300 hover:border-amber-400 hover:text-amber-200"
                            >
                              +2h
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setRoundDeadlineDrafts((prev) => ({
                                  ...prev,
                                  [key]: shiftLocalDateTime(
                                    prev[key] ?? "",
                                    24
                                  ),
                                }))
                              }
                              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-300 hover:border-amber-400 hover:text-amber-200"
                            >
                              +24h
                            </button>
                            <button
                              type="button"
                              disabled={busy || !draftVal}
                              onClick={() =>
                                handleSaveRoundDeadline(
                                  r.stageId,
                                  r.roundNumber
                                )
                              }
                              className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                            >
                              Salvar Prazo
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {data.activeStage && (
                  <div className="border-t border-zinc-800/80 pt-3.5 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-zinc-200">
                          Duração padrão das próximas rodadas — Fase{" "}
                          {data.activeStage.order} ({data.activeStage.name})
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          Equivale a:{" "}
                          <strong className="text-amber-200">
                            {formatDurationMinutes(
                              unitToMinutes(
                                activeDurationValue,
                                activeDurationUnit
                              )
                            )}
                          </strong>{" "}
                          por rodada.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={activeDurationValue}
                          onChange={(e) =>
                            setActiveDurationValue(
                              Math.max(1, Number(e.target.value))
                            )
                          }
                          className="w-20 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
                        />
                        <select
                          value={activeDurationUnit}
                          onChange={(e) =>
                            setActiveDurationUnit(e.target.value as TimeUnit)
                          }
                          className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
                        >
                          <option value="MINUTES">Minutos</option>
                          <option value="HOURS">Horas</option>
                          <option value="DAYS">Dias</option>
                        </select>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleSaveActiveStageDuration}
                          className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                        >
                          Aplicar Duração
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-zinc-500">Atalhos:</span>
                      {DURATION_PRESETS.map((pr) => (
                        <button
                          key={pr.label}
                          type="button"
                          onClick={() => {
                            setActiveDurationValue(pr.value);
                            setActiveDurationUnit(pr.unit);
                          }}
                          className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-300 hover:border-amber-400 hover:text-amber-200"
                        >
                          {pr.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* B. DESCRIÇÃO, REGRAS GERAIS, AUTOMAÇÃO E PRAZO FINAL */}
            <form
              onSubmit={handleSaveSettings}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4"
            >
              <div>
                <h2 className="text-sm font-bold text-amber-200">
                  {isPreStart
                    ? "Descrição, Regras, Inscrições e Agenda"
                    : "Descrição, Prazo Final, Automação e Chat"}
                </h2>
                <p className="text-[11px] text-zinc-400">
                  {isPreStart
                    ? "Antes de iniciar, você pode ajustar a descrição, regras, agendamento de inscrições e estender a data de início."
                    : "A descrição continua editável; regras estruturais e agendamento de inscrições ficam ocultos e travados após o início."}
                </p>
              </div>

              {/* DESCRIÇÃO EDITÁVEL PELO ORGANIZADOR (EXIBIDA EM INFORMAÇÕES, OCULTA NO CARD) */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs text-zinc-400">
                    Descrição do Torneio{" "}
                    <span className="text-zinc-500">
                      (exibida na aba Informações; não aparece no cartão)
                    </span>
                  </label>
                  <span className="text-[10px] text-zinc-500">
                    {editDescription.length}/1500
                  </span>
                </div>
                <textarea
                  rows={3}
                  maxLength={1500}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="Regras extras, premiações, links de transmissão, avisos gerais aos treinadores..."
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              {isPreStart && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Nome do Torneio
                      </label>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400">
                        Formato da Série
                      </label>
                      <select
                        value={editBestOf}
                        onChange={(e) => setEditBestOf(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                      >
                        {BEST_OF_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Inscrição
                      </label>
                      <select
                        disabled={tournament.isAtomic}
                        value={editRegMode}
                        onChange={(e) =>
                          setEditRegMode(
                            e.target.value as "OPEN_SIGNUP" | "MANUAL_ONLY"
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm disabled:opacity-50"
                      >
                        <option value="OPEN_SIGNUP">Aberta (com conta)</option>
                        <option value="MANUAL_ONLY">Manual pelo Admin</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400">
                        Distribuição
                      </label>
                      <select
                        value={editSeeding}
                        onChange={(e) =>
                          setEditSeeding(
                            e.target.value as
                              | "RANDOM"
                              | "MANUAL"
                              | "LEAGUE_RANK"
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                      >
                        <option value="RANDOM">Sorteio Automático</option>
                        {tournament.leagueId && (
                          <option value="LEAGUE_RANK">Ranking da Liga</option>
                        )}
                        <option value="MANUAL">Seed Manual</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-400">
                        Limite de Vagas
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={512}
                        value={editMaxParticipants}
                        onChange={(e) => setEditMaxParticipants(e.target.value)}
                        placeholder="Sem limite"
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-800/80">
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Abertura Inscrições
                      </label>
                      <input
                        type="datetime-local"
                        value={editRegOpensAt}
                        onChange={(e) => setEditRegOpensAt(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Fechamento Inscrições
                      </label>
                      <input
                        type="datetime-local"
                        value={editRegClosesAt}
                        onChange={(e) => setEditRegClosesAt(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Data/Hora de Início (estendível antes de iniciar)
                      </label>
                      <div className="mt-1 flex items-center gap-1.5">
                        <input
                          type="datetime-local"
                          value={editStartsAt}
                          onChange={(e) => setEditStartsAt(e.target.value)}
                          className="flex-1 min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditStartsAt((prev) =>
                              shiftLocalDateTime(prev, 2)
                            )
                          }
                          className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-300 hover:border-amber-400 hover:text-amber-200"
                        >
                          +2h
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditStartsAt((prev) =>
                              shiftLocalDateTime(prev, 24)
                            )
                          }
                          className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-300 hover:border-amber-400 hover:text-amber-200"
                        >
                          +24h
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Prazo Final (estendível)
                      </label>
                      <input
                        type="datetime-local"
                        value={editEndsAt}
                        onChange={(e) => setEditEndsAt(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
                      />
                    </div>
                  </div>
                </>
              )}

              {!isPreStart && !isEnded && (
                <div className="max-w-sm">
                  <label className="block text-xs text-zinc-400">
                    Prazo Final do Torneio (estendível)
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="datetime-local"
                      value={editEndsAt}
                      onChange={(e) => setEditEndsAt(e.target.value)}
                      className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditEndsAt((prev) => shiftLocalDateTime(prev, 24))
                      }
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-amber-400 hover:text-amber-200"
                    >
                      +24h
                    </button>
                  </div>
                </div>
              )}

              {!isEnded && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-800/80">
                  {isPreStart && (
                    <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2.5 text-xs">
                      <input
                        type="checkbox"
                        checked={editRequireShowSix}
                        onChange={(e) =>
                          setEditRequireShowSix(e.target.checked)
                        }
                        className="h-4 w-4 accent-emerald-500"
                      />
                      <span>Exigir cadastro de Show 6</span>
                    </label>
                  )}

                  <label
                    className={`flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2.5 text-xs ${
                      !isPreStart ? "sm:col-span-2" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={tournament.isAtomic}
                      checked={tournament.isAtomic ? true : editAutoAdvance}
                      onChange={(e) => setEditAutoAdvance(e.target.checked)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    <span>
                      Avanço automático de rodadas e fases{" "}
                      {tournament.isAtomic && "(Atômico)"}
                    </span>
                  </label>

                  {isPreStart && isTeamMode && (
                    <label className="flex items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2.5 text-xs sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={editAllowMultiSquad}
                        onChange={(e) =>
                          setEditAllowMultiSquad(e.target.checked)
                        }
                        className="mt-0.5 h-4 w-4 accent-amber-400"
                      />
                      <span className="leading-snug">
                        Permitir jogador em mais de um esquadrão
                        <span className="block text-[11px] text-zinc-500">
                          Em confrontos entre dois esquadrões com o mesmo jogador, quem escalar primeiro fixa o jogador para o seu lado.
                        </span>
                      </span>
                    </label>
                  )}

                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2.5 space-y-1.5 sm:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editChatEnabled}
                          onChange={(e) => setEditChatEnabled(e.target.checked)}
                          className="h-4 w-4 accent-emerald-500"
                        />
                        <span className="font-semibold">
                          Ativar chat do torneio
                        </span>
                      </label>

                      {tournament.chatEnabled && (
                        <a
                          href={`/api/tournaments/${slug}/chat/export`}
                          className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-amber-400"
                        >
                          ⬇ Exportar histórico (.json)
                        </a>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      Antes do início, apenas administradores podem enviar avisos no chat. Ao iniciar, o sistema publica uma mensagem automática de abertura e o chat libera para todos (removido 7 dias após o encerramento).
                    </p>
                  </div>
                </div>
              )}

              {isPreStart && editRequireShowSix && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-zinc-400">
                      Visibilidade do Show 6
                    </label>
                    <select
                      value={editVisibility}
                      onChange={(e) =>
                        setEditVisibility(
                          e.target.value as "OPPONENT_ONLY" | "PUBLIC"
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
                    >
                      <option value="OPPONENT_ONLY">
                        Apenas adversário da rodada
                      </option>
                      <option value="PUBLIC">Público após início</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400">
                      Troca de Time
                    </label>
                    <select
                      value={editLockPolicy}
                      onChange={(e) =>
                        setEditLockPolicy(
                          e.target.value as "FIXED_TOURNAMENT" | "PER_ROUND"
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
                    >
                      <option value="FIXED_TOURNAMENT">
                        Fixo no torneio inteiro
                      </option>
                      <option value="PER_ROUND">
                        Permitir troca entre rodadas
                      </option>
                    </select>
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-amber-400 px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                >
                  {busy
                    ? "Salvando..."
                    : isEnded
                    ? "Salvar Descrição"
                    : "Salvar Configurações"}
                </button>
              </div>
            </form>

            {/* C. ESTRUTURA DE FASES */}
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-amber-200">
                  Estrutura de Fases
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Fases que já iniciaram ficam travadas (🔒). Fases futuras que ainda não geraram partidas podem ser ajustadas.
                </p>
              </div>

              <div className="space-y-3">
                {stages.map((st, idx) => {
                  const locked = st.matchCount > 0 || isEnded;
                  const isEditingThis = editingStageId === st.id && stageDraft;
                  const allowedFormats = getAllowedStageFormats(
                    stages.length,
                    idx
                  );

                  return (
                    <div
                      key={st.id}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-zinc-100">
                            Fase {st.order}: {st.name}
                          </span>
                          <p className="text-[11px] text-zinc-400">
                            {getStageFormatLabel(st.format, stages.length, idx)} ·{" "}
                            {formatDurationMinutes(st.durationMinutes)}{" "}
                            {st.timeControlScope === "PER_STAGE"
                              ? "(fase inteira)"
                              : "(por rodada)"}
                            {st.format === "SWISS" &&
                              (st.autoRounds && !st.maxRounds
                                ? " · Rodadas automáticas"
                                : st.maxRounds
                                ? ` · ${st.maxRounds} rodadas`
                                : "")}
                          </p>
                        </div>

                        {locked ? (
                          <span className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-500">
                            🔒 Fase iniciada
                          </span>
                        ) : isEditingThis ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStageId(null);
                              setStageDraft(null);
                            }}
                            className="text-xs text-zinc-400 hover:text-zinc-200"
                          >
                            Cancelar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openStageEditor(st)}
                            className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                          >
                            Editar Fase Futura
                          </button>
                        )}
                      </div>

                      {isEditingThis && stageDraft && (
                        <div className="space-y-3.5 border-t border-zinc-800 pt-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] text-zinc-400">
                                Nome da Fase
                              </label>
                              <input
                                type="text"
                                value={stageDraft.name}
                                onChange={(e) =>
                                  setStageDraft({
                                    ...stageDraft,
                                    name: e.target.value,
                                  })
                                }
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-zinc-400">
                                Formato
                              </label>
                              <select
                                value={stageDraft.format}
                                onChange={(e) =>
                                  setStageDraft({
                                    ...stageDraft,
                                    format: e.target.value as StageFormatCode,
                                  })
                                }
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                              >
                                {allowedFormats.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {stageDraft.format === "SWISS" && (
                              <div>
                                <label className="block text-[11px] text-zinc-400">
                                  Rodadas Suíço
                                </label>
                                <select
                                  value={
                                    stageDraft.autoRounds ? "AUTO" : "MANUAL"
                                  }
                                  onChange={(e) =>
                                    setStageDraft({
                                      ...stageDraft,
                                      autoRounds: e.target.value === "AUTO",
                                    })
                                  }
                                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                                >
                                  <option value="AUTO">
                                    Automático (~
                                    {computeRecommendedSwissRounds(
                                      Math.max(4, participants.length)
                                    )}{" "}
                                    rod.)
                                  </option>
                                  <option value="MANUAL">Manual</option>
                                </select>
                              </div>
                            )}

                            {stageDraft.format === "SWISS" &&
                              !stageDraft.autoRounds && (
                                <div>
                                  <label className="block text-[11px] text-zinc-400">
                                    Nº Rodadas
                                  </label>
                                  <input
                                    type="number"
                                    min={1}
                                    max={20}
                                    value={stageDraft.maxRounds}
                                    onChange={(e) =>
                                      setStageDraft({
                                        ...stageDraft,
                                        maxRounds: Number(e.target.value),
                                      })
                                    }
                                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                                  />
                                </div>
                              )}

                            {idx < stages.length - 1 && (
                              <div>
                                <label className="block text-[11px] text-zinc-400">
                                  Classificados
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={256}
                                  value={stageDraft.advanceCount}
                                  onChange={(e) =>
                                    setStageDraft({
                                      ...stageDraft,
                                      advanceCount: Number(e.target.value),
                                    })
                                  }
                                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                                />
                              </div>
                            )}
                          </div>

                          <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="block text-[11px] text-zinc-400">
                                  Regra de Tempo
                                </label>
                                <select
                                  value={stageDraft.timeControlScope}
                                  onChange={(e) =>
                                    setStageDraft({
                                      ...stageDraft,
                                      timeControlScope: e.target.value as
                                        | "PER_ROUND"
                                        | "PER_STAGE",
                                    })
                                  }
                                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                                >
                                  <option value="PER_ROUND">Por rodada</option>
                                  {stageDraft.format === "ROUND_ROBIN" && (
                                    <option value="PER_STAGE">
                                      Por fase inteira
                                    </option>
                                  )}
                                </select>
                              </div>

                              <div>
                                <label className="block text-[11px] text-zinc-400">
                                  Tempo Limite
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={365}
                                  value={stageDraft.durationValue}
                                  onChange={(e) =>
                                    setStageDraft({
                                      ...stageDraft,
                                      durationValue: Math.max(
                                        1,
                                        Number(e.target.value)
                                      ),
                                    })
                                  }
                                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] text-zinc-400">
                                  Unidade de Medida
                                </label>
                                <select
                                  value={stageDraft.durationUnit}
                                  onChange={(e) =>
                                    setStageDraft({
                                      ...stageDraft,
                                      durationUnit: e.target.value as TimeUnit,
                                    })
                                  }
                                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                                >
                                  <option value="MINUTES">Minutos</option>
                                  <option value="HOURS">Horas</option>
                                  <option value="DAYS">Dias</option>
                                </select>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-zinc-500">Atalhos:</span>
                                {DURATION_PRESETS.map((pr) => (
                                  <button
                                    key={pr.label}
                                    type="button"
                                    onClick={() =>
                                      setStageDraft({
                                        ...stageDraft,
                                        durationValue: pr.value,
                                        durationUnit: pr.unit,
                                      })
                                    }
                                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-300 hover:border-amber-400 hover:text-amber-200"
                                  >
                                    {pr.label}
                                  </button>
                                ))}
                              </div>

                              <span className="text-zinc-400">
                                Tempo selecionado:{" "}
                                <strong className="text-amber-200">
                                  {formatDurationMinutes(
                                    unitToMinutes(
                                      stageDraft.durationValue,
                                      stageDraft.durationUnit
                                    )
                                  )}
                                </strong>
                              </span>
                            </div>
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={handleSaveStageUpdate}
                              className="rounded-lg bg-amber-400 px-4 py-1.5 text-xs font-bold text-zinc-950"
                            >
                              Salvar Fase
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* D. VÍNCULO COM LIGA */}
            {isMaster && (
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
                <h2 className="text-sm font-bold text-amber-200">
                  Vínculo com Liga
                </h2>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={editLeagueId}
                    onChange={(e) => setEditLeagueId(e.target.value)}
                    className="flex-1 min-w-56 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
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
                    disabled={busy}
                    onClick={handleSaveLeagueLink}
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                  >
                    Salvar Vínculo
                  </button>
                </div>
              </section>
            )}

            {/* E. EQUIPE DE ADMINISTRADORES */}
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-amber-200">
                    Administradores do Torneio ({admins.length})
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Admins podem aprovar placares, resolver disputas e gerenciar rodadas.
                  </p>
                </div>

                {!isMaster && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Deseja deixar a administração deste torneio?"
                        )
                      ) {
                        handleAdminAction({ action: "step_down_admin" });
                      }
                    }}
                    className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
                  >
                    Deixar de ser Admin
                  </button>
                )}
              </div>

              {isMaster && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newAdminNick.trim()) return;
                    handleAdminAction({
                      action: "add_admin",
                      nick: newAdminNick.trim(),
                    });
                  }}
                  className="flex flex-wrap gap-2"
                >
                  <input
                    type="text"
                    value={newAdminNick}
                    onChange={(e) => setNewAdminNick(e.target.value)}
                    placeholder="Nick do jogador com conta..."
                    className="flex-1 min-w-52 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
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

              <div className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800 bg-zinc-950/60">
                {admins.map((a) => (
                  <div
                    key={a.userId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-zinc-100">
                        {a.displayNick}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          a.role === "MASTER"
                            ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                            : "border-sky-400/40 bg-sky-500/15 text-sky-200"
                        }`}
                      >
                        {a.role}
                      </span>
                    </div>

                    {isMaster && !a.isSelf && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Transferir o cargo de MASTER para ${a.displayNick}?`
                              )
                            ) {
                              handleAdminAction({
                                action: "transfer_master",
                                newMasterUserId: a.userId,
                              });
                            }
                          }}
                          className="rounded border border-amber-400/40 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-500/10"
                        >
                          Passar Master
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleAdminAction({
                              action: "remove_admin",
                              userId: a.userId,
                            })
                          }
                          className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                        >
                          Remover
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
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
          Carregando painel do torneio...
        </main>
      }
    >
      <OrgTournamentManageContent />
    </Suspense>
  );
}