"use client";

import { FormEvent, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  DEFAULT_TIEBREAKERS,
  TIEBREAKER_LABELS,
} from "@/lib/tournament-constants";

type BattleFormat = "GREAT" | "ULTRA" | "MASTER" | "LIMITED_CUP";
type StageFormat =
  | "SWISS"
  | "SINGLE_ELIMINATION"
  | "DOUBLE_ELIMINATION"
  | "ROUND_ROBIN"
  | "DOUBLE_ELIM_GROUPS";
type TimeUnit = "MINUTES" | "HOURS" | "DAYS";

interface BoardRow {
  boardNumber: number;
  battleFormat: BattleFormat;
  allowMegas: boolean;
  maxMegasPerTeam: number;
}

interface StageDraft {
  name: string;
  format: StageFormat;
  maxRounds: number;
  playersPerGroup: number;
  advanceCount: number;
  advanceScope: "OVERALL" | "PER_GROUP";
  timeControlScope: "PER_ROUND" | "PER_STAGE";
  durationValue: number;
  durationUnit: TimeUnit;
}

function toMinutes(value: number, unit: TimeUnit): number {
  const safe = Math.max(1, Math.floor(value || 1));
  if (unit === "DAYS") return safe * 1440;
  if (unit === "HOURS") return safe * 60;
  return safe;
}

