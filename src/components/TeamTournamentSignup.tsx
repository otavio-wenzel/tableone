"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface CaptainTeamOption {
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

interface TeamTournamentSignupProps {
  slug: string;
  minRoster: number;
  maxRoster: number;
  onRegistered: () => void;
}

export function TeamTournamentSignup({
  slug,
  minRoster,
  maxRoster,
  onRegistered,
}: TeamTournamentSignupProps) {
  const [teams, setTeams] = useState<CaptainTeamOption[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/teams?captain=1")
      .then((r) => (r.ok ? r.json() : { teams: [] }))
      .then((json) => {
        const list: CaptainTeamOption[] = json.teams ?? [];
        setTeams(list);
        if (list.length > 0) {
          setSelectedTeamId(list[0].id);
          setSelectedPlayerIds(
            list[0].members.slice(0, maxRoster).map((m) => m.playerId)
          );
        }
      })
      .finally(() => setLoading(false));
  }, [maxRoster]);

  const currentTeam = teams.find((t) => t.id === selectedTeamId) ?? null;

  function handleSelectTeam(teamId: string) {
    setSelectedTeamId(teamId);
    const tm = teams.find((t) => t.id === teamId);
    setSelectedPlayerIds(
      tm ? tm.members.slice(0, maxRoster).map((m) => m.playerId) : []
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
    if (!selectedTeamId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "team_signup",
          teamId: selectedTeamId,
          rosterPlayerIds: selectedPlayerIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error ?? "Erro ao inscrever equipe.",
        });
        return;
      }
      setFeedback({ type: "ok", text: "Equipe inscrita com sucesso!" });
      onRegistered();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <p className="text-xs text-zinc-400">
        Verificando equipes onde você é capitão...
      </p>
    );
  }

  if (teams.length === 0) {
    return (
      <p className="text-sm text-zinc-400">
        Apenas o <strong>capitão</strong> de uma equipe pode inscrevê-la neste torneio.{" "}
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
          Escolha sua Equipe
        </label>
        <select
          value={selectedTeamId}
          onChange={(e) => handleSelectTeam(e.target.value)}
          className="mt-1.5 w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
        >
          {teams.map((tm) => (
            <option key={tm.id} value={tm.id}>
              [{tm.tag}] {tm.name} ({tm.members.length} membros)
            </option>
          ))}
        </select>
      </div>

      {currentTeam && (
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
            {currentTeam.members.map((m) => {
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
                    <span className="ml-auto text-[10px] text-amber-300">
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
        {busy ? "Inscrevendo equipe..." : "Confirmar Inscrição da Equipe"}
      </button>
    </div>
  );
}