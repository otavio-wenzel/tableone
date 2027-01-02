"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CatalogMove, CatalogSpecies } from "./ShowSixBuilder";
import { ShowSixTeamCard, type TeamCardSlot } from "./ShowSixTeamCard";
import { SquadSubMatchPanel } from "./SquadSubMatchPanel";
import { CountryBadge } from "./CountryBadge";
import { SquadTagBadge } from "./SquadTagBadge";
import {
  EliminationFunnelBracket,
  type ProjectedFunnelSlot,
} from "./EliminationFunnelBracket";
import { getStageFormatLabel } from "@/lib/tournament-constants";
import {
  MatchDetailModal,
  type MatchDetailModalData,
} from "./MatchDetailModal";
import { SquadIndividualRankingPanel } from "./SquadIndividualRankingPanel";
import type { IndividualPlayerStatRow } from "@/lib/squad-stats";
import type { BattleFormatCode } from "@/lib/battle-formats";

interface PrimarySquadRef {
  teamId: string;
  tag: string;
  name: string;
}

interface MatchParty {
  id: string;
  displayNick: string;
  friendCode: string | null;
}

interface MatchItem {
  id: string;
  roundNumber: number;
  groupNumber: number | null;
  bracketSide: string;
  status: string;
  resolution?: string | null;
  scoreA: number;
  scoreB: number;
  winnerId: string | null;
  deadlineAt: string | null;
  revealReadyA?: boolean;
  revealReadyB?: boolean;
  teamsRevealedAt?: string | null;
  reportedScoreAByA: number | null;
  reportedScoreBByA: number | null;
  reportedScoreAByB: number | null;
  reportedScoreBByB: number | null;
  adminOverride: boolean;
  participantA: MatchParty | null;
  participantB: MatchParty | null;
  stageOrder?: number;
  hasShowSixA?: boolean;
  hasShowSixB?: boolean;
}

interface StandingItem {
  rank?: number;
  participantId: string;
  displayNick: string;
  countryCode?: string | null;
  primarySquad?: PrimarySquadRef | null;
  groupNumber: number | null;
  wins: number;
  technicalWins?: number;
  draws?: number;
  losses: number;
  matchPoints: number;
  points?: number;
  gameDiff: number;
  sonnebornBerger: number;
  owp: number;
  disqualified?: boolean;
}

interface OverallStandingItem extends StandingItem {
  highestStageOrder: number;
  highestStageName: string;
}

interface StageView {
  id: string;
  order: number;
  name: string;
  format: string;
  maxRounds: number | null;
  groupCount: number | null;
  advanceCount: number | null;
  advanceScope: string;
  releaseAllRoundsAtOnce?: boolean;
  projectedMatches?: ProjectedFunnelSlot[];
  matches: MatchItem[];
  standings: StandingItem[];
}

interface TournamentBracketPanelProps {
  slug: string;
  bestOf: number;
  tournamentStatus: string;
  tournamentMode?: string;
  isAdmin: boolean;
  hideAdminStageActions?: boolean;
  refreshKey?: number;
  catalog: {
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null;
  onTournamentUpdated?: () => void;
}

type StageSubTab = "groups" | "bracket" | "rounds" | "standings";

const MATCH_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  SCHEDULED: { label: "A jogar", cls: "bg-zinc-800 text-zinc-300" },
  IN_PROGRESS: { label: "Em jogo", cls: "bg-sky-500/20 text-sky-300" },
  AWAITING_CONFIRMATION: {
    label: "Aguardando",
    cls: "bg-amber-500/20 text-amber-200",
  },
  DISPUTED: { label: "⚠ Disputa", cls: "bg-red-500/20 text-red-300" },
  COMPLETED: {
    label: "✔ Finalizada",
    cls: "bg-emerald-500/20 text-emerald-300",
  },
  BYE: { label: "BYE", cls: "bg-zinc-800 text-zinc-400" },
};

function isElimFormat(format: string): boolean {
  return format === "SINGLE_ELIMINATION" || format === "DOUBLE_ELIMINATION";
}

function getDefaultSubTab(stage: StageView): StageSubTab {
  if (isElimFormat(stage.format)) return "bracket";
  if ((stage.groupCount ?? 0) > 1) return "groups";
  return "rounds";
}

function getMatchBadge(m: MatchItem): { label: string; cls: string } {
  if (m.resolution === "VOIDED") {
    return { label: "Anulada", cls: "bg-zinc-800 text-zinc-400" };
  }
  if (m.resolution === "WALKOVER") {
    return { label: "W.O.", cls: "bg-amber-500/20 text-amber-200" };
  }
  if (m.resolution === "TIMEOUT_WO") {
    return { label: "W.O. Prazo", cls: "bg-amber-500/20 text-amber-200" };
  }
  if (m.resolution === "DISQUALIFICATION") {
    return { label: "W.O. (DQ)", cls: "bg-red-500/15 text-red-300" };
  }
  if (m.status === "COMPLETED" && m.winnerId === null) {
    return { label: "Empate", cls: "bg-sky-500/20 text-sky-200" };
  }
  return MATCH_STATUS_BADGE[m.status] ?? MATCH_STATUS_BADGE.SCHEDULED;
}

