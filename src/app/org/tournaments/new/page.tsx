"use client";

import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
  formatDurationMinutes,
  getAllowedStageFormats,
  getAvailableTiebreakers,
  getDefaultTiebreakers,
  TIEBREAKER_CATALOG,
  type StageFormatCode,
} from "@/lib/tournament-constants";
import { CupRulesEditor } from "@/components/CupRulesEditor";

type TimeUnit = "MINUTES" | "HOURS" | "DAYS";

interface ManagedLeagueOption {
  id: string;
  name: string;
  slug: string;
  rankedPlayersCount?: number;
}

interface BoardDraft {
  boardNumber: number;
  battleFormat: BattleFormatCode;
  allowedTags: string[];
  bannedTags: string[];
  customLabel: string;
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

function unitToMinutes(value: number, unit: TimeUnit): number {
  const safe = Math.max(1, Math.floor(value || 1));
  if (unit === "DAYS") return safe * 1440;
  if (unit === "HOURS") return safe * 60;
  return Math.max(5, safe);
}

function toIsoOrNull(localStr: string): string | null {
  if (!localStr.trim()) return null;
  const d = new Date(localStr);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function buildInitialStages(count: number): StageDraft[] {
  if (count === 1) {
    return [
      {
        name: "Fase Única",
        format: "SWISS",
        autoRounds: true,
        maxRounds: 4,
        playersPerGroup: 4,
        advanceCount: 8,
        advanceScope: "OVERALL",
        timeControlScope: "PER_ROUND",
        durationValue: 1,
        durationUnit: "DAYS",
      },
    ];
  }

  if (count === 2) {
    return [
      {
        name: "Fase Principal",
        format: "ROUND_ROBIN",
        autoRounds: false,
        maxRounds: 4,
        playersPerGroup: 4,
        advanceCount: 2,
        advanceScope: "PER_GROUP",
        timeControlScope: "PER_ROUND",
        durationValue: 1,
        durationUnit: "DAYS",
      },
      {
        name: "Playoffs / Top Cut",
        format: "SINGLE_ELIMINATION",
        autoRounds: false,
        maxRounds: 4,
        playersPerGroup: 4,
        advanceCount: 4,
        advanceScope: "OVERALL",
        timeControlScope: "PER_ROUND",
        durationValue: 1,
        durationUnit: "DAYS",
      },
    ];
  }

  return [
    {
      name: "Fase Classificatória",
      format: "SWISS",
      autoRounds: true,
      maxRounds: 4,
      playersPerGroup: 4,
      advanceCount: 16,
      advanceScope: "OVERALL",
      timeControlScope: "PER_ROUND",
      durationValue: 1,
      durationUnit: "DAYS",
    },
    {
      name: "Fase de Grupos",
      format: "ROUND_ROBIN",
      autoRounds: false,
      maxRounds: 4,
      playersPerGroup: 4,
      advanceCount: 2,
      advanceScope: "PER_GROUP",
      timeControlScope: "PER_ROUND",
      durationValue: 1,
      durationUnit: "DAYS",
    },
    {
      name: "Finais / Top Cut",
      format: "SINGLE_ELIMINATION",
      autoRounds: false,
      maxRounds: 4,
      playersPerGroup: 4,
      advanceCount: 4,
      advanceScope: "OVERALL",
      timeControlScope: "PER_ROUND",
      durationValue: 1,
      durationUnit: "DAYS",
    },
  ];
}

function OrgNewTournamentContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialLeagueParam = searchParams.get("leagueId") ?? "";

  const [myLeagues, setMyLeagues] = useState<ManagedLeagueOption[]>([]);

  // 1. Identidade e Modalidade
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [leagueId, setLeagueId] = useState(initialLeagueParam);
  const [mode, setMode] = useState<"SOLO" | "TEAM">("SOLO");
  const [formatSelection, setFormatSelection] = useState<
    BattleFormatCode | "CUSTOM_HYBRID"
  >("GREAT");
  const [allowedTags, setAllowedTags] = useState<string[]>([]);
  const [bannedTags, setBannedTags] = useState<string[]>([]);
  const [customFormatName, setCustomFormatName] = useState("");

  const [registrationMode, setRegistrationMode] = useState<
    "OPEN_SIGNUP" | "MANUAL_ONLY"
  >("OPEN_SIGNUP");
  const [seedingMode, setSeedingMode] = useState<
    "RANDOM" | "MANUAL" | "LEAGUE_RANK"
  >("RANDOM");
  const [maxParticipants, setMaxParticipants] = useState("");
  const [bestOf, setBestOf] = useState(3);

  // Esquadrões
  const [teamMatchSize, setTeamMatchSize] = useState(6);
  const [teamMaxRosterSize, setTeamMaxRosterSize] = useState(10);
  const [teamLineupMode, setTeamLineupMode] = useState<"CAPTAIN" | "AUTO">(
    "CAPTAIN"
  );
  const [allowMultiSquadPlayer, setAllowMultiSquadPlayer] = useState(false);
  const [boards, setBoards] = useState<BoardDraft[]>([
    {
      boardNumber: 1,
      battleFormat: "MEGA_MASTER",
      allowedTags: [],
      bannedTags: [],
      customLabel: "",
    },
    {
      boardNumber: 2,
      battleFormat: "ULTRA",
      allowedTags: [],
      bannedTags: [],
      customLabel: "",
    },
    {
      boardNumber: 3,
      battleFormat: "ULTRA",
      allowedTags: [],
      bannedTags: [],
      customLabel: "",
    },
    {
      boardNumber: 4,
      battleFormat: "GREAT",
      allowedTags: [],
      bannedTags: [],
      customLabel: "",
    },
    {
      boardNumber: 5,
      battleFormat: "GREAT",
      allowedTags: [],
      bannedTags: [],
      customLabel: "",
    },
    {
      boardNumber: 6,
      battleFormat: "GREAT",
      allowedTags: [],
      bannedTags: [],
      customLabel: "",
    },
  ]);

  // 2. Fases
  const [stageCount, setStageCount] = useState(1);
  const [stages, setStages] = useState<StageDraft[]>(() =>
    buildInitialStages(1)
  );

  // 3. Agenda
  const [startMode, setStartMode] = useState<"MANUAL" | "AUTOMATIC">("MANUAL");
  const [registrationOpensAt, setRegistrationOpensAt] = useState("");
  const [registrationClosesAt, setRegistrationClosesAt] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [openImmediately, setOpenImmediately] = useState(true);

  // 4. Show 6, Automação, Chat e Desempates
  const [requireShowSix, setRequireShowSix] = useState(true);
  const [showSixVisibility, setShowSixVisibility] = useState<
    "OPPONENT_ONLY" | "PUBLIC"
  >("OPPONENT_ONLY");
  const [showSixLockPolicy, setShowSixLockPolicy] = useState<
    "FIXED_TOURNAMENT" | "PER_ROUND"
  >("FIXED_TOURNAMENT");
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [isAtomic, setIsAtomic] = useState(false);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [tiebreakerRules, setTiebreakerRules] = useState<string[]>(() =>
    getDefaultTiebreakers(Boolean(initialLeagueParam))
  );

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/leagues?mine=1")
      .then((r) => (r.ok ? r.json() : { leagues: [] }))
      .then((json) => setMyLeagues(json.leagues ?? []))
      .catch(() => {});
  }, []);

  const selectedLeague = useMemo(
    () => myLeagues.find((l) => l.id === leagueId) ?? null,
    [myLeagues, leagueId]
  );

  const isHybrid = mode === "TEAM" && formatSelection === "CUSTOM_HYBRID";
  const effectiveBattleFormat: BattleFormatCode =
    formatSelection === "CUSTOM_HYBRID" ? "LIMITED_CUP" : formatSelection;

  const megaSummary = useMemo(() => {
    if (isHybrid) {
      const hasAnyMega = boards.some(
        (b) => getFormatMegaRules(b.battleFormat, b.bannedTags).allowMegas
      );
      return hasAnyMega
        ? "Megas definidas automaticamente por mesa"
        : "Nenhuma mesa permite Mega";
    }
    const r = getFormatMegaRules(effectiveBattleFormat, bannedTags);
    return r.allowMegas
      ? "Até 1 Mega permitida automaticamente"
      : "Megas proibidas nesta modalidade";
  }, [isHybrid, boards, effectiveBattleFormat, bannedTags]);

  const availableTiebreakers = useMemo(
    () => getAvailableTiebreakers(Boolean(leagueId)),
    [leagueId]
  );

  function handleLeagueChange(nextLeagueId: string) {
    setLeagueId(nextLeagueId);
    if (!nextLeagueId) {
      if (seedingMode === "LEAGUE_RANK") setSeedingMode("RANDOM");
      setTiebreakerRules((prev) => prev.filter((c) => c !== "LEAGUE_RANK"));
    } else {
      setTiebreakerRules((prev) =>
        prev.includes("LEAGUE_RANK") ? prev : [...prev, "LEAGUE_RANK"]
      );
    }
  }

  function handleModeChange(nextMode: "SOLO" | "TEAM") {
    setMode(nextMode);
    if (nextMode === "SOLO" && formatSelection === "CUSTOM_HYBRID") {
      setFormatSelection("GREAT");
    }
  }

  function handleBoardSizeChange(nextSize: number) {
    const safe = Math.min(15, Math.max(1, nextSize));
    setTeamMatchSize(safe);
    if (teamMaxRosterSize < safe) setTeamMaxRosterSize(safe);
    setBoards((prev) =>
      Array.from({ length: safe }, (_, idx) => {
        const existing = prev[idx];
        return (
          existing ?? {
            boardNumber: idx + 1,
            battleFormat: "GREAT",
            allowedTags: [],
            bannedTags: [],
            customLabel: "",
          }
        );
      })
    );
  }

  function handleStageCountChange(nextCount: number) {
    setStageCount(nextCount);
    setStages(buildInitialStages(nextCount));
  }

  function updateStage(idx: number, patch: Partial<StageDraft>) {
    setStages((prev) =>
      prev.map((st, i) => (i === idx ? { ...st, ...patch } : st))
    );
  }

  function moveTiebreaker(idx: number, dir: -1 | 1) {
    setTiebreakerRules((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[target];
      copy[target] = tmp;
      return copy;
    });
  }

  function toggleTiebreaker(code: string) {
    setTiebreakerRules((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code]
    );
  }

  function applyPreset(preset: "atomic" | "community" | "hybrid_team") {
    if (preset === "atomic") {
      setMode("SOLO");
      setFormatSelection("GREAT");
      setIsAtomic(true);
      setAutoAdvance(true);
      setRegistrationMode("OPEN_SIGNUP");
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("FIXED_TOURNAMENT");
      setStageCount(1);
      setStages([
        {
          name: "Fase Única",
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
    } else if (preset === "community") {
      setMode("SOLO");
      setFormatSelection("GREAT");
      setIsAtomic(false);
      setAutoAdvance(false);
      setRegistrationMode("OPEN_SIGNUP");
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("FIXED_TOURNAMENT");
      setStageCount(1);
      setStages([
        {
          name: "Fase Única",
          format: "SWISS",
          autoRounds: true,
          maxRounds: 5,
          playersPerGroup: 4,
          advanceCount: 8,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 3,
          durationUnit: "DAYS",
        },
      ]);
    } else {
      setMode("TEAM");
      setFormatSelection("CUSTOM_HYBRID");
      setIsAtomic(false);
      setAutoAdvance(false);
      setRegistrationMode("OPEN_SIGNUP");
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("PER_ROUND");
      handleBoardSizeChange(6);
      setTeamMaxRosterSize(10);
      setStageCount(2);
      setStages(buildInitialStages(2));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/tournaments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description: description.trim() || null,
          leagueId: leagueId || null,
          mode,
          registrationMode: isAtomic ? "OPEN_SIGNUP" : registrationMode,
          seedingMode: !leagueId && seedingMode === "LEAGUE_RANK" ? "RANDOM" : seedingMode,
          maxParticipants: maxParticipants ? Number(maxParticipants) : null,
          bestOf,
          battleFormat: effectiveBattleFormat,
          isHybridFormat: isHybrid,
          allowedTags:
            !isHybrid && effectiveBattleFormat === "LIMITED_CUP"
              ? allowedTags
              : [],
          bannedTags:
            !isHybrid && effectiveBattleFormat === "LIMITED_CUP"
              ? bannedTags
              : [],
          customFormatName:
            !isHybrid && effectiveBattleFormat === "LIMITED_CUP"
              ? customFormatName.trim() || null
              : null,
          requireShowSix,
          showSixVisibility,
          showSixLockPolicy,
          tiebreakerRules,
          isAtomic,
          startMode,
          autoAdvanceRound: isAtomic ? true : autoAdvance,
          autoAdvancePhase: isAtomic ? true : autoAdvance,
          chatEnabled,
          registrationOpensAt: toIsoOrNull(registrationOpensAt),
          registrationClosesAt: toIsoOrNull(registrationClosesAt),
          startsAt: toIsoOrNull(startsAt),
          endsAt: toIsoOrNull(endsAt),
          stages: stages.map((st, idx) => {
            const isLast = idx === stages.length - 1;
            const durationMinutes = unitToMinutes(
              st.durationValue,
              st.durationUnit
            );
            return {
              name: st.name.trim() || `Fase ${idx + 1}`,
              format: st.format,
              autoRounds: st.format === "SWISS" ? st.autoRounds : false,
              maxRounds:
                st.format === "SWISS" && !st.autoRounds ? st.maxRounds : null,
              playersPerGroup: st.playersPerGroup,
              advanceCount: isLast ? null : st.advanceCount,
              advanceScope: st.advanceScope,
              timeControlScope: st.timeControlScope,
              durationMinutes,
              releaseAllRoundsAtOnce: st.timeControlScope === "PER_STAGE",
            };
          }),
          teamMatchSize: mode === "TEAM" ? teamMatchSize : null,
          teamMaxRosterSize: mode === "TEAM" ? teamMaxRosterSize : null,
          teamLineupMode: mode === "TEAM" ? teamLineupMode : null,
          allowMultiSquadPlayer: mode === "TEAM" ? allowMultiSquadPlayer : false,
          boardConfigs: isHybrid
            ? boards.map((b) => ({
                boardNumber: b.boardNumber,
                battleFormat: b.battleFormat,
                allowedTags:
                  b.battleFormat === "LIMITED_CUP" ? b.allowedTags : [],
                bannedTags:
                  b.battleFormat === "LIMITED_CUP" ? b.bannedTags : [],
                customLabel:
                  b.battleFormat === "LIMITED_CUP"
                    ? b.customLabel.trim() || null
                    : null,
              }))
            : undefined,
          openImmediately,
        }),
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

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 pb-24 md:pb-10">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:py-8 space-y-6">
        <header className="border-b border-amber-500/25 pb-5 space-y-1">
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
            Configure modalidade, estrutura de fases, agenda e regras competitivas.
          </p>
        </header>

        {/* PRESETS RÁPIDOS */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => applyPreset("atomic")}
            className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-left transition hover:border-amber-400"
          >
            <p className="text-sm font-bold text-amber-200">
              ⚡ Atômico (25 min)
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Solo, avanço automático, conta obrigatória e chat ao vivo.
            </p>
          </button>
          <button
            type="button"
            onClick={() => applyPreset("community")}
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-left transition hover:border-emerald-400"
          >
            <p className="text-sm font-bold text-emerald-200">
              🏆 Comunitário (3 dias)
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Suíço automático, Show 6 fixo e prazo confortável por rodada.
            </p>
          </button>
          <button
            type="button"
            onClick={() => applyPreset("hybrid_team")}
            className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-left transition hover:border-sky-400"
          >
            <p className="text-sm font-bold text-sky-200">
              🛡️ Esquadrões Híbrido 6×6
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Customizável por mesa, 2 fases (Grupos + Playoffs) e Show 6 por rodada.
            </p>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* SEÇÃO 1: IDENTIDADE, DESCRIÇÃO E MODALIDADE */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-amber-200">
              1. Identidade, Liga e Modalidade
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Nome do Torneio *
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

              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Liga Vinculada (opcional)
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
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* DESCRIÇÃO DO TORNEIO */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-zinc-400">
                  Descrição do Torneio{" "}
                  <span className="text-zinc-500">
                    (opcional · aparece na aba Informações, não no cartão)
                  </span>
                </label>
                <span className="text-[10px] text-zinc-500">
                  {description.length}/1500
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={1500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Informe regras extras, premiação, cronograma ou observações importantes para os competidores..."
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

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
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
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
                  value={formatSelection}
                  onChange={(e) =>
                    setFormatSelection(
                      e.target.value as BattleFormatCode | "CUSTOM_HYBRID"
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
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
                <p className="mt-1 text-[11px] text-zinc-500">{megaSummary}</p>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Formato da Série
                </label>
                <select
                  value={bestOf}
                  onChange={(e) => setBestOf(Number(e.target.value))}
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

            {!isHybrid && effectiveBattleFormat === "LIMITED_CUP" && (
              <CupRulesEditor
                allowedTags={allowedTags}
                bannedTags={bannedTags}
                onChange={({ allowedTags: a, bannedTags: b }) => {
                  setAllowedTags(a);
                  setBannedTags(b);
                }}
                customName={customFormatName}
                onCustomNameChange={setCustomFormatName}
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
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm disabled:opacity-50"
                >
                  <option value="OPEN_SIGNUP">Aberta (com conta)</option>
                  <option value="MANUAL_ONLY">Manual pelo Admin</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Distribuição (Seeding)
                </label>
                <select
                  value={seedingMode}
                  onChange={(e) =>
                    setSeedingMode(
                      e.target.value as "RANDOM" | "MANUAL" | "LEAGUE_RANK"
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="RANDOM">Sorteio Automático</option>
                  {leagueId && (
                    <option value="LEAGUE_RANK">Ranking da Liga</option>
                  )}
                  <option value="MANUAL">Seed Manual</option>
                </select>
                {leagueId &&
                  seedingMode === "LEAGUE_RANK" &&
                  selectedLeague?.rankedPlayersCount === 0 && (
                    <p className="mt-1 text-[10px] text-amber-300">
                      Esta liga ainda não tem ranking consolidado — o sistema fará sorteio automático como fallback.
                    </p>
                  )}
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Limite de Vagas (vazio = livre)
                </label>
                <input
                  type="number"
                  min={2}
                  max={512}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(e.target.value)}
                  placeholder="Sem limite"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* CONFIGURAÇÕES DE ESQUADRÕES */}
            {mode === "TEAM" && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400">
                      Titulares por confronto (mesas)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      value={teamMatchSize}
                      onChange={(e) =>
                        handleBoardSizeChange(Number(e.target.value))
                      }
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400">
                      Máximo no elenco (com reservas)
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
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400">
                      Escalação por rodada
                    </label>
                    <select
                      value={teamLineupMode}
                      onChange={(e) =>
                        setTeamLineupMode(e.target.value as "CAPTAIN" | "AUTO")
                      }
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm"
                    >
                      <option value="CAPTAIN">Capitão / Admin do Squad</option>
                      <option value="AUTO">Automática</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowMultiSquadPlayer}
                    onChange={(e) => setAllowMultiSquadPlayer(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-amber-400"
                  />
                  <span className="leading-snug text-zinc-200">
                    Permitir jogador inscrito em mais de um esquadrão
                    <span className="block text-[11px] text-zinc-500">
                      Em confrontos diretos entre dois esquadrões com o mesmo jogador, quem escalar primeiro fixa o jogador para o seu lado.
                    </span>
                  </span>
                </label>

                {isHybrid && (
                  <div className="space-y-2.5 border-t border-zinc-800 pt-3">
                    <p className="text-xs font-semibold text-sky-300">
                      Modalidade por Mesa ({boards.length} mesas)
                    </p>
                    <div className="space-y-2">
                      {boards.map((board, idx) => (
                        <div
                          key={board.boardNumber}
                          className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-zinc-200">
                              Mesa {board.boardNumber}
                            </span>

                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={board.battleFormat}
                                onChange={(e) =>
                                  setBoards((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            battleFormat: e.target
                                              .value as BattleFormatCode,
                                          }
                                        : item
                                    )
                                  )
                                }
                                className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs"
                              >
                                {BATTLE_FORMATS.map((code) => (
                                  <option key={code} value={code}>
                                    {BATTLE_FORMAT_META[code].label}
                                  </option>
                                ))}
                              </select>
                              <span className="text-[10px] text-zinc-400">
                                {formatBoardFormatSummary({
                                  battleFormat: board.battleFormat,
                                  allowedTags: board.allowedTags,
                                  bannedTags: board.bannedTags,
                                  customLabel: board.customLabel || null,
                                })}
                              </span>
                            </div>
                          </div>

                          {board.battleFormat === "LIMITED_CUP" && (
                            <CupRulesEditor
                              compact
                              defaultExpanded={false}
                              allowedTags={board.allowedTags}
                              bannedTags={board.bannedTags}
                              customName={board.customLabel}
                              customNameLabel={`Legenda da Mesa ${board.boardNumber} (opcional)`}
                              onCustomNameChange={(val) =>
                                setBoards((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, customLabel: val }
                                      : item
                                  )
                                )
                              }
                              onChange={({ allowedTags: a, bannedTags: b }) =>
                                setBoards((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          allowedTags: a,
                                          bannedTags: b,
                                        }
                                      : item
                                  )
                                )
                              }
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* SEÇÃO 2: ESTRUTURA DE FASES */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-amber-200">
                2. Estrutura de Fases
              </h2>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleStageCountChange(cnt)}
                    className={`rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                      stageCount === cnt
                        ? "border-amber-400 bg-amber-500/20 text-amber-200"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {cnt} {cnt === 1 ? "Fase" : "Fases"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {stages.map((st, idx) => {
                const isLast = idx === stages.length - 1;
                const allowedOptions = getAllowedStageFormats(
                  stages.length,
                  idx
                );
                const selectedOpt = allowedOptions.find(
                  (o) => o.value === st.format
                );
                const isGroup = Boolean(selectedOpt?.isGroupFormat);
                const minGroupSize =
                  st.format === "DOUBLE_ELIM_GROUPS" ? 4 : 3;

                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3"
                  >
                    <p className="text-xs font-bold text-zinc-200">
                      Fase {idx + 1} {isLast && stages.length > 1 ? "(Final)" : ""}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-zinc-400">
                          Nome da Fase
                        </label>
                        <input
                          type="text"
                          value={st.name}
                          onChange={(e) =>
                            updateStage(idx, { name: e.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-zinc-400">
                          Formato
                        </label>
                        <select
                          value={st.format}
                          onChange={(e) => {
                            const nextFmt = e.target.value as StageFormatCode;
                            updateStage(idx, {
                              format: nextFmt,
                              timeControlScope:
                                nextFmt === "ROUND_ROBIN"
                                  ? st.timeControlScope
                                  : "PER_ROUND",
                              playersPerGroup:
                                nextFmt === "DOUBLE_ELIM_GROUPS"
                                  ? Math.max(4, st.playersPerGroup)
                                  : Math.max(3, st.playersPerGroup),
                            });
                          }}
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs"
                        >
                          {allowedOptions.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {st.format === "SWISS" && (
                        <div>
                          <label className="block text-[11px] text-zinc-400">
                            Rodadas (Suíço)
                          </label>
                          <select
                            value={st.autoRounds ? "AUTO" : "MANUAL"}
                            onChange={(e) =>
                              updateStage(idx, {
                                autoRounds: e.target.value === "AUTO",
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                          >
                            <option value="AUTO">
                              Automático
                              {maxParticipants
                                ? ` (~${computeRecommendedSwissRounds(
                                    Number(maxParticipants)
                                  )} rod.)`
                                : " (ao iniciar)"}
                            </option>
                            <option value="MANUAL">Manual</option>
                          </select>
                        </div>
                      )}

                      {st.format === "SWISS" && !st.autoRounds && (
                        <div>
                          <label className="block text-[11px] text-zinc-400">
                            Nº de Rodadas
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={st.maxRounds}
                            onChange={(e) =>
                              updateStage(idx, {
                                maxRounds: Number(e.target.value),
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      )}

                      {isGroup && (
                        <div>
                          <label className="block text-[11px] text-zinc-400">
                            Limite por Grupo (mín. {minGroupSize})
                          </label>
                          <input
                            type="number"
                            min={minGroupSize}
                            max={64}
                            value={st.playersPerGroup}
                            onChange={(e) =>
                              updateStage(idx, {
                                playersPerGroup: Math.max(
                                  minGroupSize,
                                  Number(e.target.value)
                                ),
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      )}

                      {!isLast && (
                        <>
                          <div>
                            <label className="block text-[11px] text-zinc-400">
                              Classificados p/ Fase {idx + 2}
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={256}
                              value={st.advanceCount}
                              onChange={(e) =>
                                updateStage(idx, {
                                  advanceCount: Number(e.target.value),
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                            />
                          </div>

                          {isGroup && (
                            <div>
                              <label className="block text-[11px] text-zinc-400">
                                Critério de Classificação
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
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                              >
                                <option value="PER_GROUP">Por grupo</option>
                                <option value="OVERALL">
                                  Tabela geral da fase
                                </option>
                              </select>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-zinc-800/70 pt-3">
                      <div>
                        <label className="block text-[11px] text-zinc-400">
                          Regra de Tempo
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
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs"
                        >
                          <option value="PER_ROUND">Por rodada</option>
                          {st.format === "ROUND_ROBIN" && (
                            <option value="PER_STAGE">
                              Fase inteira (todas as rodadas juntas)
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
                          value={st.durationValue}
                          onChange={(e) =>
                            updateStage(idx, {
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
                          Unidade
                        </label>
                        <select
                          value={st.durationUnit}
                          onChange={(e) =>
                            updateStage(idx, {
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

                    <p className="text-[11px] text-zinc-500">
                      Duração configurada:{" "}
                      <strong className="text-zinc-300">
                        {formatDurationMinutes(
                          unitToMinutes(st.durationValue, st.durationUnit)
                        )}
                      </strong>
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* SEÇÃO 3: AGENDA */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-amber-200">
              3. Agenda e Início
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-400">
                  Modo de Início
                </label>
                <select
                  value={startMode}
                  onChange={(e) =>
                    setStartMode(e.target.value as "MANUAL" | "AUTOMATIC")
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs"
                >
                  <option value="MANUAL">Manual pelo Organizador</option>
                  <option value="AUTOMATIC">Automático na data agendada</option>
                </select>
              </div>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2.5 text-xs cursor-pointer self-end">
                <input
                  type="checkbox"
                  checked={openImmediately}
                  onChange={(e) => setOpenImmediately(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Abrir inscrições imediatamente ao criar</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400">
                  Abertura das Inscrições (opcional)
                </label>
                <input
                  type="datetime-local"
                  value={registrationOpensAt}
                  onChange={(e) => setRegistrationOpensAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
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
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400">
                  Data/Hora de Início{" "}
                  {startMode === "AUTOMATIC" ? "*" : "(opcional)"}
                </label>
                <input
                  type="datetime-local"
                  required={startMode === "AUTOMATIC"}
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400">
                  Prazo Final (opcional)
                </label>
                <input
                  type="datetime-local"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs [color-scheme:dark]"
                />
              </div>
            </div>
          </section>

          {/* SEÇÃO 4: SHOW 6, AUTOMAÇÃO, CHAT E DESEMPATES */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-amber-200">
              4. Show 6, Automação, Chat e Desempates
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireShowSix}
                  onChange={(e) => setRequireShowSix(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Exigir cadastro de Show 6</span>
              </label>

              <label className="flex items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={isAtomic}
                  checked={isAtomic ? true : autoAdvance}
                  onChange={(e) => setAutoAdvance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-500"
                />
                <span>
                  Liberar próximas rodadas e fases automaticamente
                  <span className="block text-[10px] text-zinc-500">
                    Ao concluir todos os jogos; a rodada final encerra o torneio automaticamente.
                  </span>
                </span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAtomic}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setIsAtomic(next);
                    if (next) {
                      setAutoAdvance(true);
                      setRegistrationMode("OPEN_SIGNUP");
                      setChatEnabled(true);
                    }
                  }}
                  className="h-4 w-4 accent-amber-400"
                />
                <span>Modo Atômico (conta obrigatória + avanço dinâmico)</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 cursor-pointer">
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
                    value={showSixLockPolicy}
                    onChange={(e) =>
                      setShowSixLockPolicy(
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

            {/* ORDEM DOS CRITÉRIOS DE DESEMPATE */}
            <div className="space-y-2 border-t border-zinc-800/80 pt-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Ordem dos Critérios de Desempate
              </p>

              <div className="space-y-1.5">
                {tiebreakerRules.map((code, idx) => {
                  const meta = TIEBREAKER_CATALOG.find((t) => t.code === code);
                  if (!meta) return null;
                  return (
                    <div
                      key={code}
                      className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono font-bold text-emerald-400 shrink-0">
                          {idx + 1}º
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-zinc-100 truncate">
                            {meta.label}
                          </p>
                          <p className="text-[11px] text-zinc-500 truncate">
                            {meta.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveTiebreaker(idx, -1)}
                          className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-zinc-500 disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={idx === tiebreakerRules.length - 1}
                          onClick={() => moveTiebreaker(idx, 1)}
                          className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-zinc-500 disabled:opacity-30"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          disabled={tiebreakerRules.length <= 1}
                          onClick={() => toggleTiebreaker(code)}
                          className="rounded border border-red-500/35 px-2 py-0.5 text-[11px] text-red-300 hover:bg-red-500/10 disabled:opacity-30"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {availableTiebreakers.some(
                (t) => !tiebreakerRules.includes(t.code)
              ) && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {availableTiebreakers
                    .filter((t) => !tiebreakerRules.includes(t.code))
                    .map((t) => (
                      <button
                        key={t.code}
                        type="button"
                        onClick={() => toggleTiebreaker(t.code)}
                        className="rounded-lg border border-dashed border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-400 hover:border-emerald-400 hover:text-emerald-200"
                      >
                        + {t.label}
                      </button>
                    ))}
                </div>
              )}
            </div>
          </section>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3">
            <Link
              href="/org?area=tournaments"
              className="rounded-xl border border-zinc-700 px-5 py-2.5 text-sm font-medium text-zinc-300 hover:border-zinc-500"
            >
              Cancelar
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-amber-400 px-6 py-2.5 text-sm font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-50"
            >
              {submitting ? "Criando..." : "Criar Torneio"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}

export default function OrgNewTournamentPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando criador de torneio...
        </main>
      }
    >
      <OrgNewTournamentContent />
    </Suspense>
  );
}