"use client";

export interface FunnelParty {
  id: string;
  displayNick: string;
  friendCode: string | null;
}

export interface FunnelMatchItem {
  id: string;
  roundNumber: number;
  groupNumber: number | null;
  bracketSide: string;
  status: string;
  resolution?: string | null;
  scoreA: number;
  scoreB: number;
  winnerId: string | null;
  participantA: FunnelParty | null;
  participantB: FunnelParty | null;
}

export interface ProjectedFunnelSlot {
  roundNumber: number;
  slotIndex: number;
  bracketSide: string;
  labelA: string;
  labelB: string;
}

interface EliminationFunnelBracketProps {
  matches: FunnelMatchItem[];
  projectedMatches: ProjectedFunnelSlot[];
  stageFormat: string;
  myParticipantId: string | null;
  selectedMatchId: string | null;
  onSelectMatch: (matchId: string) => void;
}

function getElimRoundTitle(
  roundNumber: number,
  totalRounds: number,
  matchCountInRound: number,
  isGrandFinalRound: boolean,
  side: "WINNERS" | "LOSERS"
): string {
  if (isGrandFinalRound) return "Grande Final";
  if (side === "LOSERS") return `Repescagem R${roundNumber}`;
  if (roundNumber === totalRounds && matchCountInRound === 1) return "Final";
  if (matchCountInRound === 2) return "Semifinais";
  if (matchCountInRound === 4) return "Quartas";
  if (matchCountInRound === 8) return "Oitavas";
  return `Rodada ${roundNumber}`;
}

