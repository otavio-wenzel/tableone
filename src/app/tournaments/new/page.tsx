"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type BattleFormat = "GREAT" | "ULTRA" | "MASTER" | "LIMITED_CUP";
type StageFormat =
  | "SWISS"
  | "SINGLE_ELIMINATION"
  | "DOUBLE_ELIMINATION"
  | "ROUND_ROBIN"
  | "DOUBLE_ELIM_GROUPS";

interface BoardRow {
  boardNumber: number;
  battleFormat: BattleFormat;
  allowMegas: boolean;
  maxMegasPerTeam: number;
}

export default function NewTournamentPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"SOLO" | "TEAM">("SOLO");
  const [registrationMode, setRegistrationMode] = useState<
    "OPEN_SIGNUP" | "MANUAL_ONLY"
  >("OPEN_SIGNUP");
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

  const [stageFormat, setStageFormat] = useState<StageFormat>("SWISS");
  const [maxRounds, setMaxRounds] = useState(4);
  const [maxParticipants, setMaxParticipants] = useState("");
  const [bestOf, setBestOf] = useState(3);

  const [isAtomic, setIsAtomic] = useState(false);
  const [roundDurationMinutes, setRoundDurationMinutes] = useState(1440);
  const [autoAdvanceRound, setAutoAdvanceRound] = useState(false);
  const [chatEnabled, setChatEnabled] = useState(true);

  const [teamMatchSize, setTeamMatchSize] = useState(6);
  const [teamMaxRosterSize, setTeamMaxRosterSize] = useState(10);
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

  function applyPreset(preset: "atomic" | "community" | "hybrid_team") {
    if (preset === "atomic") {
      setMode("SOLO");
      setIsHybridFormat(false);
      setIsAtomic(true);
      setRegistrationMode("OPEN_SIGNUP");
      setRoundDurationMinutes(25);
      setAutoAdvanceRound(true);
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("FIXED_TOURNAMENT");
      setStageFormat("SWISS");
      setMaxRounds(4);
    } else if (preset === "community") {
      setMode("SOLO");
      setIsHybridFormat(false);
      setIsAtomic(false);
      setRegistrationMode("OPEN_SIGNUP");
      setRoundDurationMinutes(4320); // 3 dias
      setAutoAdvanceRound(false);
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("FIXED_TOURNAMENT");
      setStageFormat("SWISS");
      setMaxRounds(5);
    } else {
      setMode("TEAM");
      setIsHybridFormat(true);
      setIsAtomic(false);
      setRegistrationMode("OPEN_SIGNUP");
      setRoundDurationMinutes(10080); // 1 semana
      setAutoAdvanceRound(false);
      setChatEnabled(true);
      setRequireShowSix(true);
      setShowSixLockPolicy("PER_ROUND");
      setTeamMatchSize(6);
      setTeamMaxRosterSize(10);
      setStageFormat("SWISS");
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
    setSubmitting(true);

    try {
      const res = await fetch("/api/tournaments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          mode,
          registrationMode: isAtomic ? "OPEN_SIGNUP" : registrationMode,
          maxParticipants: maxParticipants ? Number(maxParticipants) : null,
          bestOf,
          battleFormat,
          isHybridFormat: mode === "TEAM" && isHybridFormat,
          allowMegas,
          maxMegasPerTeam: allowMegas ? 1 : 0,
          requireShowSix,
          showSixVisibility,
          showSixLockPolicy,
          isAtomic,
          roundDurationMinutes,
          autoAdvanceRound: isAtomic ? true : autoAdvanceRound,
          chatEnabled,
          stageFormat,
          maxRounds: stageFormat === "SWISS" ? maxRounds : null,
          teamMatchSize: mode === "TEAM" ? teamMatchSize : null,
          teamMaxRosterSize: mode === "TEAM" ? teamMaxRosterSize : null,
          teamLineupMode: mode === "TEAM" ? "CAPTAIN" : null,
          boardConfigs: mode === "TEAM" && isHybridFormat ? boards : undefined,
          openImmediately: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Não foi possível criar o torneio.");
        return;
      }

      router.push(`/tournaments/${data.tournament.slug}`);
    } catch {
      setError("Erro de conexão ao criar o torneio.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-4xl px-4 py-8 space-y-6">
        <header className="border-b border-zinc-800 pb-5">
          <Link
            href="/tournaments"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Voltar para Torneios
          </Link>
          <h1 className="mt-1 text-2xl font-bold">Criar Novo Torneio</h1>
          <p className="text-sm text-zinc-400">
            Use um modelo pronto ou personalize todas as regras do campeonato.
          </p>
        </header>

        {/* PRESETS RÁPIDOS */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => applyPreset("atomic")}
            className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-left hover:border-amber-400"
          >
            <p className="text-sm font-bold text-amber-200">⚡ Atômico (25 min)</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Solo, avanço automático, conta obrigatória e chat ao vivo.
            </p>
          </button>
          <button
            type="button"
            onClick={() => applyPreset("community")}
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-left hover:border-emerald-400"
          >
            <p className="text-sm font-bold text-emerald-200">🏆 Comunitário (3 dias)</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Suíço tradicional com Show 6 fixo e prazo confortável por rodada.
            </p>
          </button>
          <button
            type="button"
            onClick={() => applyPreset("hybrid_team")}
            className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-left hover:border-sky-400"
          >
            <p className="text-sm font-bold text-sky-200">🛡️ Equipes Híbrido 6x6</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              1 Master, 2 Ultra e 3 Great por confronto, prazo de 1 semana.
            </p>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
              1. Identidade e Formato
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
                  Chaveamento (Fase 1)
                </label>
                <select
                  value={stageFormat}
                  onChange={(e) => setStageFormat(e.target.value as StageFormat)}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="SWISS">Sistema Suíço</option>
                  <option value="SINGLE_ELIMINATION">Eliminação Simples</option>
                  <option value="DOUBLE_ELIMINATION">Dupla Eliminação</option>
                  <option value="ROUND_ROBIN">Round Robin (Todos x Todos)</option>
                  <option value="DOUBLE_ELIM_GROUPS">Grupos Dupla Eliminação</option>
                </select>
              </div>
            </div>

            <div
              className={`grid grid-cols-1 gap-4 ${
                stageFormat === "SWISS"
                  ? "sm:grid-cols-2 lg:grid-cols-4"
                  : "sm:grid-cols-3"
              }`}
            >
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

              {stageFormat === "SWISS" && (
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Limite de Rodadas (Suíço)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={maxRounds}
                    onChange={(e) => setMaxRounds(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
              )}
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
                    <span>Formato Híbrido (definir liga de cada mesa)</span>
                  </label>

                  <div className="flex items-center gap-3 text-xs">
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
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
              2. Regras de Show 6, Megas e Tempo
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
                      setRoundDurationMinutes(25);
                      setAutoAdvanceRound(true);
                      setChatEnabled(true);
                    }
                  }}
                  className="h-4 w-4 accent-amber-500"
                />
                <span>Modo Atômico (rápido + avanço automático)</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={chatEnabled}
                  onChange={(e) => setChatEnabled(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Ativar chat ao vivo do torneio (retido por 7 dias)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400">
                  Tempo por Rodada
                </label>
                <select
                  value={roundDurationMinutes}
                  onChange={(e) => setRoundDurationMinutes(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value={20}>20 minutos (Atômico)</option>
                  <option value={25}>25 minutos (Atômico padrão)</option>
                  <option value={1440}>1 dia (24h)</option>
                  <option value={4320}>3 dias</option>
                  <option value={10080}>1 semana</option>
                </select>
              </div>

              {requireShowSix && (
                <>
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
                </>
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