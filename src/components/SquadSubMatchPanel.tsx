"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BATTLE_FORMAT_LABELS } from "@/lib/tournament-constants";
import type { BattleFormatCode } from "@/lib/battle-formats";
import type { CatalogMove, CatalogSpecies } from "./ShowSixBuilder";
import type { TeamCardSlot } from "./ShowSixTeamCard";
import {
  MatchDetailModal,
  type MatchDetailModalData,
} from "./MatchDetailModal";

interface BoardInfo {
  boardNumber: number;
  isTiebreaker?: boolean;
  battleFormat: BattleFormatCode;
  allowMegas: boolean;
  maxMegasPerTeam?: number;
  allowedTags?: string[];
  bannedTags?: string[];
  summary: string;
}

interface RosterMemberItem {
  playerId: string;
  displayNick: string;
  totalFixedShowSixCount?: number;
  eligibleBoardNumbers?: number[];
}

interface SubMatchRow {
  id: string;
  boardNumber: number;
  battleFormat: BattleFormatCode;
  playerAId: string | null;
  playerANick: string | null;
  playerAFriendCode: string | null;
  playerBId: string | null;
  playerBNick: string | null;
  playerBFriendCode: string | null;
  scoreA: number;
  scoreB: number;
  winnerPlayerId: string | null;
  status: string;
  resolution?: string | null;
  revealReadyA?: boolean;
  revealReadyB?: boolean;
  teamsRevealedAt?: string | null;
  reportedScoreAByA: number | null;
  reportedScoreBByA: number | null;
  reportedScoreAByB: number | null;
  reportedScoreBByB: number | null;
  hasShowSixA: boolean;
  hasShowSixB: boolean;
}

interface SubMatchResponse {
  matchId: string;
  stageOrder: number;
  roundNumber: number;
  deadlineAt: string | null;
  bestOf: number;
  requireShowSix: boolean;
  showSixLockPolicy: string;
  showSixVisibility: string;
  teamAName: string;
  teamBName: string;
  canManageLineup: boolean;
  canEditSideA: boolean;
  canEditSideB: boolean;
  isSquadManagerA: boolean;
  isSquadManagerB: boolean;
  lineupLockedForSquads: boolean;
  baseBoardCount: number;
  openTiebreakerBoardNumbers: number[];
  canEditTiebreakerSideA: boolean;
  canEditTiebreakerSideB: boolean;
  usedPlayerIdsA: string[];
  usedPlayerIdsB: string[];
  lockedByOtherSideForA?: string[];
  lockedByOtherSideForB?: string[];
  isAdmin: boolean;
  myPlayerId: string | null;
  boards: BoardInfo[];
  rosterA: RosterMemberItem[];
  rosterB: RosterMemberItem[];
  showSixByBoardPlayer: Record<string, TeamCardSlot[]>;
  subMatches: SubMatchRow[];
}

