"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CatalogMove, CatalogSpecies } from "./ShowSixBuilder";
import { ShowSixTeamCard, type TeamCardSlot } from "./ShowSixTeamCard";
import { STAGE_FORMAT_LABELS } from "@/lib/tournament-constants";
import { SquadSubMatchPanel } from "./SquadSubMatchPanel";
import { CountryBadge } from "./CountryBadge";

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
  scoreA: number;
  scoreB: number;
  winnerId: string | null;
  deadlineAt: string | null;
  reportedScoreAByA: number | null;
  reportedScoreBByA: number | null;
  reportedScoreAByB: number | null;
  reportedScoreBByB: number | null;
  adminOverride: boolean;
  participantA: MatchParty | null;
  participantB: MatchParty | null;
}

interface StandingItem {
  participantId: string;
  displayNick: string;
  countryCode?: string | null;
  groupNumber: number | null;
  played: number;
  wins: number;
  losses: number;
  matchPoints: number;
  gameDiff: number;
  sonnebornBerger: number;
  owp: number;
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
  matches: MatchItem[];
  standings: StandingItem[];
  countryCode?: string | null;
}

interface TournamentBracketPanelProps {
  slug: string;
  bestOf: number;
  tournamentStatus: string;
  tournamentMode?: string;
  isAdmin: boolean;
  catalog: {
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null;
  onTournamentUpdated?: () => void;
}

const MATCH_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  SCHEDULED: { label: "A jogar", cls: "bg-zinc-800 text-zinc-300" },
  IN_PROGRESS: { label: "Em jogo", cls: "bg-sky-500/20 text-sky-300" },
  AWAITING_CONFIRMATION: {
    label: "Aguardando confirmação",
    cls: "bg-amber-500/20 text-amber-200",
  },
  DISPUTED: { label: "⚠ Em disputa", cls: "bg-red-500/20 text-red-300" },
  COMPLETED: { label: "✔ Finalizada", cls: "bg-emerald-500/20 text-emerald-300" },
  BYE: { label: "BYE", cls: "bg-zinc-800 text-zinc-400" },
};

