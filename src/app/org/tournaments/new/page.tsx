"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  BATTLE_FORMATS,
  BATTLE_FORMAT_META,
  formatBoardFormatSummary,
  getFormatMegaRules,
  type BattleFormatCode,
} from "@/lib/battle-formats";
import {
  BEST_OF_OPTIONS,
  computeRecommendedSwissRounds,
  getAllowedStageFormats,
  getAvailableTiebreakers,
  getDefaultTiebreakers,
  TIEBREAKER_CATALOG,
  type StageFormatCode,
} from "@/lib/tournament-constants";
import { CupRulesEditor } from "@/components/CupRulesEditor";

type TimeUnit = "MINUTES" | "HOURS" | "DAYS";
type ModalitySelectValue = BattleFormatCode | "CUSTOM_HYBRID";

interface ManagedLeagueOption {
  id: string;
  name: string;
  rankedPlayersCount?: number;
}

interface StageDraft {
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
}

interface BoardDraft {
  boardNumber: number;
  battleFormat: BattleFormatCode;
  allowedTags: string[];
  bannedTags: string[];
  customLabel: string;
}

function durationToMinutes(value: number, unit: TimeUnit): number {
  const safe = Math.max(1, Math.floor(value || 1));
  if (unit === "DAYS") return safe * 1440;
  if (unit === "HOURS") return safe * 60;
  return safe;
}

function createDefaultStage(
  index: number,
  total: number
): StageDraft {
  const allowed = getAllowedStageFormats(total, index);
  const defaultFormat: StageFormatCode =
    total === 1
      ? "SWISS"
      : index === total - 1
      ? "SINGLE_ELIMINATION"
      : "ROUND_ROBIN";

  const format = allowed.some((a) => a.value === defaultFormat)
    ? defaultFormat
    : allowed[0].value;

  const isLast = index === total - 1;
  const defaultName =
    total === 1
      ? "Fase Principal"
      : isLast
      ? "Playoffs / Top Cut"
      : index === 0
      ? "Fase de Grupos"
      : "Segunda Fase";

  return {
    name: defaultName,
    format,
    autoRounds: format === "SWISS",
    maxRounds: 4,
    playersPerGroup: format === "DOUBLE_ELIM_GROUPS" ? 8 : 4,
    advanceCount: format === "ROUND_ROBIN" || format === "DOUBLE_ELIM_GROUPS" ? 2 : 8,
    advanceScope:
      format === "ROUND_ROBIN" || format === "DOUBLE_ELIM_GROUPS"
        ? "PER_GROUP"
        : "OVERALL",
    timeControlScope: "PER_ROUND",
    durationValue: 1,
    durationUnit: "DAYS",
  };
}

function buildDefaultBoards(count: number): BoardDraft[] {
  const safe = Math.max(1, Math.min(15, count));
  return Array.from({ length: safe }, (_, i) => {
    const boardNumber = i + 1;
    let battleFormat: BattleFormatCode = "GREAT";
    if (safe === 6) {
      if (boardNumber === 1) battleFormat = "MEGA_MASTER";
      else if (boardNumber <= 3) battleFormat = "ULTRA";
      else battleFormat = "GREAT";
    }
    return {
      boardNumber,
      battleFormat,
      allowedTags: [],
      bannedTags: [],
      customLabel: "",
    };
  });
}