export function EliminationFunnelBracket({
  matches,
  projectedMatches,
  stageFormat,
  myParticipantId,
  selectedMatchId,
  onSelectMatch,
}: EliminationFunnelBracketProps) {
  // MODO PRÉVIA (próxima fase ainda não iniciada)
  if (matches.length === 0) {
    if (projectedMatches.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 p-6 text-center text-xs text-zinc-500">
          Chaveamento será preenchido automaticamente ao concluir a fase anterior.
        </div>
      );
    }

    const roundsMap = new Map<number, ProjectedFunnelSlot[]>();
    for (const slot of projectedMatches) {
      const list = roundsMap.get(slot.roundNumber) ?? [];
      list.push(slot);
      roundsMap.set(slot.roundNumber, list);
    }
    const roundNums = [...roundsMap.keys()].sort((a, b) => a - b);
    const totalRounds = roundNums[roundNums.length - 1] ?? 1;

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span>
            Prévia de cruzamento automático — os nomes reais entram assim que a fase anterior encerrar.
          </span>
          {stageFormat === "DOUBLE_ELIMINATION" && (
            <span className="rounded-full border border-purple-500/35 bg-purple-500/10 px-2 py-0.5 text-[10px] text-purple-200">
              Dupla Eliminação (chave de repescagem gerada em tempo real)
            </span>
          )}
        </div>

        <div className="overflow-x-auto pb-2 [color-scheme:dark]">
          <div className="flex items-stretch gap-5 min-w-max py-1">
            {roundNums.map((rNum) => {
              const colSlots = (roundsMap.get(rNum) ?? []).sort(
                (a, b) => a.slotIndex - b.slotIndex
              );
              const isGF = colSlots.some((s) => s.bracketSide === "GRAND_FINAL");
              const title = getElimRoundTitle(
                rNum,
                totalRounds,
                colSlots.length,
                isGF,
                "WINNERS"
              );

              return (
                <div key={rNum} className="w-56 flex flex-col gap-2">
                  <p className="text-center text-[10px] font-bold uppercase tracking-wider text-zinc-400 pb-1 border-b border-zinc-800/80">
                    {title}
                  </p>

                  <div className="flex-1 flex flex-col justify-around gap-3 py-1">
                    {colSlots.map((slot) => (
                      <div
                        key={`${rNum}-${slot.slotIndex}`}
                        className="rounded-xl border border-dashed border-zinc-700/80 bg-zinc-950/70 px-3 py-2 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-zinc-300">
                          <span className="truncate">{slot.labelA}</span>
                          <span className="font-mono text-[10px] text-zinc-600">
                            —
                          </span>
                        </div>
                        <div className="border-t border-zinc-800/70" />
                        <div className="flex items-center justify-between gap-2 text-zinc-300">
                          <span className="truncate">{slot.labelB}</span>
                          <span className="font-mono text-[10px] text-zinc-600">
                            —
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // MODO REAL (partidas criadas)
  const winnersAndFinal = matches.filter((m) => m.bracketSide !== "LOSERS");
  const losersMatches = matches.filter((m) => m.bracketSide === "LOSERS");

  const renderFunnelRow = (
    list: FunnelMatchItem[],
    side: "WINNERS" | "LOSERS",
    heading?: string
  ) => {
    if (list.length === 0) return null;

    const roundsMap = new Map<number, FunnelMatchItem[]>();
    for (const m of list) {
      const arr = roundsMap.get(m.roundNumber) ?? [];
      arr.push(m);
      roundsMap.set(m.roundNumber, arr);
    }
    const roundNums = [...roundsMap.keys()].sort((a, b) => a - b);
    const maxRound = roundNums[roundNums.length - 1] ?? 1;

    return (
      <div className="space-y-2">
        {heading && (
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            {heading}
          </p>
        )}

        <div className="overflow-x-auto pb-2 [color-scheme:dark]">
          <div className="flex items-stretch gap-5 min-w-max py-1">
            {roundNums.map((rNum) => {
              const colMatches = roundsMap.get(rNum) ?? [];
              const isGF = colMatches.some(
                (m) => m.bracketSide === "GRAND_FINAL"
              );
              const title = getElimRoundTitle(
                rNum,
                maxRound,
                colMatches.length,
                isGF,
                side
              );

              return (
                <div key={`${side}-${rNum}`} className="w-60 flex flex-col gap-2">
                  <p className="text-center text-[10px] font-bold uppercase tracking-wider text-zinc-400 pb-1 border-b border-zinc-800/80">
                    {title}
                  </p>

                  <div className="flex-1 flex flex-col justify-around gap-3 py-1">
                    {colMatches.map((m) => {
                      const isMine =
                        myParticipantId !== null &&
                        (m.participantA?.id === myParticipantId ||
                          m.participantB?.id === myParticipantId);
                      const isSelected = selectedMatchId === m.id;
                      const isDone =
                        m.status === "COMPLETED" || m.status === "BYE";
                      const isDq = m.resolution === "DISQUALIFICATION";

                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onSelectMatch(m.id)}
                          className={`w-full text-left rounded-xl border px-3 py-2 text-xs transition space-y-1.5 ${
                            isSelected
                              ? "border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/40"
                              : isMine
                              ? "border-emerald-500/50 bg-emerald-500/5 hover:border-emerald-400"
                              : "border-zinc-800 bg-zinc-950/80 hover:border-zinc-600"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate ${
                                m.winnerId && m.winnerId === m.participantA?.id
                                  ? "font-bold text-emerald-300"
                                  : "text-zinc-200"
                              }`}
                            >
                              {m.participantA?.displayNick ?? "A definir"}
                            </span>
                            <span className="font-mono font-bold text-zinc-100 shrink-0">
                              {isDq
                                ? m.winnerId === m.participantA?.id
                                  ? "W.O."
                                  : "DQ"
                                : m.scoreA}
                            </span>
                          </div>

                          <div className="border-t border-zinc-800/70" />

                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate ${
                                m.winnerId && m.winnerId === m.participantB?.id
                                  ? "font-bold text-emerald-300"
                                  : "text-zinc-300"
                              }`}
                            >
                              {m.participantB?.displayNick ??
                                (m.status === "BYE" ? "BYE" : "A definir")}
                            </span>
                            <span className="font-mono font-bold text-zinc-100 shrink-0">
                              {m.status === "BYE"
                                ? "—"
                                : isDq
                                ? m.winnerId === m.participantB?.id
                                  ? "W.O."
                                  : "DQ"
                                : m.scoreB}
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-0.5 text-[10px]">
                            <span
                              className={
                                m.status === "DISPUTED"
                                  ? "text-red-300 font-semibold"
                                  : m.status === "AWAITING_CONFIRMATION"
                                  ? "text-amber-300"
                                  : isDone
                                  ? "text-emerald-400/80"
                                  : "text-zinc-500"
                              }
                            >
                              {isDq
                                ? "W.O. (DQ)"
                                : m.status === "BYE"
                                ? "BYE"
                                : m.status === "COMPLETED"
                                ? "✔ Finalizada"
                                : m.status === "DISPUTED"
                                ? "⚠ Em disputa"
                                : m.status === "AWAITING_CONFIRMATION"
                                ? "Aguardando"
                                : "A jogar"}
                            </span>
                            <span className="text-zinc-500">
                              {isSelected ? "Selecionada" : "Detalhes →"}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {renderFunnelRow(
        winnersAndFinal,
        "WINNERS",
        losersMatches.length > 0 ? "Chave Principal (Winners & Final)" : undefined
      )}
      {renderFunnelRow(losersMatches, "LOSERS", "Chave de Repescagem (Losers)")}
    </div>
  );
}