export function TournamentBracketPanel({
  slug,
  bestOf,
  tournamentStatus,
  tournamentMode = "SOLO",
  isAdmin,
  catalog,
  onTournamentUpdated,
}: TournamentBracketPanelProps) {
  const [stages, setStages] = useState<StageView[]>([]);
  const [myParticipantId, setMyParticipantId] = useState<string | null>(null);
  const [showSixMap, setShowSixMap] = useState<Record<string, TeamCardSlot[]>>(
    {}
  );
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [scoreDrafts, setScoreDrafts] = useState<
    Record<string, { a: string; b: string }>
  >({});
  const [inspectingParticipant, setInspectingParticipant] = useState<{
    id: string;
    nick: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/tournaments/${slug}/matches`);
      if (!res.ok) return;
      const json = await res.json();
      setStages(json.stages ?? []);
      setMyParticipantId(json.myParticipantId ?? null);
      setShowSixMap(json.showSixByParticipantId ?? {});
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  const speciesMap = useMemo(
    () => new Map((catalog?.species ?? []).map((s) => [s.id, s])),
    [catalog]
  );

  async function handleStageAction(action: "generate_next" | "finalize_tournament") {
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
      if (action === "finalize_tournament") onTournamentUpdated?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleReportScore(matchId: string, asAdmin: boolean) {
    const draft = scoreDrafts[matchId] ?? { a: "2", b: "0" };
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
        setNotice({ type: "err", text: json.error ?? "Erro ao reportar placar." });
        return;
      }
      setNotice({ type: "ok", text: json.message ?? "Placar enviado!" });
      await loadMatches();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 text-center text-sm text-zinc-400">
        Carregando chaves e classificação...
      </div>
    );
  }

  const currentStage = stages[activeStageIdx] ?? stages[0];
  if (!currentStage) return null;

  const roundsMap: Record<number, MatchItem[]> = {};
  for (const m of currentStage.matches) {
    if (!roundsMap[m.roundNumber]) roundsMap[m.roundNumber] = [];
    roundsMap[m.roundNumber].push(m);
  }
  const roundNumbers = Object.keys(roundsMap)
    .map(Number)
    .sort((a, b) => b - a); // Rodada mais recente no topo

  const defaultWin = Math.floor(bestOf / 2) + 1;

  return (
    <section className="space-y-6">
      {/* BARRA DE FASES + AÇÕES DE CHAVEAMENTO DO ADMIN */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {stages.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setActiveStageIdx(idx)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                idx === activeStageIdx
                  ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                  : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Fase {st.order}: {st.name}
            </button>
          ))}
        </div>

        {isAdmin && tournamentStatus === "IN_PROGRESS" && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleStageAction("generate_next")}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              Gerar Próxima Rodada / Avançar Fase
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleStageAction("finalize_tournament")}
              className="rounded-xl border border-sky-400/50 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
            >
              🏆 Finalizar e Premiar (1º–4º)
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            notice.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-red-500/40 bg-red-500/10 text-red-300"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* MODAL INLINE PARA VER SHOW 6 DO ADVERSÁRIO */}
      {inspectingParticipant && catalog && showSixMap[inspectingParticipant.id] && (
        <div className="rounded-2xl border border-emerald-500/40 bg-zinc-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-emerald-300">
              Show 6 de {inspectingParticipant.nick}
            </h3>
            <button
              type="button"
              onClick={() => setInspectingParticipant(null)}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Fechar ✕
            </button>
          </div>
          <ShowSixTeamCard
            slots={showSixMap[inspectingParticipant.id]}
            speciesMap={speciesMap}
            movesMap={catalog.moves}
            compact
          />
        </div>
      )}

      {/* CONFRONTOS POR RODADA */}
      <div className="space-y-4">
        <h2 className="text-base font-bold">
          Confrontos — {currentStage.name} (
          {STAGE_FORMAT_LABELS[currentStage.format] ?? currentStage.format})
        </h2>

        {roundNumbers.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
            Nenhuma rodada gerada para esta fase ainda.
          </p>
        ) : (
          roundNumbers.map((roundNum) => (
            <div
              key={roundNum}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-emerald-300">
                  Rodada {roundNum}
                </h3>
                {roundsMap[roundNum][0]?.deadlineAt && (
                  <span className="text-xs text-zinc-400">
                    Prazo:{" "}
                    {new Date(
                      roundsMap[roundNum][0].deadlineAt!
                    ).toLocaleString("pt-BR")}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {roundsMap[roundNum].map((m) => {
                  const badge =
                    MATCH_STATUS_BADGE[m.status] ?? MATCH_STATUS_BADGE.SCHEDULED;
                  const isMyMatch =
                    myParticipantId !== null &&
                    (m.participantA?.id === myParticipantId ||
                      m.participantB?.id === myParticipantId);
                  const canReportPlayer =
                    isMyMatch &&
                    m.status !== "COMPLETED" &&
                    m.status !== "BYE" &&
                    tournamentStatus === "IN_PROGRESS";
                  const canAdminSet =
                    isAdmin &&
                    m.status !== "BYE" &&
                    m.participantA &&
                    m.participantB &&
                    tournamentStatus === "IN_PROGRESS";

                  const draft = scoreDrafts[m.id] ?? {
                    a: String(m.status === "COMPLETED" ? m.scoreA : defaultWin),
                    b: String(m.status === "COMPLETED" ? m.scoreB : 0),
                  };

                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl border p-3.5 space-y-3 ${
                        isMyMatch
                          ? "border-emerald-500/50 bg-emerald-500/5"
                          : "border-zinc-800 bg-zinc-950/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5">
                          {m.groupNumber && (
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-semibold text-zinc-300">
                              Grupo {m.groupNumber}
                            </span>
                          )}
                          {m.bracketSide !== "SWISS" && m.bracketSide !== "GROUP" && (
                            <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-semibold text-purple-200">
                              {m.bracketSide}
                            </span>
                          )}
                        </div>
                        <span className={`rounded-full px-2 py-0.5 font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>

                      {/* PLACAR DOS PARTICIPANTES */}
                      <div className="space-y-1.5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`truncate font-semibold ${
                                m.winnerId && m.winnerId === m.participantA?.id
                                  ? "text-emerald-300"
                                  : "text-zinc-100"
                              }`}
                            >
                              {m.participantA?.displayNick ?? "A definir"}
                            </span>
                            {m.participantA && showSixMap[m.participantA.id] && (
                              <button
                                type="button"
                                onClick={() =>
                                  setInspectingParticipant({
                                    id: m.participantA!.id,
                                    nick: m.participantA!.displayNick,
                                  })
                                }
                                className="text-[10px] text-emerald-400 hover:underline shrink-0"
                              >
                                [Show 6]
                              </button>
                            )}
                          </div>
                          <span className="font-mono font-bold text-base">
                            {m.scoreA}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`truncate font-semibold ${
                                m.winnerId && m.winnerId === m.participantB?.id
                                  ? "text-emerald-300"
                                  : "text-zinc-100"
                              }`}
                            >
                              {m.participantB?.displayNick ??
                                (m.status === "BYE" ? "BYE (Folga)" : "A definir")}
                            </span>
                            {m.participantB && showSixMap[m.participantB.id] && (
                              <button
                                type="button"
                                onClick={() =>
                                  setInspectingParticipant({
                                    id: m.participantB!.id,
                                    nick: m.participantB!.displayNick,
                                  })
                                }
                                className="text-[10px] text-emerald-400 hover:underline shrink-0"
                              >
                                [Show 6]
                              </button>
                            )}
                          </div>
                          <span className="font-mono font-bold text-base">
                            {m.status === "BYE" ? "—" : m.scoreB}
                          </span>
                        </div>
                      </div>

                      {/* STATUS DE REPORTE PARCIAL / DISPUTA */}
                      {(m.status === "AWAITING_CONFIRMATION" ||
                        m.status === "DISPUTED") && (
                        <div className="text-[11px] text-zinc-400 flex flex-wrap gap-3">
                          {m.reportedScoreAByA !== null && (
                            <span>
                              {m.participantA?.displayNick} reportou:{" "}
                              <strong>
                                {m.reportedScoreAByA}–{m.reportedScoreBByA}
                              </strong>
                            </span>
                          )}
                          {m.reportedScoreAByB !== null && (
                            <span>
                              {m.participantB?.displayNick} reportou:{" "}
                              <strong>
                                {m.reportedScoreAByB}–{m.reportedScoreBByB}
                              </strong>
                            </span>
                          )}
                        </div>
                      )}

                      {/* CONTROLE DE REPORTE */}
                      {(canReportPlayer || canAdminSet) && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-2.5">
                          <input
                            type="number"
                            min={0}
                            max={bestOf}
                            value={draft.a}
                            onChange={(e) =>
                              setScoreDrafts((prev) => ({
                                ...prev,
                                [m.id]: { ...draft, a: e.target.value },
                              }))
                            }
                            aria-label="Placar A"
                            className="w-14 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-center text-xs font-mono"
                          />
                          <span className="text-xs text-zinc-500">×</span>
                          <input
                            type="number"
                            min={0}
                            max={bestOf}
                            value={draft.b}
                            onChange={(e) =>
                              setScoreDrafts((prev) => ({
                                ...prev,
                                [m.id]: { ...draft, b: e.target.value },
                              }))
                            }
                            aria-label="Placar B"
                            className="w-14 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-center text-xs font-mono"
                          />

                          {canReportPlayer && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleReportScore(m.id, false)}
                              className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                            >
                              Reportar
                            </button>
                          )}

                          {canAdminSet && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleReportScore(m.id, true)}
                              className="rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40"
                            >
                              Confirmar (Admin)
                            </button>
                          )}
                        </div>
                      )}
                      {tournamentMode === "TEAM" &&
                        m.participantA &&
                        m.participantB && (
                          <SquadSubMatchPanel
                            isAdmin={isAdmin}
                            slug={slug}
                            matchId={m.id}
                            tournamentStatus={tournamentStatus}
                            onUpdated={loadMatches}
                          />
                        )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* TABELA DE CLASSIFICAÇÃO E DESEMPATES */}
      {currentStage.standings.length > 0 && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3 overflow-x-auto">
          <h2 className="text-base font-bold">
            Classificação — {currentStage.name}
          </h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-zinc-400 uppercase">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">
                  {tournamentMode === "TEAM" ? "Equipe" : "Treinador"}
                  <CountryBadge countryCode={currentStage.countryCode}/>
                </th>
                {currentStage.groupCount && <th className="py-2 pr-3">Grupo</th>}
                <th className="py-2 pr-3">Pts</th>
                <th className="py-2 pr-3">V–D</th>
                <th className="py-2 pr-3">SB</th>
                <th className="py-2 pr-3">OWP</th>
                <th className="py-2">Saldo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {currentStage.standings.map((row, idx) => (
                <tr key={row.participantId} className="text-zinc-200">
                  <td className="py-2 pr-3 font-mono text-zinc-400">
                    {idx + 1}º
                  </td>
                  <td className="py-2 pr-3 font-semibold">{row.displayNick}</td>
                  {currentStage.groupCount && (
                    <td className="py-2 pr-3 text-zinc-400">
                      G{row.groupNumber ?? "—"}
                    </td>
                  )}
                  <td className="py-2 pr-3 font-bold text-emerald-300">
                    {row.matchPoints}
                  </td>
                  <td className="py-2 pr-3 font-mono">
                    {row.wins}–{row.losses}
                  </td>
                  <td className="py-2 pr-3 font-mono text-zinc-300">
                    {row.sonnebornBerger}
                  </td>
                  <td className="py-2 pr-3 font-mono text-zinc-300">
                    {row.owp}%
                  </td>
                  <td className="py-2 font-mono text-zinc-300">
                    {row.gameDiff > 0 ? `+${row.gameDiff}` : row.gameDiff}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}