"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { CatalogMove, CatalogSpecies } from "./ShowSixBuilder";
import { ShowSixTeamCard, type TeamCardSlot } from "./ShowSixTeamCard";
import { formatFriendCode } from "@/lib/auth/nick";
import { BATTLE_FORMAT_LABELS } from "@/lib/tournament-constants";

export interface MatchModalSide {
  displayNick: string;
  friendCode: string | null;
  isMe: boolean;
  hasShowSix: boolean;
  showSixSlots: TeamCardSlot[] | null;
}

export interface MatchDetailModalData {
  kind: "SOLO" | "SUBMATCH";
  matchId: string;
  subMatchId?: string;
  boardNumber?: number;
  title: string;
  subtitle?: string;
  battleFormat?: string;
  deadlineAt: string | null;
  status: string;
  resolution?: string | null;
  scoreA: number;
  scoreB: number;
  winnerSide: "A" | "B" | null;
  reportedScoreAByA: number | null;
  reportedScoreBByA: number | null;
  reportedScoreAByB: number | null;
  reportedScoreBByB: number | null;
  sideA: MatchModalSide;
  sideB: MatchModalSide;
  canReportPlayer: boolean;
  canAdminSet: boolean;
  canSelectShowSix: boolean;
}

interface SavedTeamOption {
  id: string;
  name: string;
  battleFormat: string;
}