export function TournamentBracketPanel({
  slug,
  bestOf,
  tournamentStatus,
  tournamentMode = "SOLO",
  isAdmin,
  hideAdminStageActions = false,
  refreshKey = 0,
  catalog,
  onTournamentUpdated,
}: TournamentBracketPanelProps) {
  const [stages, setStages] = useState<StageView[]>([]);
  const [overallStandings, setOverallStandings] = useState<
    OverallStandingItem[]
  >([]);
  const [individualRanking, setIndividualRanking] = useState<
    IndividualPlayerStatRow[]
  >([]);
  const [activeTopView, setActiveTopView] = useState<
    number | "overall" | "individual"
  >(0);
  const [myParticipantId, setMyParticipantId] = useState<string | null>(null);
  const [myParticipantIds, setMyParticipantIds] = useState<string[]>([]);
  const [showSixByMatchKey, setShowSixByMatchKey] = useState<
    Record<string, TeamCardSlot[]>
  >({});
  const [showSixMap, setShowSixMap] = useState<Record<string, TeamCardSlot[]>>(
    {}
  );
  const [tournamentMeta, setTournamentMeta] = useState<{
    battleFormat: BattleFormatCode;
    allowMegas: boolean;
    maxMegasPerTeam: number;
    allowedTags: string[];
    bannedTags: string[];
    requireShowSix: boolean;
    showSixLockPolicy: string;
    showSixVisibility: string;
  }>({
    battleFormat: "GREAT",
    allowMegas: false,
    maxMegasPerTeam: 0,
    allowedTags: [],
    bannedTags: [],
    requireShowSix: false,
    showSixLockPolicy: "FIXED_TOURNAMENT",
    showSixVisibility: "OPPONENT_ONLY",
  });

  const [activeSoloMatchId, setActiveSoloMatchId] = useState<string | null>(
    null
  );
  const [expandedTeamMatches, setExpandedTeamMatches] = useState<
    Record<string, boolean>
  >({});

  const [activeSubTab, setActiveSubTab] = useState<StageSubTab>("rounds");
  const [selectedRound, setSelectedRound] = useState<number | "ALL">("ALL");
  const [selectedGroup, setSelectedGroup] = useState<number | "ALL">("ALL");
  const [selectedFunnelMatchId, setSelectedFunnelMatchId] = useState<
    string | null
  >(null);

  const [scoreDrafts, setScoreDrafts] = useState<
    Record<string, { a: string; b: string }>
  >({});
  const [inspectingTeam, setInspectingTeam] = useState<{
    nick: string;
    slots: TeamCardSlot[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [initialized, setInitialized] = useState(false);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/matches`);
      if (!res.ok) return;
      const json = await res.json();
      const loadedStages: StageView[] = json.stages ?? [];
      setStages(loadedStages);
      setOverallStandings(json.overallStandings ?? []);
      setMyParticipantId(json.myParticipantId ?? null);
      setMyParticipantIds(
        json.myParticipantIds ??
          (json.myParticipantId ? [json.myParticipantId] : [])
      );
      setShowSixByMatchKey(json.showSixByMatchKey ?? {});
      setShowSixMap(json.showSixByParticipantId ?? {});
      setIndividualRanking(json.individualRanking ?? []);
      if (json.tournamentMeta) setTournamentMeta(json.tournamentMeta);

      if (!initialized && loadedStages.length > 0) {
        if (tournamentStatus === "COMPLETED") {
          setActiveTopView("overall");
        } else {
          let latestIdx = 0;
          for (let i = loadedStages.length - 1; i >= 0; i--) {
            if (loadedStages[i].matches.length > 0) {
              latestIdx = i;
              break;
            }
          }
          setActiveTopView(latestIdx);
          setActiveSubTab(getDefaultSubTab(loadedStages[latestIdx]));
        }
        setInitialized(true);
      }
    } finally {
      setLoading(false);
    }
  }, [slug, initialized, tournamentStatus]);

  useEffect(() => {
    loadMatches();
  }, [loadMatches, refreshKey]);

  const myParticipantIdSet = useMemo(
    () => new Set(myParticipantIds),
    [myParticipantIds]
  );

  const speciesMap = useMemo(
    () => new Map((catalog?.species ?? []).map((s) => [s.id, s])),
    [catalog]
  );

  const currentStage =
    typeof activeTopView === "number"
      ? (stages[activeTopView] ?? stages[0] ?? null)
      : null;

  const roundNumbers = useMemo(() => {
    if (!currentStage) return [];
    return [...new Set(currentStage.matches.map((m) => m.roundNumber))].sort(
      (a, b) => a - b
    );
  }, [currentStage]);

  const groupNumbers = useMemo(() => {
    if (!currentStage) return [];
    const fromStandings = currentStage.standings
      .map((s) => s.groupNumber)
      .filter((g): g is number => g !== null);
    const fromMatches = currentStage.matches
      .map((m) => m.groupNumber)
      .filter((g): g is number => g !== null);
    return [...new Set([...fromStandings, ...fromMatches])].sort(
      (a, b) => a - b
    );
  }, [currentStage]);

  const getVisibleSlotsForMatchSide = useCallback(
    (matchId: string, participantId: string): TeamCardSlot[] | null => {
      if (!tournamentMeta.requireShowSix) return null;
      const exact = showSixByMatchKey[`${matchId}:${participantId}`];
      if (exact) return exact;
      if (
        tournamentMeta.showSixLockPolicy === "FIXED_TOURNAMENT" &&
        (tournamentMeta.showSixVisibility === "PUBLIC" ||
          participantId === myParticipantId)
      ) {
        return showSixMap[participantId] ?? null;
      }
      return null;
    },
    [
      showSixByMatchKey,
      showSixMap,
      tournamentMeta.requireShowSix,
      tournamentMeta.showSixLockPolicy,
      tournamentMeta.showSixVisibility,
      myParticipantId,
    ]
  );

  const activeSoloMatchModalData: MatchDetailModalData | null = useMemo(() => {
    if (!activeSoloMatchId || tournamentMode === "TEAM") return null;
    let foundMatch: MatchItem | null = null;
    let foundStage: StageView | null = null;
    for (const st of stages) {
      const m = st.matches.find((x) => x.id === activeSoloMatchId);
      if (m) {
        foundMatch = m;
        foundStage = st;
        break;
      }
    }
    if (!foundMatch || !foundMatch.participantA || !foundMatch.participantB) {
      return null;
    }

    const isA = myParticipantId === foundMatch.participantA.id;
    const isB = myParticipantId === foundMatch.participantB.id;
    const isOpen =
      tournamentStatus === "IN_PROGRESS" &&
      foundMatch.status !== "COMPLETED" &&
      foundMatch.status !== "BYE";

    const canSelectShowSix = Boolean(
      tournamentMeta.requireShowSix &&
        tournamentStatus === "IN_PROGRESS" &&
        tournamentMeta.showSixLockPolicy === "PER_ROUND" &&
        (isA || isB) &&
        !foundMatch.teamsRevealedAt &&
        foundMatch.status === "SCHEDULED" &&
        foundMatch.reportedScoreAByA === null &&
        foundMatch.reportedScoreAByB === null
    );

    return {
      kind: "SOLO",
      matchId: foundMatch.id,
      title: `Rodada ${foundMatch.roundNumber}${
        foundMatch.groupNumber ? ` · Grupo ${foundMatch.groupNumber}` : ""
      }`,
      subtitle: foundStage?.name,
      battleFormat: tournamentMeta.battleFormat,
      allowMegas: tournamentMeta.allowMegas,
      maxMegasPerTeam: tournamentMeta.maxMegasPerTeam,
      allowedTags: tournamentMeta.allowedTags,
      bannedTags: tournamentMeta.bannedTags,
      deadlineAt: foundMatch.deadlineAt,
      status: foundMatch.status,
      resolution: foundMatch.resolution,
      scoreA: foundMatch.scoreA,
      scoreB: foundMatch.scoreB,
      winnerSide:
        foundMatch.winnerId === foundMatch.participantA.id
          ? "A"
          : foundMatch.winnerId === foundMatch.participantB.id
          ? "B"
          : null,
      teamsRevealedAt: foundMatch.teamsRevealedAt ?? null,
      reportedScoreAByA: foundMatch.reportedScoreAByA,
      reportedScoreBByA: foundMatch.reportedScoreBByA,
      reportedScoreAByB: foundMatch.reportedScoreAByB,
      reportedScoreBByB: foundMatch.reportedScoreBByB,
      sideA: {
        displayNick: foundMatch.participantA.displayNick,
        friendCode: foundMatch.participantA.friendCode,
        isMe: isA,
        hasShowSix: Boolean(foundMatch.hasShowSixA),
        revealReady: Boolean(foundMatch.revealReadyA),
        showSixSlots: getVisibleSlotsForMatchSide(
          foundMatch.id,
          foundMatch.participantA.id
        ),
      },
      sideB: {
        displayNick: foundMatch.participantB.displayNick,
        friendCode: foundMatch.participantB.friendCode,
        isMe: isB,
        hasShowSix: Boolean(foundMatch.hasShowSixB),
        revealReady: Boolean(foundMatch.revealReadyB),
        showSixSlots: getVisibleSlotsForMatchSide(
          foundMatch.id,
          foundMatch.participantB.id
        ),
      },
      canReportPlayer: Boolean(isOpen && (isA || isB)),
      // Admin pode ajustar placares durante o torneio ou após COMPLETED (com reavaliação automática)
      canAdminSet: Boolean(
        isAdmin &&
          (tournamentStatus === "IN_PROGRESS" ||
            tournamentStatus === "COMPLETED")
      ),
      canSelectShowSix,
    };
  }, [
    activeSoloMatchId,
    tournamentMode,
    stages,
    myParticipantId,
    tournamentStatus,
    tournamentMeta,
    getVisibleSlotsForMatchSide,
    isAdmin,
  ]);

  useEffect(() => {
    if (!currentStage) return;
    if (roundNumbers.length === 0) {
      setSelectedRound("ALL");
      return;
    }
    const openRound = roundNumbers.find((r) =>
      currentStage.matches.some(
        (m) =>
          m.roundNumber === r &&
          m.status !== "COMPLETED" &&
          m.status !== "BYE"
      )
    );
    setSelectedRound(openRound ?? roundNumbers[roundNumbers.length - 1]);
    setSelectedGroup("ALL");
    setSelectedFunnelMatchId(null);
  }, [currentStage?.id, roundNumbers.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSelectTopView(view: number | "overall" | "individual") {
    setActiveTopView(view);
    if (typeof view === "number" && stages[view]) {
      setActiveSubTab(getDefaultSubTab(stages[view]));
    }
  }

  async function handleStageAction(
    action: "generate_next" | "finalize_tournament"
  ) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/matches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: json.error ?? "Erro na operação." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Atualizado!" });
      await loadMatches();
      if (action === "finalize_tournament") {
        setActiveTopView("overall");
        onTournamentUpdated?.();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleReportScore(matchId: string, asAdmin: boolean) {
    const draft = scoreDrafts[matchId];
    if (!draft || draft.a.trim() === "" || draft.b.trim() === "") {
      setNotice({
        type: "err",
        text: "Preencha os dois placares antes de enviar.",
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/matches/${matchId}/report`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scoreA: Number(draft.a),
            scoreB: Number(draft.b),
            asAdmin,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setNotice({
          type: "err",
          text: json.error ?? "Erro ao reportar placar.",
        });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Placar enviado!" });
      await loadMatches();
      if (json.autoAdvance?.finalized || tournamentStatus === "COMPLETED") {
        if (json.autoAdvance?.finalized && tournamentStatus !== "COMPLETED") {
          setActiveTopView("overall");
        }
        onTournamentUpdated?.();
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading && !initialized) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 text-center text-sm text-zinc-400">
        Carregando chaves e classificação...
      </div>
    );
  }

  if (stages.length === 0) return null;

  const isTeamMode = tournamentMode === "TEAM";
  const competitorLabel = isTeamMode ? "Esquadrão" : "Treinador";
  const showOverallTab =
    stages.length > 1 || tournamentStatus === "COMPLETED";

  const scoreLegend = isTeamMode
    ? "V = Vitória (3 pts) · T = Técnica BYE/W.O. (2 pts) · E = Empate (1 pt) · D = Derrota (0 pts)."
    : "V = Vitória jogada (3 pts) · T = Técnica BYE/W.O. (2 pts) · D = Derrota (0 pts).";

  const formatScoreCell = (m: MatchItem, side: "A" | "B"): string | number => {
    if (side === "B" && m.status === "BYE") return "—";
    if (m.resolution === "VOIDED") return "—";
    if (m.resolution === "DISQUALIFICATION") {
      const partyId = side === "A" ? m.participantA?.id : m.participantB?.id;
      return m.winnerId && m.winnerId === partyId ? "W.O." : "DQ";
    }
    if (m.resolution === "TIMEOUT_WO" || m.resolution === "WALKOVER") {
      const partyId = side === "A" ? m.participantA?.id : m.participantB?.id;
      return m.winnerId && m.winnerId === partyId ? "W.O." : "—";
    }
    return side === "A" ? m.scoreA : m.scoreB;
  };

  const renderMatchCard = (
    m: MatchItem,
    options?: { forceExpandTeam?: boolean }
  ) => {
    const isTechOrVoid =
      m.resolution === "DISQUALIFICATION" ||
      m.resolution === "TIMEOUT_WO" ||
      m.resolution === "WALKOVER" ||
      m.resolution === "VOIDED";
    const badge = getMatchBadge(m);

    const isMyMatch = Boolean(
      (m.participantA && myParticipantIdSet.has(m.participantA.id)) ||
        (m.participantB && myParticipantIdSet.has(m.participantB.id))
    );

    const hasBothSides = Boolean(m.participantA && m.participantB);
    const canOpenSoloModal = !isTeamMode && hasBothSides;

    const isTeamExpanded = Boolean(
      isTeamMode &&
        hasBothSides &&
        (options?.forceExpandTeam ||
          (expandedTeamMatches[m.id] ?? isMyMatch))
    );

    const toggleTeamExpand = () => {
      if (!isTeamMode || !hasBothSides) return;
      setExpandedTeamMatches((prev) => ({
        ...prev,
        [m.id]: !(prev[m.id] ?? isMyMatch),
      }));
    };

    const canAdminSet =
      isAdmin &&
      m.status !== "BYE" &&
      hasBothSides &&
      (tournamentStatus === "IN_PROGRESS" ||
        tournamentStatus === "COMPLETED");

    const isPerRound =
      tournamentMeta.requireShowSix &&
      tournamentMeta.showSixLockPolicy === "PER_ROUND";

    const myIsA = Boolean(
      !isTeamMode && isMyMatch && m.participantA?.id === myParticipantId
    );
    const myHasTeam = myIsA ? Boolean(m.hasShowSixA) : Boolean(m.hasShowSixB);
    const myRevealReady = myIsA
      ? Boolean(m.revealReadyA)
      : Boolean(m.revealReadyB);

    const needsMyShowSix = Boolean(
      !isTeamMode &&
        isMyMatch &&
        isPerRound &&
        m.status === "SCHEDULED" &&
        !myHasTeam
    );
    const needsMyReveal = Boolean(
      !isTeamMode &&
        isMyMatch &&
        isPerRound &&
        m.status === "SCHEDULED" &&
        myHasTeam &&
        !myRevealReady &&
        !m.teamsRevealedAt
    );

    const slotsA =
      !isTeamMode && m.participantA
        ? getVisibleSlotsForMatchSide(m.id, m.participantA.id)
        : null;
    const slotsB =
      !isTeamMode && m.participantB
        ? getVisibleSlotsForMatchSide(m.id, m.participantB.id)
        : null;

    const draft = scoreDrafts[m.id] ?? {
      a: m.status === "COMPLETED" && !isTechOrVoid ? String(m.scoreA) : "",
      b: m.status === "COMPLETED" && !isTechOrVoid ? String(m.scoreB) : "",
    };

    if (!isMyMatch && !isAdmin && !isTeamExpanded) {
      return (
        <button
          key={m.id}
          type="button"
          disabled={!hasBothSides}
          onClick={() => {
            if (!hasBothSides) return;
            if (isTeamMode) toggleTeamExpand();
            else setActiveSoloMatchId(m.id);
          }}
          className={`w-full text-left rounded-xl border border-zinc-800/90 bg-zinc-950/60 px-3 py-2.5 space-y-1.5 transition ${
            hasBothSides
              ? "hover:border-zinc-600 hover:bg-zinc-900/70 cursor-pointer"
              : "opacity-80 cursor-default"
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1.5 min-w-0">
              {m.groupNumber && (
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-semibold text-zinc-300">
                  G{m.groupNumber}
                </span>
              )}
              {m.bracketSide !== "SWISS" && m.bracketSide !== "GROUP" && (
                <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-semibold text-purple-200">
                  {m.bracketSide === "GRAND_FINAL" ? "FINAL" : m.bracketSide}
                </span>
              )}
              <span
                className={`rounded-full px-2 py-0.5 font-medium ${badge.cls}`}
              >
                {badge.label}
              </span>
            </div>

            {hasBothSides && (
              <span className="shrink-0 text-[10px] font-medium text-zinc-400">
                {isTeamMode ? "Ver mesas ▼" : "Detalhes →"}
              </span>
            )}
          </div>

          <div className="space-y-0.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`truncate font-semibold ${
                  m.winnerId && m.winnerId === m.participantA?.id
                    ? "text-emerald-300"
                    : "text-zinc-200"
                }`}
              >
                {m.participantA?.displayNick ?? "A definir"}
              </span>
              <span className="font-mono font-bold text-zinc-100 shrink-0">
                {formatScoreCell(m, "A")}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span
                className={`truncate font-semibold ${
                  m.winnerId && m.winnerId === m.participantB?.id
                    ? "text-emerald-300"
                    : "text-zinc-300"
                }`}
              >
                {m.participantB?.displayNick ??
                  (m.status === "BYE" ? "BYE (Folga)" : "A definir")}
              </span>
              <span className="font-mono font-bold text-zinc-100 shrink-0">
                {formatScoreCell(m, "B")}
              </span>
            </div>
          </div>
        </button>
      );
    }

    return (
      <div
        key={m.id}
        className={`rounded-xl border p-3 space-y-2.5 ${
          isMyMatch
            ? "border-emerald-400/70 bg-emerald-500/10 ring-1 ring-emerald-500/25"
            : "border-zinc-800 bg-zinc-950/70"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {m.groupNumber && (
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-semibold text-zinc-300">
                Grupo {m.groupNumber}
              </span>
            )}
            {m.bracketSide !== "SWISS" && m.bracketSide !== "GROUP" && (
              <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-semibold text-purple-200">
                {m.bracketSide === "GRAND_FINAL"
                  ? "GRAND FINAL"
                  : m.bracketSide}
              </span>
            )}
            {isMyMatch && (
              <span className="rounded-full border border-emerald-400/50 bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200">
                ★ {isTeamMode ? "Seu confronto" : "Seu match"}
              </span>
            )}
            {needsMyShowSix && (
              <span className="rounded-full border border-amber-400/40 bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200">
                Enviar Show 6
              </span>
            )}
            {needsMyReveal && (
              <span className="rounded-full border border-sky-400/40 bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-sky-200">
                Revelar Times
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <span className={`rounded-full px-2 py-0.5 font-medium ${badge.cls}`}>
              {badge.label}
            </span>

            {isTeamMode && hasBothSides && !options?.forceExpandTeam && (
              <button
                type="button"
                onClick={toggleTeamExpand}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-200"
              >
                {isTeamExpanded ? "Ocultar mesas ▲" : "Ver mesas ▼"}
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1 text-xs sm:text-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`truncate font-semibold ${
                  m.winnerId && m.winnerId === m.participantA?.id
                    ? "text-emerald-300"
                    : "text-zinc-100"
                }`}
              >
                {m.participantA?.displayNick ?? "A definir"}
              </span>
              {slotsA && m.participantA && (
                <button
                  type="button"
                  onClick={() =>
                    setInspectingTeam({
                      nick: m.participantA!.displayNick,
                      slots: slotsA,
                    })
                  }
                  className="text-[10px] text-emerald-400 hover:underline shrink-0"
                >
                  [Time]
                </button>
              )}
            </div>
            <span className="font-mono font-bold text-sm">
              {formatScoreCell(m, "A")}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`truncate font-semibold ${
                  m.winnerId && m.winnerId === m.participantB?.id
                    ? "text-emerald-300"
                    : "text-zinc-200"
                }`}
              >
                {m.participantB?.displayNick ??
                  (m.status === "BYE" ? "BYE (Folga)" : "A definir")}
              </span>
              {slotsB && m.participantB && (
                <button
                  type="button"
                  onClick={() =>
                    setInspectingTeam({
                      nick: m.participantB!.displayNick,
                      slots: slotsB,
                    })
                  }
                  className="text-[10px] text-emerald-400 hover:underline shrink-0"
                >
                  [Time]
                </button>
              )}
            </div>
            <span className="font-mono font-bold text-sm">
              {formatScoreCell(m, "B")}
            </span>
          </div>
        </div>

        {(m.status === "AWAITING_CONFIRMATION" || m.status === "DISPUTED") && (
          <div className="text-[10px] text-zinc-400 flex flex-wrap gap-3">
            {m.reportedScoreAByA !== null && (
              <span>
                {m.participantA?.displayNick}:{" "}
                <strong>
                  {m.reportedScoreAByA}–{m.reportedScoreBByA}
                </strong>
              </span>
            )}
            {m.reportedScoreAByB !== null && (
              <span>
                {m.participantB?.displayNick}:{" "}
                <strong>
                  {m.reportedScoreAByB}–{m.reportedScoreBByB}
                </strong>
              </span>
            )}
          </div>
        )}

        {canOpenSoloModal && (
          <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2">
            <span className="text-[10px] text-zinc-500">
              {tournamentMeta.requireShowSix
                ? "Times Show 6, código e reporte"
                : "Detalhes e reporte de placar"}
            </span>
            <button
              type="button"
              onClick={() => setActiveSoloMatchId(m.id)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                isMyMatch
                  ? "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                  : "border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-emerald-500/60 hover:text-emerald-200"
              }`}
            >
              {isMyMatch ? "Abrir Match →" : "Detalhes →"}
            </button>
          </div>
        )}

        {canAdminSet && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2">
            <input
              type="number"
              min={-1}
              max={isTeamMode ? 99 : bestOf}
              placeholder="0"
              value={draft.a}
              onChange={(e) =>
                setScoreDrafts((prev) => ({
                  ...prev,
                  [m.id]: { ...draft, a: e.target.value },
                }))
              }
              aria-label="Placar A"
              className="w-12 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-center text-xs font-mono"
            />
            <span className="text-xs text-zinc-500">×</span>
            <input
              type="number"
              min={-1}
              max={isTeamMode ? 99 : bestOf}
              placeholder="0"
              value={draft.b}
              onChange={(e) =>
                setScoreDrafts((prev) => ({
                  ...prev,
                  [m.id]: { ...draft, b: e.target.value },
                }))
              }
              aria-label="Placar B"
              className="w-12 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-center text-xs font-mono"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => handleReportScore(m.id, true)}
              className="rounded-lg border border-amber-400/50 bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40"
            >
              {tournamentStatus === "COMPLETED"
                ? "Corrigir (Admin)"
                : "Confirmar (Admin)"}
            </button>
          </div>
        )}

        {isTeamMode && hasBothSides && isTeamExpanded && (
          <SquadSubMatchPanel
            catalog={catalog}
            slug={slug}
            matchId={m.id}
            tournamentStatus={tournamentStatus}
            isAdmin={isAdmin}
            onUpdated={async () => {
              await loadMatches();
              onTournamentUpdated?.();
            }}
          />
        )}
      </div>
    );
  };

  const renderStandingsTable = (
    rows: StandingItem[],
    options?: { compact?: boolean; cutoff?: number | null; showGroupCol?: boolean }
  ) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-zinc-800 text-[10px] text-zinc-400 uppercase">
          <tr>
            <th className="py-2 pr-2">#</th>
            <th className="py-2 pr-2">{competitorLabel}</th>
            {options?.showGroupCol && <th className="py-2 pr-2">Grp</th>}
            <th className="py-2 pr-2">Pts</th>
            <th
              className="py-2 pr-2"
              title={
                isTeamMode
                  ? "Vitórias · Técnicas (BYE/W.O.) · Empates · Derrotas"
                  : "Vitórias · Técnicas (BYE/W.O.) · Derrotas"
              }
            >
              {isTeamMode ? "V–T–E–D" : "V–T–D"}
            </th>
            {!options?.compact && (
              <>
                <th className="py-2 pr-2">SB</th>
                <th className="py-2 pr-2">OWP</th>
              </>
            )}
            <th className="py-2 text-right">Saldo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/60">
          {rows.map((s, idx) => {
            const qualifies =
              !s.disqualified &&
              options?.cutoff !== null &&
              options?.cutoff !== undefined &&
              idx < options.cutoff;
            const pts = s.points ?? s.matchPoints;

            return (
              <tr
                key={s.participantId}
                className={`${
                  s.disqualified
                    ? "text-zinc-500 line-through"
                    : qualifies
                    ? "bg-emerald-500/[0.04] text-zinc-100"
                    : "text-zinc-200"
                }`}
              >
                <td className="py-2 pr-2 font-mono text-zinc-400 whitespace-nowrap">
                  <span
                    className={
                      qualifies
                        ? "inline-block border-l-2 border-emerald-400 pl-1.5 text-emerald-300 font-bold"
                        : "pl-2"
                    }
                  >
                    {idx + 1}º
                  </span>
                </td>
                <td className="py-2 pr-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate font-semibold">
                      {s.displayNick}
                    </span>
                    <CountryBadge countryCode={s.countryCode} />
                    {!isTeamMode && s.primarySquad && (
                      <SquadTagBadge
                        tag={s.primarySquad.tag}
                        name={s.primarySquad.name}
                      />
                    )}
                    {s.disqualified && (
                      <span className="rounded bg-red-500/20 px-1 py-0.5 text-[9px] font-bold text-red-300 no-underline">
                        DQ
                      </span>
                    )}
                  </div>
                </td>
                {options?.showGroupCol && (
                  <td className="py-2 pr-2 font-mono text-zinc-400">
                    G{s.groupNumber ?? "—"}
                  </td>
                )}
                <td className="py-2 pr-2 font-bold text-emerald-300">{pts}</td>
                <td className="py-2 pr-2 font-mono whitespace-nowrap">
                  {isTeamMode
                    ? `${s.wins}–${s.technicalWins ?? 0}–${s.draws ?? 0}–${s.losses}`
                    : `${s.wins}–${s.technicalWins ?? 0}–${s.losses}`}
                </td>
                {!options?.compact && (
                  <>
                    <td className="py-2 pr-2 font-mono text-zinc-300">
                      {s.sonnebornBerger}
                    </td>
                    <td className="py-2 pr-2 font-mono text-zinc-300">
                      {s.owp}%
                    </td>
                  </>
                )}
                <td className="py-2 text-right font-mono text-zinc-300">
                  {s.gameDiff > 0 ? `+${s.gameDiff}` : s.gameDiff}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const filteredStageMatches = currentStage
    ? currentStage.matches
        .filter((m) => {
          if (selectedRound !== "ALL" && m.roundNumber !== selectedRound) {
            return false;
          }
          if (selectedGroup !== "ALL" && m.groupNumber !== selectedGroup) {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          const aMine =
            (a.participantA && myParticipantIdSet.has(a.participantA.id)) ||
            (a.participantB && myParticipantIdSet.has(a.participantB.id))
              ? 0
              : 1;
          const bMine =
            (b.participantA && myParticipantIdSet.has(b.participantA.id)) ||
            (b.participantB && myParticipantIdSet.has(b.participantB.id))
              ? 0
              : 1;
          return aMine - bMine;
        })
    : [];

  const selectedFunnelMatch =
    currentStage && selectedFunnelMatchId
      ? (currentStage.matches.find((m) => m.id === selectedFunnelMatchId) ??
        null)
      : null;

  const isCurrentElim = currentStage ? isElimFormat(currentStage.format) : false;
  const hasMultipleGroups = groupNumbers.length > 1;
  const primaryFunnelHighlightId = myParticipantId ?? myParticipantIds[0] ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-zinc-800/90 pb-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {stages.map((st, idx) => {
            const active = activeTopView === idx;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => handleSelectTopView(idx)}
                className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Fase {st.order}: {st.name}
              </button>
            );
          })}

          {showOverallTab && (
            <button
              type="button"
              onClick={() => handleSelectTopView("overall")}
              className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                activeTopView === "overall"
                  ? "border-amber-400/70 bg-amber-500/15 text-amber-200"
                  : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {isTeamMode
                ? "🏆 Esquadrões (Geral)"
                : "🏆 Classificação Geral"}
            </button>
          )}

          {isTeamMode && (
            <button
              type="button"
              onClick={() => handleSelectTopView("individual")}
              className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                activeTopView === "individual"
                  ? "border-sky-400/70 bg-sky-500/15 text-sky-200"
                  : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              ⭐ Ranking Individual
            </button>
          )}
        </div>

        {!hideAdminStageActions &&
          isAdmin &&
          tournamentStatus === "IN_PROGRESS" && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStageAction("generate_next")}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                Avançar Rodada / Fase
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleStageAction("finalize_tournament")}
                className="rounded-lg border border-sky-400/45 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
              >
                🏆 Finalizar
              </button>
            </div>
          )}
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            notice.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-red-500/40 bg-red-500/10 text-red-300"
          }`}
        >
          {notice.text}
        </div>
      )}

      {inspectingTeam && catalog && (
        <div className="rounded-2xl border border-emerald-500/40 bg-zinc-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-emerald-300">
              Time Show 6 — {inspectingTeam.nick}
            </h3>
            <button
              type="button"
              onClick={() => setInspectingTeam(null)}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Fechar ✕
            </button>
          </div>
          <ShowSixTeamCard
            slots={inspectingTeam.slots}
            speciesMap={speciesMap}
            movesMap={catalog.moves}
            layout="match"
          />
        </div>
      )}

      {activeTopView === "individual" ? (
        <SquadIndividualRankingPanel rows={individualRanking} />
      ) : activeTopView === "overall" ? (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-amber-200">
              {isTeamMode
                ? "Classificação Geral — Esquadrões"
                : "Classificação Geral do Torneio"}
            </h2>
            <p className="text-[11px] text-zinc-400">
              Prioriza quem avançou para fases posteriores; desqualificados ficam ao final.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-[10px] text-zinc-400 uppercase">
                <tr>
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 pr-2">{competitorLabel}</th>
                  <th className="py-2 pr-2">Fase Alcançada</th>
                  <th className="py-2 pr-2">Pts</th>
                  <th className="py-2 pr-2">
                    {isTeamMode ? "V–T–E–D" : "V–T–D"}
                  </th>
                  <th className="py-2 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {overallStandings.map((row, idx) => {
                  const medal =
                    !row.disqualified && idx === 0
                      ? "🥇"
                      : !row.disqualified && idx === 1
                      ? "🥈"
                      : !row.disqualified && idx === 2
                      ? "🥉"
                      : null;

                  return (
                    <tr
                      key={row.participantId}
                      className={
                        row.disqualified
                          ? "text-zinc-500 line-through"
                          : "text-zinc-200"
                      }
                    >
                      <td className="py-2 pr-2 font-mono whitespace-nowrap">
                        {medal ? `${medal} ` : ""}
                        {idx + 1}º
                      </td>
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold">
                            {row.displayNick}
                          </span>
                          <CountryBadge countryCode={row.countryCode} />
                          {!isTeamMode && row.primarySquad && (
                            <SquadTagBadge
                              tag={row.primarySquad.tag}
                              name={row.primarySquad.name}
                            />
                          )}
                          {row.disqualified && (
                            <span className="rounded bg-red-500/20 px-1 py-0.5 text-[9px] font-bold text-red-300 no-underline">
                              DQ
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300">
                          Fase {row.highestStageOrder} · {row.highestStageName}
                        </span>
                      </td>
                      <td className="py-2 pr-2 font-bold text-emerald-300">
                        {row.points ?? row.matchPoints}
                      </td>
                      <td className="py-2 pr-2 font-mono">
                        {isTeamMode
                          ? `${row.wins}–${row.technicalWins ?? 0}–${row.draws ?? 0}–${row.losses}`
                          : `${row.wins}–${row.technicalWins ?? 0}–${row.losses}`}
                      </td>
                      <td className="py-2 text-right font-mono text-zinc-300">
                        {row.gameDiff > 0 ? `+${row.gameDiff}` : row.gameDiff}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="text-[10px] text-zinc-500">Legenda: {scoreLegend}</p>
        </div>
      ) : (
        currentStage && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {isCurrentElim ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab("bracket")}
                      className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        activeSubTab === "bracket"
                          ? "bg-zinc-800 text-zinc-100"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Chaveamento
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab("rounds")}
                      className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        activeSubTab === "rounds"
                          ? "bg-zinc-800 text-zinc-100"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Rodadas ({roundNumbers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab("standings")}
                      className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        activeSubTab === "standings"
                          ? "bg-zinc-800 text-zinc-100"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Classificação
                    </button>
                  </>
                ) : (
                  <>
                    {hasMultipleGroups && (
                      <button
                        type="button"
                        onClick={() => setActiveSubTab("groups")}
                        className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                          activeSubTab === "groups"
                            ? "bg-zinc-800 text-zinc-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        Grupos ({groupNumbers.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveSubTab("rounds")}
                      className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        activeSubTab === "rounds"
                          ? "bg-zinc-800 text-zinc-100"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Rodadas ({roundNumbers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab("standings")}
                      className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        activeSubTab === "standings"
                          ? "bg-zinc-800 text-zinc-100"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {hasMultipleGroups
                        ? "Tabela Geral da Fase"
                        : "Classificação"}
                    </button>
                  </>
                )}
              </div>

              <span className="text-[11px] text-zinc-500">
                {getStageFormatLabel(
                  currentStage.format,
                  stages.length,
                  typeof activeTopView === "number" ? activeTopView : 0
                )}
                {currentStage.maxRounds
                  ? ` · ${currentStage.maxRounds} rodadas`
                  : ""}
              </span>
            </div>

            {activeSubTab === "bracket" && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-4">
                <EliminationFunnelBracket
                  matches={currentStage.matches}
                  projectedMatches={currentStage.projectedMatches ?? []}
                  stageFormat={currentStage.format}
                  myParticipantId={primaryFunnelHighlightId}
                  selectedMatchId={selectedFunnelMatchId}
                  onSelectMatch={(id) =>
                    setSelectedFunnelMatchId((prev) =>
                      prev === id ? null : id
                    )
                  }
                />

                {selectedFunnelMatch && (
                  <div className="border-t border-zinc-800 pt-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-amber-200">
                        Confronto selecionado — Rodada{" "}
                        {selectedFunnelMatch.roundNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedFunnelMatchId(null)}
                        className="text-zinc-400 hover:text-zinc-200"
                      >
                        Fechar ✕
                      </button>
                    </div>
                    {renderMatchCard(selectedFunnelMatch, {
                      forceExpandTeam: true,
                    })}
                  </div>
                )}
              </div>
            )}

            {activeSubTab === "groups" && hasMultipleGroups && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {groupNumbers.map((gNum) => {
                    const groupRows = currentStage.standings.filter(
                      (s) => s.groupNumber === gNum
                    );
                    const cutoff =
                      currentStage.advanceScope === "PER_GROUP"
                        ? currentStage.advanceCount
                        : null;

                    return (
                      <div
                        key={gNum}
                        className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                            Grupo {gNum}
                          </h3>
                          <div className="flex items-center gap-2 text-[10px] text-zinc-400">
                            {cutoff && <span>Avançam: Top {cutoff}</span>}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedGroup(gNum);
                                setSelectedRound("ALL");
                                setActiveSubTab("rounds");
                              }}
                              className="text-emerald-400 hover:underline"
                            >
                              Ver jogos →
                            </button>
                          </div>
                        </div>

                        {renderStandingsTable(groupRows, {
                          compact: true,
                          cutoff,
                        })}
                      </div>
                    );
                  })}
                </div>

                <p className="text-[10px] text-zinc-500">{scoreLegend}</p>
              </div>
            )}

            {activeSubTab === "rounds" && (
              <div className="space-y-3">
                {roundNumbers.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                    Nenhuma rodada gerada para esta fase ainda.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {roundNumbers.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setSelectedRound(r)}
                            className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                              selectedRound === r
                                ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            Rodada {r}
                          </button>
                        ))}
                        {roundNumbers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setSelectedRound("ALL")}
                            className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                              selectedRound === "ALL"
                                ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            Todas
                          </button>
                        )}
                      </div>

                      {hasMultipleGroups && (
                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                          <button
                            type="button"
                            onClick={() => setSelectedGroup("ALL")}
                            className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                              selectedGroup === "ALL"
                                ? "bg-zinc-700 text-zinc-100"
                                : "text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            Todos Grupos
                          </button>
                          {groupNumbers.map((g) => (
                            <button
                              key={g}
                              type="button"
                              onClick={() => setSelectedGroup(g)}
                              className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                selectedGroup === g
                                  ? "bg-zinc-700 text-zinc-100"
                                  : "text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              G{g}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {selectedRound !== "ALL" &&
                      filteredStageMatches[0]?.deadlineAt && (
                        <p className="text-[11px] text-zinc-500">
                          Prazo da rodada:{" "}
                          {new Date(
                            filteredStageMatches[0].deadlineAt
                          ).toLocaleString("pt-BR")}
                        </p>
                      )}

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start">
                      {filteredStageMatches.map((m) => renderMatchCard(m))}
                    </div>
                  </>
                )}
              </div>
            )}

            {activeSubTab === "standings" && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-2.5">
                {currentStage.standings.length === 0 ? (
                  <p className="text-center text-xs text-zinc-500 py-4">
                    Classificação disponível após o início da fase.
                  </p>
                ) : (
                  <>
                    {renderStandingsTable(currentStage.standings, {
                      showGroupCol: hasMultipleGroups,
                      cutoff:
                        currentStage.advanceScope === "OVERALL"
                          ? currentStage.advanceCount
                          : null,
                    })}
                    <p className="text-[10px] text-zinc-500">{scoreLegend}</p>
                  </>
                )}
              </div>
            )}
          </div>
        )
      )}

      {activeSoloMatchModalData && (
        <MatchDetailModal
          slug={slug}
          bestOf={bestOf}
          requireShowSix={tournamentMeta.requireShowSix}
          showSixLockPolicy={tournamentMeta.showSixLockPolicy}
          showSixVisibility={tournamentMeta.showSixVisibility}
          catalog={catalog}
          data={activeSoloMatchModalData}
          onClose={() => setActiveSoloMatchId(null)}
          onUpdated={async () => {
            await loadMatches();
            onTournamentUpdated?.();
          }}
        />
      )}
    </section>
  );
}