"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ShowSixBuilder,
  type CatalogMove,
  type CatalogSpecies,
  type ShowSixSubmitSlot,
  type SlotDraft,
} from "./ShowSixBuilder";
import { ShowSixTeamCard, type TeamCardSlot } from "./ShowSixTeamCard";
import { formatFriendCode } from "@/lib/auth/nick";
import { BATTLE_FORMAT_LABELS } from "@/lib/tournament-constants";
import type { BattleFormatCode } from "@/lib/battle-formats";

export interface MatchModalSide {
  displayNick: string;
  friendCode: string | null;
  isMe: boolean;
  hasShowSix: boolean;
  revealReady: boolean;
  showSixSlots: TeamCardSlot[] | null;
}

export interface MatchDetailModalData {
  kind: "SOLO" | "SUBMATCH";
  matchId: string;
  subMatchId?: string;
  boardNumber?: number;
  title: string;
  subtitle?: string;
  battleFormat?: BattleFormatCode;
  allowMegas?: boolean;
  maxMegasPerTeam?: number;
  allowedTags?: string[];
  bannedTags?: string[];
  deadlineAt: string | null;
  status: string;
  resolution?: string | null;
  scoreA: number;
  scoreB: number;
  winnerSide: "A" | "B" | null;
  teamsRevealedAt: string | null;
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
      label: "Anulada",
      cls: "border-zinc-700 bg-zinc-800/80 text-zinc-300",
    };
  }
  if (resolution === "WALKOVER") {
    return {
      label: "W.O.",
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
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
      label: "Aguardando",
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    };
  }
  return {
    label: "A jogar",
    cls: "border-zinc-700 bg-zinc-800/70 text-zinc-300",
  };
}