interface MatchDetailModalProps {
  slug: string;
  bestOf: number;
  requireShowSix: boolean;
  showSixLockPolicy: string;
  showSixVisibility: string;
  catalog: {
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null;
  data: MatchDetailModalData | null;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

function getStatusBanner(status: string, resolution?: string | null) {
  if (resolution === "VOIDED") {
    return {
      label: "Anulada por prazo",
      cls: "border-zinc-700 bg-zinc-800/80 text-zinc-300",
    };
  }
  if (resolution === "TIMEOUT_WO") {
    return {
      label: "W.O. (Prazo)",
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    };
  }
  if (resolution === "DISQUALIFICATION") {
    return {
      label: "W.O. (DQ)",
      cls: "border-red-500/40 bg-red-500/15 text-red-300",
    };
  }
  if (status === "BYE") {
    return {
      label: "BYE",
      cls: "border-zinc-700 bg-zinc-800 text-zinc-300",
    };
  }
  if (status === "COMPLETED") {
    return {
      label: "✔ Finalizada",
      cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    };
  }
  if (status === "DISPUTED") {
    return {
      label: "⚠ Em disputa",
      cls: "border-red-500/45 bg-red-500/15 text-red-300",
    };
  }
  if (status === "AWAITING_CONFIRMATION") {
    return {
      label: "Aguardando confirmação",
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    };
  }
  return {
    label: "A jogar",
    cls: "border-zinc-700 bg-zinc-800/70 text-zinc-300",
  };
}

export function MatchDetailModal({
  slug,
  bestOf,
  requireShowSix,
  showSixLockPolicy,
  showSixVisibility,
  catalog,
  data,
  onClose,
  onUpdated,
}: MatchDetailModalProps) {
  const defaultWin = Math.floor(bestOf / 2) + 1;

  const [scoreA, setScoreA] = useState(String(defaultWin));
  const [scoreB, setScoreB] = useState("0");
  const [savedTeams, setSavedTeams] = useState<SavedTeamOption[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const speciesMap = useMemo(
    () => new Map((catalog?.species ?? []).map((s) => [s.id, s])),
    [catalog]
  );

  // Atalhos rápidos de placar válidos para a série (ex.: Bo3 → 2-0, 2-1, 1-2, 0-2)
  const quickScores = useMemo(() => {
    const list: Array<{ a: number; b: number }> = [];
    for (let lose = 0; lose < defaultWin; lose++) {
      list.push({ a: defaultWin, b: lose });
    }
    for (let lose = defaultWin - 1; lose >= 0; lose--) {
      list.push({ a: lose, b: defaultWin });
    }
    return list;
  }, [defaultWin]);

  useEffect(() => {
    if (!data) return;
    setFeedback(null);
    if (data.status === "COMPLETED" && data.resolution !== "VOIDED") {
      setScoreA(String(data.scoreA));
      setScoreB(String(data.scoreB));
    } else if (data.sideB.isMe && !data.sideA.isMe) {
      setScoreA("0");
      setScoreB(String(defaultWin));
    } else {
      setScoreA(String(defaultWin));
      setScoreB("0");
    }
  }, [data, defaultWin]);

  // Carrega times salvos do usuário somente se ele puder registrar/trocar Show 6 neste match
  useEffect(() => {
    if (!data || !requireShowSix || !data.canSelectShowSix) return;
    let active = true;
    setLoadingTeams(true);
    fetch("/api/teams")
      .then((r) => (r.ok ? r.json() : { teams: [] }))
      .then((json) => {
        if (!active) return;
        const list: SavedTeamOption[] = json.teams ?? [];
        // Ordena colocando primeiro os times da mesma modalidade da mesa
        const sorted = [...list].sort((a, b) => {
          const aMatch = data.battleFormat && a.battleFormat === data.battleFormat ? 0 : 1;
          const bMatch = data.battleFormat && b.battleFormat === data.battleFormat ? 0 : 1;
          return aMatch - bMatch;
        });
        setSavedTeams(sorted);
        if (sorted.length > 0) {
          setSelectedTeamId((prev) =>
            sorted.some((t) => t.id === prev) ? prev : sorted[0].id
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingTeams(false);
      });
    return () => {
      active = false;
    };
  }, [data, requireShowSix]);

  // Fecha no ESC
  useEffect(() => {
    if (!data) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [data, onClose]);

  if (!data) return null;

  const badge = getStatusBanner(data.status, data.resolution);
  const viewerIsPlayer = data.sideA.isMe || data.sideB.isMe;
  const mySide = data.sideA.isMe ? data.sideA : data.sideB.isMe ? data.sideB : null;

  async function handleCopyFriendCode(key: string, digits: string) {
    try {
      await navigator.clipboard.writeText(digits);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignora
    }
  }

  async function handleSaveShowSix() {
    if (!data || !selectedTeamId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/show-six`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          savedShowSixId: selectedTeamId,
          matchId: data.kind === "SOLO" ? data.matchId : undefined,
          subMatchId: data.kind === "SUBMATCH" ? data.subMatchId : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error ?? "Não foi possível registrar o time.",
        });
        return;
      }
      setFeedback({
        type: "ok",
        text: json.message ?? "Time Show 6 registrado!",
      });
      await onUpdated();
    } catch {
      setFeedback({ type: "err", text: "Erro de conexão ao salvar o time." });
    } finally {
      setBusy(false);
    }
  }

  async function handleReportScore(asAdmin: boolean) {
    if (!data) return;
    setBusy(true);
    setFeedback(null);
    try {
      const url =
        data.kind === "SUBMATCH" && data.subMatchId
          ? `/api/tournaments/${slug}/matches/${data.matchId}/submatches/${data.subMatchId}/report`
          : `/api/tournaments/${slug}/matches/${data.matchId}/report`;

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scoreA: Number(scoreA),
          scoreB: Number(scoreB),
          asAdmin,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error ?? "Erro ao reportar placar.",
        });
        return;
      }
      setFeedback({
        type: "ok",
        text: json.message ?? "Placar enviado com sucesso!",
      });
      await onUpdated();
    } catch {
      setFeedback({ type: "err", text: "Erro de conexão ao reportar placar." });
    } finally {
      setBusy(false);
    }
  }

  const renderShowSixSide = (side: MatchModalSide, isOpponentOfMe: boolean) => {
    if (side.showSixSlots && catalog) {
      return (
        <ShowSixTeamCard
          slots={side.showSixSlots}
          speciesMap={speciesMap}
          movesMap={catalog.moves}
          compact
        />
      );
    }

    if (!side.hasShowSix) {
      return (
        <p className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-3 text-center text-[11px] text-zinc-500">
          {side.isMe
            ? "Você ainda não registrou seu Show 6 para este confronto."
            : `${side.displayNick} ainda não enviou o Show 6.`}
        </p>
      );
    }

    if (
      isOpponentOfMe &&
      showSixLockPolicy === "PER_ROUND" &&
      mySide &&
      !mySide.hasShowSix
    ) {
      return (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-center text-[11px] text-amber-200">
          🔒 {side.displayNick} já enviou o time. Registre o seu Show 6 abaixo para revelar o do adversário.
        </p>
      );
    }

    return (
      <p className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-center text-[11px] text-zinc-500">
        🔒 Time visível apenas para os jogadores deste confronto
        {showSixVisibility === "PUBLIC" ? " após o início." : "."}
      </p>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOPO DO MODAL */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 bg-zinc-900/90 px-4 py-3.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-zinc-100">
                {data.title}
              </h2>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
              >
                {badge.label}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
              {data.subtitle && <span>{data.subtitle}</span>}
              {data.deadlineAt && (
                <span>
                  · Prazo: {new Date(data.deadlineAt).toLocaleString("pt-BR")}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela do confronto"
            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:border-zinc-500 hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* CORPO ROLÁVEL */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 [color-scheme:dark]">
          {/* PLACAR CENTRAL + CÓDIGOS DE AMIZADE */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="min-w-0 space-y-1">
              <p
                className={`truncate text-sm sm:text-base font-bold ${
                  data.winnerSide === "A"
                    ? "text-emerald-300"
                    : "text-zinc-100"
                }`}
              >
                {data.sideA.displayNick}
                {data.sideA.isMe && (
                  <span className="ml-1.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    Você
                  </span>
                )}
              </p>
              {data.sideA.friendCode && (
                <button
                  type="button"
                  onClick={() =>
                    handleCopyFriendCode("A", data.sideA.friendCode!)
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-200"
                >
                  {copiedKey === "A"
                    ? "✔ Copiado!"
                    : `📋 ${formatFriendCode(data.sideA.friendCode)}`}
                </button>
              )}
            </div>

            <div className="text-center px-2">
              <div className="font-mono text-2xl sm:text-3xl font-black tracking-tight text-zinc-100">
                {data.resolution === "VOIDED"
                  ? "— × —"
                  : `${data.scoreA} × ${data.scoreB}`}
              </div>
              <p className="text-[10px] text-zinc-500 uppercase">
                Melhor de {bestOf}
              </p>
            </div>

            <div className="min-w-0 text-right space-y-1">
              <p
                className={`truncate text-sm sm:text-base font-bold ${
                  data.winnerSide === "B"
                    ? "text-emerald-300"
                    : "text-zinc-100"
                }`}
              >
                {data.sideB.isMe && (
                  <span className="mr-1.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    Você
                  </span>
                )}
                {data.sideB.displayNick}
              </p>
              {data.sideB.friendCode && (
                <button
                  type="button"
                  onClick={() =>
                    handleCopyFriendCode("B", data.sideB.friendCode!)
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-200"
                >
                  {copiedKey === "B"
                    ? "✔ Copiado!"
                    : `📋 ${formatFriendCode(data.sideB.friendCode)}`}
                </button>
              )}
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                feedback.type === "ok"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : "border-red-500/40 bg-red-500/10 text-red-300"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* SELETOR DE TIME SHOW 6 DIRETO NO MATCH */}
          {requireShowSix && data.canSelectShowSix && (
            <section className="rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.06] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Registrar / Trocar seu Time Show 6
                </h3>
                {data.battleFormat && (
                  <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300">
                    Modalidade:{" "}
                    {BATTLE_FORMAT_LABELS[data.battleFormat] ?? data.battleFormat}
                  </span>
                )}
              </div>

              {loadingTeams ? (
                <p className="text-xs text-zinc-400">
                  Carregando seus times salvos...
                </p>
              ) : savedTeams.length === 0 ? (
                <p className="text-xs text-amber-200">
                  Você ainda não tem times salvos.{" "}
                  <Link href="/teams" className="underline font-semibold">
                    Criar um Time Show 6 →
                  </Link>
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedTeamId}
                    onChange={(e) => setSelectedTeamId(e.target.value)}
                    className="flex-1 min-w-52 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {savedTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} (
                        {BATTLE_FORMAT_LABELS[t.battleFormat] ?? t.battleFormat})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || !selectedTeamId}
                    onClick={handleSaveShowSix}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    {busy ? "Salvando..." : "Usar este Time"}
                  </button>
                </div>
              )}
              <p className="text-[11px] text-zinc-400">
                Você pode alterar seu time até o primeiro reporte de resultado deste confronto.
              </p>
            </section>
          )}

          {/* TIMES SHOW 6 DE AMBOS OS LADOS */}
          {requireShowSix && (
            <section className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Times Show 6 do Confronto
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-zinc-200">
                    {data.sideA.displayNick}
                  </p>
                  {renderShowSixSide(data.sideA, data.sideB.isMe)}
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-zinc-200">
                    {data.sideB.displayNick}
                  </p>
                  {renderShowSixSide(data.sideB, data.sideA.isMe)}
                </div>
              </div>
            </section>
          )}

          {/* STATUS DE REPORTES PARCIAIS / DISPUTA */}
          {(data.reportedScoreAByA !== null ||
            data.reportedScoreAByB !== null) &&
            data.status !== "COMPLETED" && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100 space-y-1">
                <p className="font-semibold">
                  {data.status === "DISPUTED"
                    ? "⚠ Placares divergentes — aguardando análise do administrador."
                    : "⏳ Aguardando confirmação do adversário (se o prazo expirar, o reporte único será validado automaticamente)."}
                </p>
                <div className="flex flex-wrap gap-4 text-[11px] text-amber-200/90">
                  {data.reportedScoreAByA !== null && (
                    <span>
                      {data.sideA.displayNick} reportou:{" "}
                      <strong>
                        {data.reportedScoreAByA} × {data.reportedScoreBByA}
                      </strong>
                    </span>
                  )}
                  {data.reportedScoreAByB !== null && (
                    <span>
                      {data.sideB.displayNick} reportou:{" "}
                      <strong>
                        {data.reportedScoreAByB} × {data.reportedScoreBByB}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            )}

          {/* REPORTE DE PLACAR */}
          {(data.canReportPlayer || data.canAdminSet) && (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                  Reportar Resultado
                </h3>
                <span className="text-[11px] text-zinc-500">
                  {data.sideA.displayNick} × {data.sideB.displayNick}
                </span>
              </div>

              {/* Atalhos rápidos */}
              <div className="flex flex-wrap gap-1.5">
                {quickScores.map((qs) => {
                  const active =
                    Number(scoreA) === qs.a && Number(scoreB) === qs.b;
                  return (
                    <button
                      key={`${qs.a}-${qs.b}`}
                      type="button"
                      onClick={() => {
                        setScoreA(String(qs.a));
                        setScoreB(String(qs.b));
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-mono font-bold transition ${
                        active
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                          : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-500"
                      }`}
                    >
                      {qs.a} – {qs.b}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={bestOf}
                  value={scoreA}
                  onChange={(e) => setScoreA(e.target.value)}
                  aria-label="Placar lado A"
                  className="w-16 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-center font-mono text-sm font-bold"
                />
                <span className="text-xs text-zinc-500 font-bold">×</span>
                <input
                  type="number"
                  min={0}
                  max={bestOf}
                  value={scoreB}
                  onChange={(e) => setScoreB(e.target.value)}
                  aria-label="Placar lado B"
                  className="w-16 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-center font-mono text-sm font-bold"
                />

                {data.canReportPlayer && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReportScore(false)}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    {busy ? "Enviando..." : "Reportar Placar"}
                  </button>
                )}

                {data.canAdminSet && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReportScore(true)}
                    className="rounded-xl border border-amber-400/50 bg-amber-400/15 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40"
                  >
                    {busy ? "Salvando..." : "Confirmar (Admin)"}
                  </button>
                )}
              </div>

              {viewerIsPlayer && (
                <p className="text-[11px] text-zinc-500">
                  Se ambos reportarem o mesmo placar, o resultado é validado imediatamente. Se apenas você reportar antes do fim do prazo, seu placar é validado automaticamente.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}