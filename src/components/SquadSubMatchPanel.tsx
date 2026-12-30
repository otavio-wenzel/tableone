"use client";

import { useCallback, useEffect, useState } from "react";
import { BATTLE_FORMAT_LABELS } from "@/lib/tournament-constants";

interface SubMatchRow {
  id: string;
  boardNumber: number;
  battleFormat: string;
  playerAId: string;
  playerANick: string;
  playerBId: string;
  playerBNick: string;
  scoreA: number;
  scoreB: number;
  winnerPlayerId: string | null;
  status: string;
}

interface SubMatchResponse {
  matchId: string;
  bestOf: number;
  canManageLineup: boolean;
  isAdmin: boolean;
  myPlayerId: string | null;
  boards: Array<{
    boardNumber: number;
    battleFormat: string;
    allowMegas: boolean;
    summary?: string;
  }>;
  rosterA: Array<{ playerId: string; displayNick: string }>;
  rosterB: Array<{ playerId: string; displayNick: string }>;
  subMatches: SubMatchRow[];
}

interface SquadSubMatchPanelProps {
  slug: string;
  matchId: string;
  tournamentStatus: string;
  isAdmin?: boolean;
  onUpdated: () => void;
}

export function SquadSubMatchPanel({
  slug,
  matchId,
  tournamentStatus,
  isAdmin,
  onUpdated,
}: SquadSubMatchPanelProps) {
  const [data, setData] = useState<SubMatchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingLineup, setEditingLineup] = useState(false);
  const [lineupDraft, setLineupDraft] = useState<
    Record<number, { a: string; b: string }>
  >({});
  const [scoreDrafts, setScoreDrafts] = useState<
    Record<string, { a: string; b: string }>
  >({});

  const loadSubMatches = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/matches/${matchId}/submatches`
      );
      if (!res.ok) return;
      const json: SubMatchResponse = await res.json();
      setData(json);

      const initialDraft: Record<number, { a: string; b: string }> = {};
      for (let i = 0; i < json.boards.length; i++) {
        const b = json.boards[i];
        const existing = json.subMatches.find(
          (sm) => sm.boardNumber === b.boardNumber
        );
        initialDraft[b.boardNumber] = {
          a: existing?.playerAId ?? json.rosterA[i]?.playerId ?? "",
          b: existing?.playerBId ?? json.rosterB[i]?.playerId ?? "",
        };
      }
      setLineupDraft(initialDraft);
    } finally {
      setLoading(false);
    }
  }, [slug, matchId]);

  useEffect(() => {
    loadSubMatches();
  }, [loadSubMatches]);

  async function handleAutoLineup() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/matches/${matchId}/submatches`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "auto_lineup" }),
        }
      );
      const json = await res.json();
      setNotice(json.message ?? json.error ?? null);
      if (res.ok) {
        await loadSubMatches();
        onUpdated();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveManualLineup() {
    if (!data) return;
    setBusy(true);
    setNotice(null);
    try {
      const boards = data.boards
        .map((b) => ({
          boardNumber: b.boardNumber,
          playerAId: lineupDraft[b.boardNumber]?.a ?? "",
          playerBId: lineupDraft[b.boardNumber]?.b ?? "",
        }))
        .filter((item) => item.playerAId && item.playerBId);

      const res = await fetch(
        `/api/tournaments/${slug}/matches/${matchId}/submatches`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "set_lineup", boards }),
        }
      );
      const json = await res.json();
      setNotice(json.message ?? json.error ?? null);
      if (res.ok) {
        setEditingLineup(false);
        await loadSubMatches();
        onUpdated();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleReportBoard(subMatchId: string, asAdmin: boolean) {
    if (!data) return;
    const defaultWin = Math.floor(data.bestOf / 2) + 1;
    const draft = scoreDrafts[subMatchId] ?? { a: String(defaultWin), b: "0" };

    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/matches/${matchId}/submatches/${subMatchId}/report`,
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
      setNotice(json.message ?? json.error ?? null);
      if (res.ok) {
        await loadSubMatches();
        onUpdated();
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <p className="text-xs text-zinc-500 pt-2">Carregando mesas do confronto...</p>
    );
  }

  if (!data) return null;

  const defaultWin = Math.floor(data.bestOf / 2) + 1;
  const showAdminOverride = Boolean((isAdmin ?? data.isAdmin) && data.isAdmin);

  const boardSummaryByNum = new Map(
    data.boards.map((b) => [
      b.boardNumber,
      b.summary ?? BATTLE_FORMAT_LABELS[b.battleFormat] ?? b.battleFormat,
    ])
  );

  return (
    <div className="mt-3 border-t border-zinc-800 pt-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-sky-300">
          Mesas Individuais ({data.boards.length}×{data.boards.length})
        </span>

        {data.canManageLineup && tournamentStatus === "IN_PROGRESS" && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={handleAutoLineup}
              className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
            >
              🎲 Escalação Automática
            </button>
            <button
              type="button"
              onClick={() => setEditingLineup((v) => !v)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:border-zinc-500"
            >
              {editingLineup ? "Cancelar" : "✏️ Escalar Mesas"}
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p className="text-[11px] text-emerald-300">{notice}</p>
      )}

      {editingLineup ? (
        <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/80 p-3">
          {data.boards.map((b) => (
            <div
              key={b.boardNumber}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs"
            >
              <span className="sm:col-span-3 font-semibold text-zinc-300">
                boardSummaryByNum.get(b.boardNumber)
              </span>
              <select
                value={lineupDraft[b.boardNumber]?.a ?? ""}
                onChange={(e) =>
                  setLineupDraft((prev) => ({
                    ...prev,
                    [b.boardNumber]: {
                      a: e.target.value,
                      b: prev[b.boardNumber]?.b ?? "",
                    },
                  }))
                }
                className="sm:col-span-4 rounded border border-zinc-700 bg-zinc-950 px-2 py-1"
              >
                <option value="">Titular A...</option>
                {data.rosterA.map((r) => (
                  <option key={r.playerId} value={r.playerId}>
                    {r.displayNick}
                  </option>
                ))}
              </select>
              <span className="sm:col-span-1 text-center text-zinc-500">vs</span>
              <select
                value={lineupDraft[b.boardNumber]?.b ?? ""}
                onChange={(e) =>
                  setLineupDraft((prev) => ({
                    ...prev,
                    [b.boardNumber]: {
                      a: prev[b.boardNumber]?.a ?? "",
                      b: e.target.value,
                    },
                  }))
                }
                className="sm:col-span-4 rounded border border-zinc-700 bg-zinc-950 px-2 py-1"
              >
                <option value="">Titular B...</option>
                {data.rosterB.map((r) => (
                  <option key={r.playerId} value={r.playerId}>
                    {r.displayNick}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveManualLineup}
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950"
            >
              Salvar Escalação
            </button>
          </div>
        </div>
      ) : data.subMatches.length === 0 ? (
        <p className="text-xs text-zinc-500">
          Escalação das mesas ainda não definida.
        </p>
      ) : (
        <div className="space-y-2">
          {data.subMatches.map((sm) => {
            const isMyBoard =
              data.myPlayerId !== null &&
              (sm.playerAId === data.myPlayerId ||
                sm.playerBId === data.myPlayerId);
            const canReport =
              isMyBoard &&
              sm.status !== "COMPLETED" &&
              tournamentStatus === "IN_PROGRESS";
            const draft = scoreDrafts[sm.id] ?? {
              a: String(sm.status === "COMPLETED" ? sm.scoreA : defaultWin),
              b: String(sm.status === "COMPLETED" ? sm.scoreB : 0),
            };

            return (
              <div
                key={sm.id}
                className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                      boardSummaryByNum.get(sm.boardNumber)
                    </span>
                    <span
                      className={
                        sm.winnerPlayerId === sm.playerAId
                          ? "font-bold text-emerald-300"
                          : "text-zinc-200"
                      }
                    >
                      {sm.playerANick}
                    </span>
                    <span className="font-mono font-bold text-zinc-100">
                      {sm.scoreA}–{sm.scoreB}
                    </span>
                    <span
                      className={
                        sm.winnerPlayerId === sm.playerBId
                          ? "font-bold text-emerald-300"
                          : "text-zinc-200"
                      }
                    >
                      {sm.playerBNick}
                    </span>
                  </div>
                  <span className="text-[10px] text-zinc-400">{sm.status}</span>
                </div>

                {(canReport || (showAdminOverride && tournamentStatus === "IN_PROGRESS")) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={data.bestOf}
                      value={draft.a}
                      onChange={(e) =>
                        setScoreDrafts((prev) => ({
                          ...prev,
                          [sm.id]: { ...draft, a: e.target.value },
                        }))
                      }
                      className="w-12 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-center font-mono"
                    />
                    <span className="text-zinc-500">×</span>
                    <input
                      type="number"
                      min={0}
                      max={data.bestOf}
                      value={draft.b}
                      onChange={(e) =>
                        setScoreDrafts((prev) => ({
                          ...prev,
                          [sm.id]: { ...draft, b: e.target.value },
                        }))
                      }
                      className="w-12 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-center font-mono"
                    />
                    {canReport && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReportBoard(sm.id, false)}
                        className="rounded bg-emerald-500 px-2.5 py-0.5 font-semibold text-zinc-950"
                      >
                        Reportar
                      </button>
                    )}
                    {showAdminOverride && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReportBoard(sm.id, true)}
                        className="rounded border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 font-semibold text-amber-200"
                      >
                        Admin
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}