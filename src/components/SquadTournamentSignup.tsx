"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface EligibleSquadOption {
  id: string;
  name: string;
  tag: string;
  members: Array<{
    playerId: string;
    displayNick: string;
    role: string;
    isCaptain?: boolean;
  }>;
}

interface SquadTournamentSignupProps {
  slug: string;
  minRoster: number;
  maxRoster: number;
  onRegistered: () => void;
}

export function SquadTournamentSignup({
  slug,
  minRoster,
  maxRoster,
  onRegistered,
}: SquadTournamentSignupProps) {
  const [squads, setSquads] = useState<EligibleSquadOption[]>([]);
  const [selectedSquadId, setSelectedSquadId] = useState("");
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/squads?captain=1")
      .then((r) => (r.ok ? r.json() : { teams: [] }))
      .then((json) => {
        const list: EligibleSquadOption[] = json.teams ?? [];
        setSquads(list);
        if (list.length > 0) {
          setSelectedSquadId(list[0].id);
          setSelectedPlayerIds(
            list[0].members.slice(0, maxRoster).map((m) => m.playerId)
          );
        }
      })
      .finally(() => setLoading(false));
  }, [maxRoster]);

  const currentSquad = squads.find((s) => s.id === selectedSquadId) ?? null;

  function handleSelectSquad(squadId: string) {
    setSelectedSquadId(squadId);
    const sq = squads.find((s) => s.id === squadId);
    setSelectedPlayerIds(
      sq ? sq.members.slice(0, maxRoster).map((m) => m.playerId) : []
    );
  }

  function toggleMember(playerId: string) {
    setSelectedPlayerIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : prev.length < maxRoster
        ? [...prev, playerId]
        : prev
    );
  }

  async function handleSubmit() {
    if (!selectedSquadId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "team_signup",
          teamId: selectedSquadId,
          rosterPlayerIds: selectedPlayerIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error ?? "Erro ao inscrever esquadrão.",
        });
        return;
      }
      setFeedback({ type: "ok", text: "Esquadrão inscrito com sucesso!" });
      onRegistered();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <p className="text-xs text-zinc-400">
        Verificando esquadrões onde você é capitão ou admin...
      </p>
    );
  }

  if (squads.length === 0) {
    return (
      <p className="text-sm text-zinc-400">
        Apenas o <strong>capitão</strong> ou <strong>admin</strong> de um esquadrão pode inscrevê-lo neste torneio.{" "}
        <Link href="/org/squads/new" className="text-emerald-400 underline">
          Criar ou gerenciar seu esquadrão →
        </Link>
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Escolha seu Esquadrão
        </label>
        <select
          value={selectedSquadId}
          onChange={(e) => handleSelectSquad(e.target.value)}
          className="mt-1.5 w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
        >
          {squads.map((sq) => (
            <option key={sq.id} value={sq.id}>
              [{sq.tag}] {sq.name} ({sq.members.length} membros)
            </option>
          ))}
        </select>
      </div>

      {currentSquad && (
        <div className="space-y-2">
          <p className="text-xs text-zinc-400">
            Selecione o elenco do torneio (mínimo <strong>{minRoster}</strong>, máximo{" "}
            <strong>{maxRoster}</strong> · selecionados:{" "}
            <strong className="text-emerald-300">
              {selectedPlayerIds.length}
            </strong>
            ):
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {currentSquad.members.map((m) => {
              const checked = selectedPlayerIds.includes(m.playerId);
              return (
                <label
                  key={m.playerId}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                    checked
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-100"
                      : "border-zinc-800 bg-zinc-950/60 text-zinc-300"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleMember(m.playerId)}
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                  <span className="font-semibold">{m.displayNick}</span>
                  {m.isCaptain && (
                    <span className="ml-auto text-[10px] font-bold text-amber-300">
                      CAP
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </div>
      )}

      {feedback && (
        <p
          className={`text-xs ${
            feedback.type === "ok" ? "text-emerald-300" : "text-red-400"
          }`}
        >
          {feedback.text}
        </p>
      )}

      <button
        type="button"
        disabled={busy || selectedPlayerIds.length < minRoster}
        onClick={handleSubmit}
        className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
      >
        {busy ? "Inscrevendo esquadrão..." : "Confirmar Inscrição do Esquadrão"}
      </button>
    </div>
  );
}