function toIsoOrNull(localDateTime: string): string | null {
  if (!localDateTime.trim()) return null;
  const dt = new Date(localDateTime);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

function makeDefaultStage(index: number, total: number): StageDraft {
  const isLast = index === total - 1;
  if (total === 1) {
    return {
      name: "Fase Principal",
      format: "SWISS",
      maxRounds: 4,
      playersPerGroup: 4,
      advanceCount: 8,
      advanceScope: "OVERALL",
      timeControlScope: "PER_ROUND",
      durationValue: 1,
      durationUnit: "DAYS",
    };
  }
  if (isLast) {
    return {
      name: "Mata-Mata (Top Cut)",
      format: "SINGLE_ELIMINATION",
      maxRounds: 3,
      playersPerGroup: 4,
      advanceCount: 4,
      advanceScope: "OVERALL",
      timeControlScope: "PER_ROUND",
      durationValue: 1,
      durationUnit: "DAYS",
    };
  }
  return {
    name: index === 0 ? "Fase de Grupos" : "2ª Fase de Grupos",
    format: "ROUND_ROBIN",
    maxRounds: 4,
    playersPerGroup: 4,
    advanceCount: 2,
    advanceScope: "PER_GROUP",
    timeControlScope: "PER_STAGE",
    durationValue: 3,
    durationUnit: "DAYS",
  };
}

export default function NewTournamentPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [leagueId, setLeagueId] = useState("");
  const [myLeagues, setMyLeagues] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preselected = params.get("leagueId");
    if (preselected) setLeagueId(preselected);

    fetch("/api/leagues?mine=1")
      .then((r) => (r.ok ? r.json() : { leagues: [] }))
      .then((d) => setMyLeagues(d.leagues ?? []))
      .catch(() => {});
  }, []);
  const [mode, setMode] = useState<"SOLO" | "TEAM">("SOLO");
  const [registrationMode, setRegistrationMode] = useState<
    "OPEN_SIGNUP" | "MANUAL_ONLY"
  >("OPEN_SIGNUP");
  const [seedingMode, setSeedingMode] = useState<
    "RANDOM" | "MANUAL" | "LEAGUE_RANK"
  >("RANDOM");
  const [battleFormat, setBattleFormat] = useState<BattleFormat>("GREAT");
  const [isHybridFormat, setIsHybridFormat] = useState(false);
  const [allowMegas, setAllowMegas] = useState(false);

  const [requireShowSix, setRequireShowSix] = useState(true);
  const [showSixVisibility, setShowSixVisibility] = useState<
    "OPPONENT_ONLY" | "PUBLIC"
  >("OPPONENT_ONLY");
  const [showSixLockPolicy, setShowSixLockPolicy] = useState<
    "FIXED_TOURNAMENT" | "PER_ROUND"
  >("FIXED_TOURNAMENT");

  const [maxParticipants, setMaxParticipants] = useState("");
  const [bestOf, setBestOf] = useState(3);

  const [isAtomic, setIsAtomic] = useState(false);
  const [startMode, setStartMode] = useState<"MANUAL" | "AUTOMATIC">("MANUAL");
  const [autoAdvanceRound, setAutoAdvanceRound] = useState(false);
  const [autoAdvanceDelayMinutes, setAutoAdvanceDelayMinutes] = useState(2);
  const [chatEnabled, setChatEnabled] = useState(true);

  const [registrationOpensAt, setRegistrationOpensAt] = useState("");
  const [registrationClosesAt, setRegistrationClosesAt] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");

  const [stages, setStages] = useState<StageDraft[]>([
    makeDefaultStage(0, 1),
  ]);

  const [tiebreakers, setTiebreakers] = useState<string[]>([
    ...DEFAULT_TIEBREAKERS,
  ]);

  const [teamMatchSize, setTeamMatchSize] = useState(6);
  const [teamMaxRosterSize, setTeamMaxRosterSize] = useState(10);
  const [teamLineupMode, setTeamLineupMode] = useState<"CAPTAIN" | "AUTO">(
    "CAPTAIN"
  );
  const [boards, setBoards] = useState<BoardRow[]>([
    { boardNumber: 1, battleFormat: "MASTER", allowMegas: false, maxMegasPerTeam: 0 },
    { boardNumber: 2, battleFormat: "ULTRA", allowMegas: false, maxMegasPerTeam: 0 },
    { boardNumber: 3, battleFormat: "ULTRA", allowMegas: false, maxMegasPerTeam: 0 },
    { boardNumber: 4, battleFormat: "GREAT", allowMegas: false, maxMegasPerTeam: 0 },
    { boardNumber: 5, battleFormat: "GREAT", allowMegas: false, maxMegasPerTeam: 0 },
    { boardNumber: 6, battleFormat: "GREAT", allowMegas: false, maxMegasPerTeam: 0 },
  ]);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function setStageCount(count: 1 | 2 | 3) {
    setStages((prev) =>
      Array.from({ length: count }, (_, idx) => {
        if (prev[idx]) return prev[idx];
        return makeDefaultStage(idx, count);
      })
    );
  }

  function updateStage(index: number, patch: Partial<StageDraft>) {
    setStages((prev) =>
      prev.map((st, idx) => (idx === index ? { ...st, ...patch } : st))
    );
  }

  function moveTiebreaker(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= tiebreakers.length) return;
    setTiebreakers((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  }

  function toggleTiebreaker(code: string) {
    setTiebreakers((prev) => {
      if (prev.includes(code)) {
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== code);
      }
      return [...prev, code];
    });
  }

  function applyPreset(
    preset: "atomic" | "groups_playoffs" | "play_pokemon" | "hybrid_team"
  ) {
    if (preset === "atomic") {
      setMode("SOLO");
      setIsHybridFormat(false);
      setIsAtomic(true);
      setRegistrationMode("OPEN_SIGNUP");
      setStartMode("AUTOMATIC");
      setAutoAdvanceRound(true);
      setAutoAdvanceDelayMinutes(2);
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("FIXED_TOURNAMENT");
      setBestOf(3);
      setStages([
        {
          name: "Rodadas Suíço",
          format: "SWISS",
          maxRounds: 4,
          playersPerGroup: 4,
          advanceCount: 4,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 25,
          durationUnit: "MINUTES",
        },
      ]);
    } else if (preset === "groups_playoffs") {
      setMode("SOLO");
      setIsHybridFormat(false);
      setIsAtomic(false);
      setRegistrationMode("OPEN_SIGNUP");
      setStartMode("MANUAL");
      setAutoAdvanceRound(false);
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("FIXED_TOURNAMENT");
      setBestOf(3);
      setStages([
        {
          name: "Fase de Grupos",
          format: "ROUND_ROBIN",
          maxRounds: 3,
          playersPerGroup: 4,
          advanceCount: 2,
          advanceScope: "PER_GROUP",
          timeControlScope: "PER_STAGE",
          durationValue: 3,
          durationUnit: "DAYS",
        },
        {
          name: "Mata-Mata (Top Cut)",
          format: "SINGLE_ELIMINATION",
          maxRounds: 3,
          playersPerGroup: 4,
          advanceCount: 1,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 24,
          durationUnit: "HOURS",
        },
      ]);
    } else if (preset === "play_pokemon") {
      setMode("SOLO");
      setIsHybridFormat(false);
      setIsAtomic(false);
      setRegistrationMode("OPEN_SIGNUP");
      setStartMode("MANUAL");
      setAutoAdvanceRound(false);
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("FIXED_TOURNAMENT");
      setBestOf(3);
      setStages([
        {
          name: "Dia 1 — Grupos Dupla Eliminação",
          format: "DOUBLE_ELIM_GROUPS",
          maxRounds: 4,
          playersPerGroup: 16,
          advanceCount: 4,
          advanceScope: "PER_GROUP",
          timeControlScope: "PER_ROUND",
          durationValue: 30,
          durationUnit: "MINUTES",
        },
        {
          name: "Dia 2 — Top Cut Dupla Eliminação",
          format: "DOUBLE_ELIMINATION",
          maxRounds: 4,
          playersPerGroup: 4,
          advanceCount: 1,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 30,
          durationUnit: "MINUTES",
        },
      ]);
    } else {
      setMode("TEAM");
      setIsHybridFormat(true);
      setIsAtomic(false);
      setRegistrationMode("OPEN_SIGNUP");
      setStartMode("MANUAL");
      setAutoAdvanceRound(false);
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("PER_ROUND");
      setTeamMatchSize(6);
      setTeamMaxRosterSize(10);
      setTeamLineupMode("CAPTAIN");
      setBestOf(3);
      setStages([
        {
          name: "Classificatória Suíço",
          format: "SWISS",
          maxRounds: 5,
          playersPerGroup: 4,
          advanceCount: 8,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 7,
          durationUnit: "DAYS",
        },
        {
          name: "Playoffs (Top 8)",
          format: "SINGLE_ELIMINATION",
          maxRounds: 3,
          playersPerGroup: 4,
          advanceCount: 1,
          advanceScope: "OVERALL",
          timeControlScope: "PER_ROUND",
          durationValue: 7,
          durationUnit: "DAYS",
        },
      ]);
    }
  }

  function handleBoardSizeChange(nextSize: number) {
    setTeamMatchSize(nextSize);
    setBoards((prev) =>
      Array.from({ length: nextSize }, (_, idx) => {
        const existing = prev[idx];
        return (
          existing ?? {
            boardNumber: idx + 1,
            battleFormat: "GREAT",
            allowMegas: false,
            maxMegasPerTeam: 0,
          }
        );
      })
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (startMode === "AUTOMATIC" && !startsAt) {
      setError("Para início automático, informe a data e hora de início.");
      return;
    }

    setSubmitting(true);

    try {
      const stagesPayload = stages.map((st, idx) => {
        const isLast = idx === stages.length - 1;
        const isGroup =
          st.format === "ROUND_ROBIN" || st.format === "DOUBLE_ELIM_GROUPS";
        const durationMinutes = toMinutes(st.durationValue, st.durationUnit);

        return {
          name: st.name.trim() || `Fase ${idx + 1}`,
          format: st.format,
          maxRounds: st.format === "SWISS" ? st.maxRounds : null,
          playersPerGroup: isGroup ? st.playersPerGroup : null,
          advanceCount: isLast ? null : st.advanceCount,
          advanceScope: isGroup ? st.advanceScope : "OVERALL",
          timeControlScope: st.timeControlScope,
          durationMinutes,
          releaseAllRoundsAtOnce: st.timeControlScope === "PER_STAGE",
        };
      });

      const res = await fetch("/api/tournaments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          mode,
          registrationMode: isAtomic ? "OPEN_SIGNUP" : registrationMode,
          seedingMode,
          maxParticipants: maxParticipants ? Number(maxParticipants) : null,
          bestOf,
          battleFormat,
          isHybridFormat: mode === "TEAM" && isHybridFormat,
          allowMegas,
          maxMegasPerTeam: allowMegas ? 1 : 0,
          requireShowSix,
          showSixVisibility,
          showSixLockPolicy,
          tiebreakerRules: tiebreakers,
          isAtomic,
          startMode,
          autoAdvanceRound: isAtomic ? true : autoAdvanceRound,
          autoAdvanceDelayMinutes,
          chatEnabled,
          registrationOpensAt: toIsoOrNull(registrationOpensAt),
          registrationClosesAt: toIsoOrNull(registrationClosesAt),
          startsAt: toIsoOrNull(startsAt),
          endsAt: toIsoOrNull(endsAt),
          stages: stagesPayload,
          leagueId: leagueId || null,
          teamMatchSize: mode === "TEAM" ? teamMatchSize : null,
          teamMaxRosterSize: mode === "TEAM" ? teamMaxRosterSize : null,
          teamLineupMode: mode === "TEAM" ? teamLineupMode : null,
          boardConfigs: mode === "TEAM" && isHybridFormat ? boards : undefined,
          openImmediately: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Não foi possível criar o torneio.");
        return;
      }

      router.push(`/org/tournaments/${data.tournament.slug}`);
    } catch {
      setError("Erro de conexão ao criar o torneio.");
    } finally {
      setSubmitting(false);
    }
  }

  const allTiebreakerKeys = Object.keys(TIEBREAKER_LABELS);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-4xl px-4 py-8 space-y-6">
        <header className="border-b border-zinc-800 pb-5">
          <Link
            href="/org?area=tournaments"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Voltar para Torneios
          </Link>
          <h1 className="mt-1 text-2xl font-bold">Criar Novo Torneio</h1>
          <p className="text-sm text-zinc-400">
            Comece por um modelo pronto ou personalize de 1 até 3 fases, tempos manuais e regras de desempate.
          </p>
        </header>

        {/* MODELOS PRONTOS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => applyPreset("atomic")}
            className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-left hover:border-amber-400"
          >
            <p className="text-sm font-bold text-amber-200">⚡ Atômico</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Suíço rápido (25 min/rodada), avanço em 2 min, conta obrigatória e chat.
            </p>
          </button>
          <button
            type="button"
            onClick={() => applyPreset("groups_playoffs")}
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-left hover:border-emerald-400"
          >
            <p className="text-sm font-bold text-emerald-200">🏆 Grupos + Mata-Mata</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Fase 1 Grupos (3 dias, todas as rodadas juntas) → Fase 2 Mata-Mata.
            </p>
          </button>
          <button
            type="button"
            onClick={() => applyPreset("play_pokemon")}
            className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-3 text-left hover:border-purple-400"
          >
            <p className="text-sm font-bold text-purple-200">🎯 Oficial Play! Pokémon</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Grupos em Dupla Eliminação → Top Cut em Dupla Eliminação.
            </p>
          </button>
          <button
            type="button"
            onClick={() => applyPreset("hybrid_team")}
            className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-left hover:border-sky-400"
          >
            <p className="text-sm font-bold text-sky-200">🛡️ Equipes Híbrido 6x6</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              1 Master, 2 Ultra e 3 Great por mesa, 7 dias/rodada + Playoffs Top 8.
            </p>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* SEÇÃO 1: CONFIGURAÇÕES GERAIS */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
              1. Configurações Gerais
            </h2>

            <div>
              <label className="block text-sm font-medium text-zinc-300">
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
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {myLeagues.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Vincular a uma Liga (opcional)
                </label>
                <select
                  value={leagueId}
                  onChange={(e) => setLeagueId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="">Torneio avulso (sem liga)</option>
                  {myLeagues.map((lg) => (
                    <option key={lg.id} value={lg.id}>
                      {lg.name}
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
                  onChange={(e) => setMode(e.target.value as "SOLO" | "TEAM")}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="SOLO">Individual (Solo)</option>
                  <option value="TEAM">Equipes (Clãs)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Modalidade Principal
                </label>
                <select
                  value={battleFormat}
                  disabled={mode === "TEAM" && isHybridFormat}
                  onChange={(e) => setBattleFormat(e.target.value as BattleFormat)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm disabled:opacity-40"
                >
                  <option value="GREAT">Great League</option>
                  <option value="ULTRA">Ultra League</option>
                  <option value="MASTER">Master League</option>
                  <option value="LIMITED_CUP">Copa Temática</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Melhor de (MD)
                </label>
                <select
                  value={bestOf}
                  onChange={(e) => setBestOf(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value={3}>MD3 (Melhor de 3)</option>
                  <option value={5}>MD5 (Melhor de 5)</option>
                  <option value={1}>MD1 (Jogo único)</option>
                </select>
              </div>
            </div>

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
                  <option value="OPEN_SIGNUP">Aberta (jogadores com conta)</option>
                  <option value="MANUAL_ONLY">Manual (somente admin cadastra)</option>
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
                      e.target.value as "RANDOM" | "MANUAL" | "LEAGUE_RANK"
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="RANDOM">Sorteio Automático</option>
                  <option value="LEAGUE_RANK">Ranking da Liga (Equilibrado)</option>
                  <option value="MANUAL">Seed Manual pelo Admin</option>
                </select>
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
                  placeholder="Ex: 32"
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {mode === "TEAM" && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isHybridFormat}
                      onChange={(e) => setIsHybridFormat(e.target.checked)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    <span>Formato Híbrido (definir liga e Mega por mesa)</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <label>
                      Titulares/rodada:
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={teamMatchSize}
                        onChange={(e) =>
                          handleBoardSizeChange(Number(e.target.value))
                        }
                        className="ml-1.5 w-16 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm"
                      />
                    </label>
                    <label>
                      Máx. elenco:
                      <input
                        type="number"
                        min={teamMatchSize}
                        max={30}
                        value={teamMaxRosterSize}
                        onChange={(e) =>
                          setTeamMaxRosterSize(Number(e.target.value))
                        }
                        className="ml-1.5 w-16 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm"
                      />
                    </label>
                    <label>
                      Escalação:
                      <select
                        value={teamLineupMode}
                        onChange={(e) =>
                          setTeamLineupMode(e.target.value as "CAPTAIN" | "AUTO")
                        }
                        className="ml-1.5 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs"
                      >
                        <option value="CAPTAIN">Capitão escala</option>
                        <option value="AUTO">Automática</option>
                      </select>
                    </label>
                  </div>
                </div>

                {isHybridFormat && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {boards.map((board, idx) => (
                      <div
                        key={board.boardNumber}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs"
                      >
                        <span className="font-semibold text-zinc-300">
                          Mesa {board.boardNumber}
                        </span>
                        <div className="flex items-center gap-2">
                          <select
                            value={board.battleFormat}
                            onChange={(e) =>
                              setBoards((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        battleFormat: e.target
                                          .value as BattleFormat,
                                      }
                                    : item
                                )
                              )
                            }
                            className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs"
                          >
                            <option value="GREAT">Great</option>
                            <option value="ULTRA">Ultra</option>
                            <option value="MASTER">Master</option>
                            <option value="LIMITED_CUP">Limitada</option>
                          </select>
                          <label className="flex items-center gap-1 text-[11px] text-pink-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={board.allowMegas}
                              onChange={(e) =>
                                setBoards((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          allowMegas: e.target.checked,
                                          maxMegasPerTeam: e.target.checked
                                            ? 1
                                            : 0,
                                        }
                                      : item
                                  )
                                )
                              }
                              className="h-3.5 w-3.5 accent-pink-500"
                            />
                            Mega
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* SEÇÃO 2: ESTRUTURA DE FASES (1 A 3 FASES) E TEMPOS MANUAIS */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
                  2. Estrutura de Fases e Tempo dos Confrontos
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Escolha de 1 a 3 fases. O sistema distribui grupos e gera cruzamentos automáticos (ex.: 1º de um grupo × último classificado de outro grupo).
                </p>
              </div>

              <div className="flex rounded-xl border border-zinc-700 bg-zinc-950 p-1 text-xs font-semibold">
                {([1, 2, 3] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setStageCount(count)}
                    className={`rounded-lg px-3 py-1.5 transition ${
                      stages.length === count
                        ? "bg-emerald-500 text-zinc-950"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {count === 1 ? "Fase Única" : `${count} Fases`}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              {stages.map((st, idx) => {
                const isLast = idx === stages.length - 1;
                const isGroup =
                  st.format === "ROUND_ROBIN" ||
                  st.format === "DOUBLE_ELIM_GROUPS";

                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-bold text-emerald-300">
                        Fase {idx + 1} de {stages.length}
                      </span>
                      {!isLast && (
                        <span className="text-[11px] text-zinc-400">
                          Classifica automaticamente para a Fase {idx + 2}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-zinc-400">
                          Nome da Fase
                        </label>
                        <input
                          type="text"
                          required
                          value={st.name}
                          onChange={(e) =>
                            updateStage(idx, { name: e.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-400">
                          Formato da Fase
                        </label>
                        <select
                          value={st.format}
                          onChange={(e) =>
                            updateStage(idx, {
                              format: e.target.value as StageFormat,
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                        >
                          <option value="SWISS">Sistema Suíço</option>
                          <option value="ROUND_ROBIN">
                            Grupos / Todos contra Todos (Round Robin)
                          </option>
                          <option value="DOUBLE_ELIM_GROUPS">
                            Grupos em Dupla Eliminação (Play! Pokémon)
                          </option>
                          <option value="SINGLE_ELIMINATION">
                            Mata-Mata — Eliminação Simples
                          </option>
                          <option value="DOUBLE_ELIMINATION">
                            Mata-Mata — Dupla Eliminação
                          </option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      {st.format === "SWISS" && (
                        <div>
                          <label className="block text-xs font-medium text-zinc-400">
                            Limite de Rodadas (Suíço)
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
                            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                          />
                        </div>
                      )}

                      {isGroup && (
                        <div>
                          <label className="block text-xs font-medium text-zinc-400">
                            Limite de Jogadores por Grupo
                          </label>
                          <input
                            type="number"
                            min={2}
                            max={64}
                            value={st.playersPerGroup}
                            onChange={(e) =>
                              updateStage(idx, {
                                playersPerGroup: Number(e.target.value),
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                          />
                        </div>
                      )}

                      {!isLast && (
                        <>
                          <div>
                            <label className="block text-xs font-medium text-zinc-400">
                              Quantos se classificam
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
                              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                            />
                          </div>

                          {isGroup && (
                            <div>
                              <label className="block text-xs font-medium text-zinc-400">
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
                                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                              >
                                <option value="PER_GROUP">
                                  Por grupo (Top {st.advanceCount} de cada grupo)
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

                    {/* TEMPO MANUAL FLEXÍVEL POR RODADA OU FASE INTEIRA */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-zinc-800/80 pt-3">
                      <div>
                        <label className="block text-xs font-medium text-zinc-400">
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
                          <option value="PER_STAGE">
                            Por fase inteira (libera todas as rodadas juntas)
                          </option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-400">
                          Tempo Limite (manual)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={st.durationValue}
                          onChange={(e) =>
                            updateStage(idx, {
                              durationValue: Number(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-400">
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

          {/* SEÇÃO 3: AGENDA (PERÍODO DE INSCRIÇÃO, INÍCIO MANUAL/AUTO E TÉRMINO OPCIONAL) */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
              3. Agenda, Inscrições e Início do Torneio
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Modo de Início
                </label>
                <select
                  value={startMode}
                  onChange={(e) =>
                    setStartMode(e.target.value as "MANUAL" | "AUTOMATIC")
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="MANUAL">Manual (admin inicia quando pronto)</option>
                  <option value="AUTOMATIC">Automático (na data/hora definida)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Data/Hora de Início{" "}
                  {startMode === "AUTOMATIC" ? "(obrigatório)" : "(opcional)"}
                </label>
                <input
                  type="datetime-local"
                  required={startMode === "AUTOMATIC"}
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Data/Hora de Término (opcional / indefinido)
                </label>
                <input
                  type="datetime-local"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {(isAtomic || registrationMode === "OPEN_SIGNUP") && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Abertura das Inscrições (opcional)
                  </label>
                  <input
                    type="datetime-local"
                    value={registrationOpensAt}
                    onChange={(e) => setRegistrationOpensAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Fechamento das Inscrições (opcional)
                  </label>
                  <input
                    type="datetime-local"
                    value={registrationClosesAt}
                    onChange={(e) => setRegistrationClosesAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}
          </section>

          {/* SEÇÃO 4: SHOW 6, MEGAS, ATÔMICO, CHAT E DESEMPATES */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
              4. Show 6, Megas, Chat e Desempates
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireShowSix}
                  onChange={(e) => setRequireShowSix(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Exigir cadastro de Show 6</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowMegas}
                  onChange={(e) => setAllowMegas(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Permitir 1 Megaevolução por time</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAtomic}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setIsAtomic(next);
                    if (next) {
                      setAutoAdvanceRound(true);
                      setChatEnabled(true);
                    }
                  }}
                  className="h-4 w-4 accent-amber-500"
                />
                <span>Modo Atômico (conta obrigatória + avanço dinâmico)</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={chatEnabled}
                  onChange={(e) => setChatEnabled(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Ativar chat ao vivo do torneio (salvo por 7 dias)</span>
              </label>
            </div>

            {(isAtomic || autoAdvanceRound) && (
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 text-xs">
                <label className="flex items-center gap-2 text-zinc-200">
                  <span>Liberar próxima rodada automaticamente após todos reportarem em:</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={autoAdvanceDelayMinutes}
                    onChange={(e) =>
                      setAutoAdvanceDelayMinutes(Number(e.target.value))
                    }
                    className="w-16 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-center text-sm"
                  />
                  <span>minuto(s)</span>
                </label>
              </div>
            )}

            {requireShowSix && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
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
                    <option value="OPPONENT_ONLY">Apenas adversário da rodada</option>
                    <option value="PUBLIC">Público para todos</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400">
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
                    <option value="FIXED_TOURNAMENT">Fixo no torneio inteiro</option>
                    <option value="PER_ROUND">Permitir trocar por rodada</option>
                  </select>
                </div>
              </div>
            )}

            {/* ORDEM DE CRITÉRIOS DE DESEMPATE */}
            <div className="space-y-2.5 border-t border-zinc-800/80 pt-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Ordem dos Critérios de Desempate
              </p>

              <div className="space-y-1.5">
                {tiebreakers.map((code, idx) => (
                  <div
                    key={code}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-emerald-400 font-bold">
                        {idx + 1}º
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-100">
                          {TIEBREAKER_LABELS[code]?.label ?? code}
                        </p>
                        <p className="text-[11px] text-zinc-500 truncate">
                          {TIEBREAKER_LABELS[code]?.desc}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveTiebreaker(idx, -1)}
                        className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-300 hover:border-zinc-500 disabled:opacity-30"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={idx === tiebreakers.length - 1}
                        onClick={() => moveTiebreaker(idx, 1)}
                        className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-300 hover:border-zinc-500 disabled:opacity-30"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        disabled={tiebreakers.length <= 1}
                        onClick={() => toggleTiebreaker(code)}
                        className="rounded border border-red-500/30 px-2 py-0.5 text-red-300 hover:bg-red-500/10 disabled:opacity-30"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {allTiebreakerKeys.some((k) => !tiebreakers.includes(k)) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {allTiebreakerKeys
                    .filter((k) => !tiebreakers.includes(k))
                    .map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => toggleTiebreaker(k)}
                        className="rounded-lg border border-dashed border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-400 hover:border-emerald-500 hover:text-emerald-300"
                      >
                        + {TIEBREAKER_LABELS[k].label}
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
              href="/tournaments"
              className="rounded-xl border border-zinc-700 px-5 py-2.5 text-sm font-medium text-zinc-300"
            >
              Cancelar
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {submitting ? "Criando..." : "Criar Torneio"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}