function toIsoOrNull(localDateTime: string): string | null {
  if (!localDateTime.trim()) return null;
  const d = new Date(localDateTime);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export default function OrgNewTournamentPage() {
  const router = useRouter();

  // 1. Configurações gerais
  const [name, setName] = useState("");
  const [leagueId, setLeagueId] = useState("");
  const [myLeagues, setMyLeagues] = useState<ManagedLeagueOption[]>([]);

  const [mode, setMode] = useState<"SOLO" | "TEAM">("SOLO");
  const [modality, setModality] = useState<ModalitySelectValue>("GREAT");
  const [bestOf, setBestOf] = useState(3);
  const [registrationMode, setRegistrationMode] = useState<
    "OPEN_SIGNUP" | "MANUAL_ONLY"
  >("OPEN_SIGNUP");
  const [seedingMode, setSeedingMode] = useState<
    "RANDOM" | "LEAGUE_RANK" | "MANUAL"
  >("RANDOM");
  const [maxParticipants, setMaxParticipants] = useState("");

  // Copa Temática uniforme (quando modality === "LIMITED_CUP")
  const [cupAllowedTags, setCupAllowedTags] = useState<string[]>([]);
  const [cupBannedTags, setCupBannedTags] = useState<string[]>([]);
  const [customFormatName, setCustomFormatName] = useState("");

  // Esquadrões
  const [teamMatchSize, setTeamMatchSize] = useState(6);
  const [teamMaxRosterSize, setTeamMaxRosterSize] = useState(10);
  const [teamLineupMode, setTeamLineupMode] = useState<"CAPTAIN" | "AUTO">(
    "CAPTAIN"
  );
  const [allowMultiSquadPlayer, setAllowMultiSquadPlayer] = useState(false);
  const [boardConfigs, setBoardConfigs] = useState<BoardDraft[]>(() =>
    buildDefaultBoards(6)
  );

  // 2. Fases
  const [stages, setStages] = useState<StageDraft[]>([
    createDefaultStage(0, 1),
  ]);

  // 3. Agenda
  const [startMode, setStartMode] = useState<"MANUAL" | "AUTOMATIC">("MANUAL");
  const [registrationOpensAt, setRegistrationOpensAt] = useState("");
  const [registrationClosesAt, setRegistrationClosesAt] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");

  // 4. Show 6, Automação, Chat e Desempates
  const [requireShowSix, setRequireShowSix] = useState(true);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [isAtomic, setIsAtomic] = useState(false);
  const [autoAdvanceDelayMinutes, setAutoAdvanceDelayMinutes] = useState(2);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [showSixVisibility, setShowSixVisibility] = useState<
    "OPPONENT_ONLY" | "PUBLIC"
  >("OPPONENT_ONLY");
  const [showSixLockPolicy, setShowSixLockPolicy] = useState<
    "FIXED_TOURNAMENT" | "PER_ROUND"
  >("FIXED_TOURNAMENT");
  const [tiebreakerRules, setTiebreakerRules] = useState<string[]>(() =>
    getDefaultTiebreakers(false)
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preselected = params.get("leagueId");
    if (preselected) {
      setLeagueId(preselected);
      setTiebreakerRules(getDefaultTiebreakers(true));
    }

    fetch("/api/leagues?mine=1")
      .then((r) => (r.ok ? r.json() : { leagues: [] }))
      .then((d) => setMyLeagues(d.leagues ?? []))
      .catch(() => {});
  }, []);

  const selectedLeague = useMemo(
    () => myLeagues.find((l) => l.id === leagueId) ?? null,
    [myLeagues, leagueId]
  );

  const hasLeague = Boolean(leagueId);
  const leagueHasNoRanking =
    hasLeague && (selectedLeague?.rankedPlayersCount ?? 0) === 0;

  const isHybrid = mode === "TEAM" && modality === "CUSTOM_HYBRID";

  const megaAutoStatus = useMemo(() => {
    if (isHybrid) {
      const megaCount = boardConfigs.filter(
        (b) => getFormatMegaRules(b.battleFormat, b.bannedTags).allowMegas
      ).length;
      return megaCount > 0
        ? `Regra automática por mesa: ${megaCount} mesa(s) permitem até 1 Mega`
        : "Regra automática por mesa: nenhuma mesa permite Mega";
    }
    const format = modality as BattleFormatCode;
    const rule = getFormatMegaRules(
      format,
      format === "LIMITED_CUP" ? cupBannedTags : []
    );
    return rule.allowMegas
      ? "Regra automática da modalidade: até 1 Mega permitida por time"
      : "Regra automática da modalidade: Megas proibidas";
  }, [isHybrid, boardConfigs, modality, cupBannedTags]);

  const parsedMaxParticipants = useMemo(() => {
    const n = Number(maxParticipants);
    return Number.isInteger(n) && n >= 2 ? n : null;
  }, [maxParticipants]);

  const availableTiebreakers = useMemo(
    () => getAvailableTiebreakers(hasLeague),
    [hasLeague]
  );

  const tiebreakerMetaMap = useMemo(
    () => new Map(TIEBREAKER_CATALOG.map((t) => [t.code, t])),
    []
  );

  function handleLeagueChange(nextLeagueId: string) {
    setLeagueId(nextLeagueId);
    if (!nextLeagueId) {
      if (seedingMode === "LEAGUE_RANK") setSeedingMode("RANDOM");
      setTiebreakerRules((prev) => prev.filter((r) => r !== "LEAGUE_RANK"));
    } else {
      setTiebreakerRules((prev) =>
        prev.includes("LEAGUE_RANK") ? prev : [...prev, "LEAGUE_RANK"]
      );
    }
  }

  function handleModeChange(nextMode: "SOLO" | "TEAM") {
    setMode(nextMode);
    if (nextMode === "SOLO") {
      if (modality === "CUSTOM_HYBRID") setModality("GREAT");
      setAllowMultiSquadPlayer(false);
    }
  }

  function handleTeamMatchSizeChange(nextSize: number) {
    const safe = Math.max(1, Math.min(15, nextSize || 1));
    setTeamMatchSize(safe);
    if (teamMaxRosterSize < safe) setTeamMaxRosterSize(safe);
    setBoardConfigs((prev) => {
      if (prev.length === safe) return prev;
      if (prev.length > safe) return prev.slice(0, safe);
      const extra: BoardDraft[] = [];
      for (let i = prev.length; i < safe; i++) {
        extra.push({
          boardNumber: i + 1,
          battleFormat: "GREAT",
          allowedTags: [],
          bannedTags: [],
          customLabel: "",
        });
      }
      return [...prev, ...extra];
    });
  }

  function handleStageCountChange(nextCount: number) {
    setStages((prev) => {
      const next: StageDraft[] = [];
      for (let i = 0; i < nextCount; i++) {
        const existing = prev[i];
        const allowed = getAllowedStageFormats(nextCount, i);
        if (existing) {
          const validOption = allowed.find((a) => a.value === existing.format);
          const format = validOption ? existing.format : allowed[0].value;
          const option = allowed.find((a) => a.value === format)!;
          next.push({
            ...existing,
            format,
            advanceScope: option.isGroupFormat ? existing.advanceScope : "OVERALL",
            playersPerGroup:
              format === "DOUBLE_ELIM_GROUPS"
                ? Math.max(4, existing.playersPerGroup)
                : Math.max(3, existing.playersPerGroup),
          });
        } else {
          next.push(createDefaultStage(i, nextCount));
        }
      }
      return next;
    });
  }

  function updateStage(index: number, patch: Partial<StageDraft>) {
    setStages((prev) =>
      prev.map((st, idx) => {
        if (idx !== index) return st;
        const merged = { ...st, ...patch };
        if (patch.format) {
          const option = getAllowedStageFormats(prev.length, index).find(
            (a) => a.value === patch.format
          );
          if (patch.format === "SWISS") {
            merged.autoRounds = true;
          }
          if (patch.format === "DOUBLE_ELIM_GROUPS" && merged.playersPerGroup < 4) {
            merged.playersPerGroup = 8;
          }
          if (!option?.isGroupFormat) {
            merged.advanceScope = "OVERALL";
          }
        }
        return merged;
      })
    );
  }

  function updateBoard(boardNumber: number, patch: Partial<BoardDraft>) {
    setBoardConfigs((prev) =>
      prev.map((b) =>
        b.boardNumber === boardNumber ? { ...b, ...patch } : b
      )
    );
  }

  function moveTiebreaker(idx: number, dir: -1 | 1) {
    setTiebreakerRules((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  }

  function removeTiebreaker(code: string) {
    setTiebreakerRules((prev) =>
      prev.length <= 1 ? prev : prev.filter((c) => c !== code)
    );
  }

  function addTiebreaker(code: string) {
    setTiebreakerRules((prev) =>
      prev.includes(code) ? prev : [...prev, code]
    );
  }

  function applyPreset(
    preset: "ATOMIC" | "GROUPS_PLAYOFFS" | "PLAY_POKEMON" | "HYBRID_SQUADS"
  ) {
    setError(null);
    if (preset === "ATOMIC") {
      setMode("SOLO");
      setModality("GREAT");
      setBestOf(3);
      setRegistrationMode("OPEN_SIGNUP");
      setIsAtomic(true);
      setAutoAdvance(true);
      setAutoAdvanceDelayMinutes(2);
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixVisibility("OPPONENT_ONLY");
      setShowSixLockPolicy("FIXED_TOURNAMENT");
      setAllowMultiSquadPlayer(false);
      setStages([
        {
          name: "Suíço Atômico",
          format: "SWISS",
          autoRounds: true,
          maxRounds: 4,
          playersPerGroup: 4,
          advanceCount: 8,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 25,
          durationUnit: "MINUTES",
        },
      ]);
      return;
    }

    if (preset === "GROUPS_PLAYOFFS") {
      setMode("SOLO");
      setModality("GREAT");
      setBestOf(3);
      setIsAtomic(false);
      setAutoAdvance(true);
      setChatEnabled(true);
      setRequireShowSix(true);
      setAllowMultiSquadPlayer(false);
      setStages([
        {
          name: "Fase de Grupos",
          format: "ROUND_ROBIN",
          autoRounds: false,
          maxRounds: 4,
          playersPerGroup: 4,
          advanceCount: 2,
          advanceScope: "PER_GROUP",
          timeControlScope: "PER_STAGE",
          durationValue: 5,
          durationUnit: "DAYS",
        },
        {
          name: "Mata-Mata",
          format: "SINGLE_ELIMINATION",
          autoRounds: false,
          maxRounds: 4,
          playersPerGroup: 4,
          advanceCount: 4,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 2,
          durationUnit: "DAYS",
        },
      ]);
      return;
    }

    if (preset === "PLAY_POKEMON") {
      setMode("SOLO");
      setModality("GREAT");
      setBestOf(3);
      setIsAtomic(false);
      setAutoAdvance(false);
      setChatEnabled(true);
      setRequireShowSix(true);
      setAllowMultiSquadPlayer(false);
      setStages([
        {
          name: "Grupos Play! Pokémon",
          format: "DOUBLE_ELIM_GROUPS",
          autoRounds: false,
          maxRounds: 4,
          playersPerGroup: 8,
          advanceCount: 2,
          advanceScope: "PER_GROUP",
          timeControlScope: "PER_ROUND",
          durationValue: 1,
          durationUnit: "DAYS",
        },
        {
          name: "Top Cut",
          format: "DOUBLE_ELIMINATION",
          autoRounds: false,
          maxRounds: 4,
          playersPerGroup: 4,
          advanceCount: 4,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 1,
          durationUnit: "DAYS",
        },
      ]);
      return;
    }

    // HYBRID_SQUADS
    setMode("TEAM");
    setModality("CUSTOM_HYBRID");
    setBestOf(3);
    setTeamMatchSize(6);
    setTeamMaxRosterSize(10);
    setTeamLineupMode("CAPTAIN");
    setBoardConfigs(buildDefaultBoards(6));
    setIsAtomic(false);
    setAutoAdvance(false);
    setChatEnabled(true);
    setRequireShowSix(true);
    setStages([
      {
        name: "Fase Regular (Suíço)",
        format: "SWISS",
        autoRounds: true,
        maxRounds: 5,
        playersPerGroup: 4,
        advanceCount: 8,
        advanceScope: "OVERALL",
        timeControlScope: "PER_ROUND",
        durationValue: 7,
        durationUnit: "DAYS",
      },
      {
        name: "Playoffs Top 8",
        format: "SINGLE_ELIMINATION",
        autoRounds: false,
        maxRounds: 4,
        playersPerGroup: 4,
        advanceCount: 4,
        advanceScope: "OVERALL",
        timeControlScope: "PER_ROUND",
        durationValue: 7,
        durationUnit: "DAYS",
      },
    ]);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const payload = {
        name,
        leagueId: leagueId || null,
        mode,
        registrationMode: isAtomic ? "OPEN_SIGNUP" : registrationMode,
        seedingMode:
          !hasLeague && seedingMode === "LEAGUE_RANK" ? "RANDOM" : seedingMode,
        maxParticipants: parsedMaxParticipants,
        bestOf,
        battleFormat: isHybrid ? "LIMITED_CUP" : modality,
        isHybridFormat: isHybrid,
        allowedTags: modality === "LIMITED_CUP" ? cupAllowedTags : [],
        bannedTags: modality === "LIMITED_CUP" ? cupBannedTags : [],
        customFormatName:
          modality === "LIMITED_CUP" ? customFormatName.trim() || null : null,
        requireShowSix,
        showSixVisibility,
        showSixLockPolicy,
        tiebreakerRules,
        isAtomic,
        startMode,
        autoAdvanceRound: isAtomic ? true : autoAdvance,
        autoAdvancePhase: isAtomic ? true : autoAdvance,
        autoAdvanceDelayMinutes,
        chatEnabled,
        registrationOpensAt: toIsoOrNull(registrationOpensAt),
        registrationClosesAt: toIsoOrNull(registrationClosesAt),
        startsAt: toIsoOrNull(startsAt),
        endsAt: toIsoOrNull(endsAt),
        teamMatchSize: mode === "TEAM" ? teamMatchSize : null,
        teamMaxRosterSize: mode === "TEAM" ? teamMaxRosterSize : null,
        teamLineupMode: mode === "TEAM" ? teamLineupMode : null,
        allowMultiSquadPlayer: mode === "TEAM" ? allowMultiSquadPlayer : false,
        boardConfigs: isHybrid
          ? boardConfigs.map((b) => ({
              boardNumber: b.boardNumber,
              battleFormat: b.battleFormat,
              allowedTags: b.battleFormat === "LIMITED_CUP" ? b.allowedTags : [],
              bannedTags: b.battleFormat === "LIMITED_CUP" ? b.bannedTags : [],
              customLabel:
                b.battleFormat === "LIMITED_CUP"
                  ? b.customLabel.trim() || null
                  : null,
            }))
          : undefined,
        stages: stages.map((st, idx) => {
          const option = getAllowedStageFormats(stages.length, idx).find(
            (o) => o.value === st.format
          );
          const isLast = idx === stages.length - 1;
          return {
            name: st.name.trim() || `Fase ${idx + 1}`,
            format: st.format,
            autoRounds: st.format === "SWISS" ? st.autoRounds : false,
            maxRounds:
              st.format === "SWISS" && !st.autoRounds ? st.maxRounds : null,
            playersPerGroup: option?.isGroupFormat ? st.playersPerGroup : null,
            advanceCount: isLast ? null : st.advanceCount,
            advanceScope: option?.isGroupFormat ? st.advanceScope : "OVERALL",
            timeControlScope: st.timeControlScope,
            durationMinutes: durationToMinutes(
              st.durationValue,
              st.durationUnit
            ),
            releaseAllRoundsAtOnce: st.timeControlScope === "PER_STAGE",
          };
        }),
        openImmediately: true,
      };

      const res = await fetch("/api/tournaments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Não foi possível criar o torneio.");
        return;
      }

      router.push(`/org/tournaments/${json.tournament.slug}`);
    } catch {
      setError("Erro de conexão ao criar o torneio.");
    } finally {
      setSubmitting(false);
    }
  }

  const unusedTiebreakers = availableTiebreakers.filter(
    (tb) => !tiebreakerRules.includes(tb.code)
  );

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-6">
        <header className="border-b border-amber-500/25 pb-4 space-y-1">
          <Link
            href="/org?area=tournaments"
            className="text-xs font-semibold uppercase tracking-wider text-amber-300 hover:underline"
          >
            ← Meus Torneios
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold">
            Criar Novo Torneio
          </h1>
          <p className="text-sm text-zinc-400">
            Configure um modelo rápido abaixo ou personalize metas, fases, mesas e regras de automação.
          </p>
        </header>

        {/* PRESETS RÁPIDOS */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => applyPreset("ATOMIC")}
            className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-left transition hover:border-amber-400"
          >
            <p className="text-xs font-bold text-amber-200">⚡ Torneio Atômico</p>
            <p className="mt-1 text-[11px] text-zinc-300">
              Suíço rápido (rodadas automáticas, 25 min/rodada), avanço em 2 min e chat.
            </p>
          </button>

          <button
            type="button"
            onClick={() => applyPreset("GROUPS_PLAYOFFS")}
            className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-left transition hover:border-emerald-400"
          >
            <p className="text-xs font-bold text-emerald-200">
              🏆 Grupos + Mata-Mata
            </p>
            <p className="mt-1 text-[11px] text-zinc-300">
              Fase 1 Grupos (5 dias, todas as rodadas juntas) → Fase 2 Mata-Mata.
            </p>
          </button>

          <button
            type="button"
            onClick={() => applyPreset("PLAY_POKEMON")}
            className="rounded-2xl border border-purple-500/35 bg-purple-500/10 p-3.5 text-left transition hover:border-purple-400"
          >
            <p className="text-xs font-bold text-purple-200">
              🎯 Oficial Play! Pokémon
            </p>
            <p className="mt-1 text-[11px] text-zinc-300">
              Grupos em Dupla Eliminação → Top Cut em Dupla Eliminação.
            </p>
          </button>

          <button
            type="button"
            onClick={() => applyPreset("HYBRID_SQUADS")}
            className="rounded-2xl border border-sky-500/35 bg-sky-500/10 p-3.5 text-left transition hover:border-sky-400"
          >
            <p className="text-xs font-bold text-sky-200">
              🛡️ Esquadrões 6×6 Híbrido
            </p>
            <p className="mt-1 text-[11px] text-zinc-300">
              1 Mega Master, 2 Ultra e 3 Great por mesa, 7 dias/rodada + Playoffs Top 8.
            </p>
          </button>
        </section>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* SEÇÃO 1: CONFIGURAÇÕES GERAIS */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              1. Configurações Gerais
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Nome do Torneio
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Copa Great League Curitiba #01"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                />
              </div>

              {myLeagues.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Vincular a uma Liga{" "}
                    <span className="text-zinc-500">(opcional)</span>
                  </label>
                  <select
                    value={leagueId}
                    onChange={(e) => handleLeagueChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  >
                    <option value="">Torneio avulso (sem liga)</option>
                    {myLeagues.map((lg) => (
                      <option key={lg.id} value={lg.id}>
                        {lg.name}
                        {(lg.rankedPlayersCount ?? 0) === 0
                          ? " (sem ranking consolidado ainda)"
                          : ` (${lg.rankedPlayersCount} ranqueados)`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Tipo de Participação
                  </label>
                  <select
                    value={mode}
                    onChange={(e) =>
                      handleModeChange(e.target.value as "SOLO" | "TEAM")
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  >
                    <option value="SOLO">Individual (Solo)</option>
                    <option value="TEAM">Esquadrões (Clãs)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Modalidade Principal
                  </label>
                  <select
                    value={modality}
                    onChange={(e) =>
                      setModality(e.target.value as ModalitySelectValue)
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  >
                    {BATTLE_FORMATS.map((code) => (
                      <option key={code} value={code}>
                        {BATTLE_FORMAT_META[code].label}
                      </option>
                    ))}
                    {mode === "TEAM" && (
                      <option value="CUSTOM_HYBRID">
                        Customizável por Mesa (Híbrido)
                      </option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Formato da Série
                  </label>
                  <select
                    value={bestOf}
                    onChange={(e) => setBestOf(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  >
                    {BEST_OF_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <p className="text-[11px] text-zinc-400">{megaAutoStatus}</p>

              {/* REGRAS DA COPA TEMÁTICA UNIFORME */}
              {!isHybrid && modality === "LIMITED_CUP" && (
                <CupRulesEditor
                  allowedTags={cupAllowedTags}
                  bannedTags={cupBannedTags}
                  onChange={({ allowedTags, bannedTags }) => {
                    setCupAllowedTags(allowedTags);
                    setCupBannedTags(bannedTags);
                  }}
                  customName={customFormatName}
                  onCustomNameChange={setCustomFormatName}
                  customNameLabel="Nome / legenda da Copa Temática (opcional)"
                  customNamePlaceholder="Ex: Copa Fantasia, Copa Elemento..."
                  accent="amber"
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Inscrição
                  </label>
                  <select
                    value={isAtomic ? "OPEN_SIGNUP" : registrationMode}
                    disabled={isAtomic}
                    onChange={(e) =>
                      setRegistrationMode(
                        e.target.value as "OPEN_SIGNUP" | "MANUAL_ONLY"
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 disabled:opacity-60 focus:border-amber-400 focus:outline-none"
                  >
                    <option value="OPEN_SIGNUP">
                      Aberta (jogadores com conta)
                    </option>
                    <option value="MANUAL_ONLY">
                      Manual pelo Admin (sem exigir conta)
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Distribuição de Grupos/Chaves
                  </label>
                  <select
                    value={seedingMode}
                    onChange={(e) =>
                      setSeedingMode(
                        e.target.value as "RANDOM" | "LEAGUE_RANK" | "MANUAL"
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  >
                    <option value="RANDOM">Sorteio Automático</option>
                    {hasLeague && (
                      <option value="LEAGUE_RANK">
                        Ranking da Liga (Equilibrado)
                      </option>
                    )}
                    <option value="MANUAL">Seed Manual pelo Admin</option>
                  </select>
                  {seedingMode === "LEAGUE_RANK" && leagueHasNoRanking && (
                    <p className="mt-1 text-[11px] text-amber-300">
                      Esta liga ainda não possui ranking consolidado — ao iniciar o torneio, o sistema aplicará sorteio automático como fallback.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Limite de Vagas{" "}
                    <span className="text-zinc-500">(vazio = livre)</span>
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={512}
                    value={maxParticipants}
                    onChange={(e) => setMaxParticipants(e.target.value)}
                    placeholder="Ex: 32"
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* CONFIGURAÇÃO DE ESQUADRÕES E MESAS */}
              {mode === "TEAM" && (
                <div className="rounded-xl border border-sky-500/30 bg-zinc-950/60 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                      Configuração de Confronto por Esquadrões
                    </h3>
                    <span className="text-[11px] text-zinc-400">
                      {isHybrid
                        ? "Cada mesa possui seu próprio meta (Megas automáticas)"
                        : `Todas as ${teamMatchSize} mesas usarão ${
                            BATTLE_FORMAT_META[modality as BattleFormatCode]
                              ?.label ?? modality
                          }`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Titulares por rodada (mesas)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={teamMatchSize}
                        onChange={(e) =>
                          handleTeamMatchSizeChange(Number(e.target.value))
                        }
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Máximo do elenco (com reservas)
                      </label>
                      <input
                        type="number"
                        min={teamMatchSize}
                        max={30}
                        value={teamMaxRosterSize}
                        onChange={(e) =>
                          setTeamMaxRosterSize(
                            Math.max(teamMatchSize, Number(e.target.value))
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400">
                        Escalação das mesas
                      </label>
                      <select
                        value={teamLineupMode}
                        onChange={(e) =>
                          setTeamLineupMode(
                            e.target.value as "CAPTAIN" | "AUTO"
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                      >
                        <option value="CAPTAIN">Capitão / Admin escala</option>
                        <option value="AUTO">Escalação Automática</option>
                      </select>
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowMultiSquadPlayer}
                      onChange={(e) =>
                        setAllowMultiSquadPlayer(e.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 accent-amber-400"
                    />
                    <span className="leading-snug text-zinc-200">
                      Permitir que o mesmo jogador jogue por mais de um esquadrão neste torneio
                      <span className="block text-[11px] text-zinc-400">
                        Em confrontos diretos entre dois esquadrões com o mesmo jogador, quem o escalar primeiro fixa o jogador para o seu lado naquele confronto.
                      </span>
                    </span>
                  </label>

                  {isHybrid && (
                    <div className="space-y-3 pt-1">
                      <p className="text-[11px] text-zinc-400">
                        Defina o meta de cada mesa. Ao escolher{" "}
                        <strong className="text-emerald-300">
                          Copa Temática
                        </strong>
                        , configure as tags permitidas/proibidas e a legenda que aparecerá na inscrição e escalação.
                      </p>

                      <div className="space-y-2.5">
                        {boardConfigs.map((b) => {
                          const bMega = getFormatMegaRules(
                            b.battleFormat,
                            b.battleFormat === "LIMITED_CUP" ? b.bannedTags : []
                          );
                          return (
                            <div
                              key={b.boardNumber}
                              className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 space-y-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-xs font-bold text-sky-300">
                                    Mesa {b.boardNumber}
                                  </span>

                                  <select
                                    value={b.battleFormat}
                                    onChange={(e) =>
                                      updateBoard(b.boardNumber, {
                                        battleFormat: e.target
                                          .value as BattleFormatCode,
                                      })
                                    }
                                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-400 focus:outline-none"
                                  >
                                    {BATTLE_FORMATS.map((code) => (
                                      <option key={code} value={code}>
                                        {BATTLE_FORMAT_META[code].label}
                                      </option>
                                    ))}
                                  </select>

                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                      bMega.allowMegas
                                        ? "border-pink-500/40 bg-pink-500/10 text-pink-200"
                                        : "border-zinc-700 bg-zinc-950 text-zinc-400"
                                    }`}
                                  >
                                    {bMega.allowMegas
                                      ? "1 Mega automática"
                                      : "Sem Mega"}
                                  </span>
                                </div>

                                <span className="text-[11px] text-zinc-400 truncate max-w-full">
                                  Legenda:{" "}
                                  <span className="text-zinc-200">
                                    {formatBoardFormatSummary(b)}
                                  </span>
                                </span>
                              </div>

                              {b.battleFormat === "LIMITED_CUP" && (
                                <CupRulesEditor
                                  compact
                                  defaultExpanded={false}
                                  allowedTags={b.allowedTags}
                                  bannedTags={b.bannedTags}
                                  onChange={({ allowedTags, bannedTags }) =>
                                    updateBoard(b.boardNumber, {
                                      allowedTags,
                                      bannedTags,
                                    })
                                  }
                                  customName={b.customLabel}
                                  onCustomNameChange={(val) =>
                                    updateBoard(b.boardNumber, {
                                      customLabel: val,
                                    })
                                  }
                                  customNameLabel={`Legenda da Mesa ${b.boardNumber} (opcional)`}
                                  customNamePlaceholder="Ex: Copa Noturna, Copa Elemento..."
                                  accent="amber"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* SEÇÃO 2: ESTRUTURA DE FASES E TEMPO */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                2. Estrutura de Fases e Tempo dos Confrontos
              </h2>
              <p className="text-xs text-zinc-500">
                Em fase única, use Suíço, Liga (Pontos Corridos) ou Mata-Mata. Em 2 ou 3 fases, a separação em Grupos e o formato Play! Pokémon ficam disponíveis com distribuição equilibrada automática.
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1">
              {[1, 2, 3].map((count) => {
                const active = stages.length === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => handleStageCountChange(count)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "bg-amber-400 text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {count === 1 ? "Fase Única" : `${count} Fases`}
                  </button>
                );
              })}
            </div>

            <div className="space-y-4">
              {stages.map((st, idx) => {
                const isLast = idx === stages.length - 1;
                const allowedFormats = getAllowedStageFormats(
                  stages.length,
                  idx
                );
                const selectedOption = allowedFormats.find(
                  (o) => o.value === st.format
                );
                const isGroup = Boolean(selectedOption?.isGroupFormat);
                const isSingleLeague =
                  stages.length === 1 && st.format === "ROUND_ROBIN";
                const minPerGroup =
                  st.format === "DOUBLE_ELIM_GROUPS" ? 4 : 3;

                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-4"
                  >
                    <span className="inline-block rounded-md border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
                      Fase {idx + 1} de {stages.length}
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-zinc-400">
                          Nome da Fase
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={50}
                          value={st.name}
                          onChange={(e) =>
                            updateStage(idx, { name: e.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-zinc-400">
                          Formato da Fase
                        </label>
                        <select
                          value={st.format}
                          onChange={(e) =>
                            updateStage(idx, {
                              format: e.target.value as StageFormatCode,
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                        >
                          {allowedFormats.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {st.format === "SWISS" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                        <div>
                          <label className="block text-xs text-zinc-400">
                            Quantidade de Rodadas (Suíço)
                          </label>
                          <select
                            value={st.autoRounds ? "AUTO" : "MANUAL"}
                            onChange={(e) =>
                              updateStage(idx, {
                                autoRounds: e.target.value === "AUTO",
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
                          >
                            <option value="AUTO">
                              Automático (calculado ao fechar inscrições)
                            </option>
                            <option value="MANUAL">
                              Definir manualmente
                            </option>
                          </select>
                        </div>

                        {st.autoRounds ? (
                          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-xs text-zinc-300 sm:mt-5">
                            {parsedMaxParticipants ? (
                              <>
                                Com <strong>{parsedMaxParticipants}</strong>{" "}
                                vagas, a estimativa é{" "}
                                <strong className="text-amber-300">
                                  {computeRecommendedSwissRounds(
                                    parsedMaxParticipants
                                  )}{" "}
                                  rodada(s)
                                </strong>{" "}
                                (ajustado pelo total real na largada).
                              </>
                            ) : (
                              <>
                                O número ideal de rodadas será definido automaticamente quando as inscrições fecharem e o torneio iniciar.
                              </>
                            )}
                          </div>
                        ) : (
                          <div>
                            <label className="block text-xs text-zinc-400">
                              Número fixo de rodadas
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={20}
                              value={st.maxRounds}
                              onChange={(e) =>
                                updateStage(idx, {
                                  maxRounds: Math.max(
                                    1,
                                    Number(e.target.value)
                                  ),
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {isSingleLeague && (
                      <p className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs text-zinc-400">
                        Modo <strong className="text-zinc-200">Liga / Pontos Corridos</strong>: todos os inscritos disputam em tabela única, enfrentando-se entre si.
                      </p>
                    )}

                    {(isGroup || !isLast) && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        {isGroup && (
                          <div>
                            <label className="block text-xs text-zinc-400">
                              Limite de participantes por grupo
                            </label>
                            <input
                              type="number"
                              min={minPerGroup}
                              max={64}
                              value={st.playersPerGroup}
                              onChange={(e) =>
                                updateStage(idx, {
                                  playersPerGroup: Math.max(
                                    minPerGroup,
                                    Number(e.target.value)
                                  ),
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                            />
                            <p className="mt-1 text-[10px] text-zinc-500">
                              Mín. {minPerGroup}/grupo · distribuição equilibrada automática na largada.
                            </p>
                          </div>
                        )}

                        {!isLast && (
                          <>
                            <div>
                              <label className="block text-xs text-zinc-400">
                                Classificados para a Fase {idx + 2}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={256}
                                value={st.advanceCount}
                                onChange={(e) =>
                                  updateStage(idx, {
                                    advanceCount: Math.max(
                                      1,
                                      Number(e.target.value)
                                    ),
                                  })
                                }
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                              />
                            </div>

                            {isGroup && (
                              <div>
                                <label className="block text-xs text-zinc-400">
                                  Critério de classificação
                                </label>
                                <select
                                  value={st.advanceScope}
                                  onChange={(e) =>
                                    updateStage(idx, {
                                      advanceScope: e.target.value as
                                        | "OVERALL"
                                        | "PER_GROUP",
                                    })
                                  }
                                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                                >
                                  <option value="PER_GROUP">
                                    Melhores de cada grupo
                                  </option>
                                  <option value="OVERALL">
                                    Classificação geral da fase
                                  </option>
                                </select>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-zinc-800/80">
                      <div>
                        <label className="block text-xs text-zinc-400">
                          Regra de Tempo da Fase
                        </label>
                        <select
                          value={st.timeControlScope}
                          onChange={(e) =>
                            updateStage(idx, {
                              timeControlScope: e.target.value as
                                | "PER_ROUND"
                                | "PER_STAGE",
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                        >
                          <option value="PER_ROUND">
                            Por rodada (uma rodada por vez)
                          </option>
                          {st.format === "ROUND_ROBIN" && (
                            <option value="PER_STAGE">
                              Por fase inteira (libera todas as rodadas juntas)
                            </option>
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs text-zinc-400">
                          Tempo Limite (manual)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={st.durationValue}
                          onChange={(e) =>
                            updateStage(idx, {
                              durationValue: Math.max(
                                1,
                                Number(e.target.value)
                              ),
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-zinc-400">
                          Unidade
                        </label>
                        <select
                          value={st.durationUnit}
                          onChange={(e) =>
                            updateStage(idx, {
                              durationUnit: e.target.value as TimeUnit,
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                        >
                          <option value="MINUTES">Minutos</option>
                          <option value="HOURS">Horas</option>
                          <option value="DAYS">Dias</option>
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* SEÇÃO 3: AGENDA, INSCRIÇÕES E INÍCIO */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              3. Agenda, Inscrições e Início do Torneio
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-zinc-400">
                  Modo de Início
                </label>
                <select
                  value={startMode}
                  onChange={(e) =>
                    setStartMode(e.target.value as "MANUAL" | "AUTOMATIC")
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="MANUAL">Manual (admin inicia)</option>
                  <option value="AUTOMATIC">
                    Automático (na data/hora definida)
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-zinc-400">
                  Data/Hora de Início{" "}
                  {startMode === "AUTOMATIC" ? "(obrigatório)" : "(opcional)"}
                </label>
                <input
                  type="datetime-local"
                  required={startMode === "AUTOMATIC"}
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm [color-scheme:dark]"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400">
                  Data/Hora de Término (opcional / indefinido)
                </label>
                <input
                  type="datetime-local"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm [color-scheme:dark]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-400">
                  Abertura das Inscrições (opcional)
                </label>
                <input
                  type="datetime-local"
                  value={registrationOpensAt}
                  onChange={(e) => setRegistrationOpensAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm [color-scheme:dark]"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400">
                  Fechamento das Inscrições (opcional)
                </label>
                <input
                  type="datetime-local"
                  value={registrationClosesAt}
                  onChange={(e) => setRegistrationClosesAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm [color-scheme:dark]"
                />
              </div>
            </div>
          </section>

          {/* SEÇÃO 4: SHOW 6, AUTOMAÇÃO, CHAT E DESEMPATES */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              4. Show 6, Automação, Chat e Desempates
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-3 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireShowSix}
                  onChange={(e) => setRequireShowSix(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Exigir cadastro de Show 6</span>
              </label>

              <label
                className={`flex items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-3 text-sm ${
                  isAtomic ? "opacity-80 cursor-not-allowed" : "cursor-pointer"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isAtomic ? true : autoAdvance}
                  disabled={isAtomic}
                  onChange={(e) => setAutoAdvance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-500"
                />
                <span className="leading-snug">
                  Liberar próximas rodadas e fases automaticamente
                  <span className="block text-[11px] text-zinc-500">
                    Ao concluir todos os jogos; em grupos com rodadas juntas, dispara a próxima fase.
                  </span>
                </span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-3 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAtomic}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsAtomic(checked);
                    if (checked) {
                      setAutoAdvance(true);
                      setRegistrationMode("OPEN_SIGNUP");
                    }
                  }}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Modo Atômico (conta obrigatória + avanço dinâmico)</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-3 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={chatEnabled}
                  onChange={(e) => setChatEnabled(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Ativar chat do torneio</span>
              </label>
            </div>

            {requireShowSix && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-zinc-400">
                    Visibilidade do Show 6
                  </label>
                  <select
                    value={showSixVisibility}
                    onChange={(e) =>
                      setShowSixVisibility(
                        e.target.value as "OPPONENT_ONLY" | "PUBLIC"
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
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
                    value={showSixLockPolicy}
                    onChange={(e) =>
                      setShowSixLockPolicy(
                        e.target.value as "FIXED_TOURNAMENT" | "PER_ROUND"
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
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

            {/* ORDEM DOS CRITÉRIOS DE DESEMPATE */}
            <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Ordem dos Critérios de Desempate
                </h3>
                {unusedTiebreakers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {unusedTiebreakers.map((tb) => (
                      <button
                        key={tb.code}
                        type="button"
                        onClick={() => addTiebreaker(tb.code)}
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 hover:border-amber-400 hover:text-amber-200"
                      >
                        + {tb.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {tiebreakerRules.map((code, idx) => {
                  const meta = tiebreakerMetaMap.get(code);
                  if (!meta) return null;
                  return (
                    <div
                      key={code}
                      className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs font-bold text-emerald-400">
                          {idx + 1}º
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-zinc-100">
                            {meta.label}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            {meta.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveTiebreaker(idx, -1)}
                          className="rounded border border-zinc-800 px-2 py-1 text-xs text-zinc-300 hover:border-zinc-600 disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={idx === tiebreakerRules.length - 1}
                          onClick={() => moveTiebreaker(idx, 1)}
                          className="rounded border border-zinc-800 px-2 py-1 text-xs text-zinc-300 hover:border-zinc-600 disabled:opacity-30"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          disabled={tiebreakerRules.length <= 1}
                          onClick={() => removeTiebreaker(code)}
                          className="rounded border border-red-500/35 px-2 py-1 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-30"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <Link
              href="/org?area=tournaments"
              className="rounded-xl border border-zinc-700 px-5 py-2.5 text-sm font-semibold text-zinc-300 hover:border-zinc-500"
            >
              Cancelar
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              {submitting ? "Criando torneio..." : "Criar Torneio"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}