interface SquadSubMatchPanelProps {
  slug: string;
  matchId: string;
  tournamentStatus: string;
  isAdmin?: boolean;
  catalog: {
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null;
  onUpdated: () => Promise<void> | void;
}

function getBoardBadge(status: string, resolution?: string | null) {
  if (resolution === "VOIDED") {
    return { label: "Anulada", cls: "bg-zinc-800 text-zinc-400" };
  }
  if (resolution === "WALKOVER") {
    return { label: "W.O.", cls: "bg-amber-500/20 text-amber-200" };
  }
  if (resolution === "TIMEOUT_WO") {
    return { label: "W.O. Prazo", cls: "bg-amber-500/20 text-amber-200" };
  }
  if (resolution === "DISQUALIFICATION") {
    return { label: "W.O. (DQ)", cls: "bg-red-500/20 text-red-300" };
  }
  if (status === "COMPLETED") {
    return { label: "✔ Finalizada", cls: "bg-emerald-500/20 text-emerald-300" };
  }
  if (status === "DISPUTED") {
    return { label: "⚠ Disputa", cls: "bg-red-500/20 text-red-300" };
  }
  if (status === "AWAITING_CONFIRMATION") {
    return { label: "Aguardando", cls: "bg-amber-500/20 text-amber-200" };
  }
  return { label: "A jogar", cls: "bg-zinc-800 text-zinc-300" };
}

export function SquadSubMatchPanel({
  slug,
  matchId,
  tournamentStatus,
  isAdmin,
  catalog,
  onUpdated,
}: SquadSubMatchPanelProps) {
  const [data, setData] = useState<SubMatchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [editingSide, setEditingSide] = useState<"A" | "B" | null>(null);
  const [editingTiebreakerOnly, setEditingTiebreakerOnly] = useState(false);
  const [sideDraft, setSideDraft] = useState<Record<number, string>>({});
  const [activeSubMatchId, setActiveSubMatchId] = useState<string | null>(null);

  const loadSubMatches = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/matches/${matchId}/submatches`
      );
      if (!res.ok) return;
      const json: SubMatchResponse = await res.json();
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [slug, matchId]);

  useEffect(() => {
    loadSubMatches();
  }, [loadSubMatches]);

  const showAdminControls = Boolean((isAdmin ?? data?.isAdmin) && data?.isAdmin);

  const boardByNum = useMemo(() => {
    const map = new Map<number, BoardInfo>();
    for (const b of data?.boards ?? []) map.set(b.boardNumber, b);
    return map;
  }, [data?.boards]);

  const subMatchByBoard = useMemo(() => {
    const map = new Map<number, SubMatchRow>();
    for (const sm of data?.subMatches ?? []) map.set(sm.boardNumber, sm);
    return map;
  }, [data?.subMatches]);

  function openSideEditor(side: "A" | "B", tiebreakerOnly: boolean) {
    if (!data) return;
    const targetBoards = tiebreakerOnly
      ? data.boards.filter((b) =>
          data.openTiebreakerBoardNumbers.includes(b.boardNumber)
        )
      : data.boards.filter((b) => b.boardNumber <= data.baseBoardCount);

    const draft: Record<number, string> = {};
    for (const b of targetBoards) {
      const sm = subMatchByBoard.get(b.boardNumber);
      draft[b.boardNumber] =
        (side === "A" ? sm?.playerAId : sm?.playerBId) ?? "";
    }
    setSideDraft(draft);
    setEditingTiebreakerOnly(tiebreakerOnly);
    setEditingSide(side);
    setNotice(null);
  }

  async function handleSaveSideLineup() {
    if (!data || !editingSide) return;
    const boards = Object.entries(sideDraft)
      .filter(([, playerId]) => Boolean(playerId))
      .map(([boardNumber, playerId]) => ({
        boardNumber: Number(boardNumber),
        playerId,
      }));

    if (boards.length === 0) {
      setNotice({
        type: "err",
        text: "Selecione ao menos um jogador para confirmar a escalação.",
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/matches/${matchId}/submatches`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "set_side_lineup",
            side: editingSide,
            boards,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: json.error ?? "Erro ao salvar." });
        return;
      }
      setEditingSide(null);
      setNotice({ type: "ok", text: json.message ?? "Escalação confirmada!" });
      await loadSubMatches();
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function handleAutoLineup(side?: "A" | "B") {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/matches/${matchId}/submatches`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "auto_lineup", side }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "err", text: json.error ?? "Erro ao sortear." });
        return;
      }
      setEditingSide(null);
      setNotice({ type: "ok", text: json.message ?? "Escalação sorteada!" });
      await loadSubMatches();
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  const activeModalData: MatchDetailModalData | null = useMemo(() => {
    if (!data || !activeSubMatchId) return null;
    const sm = data.subMatches.find((s) => s.id === activeSubMatchId);
    if (!sm) return null;

    const bInfo = boardByNum.get(sm.boardNumber);
    const summary =
      bInfo?.summary ??
      BATTLE_FORMAT_LABELS[sm.battleFormat] ??
      sm.battleFormat;

    const isPlayerA = Boolean(data.myPlayerId && sm.playerAId === data.myPlayerId);
    const isPlayerB = Boolean(data.myPlayerId && sm.playerBId === data.myPlayerId);
    const bothAssigned = Boolean(sm.playerAId && sm.playerBId);
    const isOpen =
      tournamentStatus === "IN_PROGRESS" &&
      sm.status !== "COMPLETED" &&
      sm.status !== "BYE";

    // No modo FIXED_TOURNAMENT, depois que o torneio iniciou nunca mais pode cadastrar time;
    // apenas no modo PER_ROUND (antes da revelação dupla) o jogador seleciona/monta o time na mesa.
    const canSelectShowSix = Boolean(
      data.requireShowSix &&
        data.showSixLockPolicy === "PER_ROUND" &&
        tournamentStatus === "IN_PROGRESS" &&
        (isPlayerA || isPlayerB) &&
        sm.status === "SCHEDULED" &&
        sm.reportedScoreAByA === null &&
        sm.reportedScoreAByB === null &&
        !sm.teamsRevealedAt
    );

    const keyA = sm.playerAId ? `${sm.boardNumber}:${sm.playerAId}` : null;
    const keyB = sm.playerBId ? `${sm.boardNumber}:${sm.playerBId}` : null;

    return {
      kind: "SUBMATCH",
      matchId: data.matchId,
      subMatchId: sm.id,
      boardNumber: sm.boardNumber,
      title: `Mesa ${sm.boardNumber} · ${summary}`,
      subtitle: `${data.teamAName} × ${data.teamBName} · Rodada ${data.roundNumber}`,
      battleFormat: (bInfo?.battleFormat ?? sm.battleFormat) as BattleFormatCode,
      allowMegas: bInfo?.allowMegas ?? false,
      maxMegasPerTeam: bInfo?.maxMegasPerTeam ?? 0,
      allowedTags: bInfo?.allowedTags ?? [],
      bannedTags: bInfo?.bannedTags ?? [],
      deadlineAt: data.deadlineAt,
      status: sm.status,
      resolution: sm.resolution,
      scoreA: sm.scoreA,
      scoreB: sm.scoreB,
      winnerSide:
        sm.winnerPlayerId && sm.winnerPlayerId === sm.playerAId
          ? "A"
          : sm.winnerPlayerId && sm.winnerPlayerId === sm.playerBId
          ? "B"
          : null,
      teamsRevealedAt: sm.teamsRevealedAt ?? null,
      reportedScoreAByA: sm.reportedScoreAByA,
      reportedScoreBByA: sm.reportedScoreBByA,
      reportedScoreAByB: sm.reportedScoreAByB,
      reportedScoreBByB: sm.reportedScoreBByB,
      sideA: {
        displayNick: sm.playerANick ?? "A definir",
        friendCode: sm.playerAFriendCode,
        isMe: isPlayerA,
        hasShowSix: sm.hasShowSixA,
        revealReady: Boolean(sm.revealReadyA),
        showSixSlots: keyA ? (data.showSixByBoardPlayer[keyA] ?? null) : null,
      },
      sideB: {
        displayNick: sm.playerBNick ?? "A definir",
        friendCode: sm.playerBFriendCode,
        isMe: isPlayerB,
        hasShowSix: sm.hasShowSixB,
        revealReady: Boolean(sm.revealReadyB),
        showSixSlots: keyB ? (data.showSixByBoardPlayer[keyB] ?? null) : null,
      },
      canReportPlayer: Boolean(bothAssigned && isOpen && (isPlayerA || isPlayerB)),
      canAdminSet: Boolean(bothAssigned && showAdminControls && tournamentStatus === "IN_PROGRESS"),
      canSelectShowSix,
    };
  }, [data, activeSubMatchId, boardByNum, tournamentStatus, showAdminControls]);

  if (loading) {
    return (
      <p className="text-[11px] text-zinc-500 pt-2">
        Carregando mesas do confronto...
      </p>
    );
  }

  if (!data) return null;

  const isInProgress = tournamentStatus === "IN_PROGRESS";
  const isFixedShowSixRequired =
    data.requireShowSix && data.showSixLockPolicy === "FIXED_TOURNAMENT";

  const allowRegularA =
    isInProgress &&
    (showAdminControls
      ? data.canEditSideA
      : data.isSquadManagerA && !data.lineupLockedForSquads);
  const allowRegularB =
    isInProgress &&
    (showAdminControls
      ? data.canEditSideB
      : data.isSquadManagerB && !data.lineupLockedForSquads);
  const allowTieA =
    isInProgress &&
    data.openTiebreakerBoardNumbers.length > 0 &&
    (showAdminControls || data.isSquadManagerA);
  const allowTieB =
    isInProgress &&
    data.openTiebreakerBoardNumbers.length > 0 &&
    (showAdminControls || data.isSquadManagerB);

  const editorBoards = editingSide
    ? editingTiebreakerOnly
      ? data.boards.filter((b) =>
          data.openTiebreakerBoardNumbers.includes(b.boardNumber)
        )
      : data.boards.filter((b) => b.boardNumber <= data.baseBoardCount)
    : [];

  const editorRoster = editingSide === "A" ? data.rosterA : data.rosterB;
  const editorRosterById = new Map(editorRoster.map((r) => [r.playerId, r]));

  const editorUsedInOtherBoards = new Set(
    editingTiebreakerOnly
      ? editingSide === "A"
        ? data.usedPlayerIdsA
        : data.usedPlayerIdsB
      : []
  );
  const lockedByOpponentSet = new Set(
    editingSide === "A"
      ? (data.lockedByOtherSideForA ?? [])
      : editingSide === "B"
      ? (data.lockedByOtherSideForB ?? [])
      : []
  );

  // Jogadores do elenco sem nenhum Show 6 fixo (geram W.O. automático se escalados)
  const rosterZeroTeamPlayers = isFixedShowSixRequired
    ? editorRoster.filter((r) => (r.totalFixedShowSixCount ?? 0) === 0)
    : [];

  const selectedZeroTeamWarnings = isFixedShowSixRequired
    ? Object.entries(sideDraft)
        .map(([bn, pid]) => {
          const pl = pid ? editorRosterById.get(pid) : null;
          if (!pl || (pl.totalFixedShowSixCount ?? 0) > 0) return null;
          return { boardNumber: Number(bn), displayNick: pl.displayNick };
        })
        .filter(
          (x): x is { boardNumber: number; displayNick: string } => Boolean(x)
        )
    : [];

  return (
    <div className="mt-2.5 border-t border-zinc-800/90 pt-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
            Mesas ({data.baseBoardCount}×{data.baseBoardCount}
            {data.boards.length > data.baseBoardCount
              ? ` + ${data.boards.length - data.baseBoardCount} desempate`
              : ""}
            )
          </span>
          {data.lineupLockedForSquads &&
            (data.isSquadManagerA || data.isSquadManagerB) &&
            !showAdminControls && (
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                🔒 Escalação travada
              </span>
            )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {allowRegularA && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openSideEditor("A", false)}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40"
            >
              ✏️ Escalar {showAdminControls ? data.teamAName : "meu esquadrão"}
            </button>
          )}

          {allowRegularB && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openSideEditor("B", false)}
              className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
            >
              ✏️ Escalar {showAdminControls ? data.teamBName : "meu esquadrão"}
            </button>
          )}

          {allowTieA && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openSideEditor("A", true)}
              className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              ⚡ Escalar Desempate ({data.teamAName})
            </button>
          )}

          {allowTieB && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openSideEditor("B", true)}
              className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
            >
              ⚡ Escalar Desempate ({data.teamBName})
            </button>
          )}

          {showAdminControls && isInProgress && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAutoLineup(undefined)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 disabled:opacity-40"
            >
              🎲 Sortear Ambos
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
            notice.type === "ok"
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
              : "border-red-500/35 bg-red-500/10 text-red-300"
          }`}
        >
          {notice.text}
        </div>
      )}

      {editingSide && (
        <div className="rounded-xl border border-zinc-700 bg-zinc-950/90 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-zinc-100">
                {editingTiebreakerOnly
                  ? `Escalação da Mesa de Desempate — ${
                      editingSide === "A" ? data.teamAName : data.teamBName
                    }`
                  : `Escalação — ${
                      editingSide === "A" ? data.teamAName : data.teamBName
                    }`}
              </p>
              <p className="text-[10px] text-zinc-400">
                {editingTiebreakerOnly
                  ? "Apenas jogadores que ainda não atuaram neste confronto podem ser escalados."
                  : isFixedShowSixRequired
                  ? "Jogadores com Show 6 só podem ser escalados em mesas do meta que cadastraram. Jogadores sem nenhum Show 6 geram W.O. automático se escalados."
                  : "Você define apenas o seu lado; jogadores já escalados pelo adversário ficam fixados para o outro lado."}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              {!editingTiebreakerOnly && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAutoLineup(editingSide)}
                  className="rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/20"
                >
                  🎲 Auto
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingSide(null)}
                className="rounded-md border border-zinc-700 px-2 py-1 text-[10px] text-zinc-400 hover:text-zinc-200"
              >
                Cancelar
              </button>
            </div>
          </div>

          {/* ALERTA FIXO SE HOUVER JOGADORES NO ELENCO SEM NENHUM SHOW 6 */}
          {rosterZeroTeamPlayers.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              <strong>⚠ Atenção (Show 6 Fixo):</strong>{" "}
              {rosterZeroTeamPlayers.map((p) => p.displayNick).join(", ")} não
              cadastrou nenhum Show 6 antes do início do torneio e não poderá
              mais registrar time — se for escalado em alguma mesa, sofrerá{" "}
              <strong>W.O. automático</strong>.
            </div>
          )}

          <div className="space-y-2">
            {editorBoards.map((b) => {
              const sm = subMatchByBoard.get(b.boardNumber);
              const opponentNick =
                editingSide === "A"
                  ? (sm?.playerBNick ?? "A definir")
                  : (sm?.playerANick ?? "A definir");
              const chosenId = sideDraft[b.boardNumber] ?? "";
              const chosenPl = chosenId ? editorRosterById.get(chosenId) : null;
              const chosenIsAutoWo = Boolean(
                isFixedShowSixRequired &&
                  chosenPl &&
                  (chosenPl.totalFixedShowSixCount ?? 0) === 0
              );

              return (
                <div
                  key={b.boardNumber}
                  className={`grid grid-cols-1 sm:grid-cols-[1.2fr_1fr_auto_0.9fr] items-center gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                    chosenIsAutoWo
                      ? "border-amber-500/50 bg-amber-500/[0.08]"
                      : "border-zinc-800 bg-zinc-900/60"
                  }`}
                >
                  <span className="font-semibold text-sky-200 truncate">
                    M{b.boardNumber} · {b.summary}
                  </span>

                  <select
                    value={chosenId}
                    onChange={(e) =>
                      setSideDraft((prev) => ({
                        ...prev,
                        [b.boardNumber]: e.target.value,
                      }))
                    }
                    className={`rounded-md border bg-zinc-950 px-2 py-1 text-xs text-zinc-100 focus:outline-none ${
                      chosenIsAutoWo
                        ? "border-amber-400 focus:border-amber-400"
                        : "border-zinc-700 focus:border-emerald-500"
                    }`}
                  >
                    <option value="">Selecionar titular...</option>
                    {editorRoster.map((pl) => {
                      const lockedByOpponent = lockedByOpponentSet.has(
                        pl.playerId
                      );
                      const alreadyUsedInPrevBoard =
                        editorUsedInOtherBoards.has(pl.playerId);
                      const pickedInAnotherSlot = Object.entries(
                        sideDraft
                      ).some(
                        ([bn, pid]) =>
                          Number(bn) !== b.boardNumber && pid === pl.playerId
                      );

                      const totalFixed = pl.totalFixedShowSixCount ?? 0;
                      const eligibleBoards = pl.eligibleBoardNumbers ?? [];
                      const wrongMetaForBoard = Boolean(
                        isFixedShowSixRequired &&
                          totalFixed > 0 &&
                          !eligibleBoards.includes(b.boardNumber)
                      );
                      const zeroFixedTeam = Boolean(
                        isFixedShowSixRequired && totalFixed === 0
                      );

                      const disabled =
                        lockedByOpponent ||
                        alreadyUsedInPrevBoard ||
                        pickedInAnotherSlot ||
                        wrongMetaForBoard;

                      return (
                        <option
                          key={pl.playerId}
                          value={pl.playerId}
                          disabled={disabled}
                        >
                          {pl.displayNick}
                          {lockedByOpponent
                            ? " (escalado pelo adversário)"
                            : alreadyUsedInPrevBoard
                            ? " (já jogou)"
                            : pickedInAnotherSlot
                            ? " (outra mesa)"
                            : wrongMetaForBoard
                            ? " (sem time para este meta)"
                            : zeroFixedTeam
                            ? " (⚠ sem Show 6 — W.O. automático)"
                            : ""}
                        </option>
                      );
                    })}
                  </select>

                  <span className="hidden sm:inline text-center text-[10px] text-zinc-500">
                    vs
                  </span>

                  <span className="text-[11px] text-zinc-400 truncate sm:text-right">
                    Adv: <strong className="text-zinc-300">{opponentNick}</strong>
                  </span>
                </div>
              );
            })}
          </div>

          {/* ALERTA EXTRA QUANDO UM JOGADOR SEM SHOW 6 ESTÁ SELECIONADO NO DRAFT */}
          {selectedZeroTeamWarnings.length > 0 && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
              <strong>⚠ W.O. Automático ao confirmar:</strong>{" "}
              {selectedZeroTeamWarnings
                .map((w) => `Mesa ${w.boardNumber} (${w.displayNick})`)
                .join(", ")}{" "}
              não possui Show 6 registrado e perderá por W.O. assim que ambos os
              lados estiverem escalados.
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveSideLineup}
              className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              {busy ? "Salvando..." : "Confirmar minha Escalação"}
            </button>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        {data.boards.map((b) => {
          const sm = subMatchByBoard.get(b.boardNumber);
          const isMyBoard = Boolean(
            sm &&
              data.myPlayerId &&
              (sm.playerAId === data.myPlayerId ||
                sm.playerBId === data.myPlayerId)
          );
          const badge = sm
            ? getBoardBadge(sm.status, sm.resolution)
            : { label: "Aguardando escalação", cls: "bg-zinc-900 text-zinc-500" };

          const myIsA = Boolean(sm && sm.playerAId === data.myPlayerId);
          const myHasTeam = Boolean(
            sm && (myIsA ? sm.hasShowSixA : sm.hasShowSixB)
          );
          const myRevealReady = Boolean(
            sm && (myIsA ? sm.revealReadyA : sm.revealReadyB)
          );

          const isPerRound =
            data.requireShowSix && data.showSixLockPolicy === "PER_ROUND";

          const needsMyShowSix = Boolean(
            sm &&
              isPerRound &&
              isMyBoard &&
              sm.status === "SCHEDULED" &&
              !myHasTeam
          );

          const needsMyReveal = Boolean(
            sm &&
              isPerRound &&
              isMyBoard &&
              sm.status === "SCHEDULED" &&
              myHasTeam &&
              !myRevealReady &&
              !sm.teamsRevealedAt
          );

          const isClickable = Boolean(sm);

          const scoreLabel = !sm
            ? "—"
            : sm.resolution === "VOIDED"
            ? "—–—"
            : sm.resolution === "WALKOVER"
            ? sm.winnerPlayerId === sm.playerAId
              ? "W.O.–—"
              : "—–W.O."
            : `${sm.scoreA}–${sm.scoreB}`;

          return (
            <button
              key={b.boardNumber}
              type="button"
              disabled={!isClickable}
              onClick={() => sm && setActiveSubMatchId(sm.id)}
              className={`w-full text-left rounded-xl border px-3 py-2 text-xs transition ${
                isMyBoard
                  ? "border-emerald-400/70 bg-emerald-500/10 ring-1 ring-emerald-500/30 hover:bg-emerald-500/15"
                  : b.isTiebreaker
                  ? "border-amber-400/45 bg-amber-500/[0.06] hover:border-amber-400/80"
                  : isClickable
                  ? "border-zinc-800 bg-zinc-950/70 hover:border-zinc-600"
                  : "border-zinc-800/70 bg-zinc-950/40 cursor-default"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      b.isTiebreaker
                        ? "bg-amber-500/20 text-amber-200"
                        : "bg-sky-500/15 text-sky-200"
                    }`}
                  >
                    M{b.boardNumber} · {b.summary}
                  </span>

                  {isMyBoard && (
                    <span className="rounded-full bg-emerald-500/20 border border-emerald-400/50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200">
                      ★ Sua mesa
                    </span>
                  )}

                  {needsMyShowSix && (
                    <span className="rounded-full bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200">
                      Enviar Show 6
                    </span>
                  )}

                  {needsMyReveal && (
                    <span className="rounded-full bg-sky-500/20 border border-sky-400/40 px-1.5 py-0.5 text-[9px] font-semibold text-sky-200">
                      Revelar Times
                    </span>
                  )}
                </div>

                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}
                >
                  {badge.label}
                </span>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`truncate font-semibold ${
                      sm?.winnerPlayerId && sm.winnerPlayerId === sm.playerAId
                        ? "text-emerald-300"
                        : sm?.playerANick
                        ? "text-zinc-100"
                        : "text-zinc-500 italic"
                    }`}
                  >
                    {sm?.playerANick ?? "A definir"}
                  </span>

                  <span className="font-mono font-bold text-zinc-200 shrink-0 px-1">
                    {scoreLabel}
                  </span>

                  <span
                    className={`truncate font-semibold ${
                      sm?.winnerPlayerId && sm.winnerPlayerId === sm.playerBId
                        ? "text-emerald-300"
                        : sm?.playerBNick
                        ? "text-zinc-100"
                        : "text-zinc-500 italic"
                    }`}
                  >
                    {sm?.playerBNick ?? "A definir"}
                  </span>
                </div>

                {isClickable && (
                  <span className="shrink-0 text-[10px] font-semibold text-emerald-400">
                    {isMyBoard ? "Abrir Match →" : "Detalhes →"}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <MatchDetailModal
        slug={slug}
        bestOf={data.bestOf}
        requireShowSix={data.requireShowSix}
        showSixLockPolicy={data.showSixLockPolicy}
        showSixVisibility={data.showSixVisibility}
        catalog={catalog}
        data={activeModalData}
        onClose={() => setActiveSubMatchId(null)}
        onUpdated={async () => {
          await loadSubMatches();
          await onUpdated();
        }}
      />
    </div>
  );
}