"use client";

import { useEffect, useMemo, useState } from "react";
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

export interface RegisteredSquadParticipant {
  id: string;
  teamId?: string | null;
  displayNick: string;
  roster?: Array<{
    playerId: string;
    displayNick: string;
    countryCode?: string | null;
  }>;
}

interface SquadTournamentSignupProps {
  slug: string;
  minRoster: number;
  maxRoster: number;
  canRegisterNew?: boolean;
  registeredParticipants: RegisteredSquadParticipant[];
  onRegistered: () => Promise<void> | void;
}

export function SquadTournamentSignup({
  slug,
  minRoster,
  maxRoster,
  canRegisterNew = true,
  registeredParticipants,
  onRegistered,
}: SquadTournamentSignupProps) {
  const [squads, setSquads] = useState<EligibleSquadOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Estado de nova inscrição
  const [showAddAnother, setShowAddAnother] = useState(false);
  const [selectedSquadId, setSelectedSquadId] = useState("");
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);

  // Estado de edição de esquadrão já inscrito
  const [editingSquadId, setEditingSquadId] = useState<string | null>(null);
  const [editPlayerIds, setEditPlayerIds] = useState<string[]>([]);

  useEffect(() => {
    fetch("/api/squads?captain=1")
      .then((r) => (r.ok ? r.json() : { teams: [] }))
      .then((json) => {
        setSquads(json.teams ?? []);
      })
      .finally(() => setLoading(false));
  }, []);

  const registeredByTeamId = useMemo(() => {
    const map = new Map<string, RegisteredSquadParticipant>();
    for (const p of registeredParticipants) {
      if (p.teamId) map.set(p.teamId, p);
    }
    return map;
  }, [registeredParticipants]);

  const myRegisteredSquads = useMemo(
    () => squads.filter((sq) => registeredByTeamId.has(sq.id)),
    [squads, registeredByTeamId]
  );

  const myAvailableSquads = useMemo(
    () => squads.filter((sq) => !registeredByTeamId.has(sq.id)),
    [squads, registeredByTeamId]
  );

  // Mantém o esquadrão selecionado sincronizado com a lista de disponíveis
  useEffect(() => {
    if (myAvailableSquads.length === 0) {
      setSelectedSquadId("");
      setSelectedPlayerIds([]);
      setShowAddAnother(false);
      return;
    }

    if (!myAvailableSquads.some((s) => s.id === selectedSquadId)) {
      const first = myAvailableSquads[0];
      setSelectedSquadId(first.id);
      setSelectedPlayerIds(
        first.members.slice(0, maxRoster).map((m) => m.playerId)
      );
    }
  }, [myAvailableSquads, selectedSquadId, maxRoster]);

  const currentAvailableSquad =
    myAvailableSquads.find((s) => s.id === selectedSquadId) ?? null;

  function handleSelectSquad(squadId: string) {
    setSelectedSquadId(squadId);
    const sq = myAvailableSquads.find((s) => s.id === squadId);
    setSelectedPlayerIds(
      sq ? sq.members.slice(0, maxRoster).map((m) => m.playerId) : []
    );
  }

  function toggleNewMember(playerId: string) {
    setSelectedPlayerIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : prev.length < maxRoster
        ? [...prev, playerId]
        : prev
    );
  }

  function openEditRoster(sq: EligibleSquadOption) {
    const reg = registeredByTeamId.get(sq.id);
    const validMemberIds = new Set(sq.members.map((m) => m.playerId));
    const currentIds = (reg?.roster ?? [])
      .map((r) => r.playerId)
      .filter((id) => validMemberIds.has(id));

    setEditingSquadId(sq.id);
    setEditPlayerIds(currentIds);
    setShowAddAnother(false);
    setFeedback(null);
  }

  function toggleEditMember(playerId: string) {
    setEditPlayerIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : prev.length < maxRoster
        ? [...prev, playerId]
        : prev
    );
  }

  async function handleSubmitNewSignup() {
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
      setShowAddAnother(false);
      setFeedback({ type: "ok", text: "Esquadrão inscrito com sucesso!" });
      await onRegistered();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRosterEdit(teamId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "team_update_roster",
          teamId,
          rosterPlayerIds: editPlayerIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error ?? "Erro ao atualizar o elenco.",
        });
        return;
      }
      setEditingSquadId(null);
      setFeedback({
        type: "ok",
        text: json.message ?? "Elenco do esquadrão atualizado!",
      });
      await onRegistered();
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdrawSquad(sq: EligibleSquadOption) {
    if (
      !window.confirm(
        `Deseja remover a inscrição do esquadrão "${sq.tag} ${sq.name}" deste torneio?`
      )
    ) {
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/tournaments/${slug}/participants?teamId=${encodeURIComponent(
          sq.id
        )}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error ?? "Não foi possível cancelar a inscrição.",
        });
        return;
      }
      if (editingSquadId === sq.id) {
        setEditingSquadId(null);
      }
      setFeedback({
        type: "ok",
        text: `Inscrição de ${sq.tag} ${sq.name} removida do torneio.`,
      });
      await onRegistered();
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

  // Só mostra o formulário de nova inscrição automaticamente se ainda não inscreveu nenhum;
  // caso já tenha inscrito, só aparece se tiver outros esquadrões disponíveis E clicar em "+ Inscrever outro esquadrão"
  const shouldShowNewForm =
    canRegisterNew &&
    myAvailableSquads.length > 0 &&
    (myRegisteredSquads.length === 0 || showAddAnother);

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2 text-xs ${
            feedback.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-red-500/40 bg-red-500/10 text-red-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* ESQUADRÕES DO USUÁRIO JÁ INSCRITOS (EDITAR ELENCO / CANCELAR INSCRIÇÃO) */}
      {myRegisteredSquads.length > 0 && (
        <div className="space-y-3">
          {myRegisteredSquads.map((sq) => {
            const reg = registeredByTeamId.get(sq.id);
            const isEditing = editingSquadId === sq.id;

            return (
              <div
                key={sq.id}
                className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.06] p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-sm font-bold text-emerald-200">
                      ✔ {sq.tag} {sq.name} inscrito
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      Elenco atual: {(reg?.roster ?? []).length} jogador(es)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        isEditing
                          ? setEditingSquadId(null)
                          : openEditRoster(sq)
                      }
                      className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
                    >
                      {isEditing ? "Fechar edição" : "✏️ Editar elenco"}
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleWithdrawSquad(sq)}
                      className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-40"
                    >
                      Cancelar inscrição
                    </button>
                  </div>
                </div>

                {!isEditing && reg?.roster && reg.roster.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {reg.roster.map((m) => (
                      <span
                        key={m.playerId}
                        className="rounded-md border border-zinc-800 bg-zinc-950/80 px-2 py-0.5 text-[11px] text-zinc-200"
                      >
                        {m.displayNick}
                      </span>
                    ))}
                  </div>
                )}

                {/* EDITOR DE ELENCO DO ESQUADRÃO JÁ INSCRITO */}
                {isEditing && (
                  <div className="border-t border-zinc-800 pt-3 space-y-3">
                    <p className="text-xs text-zinc-300">
                      Ajuste o elenco de <strong>{sq.tag} {sq.name}</strong> (mínimo{" "}
                      <strong>{minRoster}</strong>, máximo{" "}
                      <strong>{maxRoster}</strong> · selecionados:{" "}
                      <strong className="text-emerald-300">
                        {editPlayerIds.length}
                      </strong>
                      ):
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {sq.members.map((m) => {
                        const checked = editPlayerIds.includes(m.playerId);
                        const atLimit =
                          !checked && editPlayerIds.length >= maxRoster;

                        return (
                          <label
                            key={m.playerId}
                            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                              checked
                                ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-100 cursor-pointer"
                                : atLimit
                                ? "border-zinc-800/70 bg-zinc-950/40 text-zinc-500 cursor-not-allowed"
                                : "border-zinc-800 bg-zinc-950/60 text-zinc-300 cursor-pointer"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={atLimit}
                              onChange={() => toggleEditMember(m.playerId)}
                              className="h-3.5 w-3.5 accent-emerald-500"
                            />
                            <span className="font-semibold">
                              {m.displayNick}
                            </span>
                            {m.isCaptain && (
                              <span className="ml-auto text-[10px] font-bold text-amber-300">
                                CAP
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setEditingSquadId(null)}
                        className="rounded-lg border border-zinc-700 px-3.5 py-1.5 text-xs font-semibold text-zinc-300 hover:border-zinc-500"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={busy || editPlayerIds.length < minRoster}
                        onClick={() => handleSaveRosterEdit(sq.id)}
                        className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                      >
                        {busy ? "Salvando..." : "Salvar Elenco"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* BOTÃO PARA INSCREVER OUTRO ESQUADRÃO (SOMENTE SE HOUVER OUTRO DISPONÍVEL) */}
          {canRegisterNew &&
            myAvailableSquads.length > 0 &&
            !showAddAnother && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingSquadId(null);
                    setShowAddAnother(true);
                    setFeedback(null);
                  }}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                >
                  + Inscrever outro esquadrão ({myAvailableSquads.length}{" "}
                  disponível{myAvailableSquads.length > 1 ? "is" : ""})
                </button>
              </div>
            )}
        </div>
      )}

      {/* FORMULÁRIO DE INSCRIÇÃO DE NOVO ESQUADRÃO (APENAS DISPONÍVEIS) */}
      {shouldShowNewForm && (
        <div
          className={`space-y-4 ${
            myRegisteredSquads.length > 0
              ? "rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
              : ""
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              {myRegisteredSquads.length > 0
                ? "Inscrever outro esquadrão"
                : "Escolha seu Esquadrão"}
            </label>
            {myRegisteredSquads.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAddAnother(false)}
                className="text-xs text-zinc-400 hover:text-zinc-200"
              >
                Fechar ✕
              </button>
            )}
          </div>

          <select
            value={selectedSquadId}
            onChange={(e) => handleSelectSquad(e.target.value)}
            className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
          >
            {myAvailableSquads.map((sq) => (
              <option key={sq.id} value={sq.id}>
                {sq.tag} {sq.name} ({sq.members.length} membros)
              </option>
            ))}
          </select>

          {currentAvailableSquad && (
            <div className="space-y-2">
              <p className="text-xs text-zinc-400">
                Selecione o elenco do torneio (mínimo{" "}
                <strong>{minRoster}</strong>, máximo{" "}
                <strong>{maxRoster}</strong> · selecionados:{" "}
                <strong className="text-emerald-300">
                  {selectedPlayerIds.length}
                </strong>
                ):
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {currentAvailableSquad.members.map((m) => {
                  const checked = selectedPlayerIds.includes(m.playerId);
                  const atLimit =
                    !checked && selectedPlayerIds.length >= maxRoster;

                  return (
                    <label
                      key={m.playerId}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                        checked
                          ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-100 cursor-pointer"
                          : atLimit
                          ? "border-zinc-800/70 bg-zinc-950/40 text-zinc-500 cursor-not-allowed"
                          : "border-zinc-800 bg-zinc-950/60 text-zinc-300 cursor-pointer"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={atLimit}
                        onChange={() => toggleNewMember(m.playerId)}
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

          <button
            type="button"
            disabled={busy || selectedPlayerIds.length < minRoster}
            onClick={handleSubmitNewSignup}
            className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            {busy ? "Inscrevendo esquadrão..." : "Confirmar Inscrição do Esquadrão"}
          </button>
        </div>
      )}
    </div>
  );
}