function toSlotDrafts(slots: TeamCardSlot[] | null): SlotDraft[] | undefined {
  if (!slots || slots.length !== 6) return undefined;
  return slots.map((s) => ({
    slot: s.slot,
    speciesId: s.speciesId,
    isShadow: s.isShadow,
    fastMoveId: s.fastMoveId,
    chargedMove1Id: s.chargedMove1Id,
    chargedMove2Id: s.chargedMove2Id ?? "",
  }));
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
  const [scoreA, setScoreA] = useState("");
  const [scoreB, setScoreB] = useState("");

  const [savedTeams, setSavedTeams] = useState<SavedTeamOption[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState("");

  const [teamEditorMode, setTeamEditorMode] = useState<
    "closed" | "saved" | "builder_edit" | "builder_new"
  >("closed");
  const [saveToLibrary, setSaveToLibrary] = useState(false);
  const [newTeamName, setNewTeamName] = useState("");

  // Minimizar / estender cada time (no mobile, o próprio time abre minimizado por padrão)
  const [collapsedA, setCollapsedA] = useState(false);
  const [collapsedB, setCollapsedB] = useState(false);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "warn" | "err";
    text: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const speciesMap = useMemo(
    () => new Map((catalog?.species ?? []).map((s) => [s.id, s])),
    [catalog]
  );

  const modalIdentity = data ? `${data.kind}:${data.subMatchId ?? data.matchId}` : "";
  useEffect(() => {
    if (!data) return;
    setFeedback(null);
    setTeamEditorMode("closed");
    setSaveToLibrary(false);
    setNewTeamName("");
    if (data.status === "COMPLETED" && data.resolution !== "VOIDED") {
      setScoreA(String(data.scoreA));
      setScoreB(String(data.scoreB));
    } else {
      setScoreA("");
      setScoreB("");
    }

    // No mobile/tablet, o próprio time do jogador abre minimizado (faixa compacta)
    // para focar direto no time do adversário, podendo estender/minimizar ambos livremente.
    const isSmallScreen =
      typeof window !== "undefined" && window.innerWidth < 1024;
    if (isSmallScreen) {
      setCollapsedA(Boolean(data.sideA.isMe && !data.sideB.isMe));
      setCollapsedB(Boolean(data.sideB.isMe && !data.sideA.isMe));
    } else {
      setCollapsedA(false);
      setCollapsedB(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalIdentity]);

  useEffect(() => {
    if (!data || !requireShowSix || !data.canSelectShowSix) return;
    let active = true;
    setLoadingTeams(true);
    fetch("/api/teams")
      .then((r) => (r.ok ? r.json() : { teams: [] }))
      .then((json) => {
        if (!active) return;
        const list: SavedTeamOption[] = json.teams ?? [];
        const sorted = [...list].sort((a, b) => {
          const aMatch =
            data.battleFormat && a.battleFormat === data.battleFormat ? 0 : 1;
          const bMatch =
            data.battleFormat && b.battleFormat === data.battleFormat ? 0 : 1;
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
  const mySide = data.sideA.isMe
    ? data.sideA
    : data.sideB.isMe
    ? data.sideB
    : null;
  const oppSide = data.sideA.isMe
    ? data.sideB
    : data.sideB.isMe
    ? data.sideA
    : null;

  const isPerRound = requireShowSix && showSixLockPolicy === "PER_ROUND";
  const teamsRevealed = Boolean(data.teamsRevealedAt);
  const canUseRevealControls = Boolean(
    isPerRound &&
      mySide &&
      !teamsRevealed &&
      data.status !== "COMPLETED" &&
      data.status !== "BYE"
  );

  async function openTeamEditor(
    targetMode: "saved" | "builder_edit" | "builder_new"
  ) {
    if (!data) return;
    setFeedback(null);

    if (isPerRound && mySide?.revealReady && !teamsRevealed) {
      setBusy(true);
      try {
        const res = await fetch(`/api/tournaments/${slug}/matches/reveal`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            matchId: data.kind === "SOLO" ? data.matchId : undefined,
            subMatchId: data.kind === "SUBMATCH" ? data.subMatchId : undefined,
            ready: false,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setFeedback({
            type: "err",
            text:
              json.error ??
              "Não foi possível editar: os times já foram revelados.",
          });
          await onUpdated();
          return;
        }
        setFeedback({
          type: "warn",
          text: "A revelação de time foi desativada. Depois de salvar seu novo time, clique em Revelar Times novamente.",
        });
        await onUpdated();
      } catch {
        setFeedback({
          type: "err",
          text: "Erro de conexão ao desativar revelação.",
        });
        return;
      } finally {
        setBusy(false);
      }
    }

    setTeamEditorMode(targetMode);
  }

  async function handleRevealToggle(ready: boolean) {
    if (!data) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/matches/reveal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: data.kind === "SOLO" ? data.matchId : undefined,
          subMatchId: data.kind === "SUBMATCH" ? data.subMatchId : undefined,
          ready,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error ?? "Erro ao confirmar revelação.",
        });
        return;
      }
      if (ready) setTeamEditorMode("closed");
      setFeedback({
        type: json.revealed ? "ok" : "warn",
        text: json.message ?? "Atualizado!",
      });
      await onUpdated();
    } catch {
      setFeedback({ type: "err", text: "Erro de conexão." });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSavedTeam() {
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
      setTeamEditorMode("closed");
      setFeedback({
        type: json.revealWasDeactivated ? "warn" : "ok",
        text: json.message ?? "Time Show 6 registrado!",
      });
      await onUpdated();
    } catch {
      setFeedback({ type: "err", text: "Erro de conexão ao salvar o time." });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveBuilderTeam(slots: ShowSixSubmitSlot[]) {
    if (!data) return { ok: false, errors: ["Confronto inválido."] };
    if (saveToLibrary && newTeamName.trim().length < 2) {
      return {
        ok: false,
        errors: [
          "Informe um nome com pelo menos 2 caracteres para salvar o time na sua biblioteca.",
        ],
      };
    }

    const res = await fetch(`/api/tournaments/${slug}/show-six`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        team: slots,
        saveToLibrary,
        teamName: saveToLibrary ? newTeamName.trim() : undefined,
        matchId: data.kind === "SOLO" ? data.matchId : undefined,
        subMatchId: data.kind === "SUBMATCH" ? data.subMatchId : undefined,
      }),
    });

    const json = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        errors: json.errors ?? [
          json.error ?? "Não foi possível salvar o time.",
        ],
      };
    }

    setTeamEditorMode("closed");
    setSaveToLibrary(false);
    setNewTeamName("");
    setFeedback({
      type: json.revealWasDeactivated ? "warn" : "ok",
      text: json.message ?? "Time Show 6 salvo!",
    });
    await onUpdated();
    return { ok: true };
  }

  async function handleReportScore(asAdmin: boolean) {
    if (!data) return;
    if (scoreA.trim() === "" || scoreB.trim() === "") {
      setFeedback({
        type: "err",
        text: "Preencha os dois campos do placar antes de enviar.",
      });
      return;
    }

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

  async function handleCopyFriendCode(key: string, digits: string) {
    try {
      await navigator.clipboard.writeText(digits);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignora
    }
  }

  const formatScoreDisplay = () => {
    if (data.resolution === "VOIDED") return "— × —";
    if (
      data.resolution === "WALKOVER" ||
      data.resolution === "DISQUALIFICATION"
    ) {
      if (data.winnerSide === "A") return "W.O. × —";
      if (data.winnerSide === "B") return "— × W.O.";
    }
    return `${data.scoreA} × ${data.scoreB}`;
  };

  const renderShowSixSide = (
    side: MatchModalSide,
    isOpponentOfMe: boolean,
    collapsed: boolean,
    onToggleCollapse: () => void
  ) => {
    if (side.showSixSlots && catalog) {
      if (collapsed) {
        return (
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Toque para estender e ver os golpes completos"
            className="w-full text-left transition hover:brightness-110"
          >
            <ShowSixTeamCard
              slots={side.showSixSlots}
              speciesMap={speciesMap}
              movesMap={catalog.moves}
              layout="match_mini"
            />
          </button>
        );
      }

      return (
        <ShowSixTeamCard
          slots={side.showSixSlots}
          speciesMap={speciesMap}
          movesMap={catalog.moves}
          layout="match"
        />
      );
    }

    if (!side.hasShowSix) {
      return (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 p-4 text-center text-xs text-zinc-500">
          {side.isMe
            ? "Você ainda não registrou seu Show 6 para este confronto."
            : `${side.displayNick} ainda não cadastrou o Show 6.`}
        </div>
      );
    }

    if (isPerRound && !teamsRevealed && isOpponentOfMe) {
      return (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-4 text-center text-xs text-amber-200 space-y-1">
          <p className="font-semibold">
            🔒 Time de {side.displayNick} oculto até a revelação mútua
          </p>
          <p className="text-[11px] text-amber-200/80">
            {side.revealReady
              ? `${side.displayNick} já clicou em Revelar Times. Confirme o seu abaixo para revelar ambos.`
              : `Aguardando ambos os jogadores clicarem em "Revelar Times".`}
          </p>
        </div>
      );
    }

    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-center text-xs text-zinc-500">
        🔒{" "}
        {showSixVisibility === "PUBLIC"
          ? "Time visível após revelação / início do confronto."
          : "Time visível apenas para os jogadores deste confronto."}
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* CABEÇALHO COMPACTO */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/95 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="text-xs sm:text-sm font-bold text-zinc-100 truncate">
              {data.title}
            </h2>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
            >
              {badge.label}
            </span>
            <span className="hidden sm:inline text-[11px] text-zinc-400">
              Bo{bestOf}
              {data.subtitle ? ` · ${data.subtitle}` : ""}
              {data.deadlineAt
                ? ` · Prazo ${new Date(data.deadlineAt).toLocaleString("pt-BR")}`
                : ""}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela do confronto"
            className="shrink-0 rounded-lg border border-zinc-700 px-2 py-1 text-xs font-semibold text-zinc-300 hover:border-zinc-500 hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* CORPO ROLÁVEL */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3.5 [color-scheme:dark]">
          {/* BARRA MINIMALISTA DO CONFRONTO + REPORTE INLINE */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2.5 space-y-2.5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="min-w-0 flex flex-col items-start gap-0.5">
                <div className="flex items-center gap-1.5 min-w-0 max-w-full">
                  <span
                    className={`truncate text-xs sm:text-sm font-bold ${
                      data.winnerSide === "A"
                        ? "text-emerald-300"
                        : "text-zinc-100"
                    }`}
                  >
                    {data.sideA.displayNick}
                  </span>
                  {data.sideA.isMe && (
                    <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-300">
                      Você
                    </span>
                  )}
                </div>
                {data.sideA.friendCode && (
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyFriendCode("A", data.sideA.friendCode!)
                    }
                    className="rounded border border-zinc-700/80 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-emerald-500/50 hover:text-emerald-200"
                  >
                    {copiedKey === "A"
                      ? "✔ Copiado"
                      : `📋 ${formatFriendCode(data.sideA.friendCode)}`}
                  </button>
                )}
              </div>

              <div className="text-center px-2">
                <div className="font-mono text-lg sm:text-xl font-black tracking-tight text-zinc-100 leading-none">
                  {formatScoreDisplay()}
                </div>
              </div>

              <div className="min-w-0 flex flex-col items-end gap-0.5">
                <div className="flex items-center gap-1.5 min-w-0 max-w-full">
                  {data.sideB.isMe && (
                    <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-300">
                      Você
                    </span>
                  )}
                  <span
                    className={`truncate text-xs sm:text-sm font-bold ${
                      data.winnerSide === "B"
                        ? "text-emerald-300"
                        : "text-zinc-100"
                    }`}
                  >
                    {data.sideB.displayNick}
                  </span>
                </div>
                {data.sideB.friendCode && (
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyFriendCode("B", data.sideB.friendCode!)
                    }
                    className="rounded border border-zinc-700/80 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-emerald-500/50 hover:text-emerald-200"
                  >
                    {copiedKey === "B"
                      ? "✔ Copiado"
                      : `📋 ${formatFriendCode(data.sideB.friendCode)}`}
                  </button>
                )}
              </div>
            </div>

            {(data.canReportPlayer || data.canAdminSet) && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-zinc-400 mr-1">
                    Placar:
                  </span>
                  <input
                    type="number"
                    min={data.canAdminSet ? -1 : 0}
                    max={bestOf}
                    value={scoreA}
                    placeholder="0"
                    onChange={(e) => setScoreA(e.target.value)}
                    aria-label={`Placar ${data.sideA.displayNick}`}
                    className="w-12 rounded-lg border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-center font-mono text-xs font-bold text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                  <span className="text-xs font-bold text-zinc-500">×</span>
                  <input
                    type="number"
                    min={data.canAdminSet ? -1 : 0}
                    max={bestOf}
                    value={scoreB}
                    placeholder="0"
                    onChange={(e) => setScoreB(e.target.value)}
                    aria-label={`Placar ${data.sideB.displayNick}`}
                    className="w-12 rounded-lg border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-center font-mono text-xs font-bold text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />

                  {data.canReportPlayer && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReportScore(false)}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                    >
                      {busy ? "..." : "Reportar"}
                    </button>
                  )}

                  {data.canAdminSet && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReportScore(true)}
                      className="rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40"
                    >
                      {busy ? "..." : "Confirmar (Admin)"}
                    </button>
                  )}
                </div>

                <span className="text-[10px] text-zinc-500">
                  {data.canAdminSet
                    ? `Bo${bestOf}: até ${bestOf}×0 · Admin: 0×-1 ou -1×0 = W.O.`
                    : `Bo${bestOf}: insira de 0 até ${bestOf} (ex.: ${Math.floor(bestOf / 2) + 1}×0 ou ${bestOf}×0)`}
                </span>
              </div>
            )}

            {(data.reportedScoreAByA !== null ||
              data.reportedScoreAByB !== null) &&
              data.status !== "COMPLETED" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                  <span>
                    {data.status === "DISPUTED"
                      ? "⚠ Placares divergentes — aguardando admin."
                      : "⏳ Aguardando confirmação do adversário."}
                  </span>
                  <div className="flex gap-3 font-mono">
                    {data.reportedScoreAByA !== null && (
                      <span>
                        {data.sideA.displayNick}: {data.reportedScoreAByA}×
                        {data.reportedScoreBByA}
                      </span>
                    )}
                    {data.reportedScoreAByB !== null && (
                      <span>
                        {data.sideB.displayNick}: {data.reportedScoreAByB}×
                        {data.reportedScoreBByB}
                      </span>
                    )}
                  </div>
                </div>
              )}
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3 py-2 text-xs ${
                feedback.type === "ok"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : feedback.type === "warn"
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  : "border-red-500/40 bg-red-500/10 text-red-300"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* CONTROLES DE SHOW 6 POR RODADA + CHAVE DUPLA "REVELAR TIMES" */}
          {requireShowSix &&
            mySide &&
            (data.canSelectShowSix || canUseRevealControls) && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {data.canSelectShowSix && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            teamEditorMode === "saved"
                              ? setTeamEditorMode("closed")
                              : openTeamEditor("saved")
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            teamEditorMode === "saved"
                              ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                              : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-emerald-500/60"
                          }`}
                        >
                          {mySide.hasShowSix
                            ? "Trocar time salvo"
                            : "Usar time salvo"}
                        </button>

                        {mySide.hasShowSix && mySide.showSixSlots && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              teamEditorMode === "builder_edit"
                                ? setTeamEditorMode("closed")
                                : openTeamEditor("builder_edit")
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                              teamEditorMode === "builder_edit"
                                ? "border-sky-400 bg-sky-500/20 text-sky-200"
                                : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-sky-500/60"
                            }`}
                          >
                            ✏️ Editar meu time
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            teamEditorMode === "builder_new"
                              ? setTeamEditorMode("closed")
                              : openTeamEditor("builder_new")
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            teamEditorMode === "builder_new"
                              ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                              : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-emerald-500/60"
                          }`}
                        >
                          + Montar time agora
                        </button>
                      </>
                    )}
                  </div>

                  {canUseRevealControls && (
                    <div className="flex flex-wrap items-center gap-2">
                      {oppSide?.revealReady && !mySide.revealReady && (
                        <span className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                          {oppSide.displayNick} já está pronto!
                        </span>
                      )}

                      {mySide.revealReady ? (
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200">
                            ⏳ Aguardando {oppSide?.displayNick ?? "adversário"} revelar...
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRevealToggle(false)}
                            className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-300 hover:border-amber-400 hover:text-amber-200 disabled:opacity-40"
                          >
                            Desativar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busy || !mySide.hasShowSix}
                          title={
                            mySide.hasShowSix
                              ? "Confirma seu time e libera a revelação mútua quando ambos clicarem"
                              : "Cadastre seu time antes de revelar"
                          }
                          onClick={() => handleRevealToggle(true)}
                          className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                        >
                          👁 Revelar Times
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {teamEditorMode === "saved" && data.canSelectShowSix && (
                  <div className="border-t border-zinc-800 pt-2.5 space-y-2">
                    {loadingTeams ? (
                      <p className="text-xs text-zinc-400">
                        Carregando seus times salvos...
                      </p>
                    ) : savedTeams.length === 0 ? (
                      <p className="text-xs text-amber-200">
                        Você ainda não tem times salvos. Use &ldquo;+ Montar time agora&rdquo;.
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={selectedTeamId}
                          onChange={(e) => setSelectedTeamId(e.target.value)}
                          className="flex-1 min-w-52 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                        >
                          {savedTeams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} (
                              {BATTLE_FORMAT_LABELS[t.battleFormat] ??
                                t.battleFormat}
                              )
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy || !selectedTeamId}
                          onClick={handleSaveSavedTeam}
                          className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                        >
                          {busy ? "Salvando..." : "Usar este Time"}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {(teamEditorMode === "builder_edit" ||
                  teamEditorMode === "builder_new") &&
                  catalog &&
                  data.canSelectShowSix && (
                    <div className="border-t border-zinc-800 pt-3 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={saveToLibrary}
                            onChange={(e) => setSaveToLibrary(e.target.checked)}
                            className="h-3.5 w-3.5 accent-emerald-500"
                          />
                          <span>Salvar também na minha biblioteca de times</span>
                        </label>

                        <button
                          type="button"
                          onClick={() => setTeamEditorMode("closed")}
                          className="text-xs text-zinc-400 hover:text-zinc-200"
                        >
                          Fechar editor ✕
                        </button>
                      </div>

                      {saveToLibrary && (
                        <input
                          type="text"
                          maxLength={60}
                          value={newTeamName}
                          onChange={(e) => setNewTeamName(e.target.value)}
                          placeholder="Nome para salvar na biblioteca..."
                          className="w-full max-w-sm rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                        />
                      )}

                      <ShowSixBuilder
                        key={`${teamEditorMode}-${modalIdentity}`}
                        catalog={catalog}
                        initialSlots={
                          teamEditorMode === "builder_edit"
                            ? toSlotDrafts(mySide.showSixSlots)
                            : undefined
                        }
                        battleFormat={data.battleFormat}
                        allowedTags={data.allowedTags ?? []}
                        bannedTags={data.bannedTags ?? []}
                        allowMegas={Boolean(data.allowMegas)}
                        maxMegasPerTeam={data.maxMegasPerTeam ?? 0}
                        enforceSpeciesClause={true}
                        submitLabel={
                          teamEditorMode === "builder_edit"
                            ? "Salvar Alterações do Time"
                            : "Confirmar Time na Rodada"
                        }
                        onSave={handleSaveBuilderTeam}
                      />
                    </div>
                  )}
              </div>
            )}

          {/* DESTAQUE PRINCIPAL: TIMES SHOW 6 COM MINIMIZAR / ESTENDER POR LADO */}
          {requireShowSix && (
            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Times Show 6 do Confronto
                </h3>
                {isPerRound && teamsRevealed && (
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    ✔ Times revelados e travados
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-start">
                {/* TIME LADO A */}
                <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-xs font-bold text-zinc-100 truncate">
                        {data.sideA.displayNick}
                      </p>
                      {data.sideA.isMe && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-300">
                          Seu time
                        </span>
                      )}
                      {isPerRound && !teamsRevealed && data.sideA.revealReady && (
                        <span className="shrink-0 rounded-full bg-amber-500/15 border border-amber-400/40 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                          Pronto
                        </span>
                      )}
                    </div>

                    {data.sideA.showSixSlots && (
                      <button
                        type="button"
                        onClick={() => setCollapsedA((v) => !v)}
                        className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] font-semibold text-zinc-300 hover:border-emerald-500/60 hover:text-emerald-200"
                      >
                        {collapsedA ? "Estender ▼" : "Minimizar ▲"}
                      </button>
                    )}
                  </div>

                  {renderShowSixSide(
                    data.sideA,
                    data.sideB.isMe,
                    collapsedA,
                    () => setCollapsedA((v) => !v)
                  )}
                </div>

                {/* TIME LADO B */}
                <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/40 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-xs font-bold text-zinc-100 truncate">
                        {data.sideB.displayNick}
                      </p>
                      {data.sideB.isMe && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-300">
                          Seu time
                        </span>
                      )}
                      {isPerRound && !teamsRevealed && data.sideB.revealReady && (
                        <span className="shrink-0 rounded-full bg-amber-500/15 border border-amber-400/40 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                          Pronto
                        </span>
                      )}
                    </div>

                    {data.sideB.showSixSlots && (
                      <button
                        type="button"
                        onClick={() => setCollapsedB((v) => !v)}
                        className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] font-semibold text-zinc-300 hover:border-emerald-500/60 hover:text-emerald-200"
                      >
                        {collapsedB ? "Estender ▼" : "Minimizar ▲"}
                      </button>
                    )}
                  </div>

                  {renderShowSixSide(
                    data.sideB,
                    data.sideA.isMe,
                    collapsedB,
                    () => setCollapsedB((v) => !v)
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}