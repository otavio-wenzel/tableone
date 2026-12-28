"use client";

import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ADVANCE_SCOPE_LABELS,
  BATTLE_FORMAT_LABELS,
  STAGE_FORMAT_LABELS,
  TIME_SCOPE_LABELS,
  TOURNAMENT_STATUS_LABELS,
  formatDurationMinutes,
} from "@/lib/tournament-constants";
import {
  ShowSixBuilder,
  type CatalogMove,
  type CatalogSpecies,
} from "@/components/ShowSixBuilder";
import { ShowSixTeamCard } from "@/components/ShowSixTeamCard";
import { TournamentBracketPanel } from "@/components/TournamentBracketPanel";
import { AwardBadge } from "@/components/AwardBadge";
import type { BestAwardBadge } from "@/lib/awards-constants";
import { TournamentChatPanel } from "@/components/TournamentChatPanel";
import { TeamTournamentSignup } from "@/components/TeamTournamentSignup";

interface TournamentDetailResponse {
  tournament: {
    id: string;
    name: string;
    slug: string;
    status: string;
    mode: string;
    registrationMode: string;
    maxParticipants: number | null;
    bestOf: number;
    battleFormat: string;
    isHybridFormat: boolean;
    allowMegas: boolean;
    maxMegasPerTeam: number;
    requireShowSix: boolean;
    showSixVisibility: string;
    showSixLockPolicy: string;
    isAtomic: boolean;
    startMode?: string;
    roundDurationMinutes: number;
    chatEnabled: boolean;
    startsAt?: string | null;
    endsAt?: string | null;
    teamMatchSize?: number | null;
    teamMaxRosterSize?: number | null;
  };
  stages: Array<{
    id: string;
    order: number;
    name: string;
    format: string;
    maxRounds: number | null;
    playersPerGroup: number | null;
    advanceCount: number | null;
    advanceScope: string;
    timeControlScope: string;
    durationMinutes: number;
    releaseAllRoundsAtOnce: boolean;
  }>;
  boardConfigs: Array<{
    boardNumber: number;
    battleFormat: string;
  }>;
  participants: Array<{
    id: string;
    playerId: string | null;
    displayNick: string;
    bestAward?: BestAwardBadge | null;
    hasAccount: boolean;
    hasShowSix: boolean;
    showSixLocked: boolean;
  }>;
  viewer: {
    authenticated: boolean;
    adminRole: "MASTER" | "ADMIN" | null;
    isRegistered: boolean;
    myShowSix: {
      entryId: string;
      lockedAt: string | null;
      pokemon: Array<{
        slot: number;
        speciesId: string;
        isShadow: boolean;
        fastMoveId: string;
        chargedMove1Id: string;
        chargedMove2Id: string | null;
        chargedMove3Id: string | null;
      }>;
    } | null;
  };
}

interface SavedTeamOption {
  id: string;
  name: string;
  battleFormat: string;
  pokemon: Array<{
    slot: number;
    speciesId: string;
    isShadow: boolean;
    fastMoveId: string;
    chargedMove1Id: string;
    chargedMove2Id: string | null;
    chargedMove3Id: string | null;
  }>;
}

async function safeJson(res: Response) {
  const raw = await res.text();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return { error: `Erro HTTP ${res.status}.` };
  }
}

function TournamentDetailContent() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [data, setData] = useState<TournamentDetailResponse | null>(null);
  const [savedTeams, setSavedTeams] = useState<SavedTeamOption[]>([]);
  const [catalog, setCatalog] = useState<{
    species: CatalogSpecies[];
    moves: Record<string, CatalogMove>;
  } | null>(null);

  const [signupTeamTab, setSignupTeamTab] = useState<"saved" | "new">("saved");
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [newTeamName, setNewTeamName] = useState("");
  const [manualNicks, setManualNicks] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, cRes, sRes] = await Promise.all([
        fetch(`/api/tournaments/${slug}`),
        fetch("/api/catalog"),
        fetch("/api/saved-teams"),
      ]);

      if (tRes.ok) {
        setData(await tRes.json());
      }
      if (cRes.ok) {
        setCatalog(await cRes.json());
      }
      if (sRes.ok) {
        const sJson = await sRes.json();
        const list: SavedTeamOption[] = sJson.teams ?? [];
        setSavedTeams(list);
        if (list.length > 0) {
          setSelectedTeamId((prev) => prev || list[0].id);
        } else {
          setSignupTeamTab("new");
        }
      }
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const speciesMap = useMemo(
    () => new Map((catalog?.species ?? []).map((s) => [s.id, s])),
    [catalog]
  );

  const selectedSavedTeam = useMemo(
    () => savedTeams.find((t) => t.id === selectedTeamId) ?? null,
    [savedTeams, selectedTeamId]
  );

  async function handleSelfSignup() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "self_signup",
          savedShowSixId: data?.tournament.requireShowSix
            ? selectedTeamId || undefined
            : undefined,
        }),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setMessage({ type: "err", text: json.error ?? "Erro ao se inscrever." });
        return;
      }
      setMessage({ type: "ok", text: "Inscrição confirmada com sucesso!" });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSignupWithNewTeam(
    payload: Array<{
      slot: number;
      speciesId: string;
      isShadow: boolean;
      fastMoveId: string;
      chargedMove1Id: string;
      chargedMove2Id: string | null;
    }>
  ) {
    if (newTeamName.trim().length < 2) {
      return {
        ok: false,
        errors: [
          "Informe um nome com pelo menos 2 caracteres para salvar o time.",
        ],
      };
    }

    const res = await fetch(`/api/tournaments/${slug}/participants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "self_signup_new_team",
        teamName: newTeamName.trim(),
        team: payload,
      }),
    });

    const json = await safeJson(res);
    if (!res.ok) {
      return {
        ok: false,
        errors: json.errors ?? [
          json.error ?? "Não foi possível inscrever o time.",
        ],
      };
    }

    setNewTeamName("");
    setMessage({
      type: "ok",
      text: "Time salvo na sua biblioteca e inscrição confirmada!",
    });
    await loadAll();
    return { ok: true };
  }

  async function handleWithdraw(participantId?: string) {
    setBusy(true);
    setMessage(null);
    try {
      const qs = participantId ? `?participantId=${participantId}` : "";
      const res = await fetch(`/api/tournaments/${slug}/participants${qs}`, {
        method: "DELETE",
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setMessage({
          type: "err",
          text: json.error ?? "Erro ao remover inscrição.",
        });
        return;
      }
      setMessage({ type: "ok", text: "Inscrição removida." });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleManualAdd(e: FormEvent) {
    e.preventDefault();
    const nicks = manualNicks
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (nicks.length === 0) return;

    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "manual_add", nicks }),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setMessage({
          type: "err",
          text: json.error ?? "Erro ao adicionar jogadores.",
        });
        return;
      }

      const summary = [
        json.added?.length ? `Adicionados: ${json.added.join(", ")}` : null,
        json.skipped?.length ? `Ignorados: ${json.skipped.join(", ")}` : null,
      ]
        .filter(Boolean)
        .join(" | ");

      setManualNicks("");
      setMessage({ type: "ok", text: summary || "Operação concluída." });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleChangeStatus(nextStatus: string) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/tournaments/${slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await safeJson(res);
      if (!res.ok) {
        setMessage({
          type: "err",
          text: json.error ?? "Erro ao alterar status.",
        });
        return;
      }
      setMessage({
        type: "ok",
        text: `Status alterado para ${TOURNAMENT_STATUS_LABELS[nextStatus]}.`,
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando torneio...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Torneio não encontrado.</p>
        <Link href="/tournaments" className="text-emerald-400 underline text-sm">
          Voltar para torneios
        </Link>
      </main>
    );
  }

  const { tournament, stages, boardConfigs, participants, viewer } = data;
  const primaryStage = stages[0];

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-6xl px-4 py-8 space-y-6">
        <header className="border-b border-zinc-800 pb-5 space-y-3">
          <Link
            href="/tournaments"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Todos os Torneios
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold">
              {tournament.name}
            </h1>
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
              {TOURNAMENT_STATUS_LABELS[tournament.status]}
            </span>
            <Link
              href={`/metagame?tournamentId=${tournament.id}`}
              className="rounded-full border border-sky-500/40 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
            >
              📊 Metagame
            </Link>
          </div>

          <div className="flex flex-wrap gap-2 text-xs text-zinc-300">
            <span className="rounded-md bg-zinc-900 border border-zinc-800 px-2.5 py-1">
              {tournament.isHybridFormat
                ? "Equipes Híbrido"
                : BATTLE_FORMAT_LABELS[tournament.battleFormat]}
            </span>
            {primaryStage && (
              <span className="rounded-md bg-zinc-900 border border-zinc-800 px-2.5 py-1">
                {STAGE_FORMAT_LABELS[primaryStage.format]}
                {primaryStage.maxRounds
                  ? ` (${primaryStage.maxRounds} rodadas)`
                  : ""}
              </span>
            )}
            <span className="rounded-md bg-zinc-900 border border-zinc-800 px-2.5 py-1">
              MD{tournament.bestOf} ·{" "}
              {formatDurationMinutes(tournament.roundDurationMinutes)}
            </span>
            <span className="rounded-md bg-zinc-900 border border-zinc-800 px-2.5 py-1">
              {tournament.allowMegas ? "Mega Permitida (1)" : "Sem Megas"}
            </span>
            <span className="rounded-md bg-zinc-900 border border-zinc-800 px-2.5 py-1">
              {tournament.requireShowSix
                ? tournament.showSixLockPolicy === "FIXED_TOURNAMENT"
                  ? "Show 6 Fixo"
                  : "Show 6 por Rodada"
                : "Sem Show 6"}
            </span>
          </div>

          {tournament.isHybridFormat && boardConfigs.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1 text-xs">
              {boardConfigs.map((b) => (
                <span
                  key={b.boardNumber}
                  className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-sky-200"
                >
                  Mesa {b.boardNumber}: {BATTLE_FORMAT_LABELS[b.battleFormat]}
                </span>
              ))}
            </div>
          )}
        </header>

        {/* RESUMO DAS FASES CONFIGURADAS */}
        {stages.length > 0 && (
          <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {stages.map((st) => (
              <div
                key={st.id}
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    Fase {st.order}
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {formatDurationMinutes(st.durationMinutes)}{" "}
                    {TIME_SCOPE_LABELS[st.timeControlScope] ?? ""}
                  </span>
                </div>
                <p className="text-sm font-bold text-zinc-100">{st.name}</p>
                <p className="text-xs text-zinc-400">
                  {STAGE_FORMAT_LABELS[st.format] ?? st.format}
                  {st.maxRounds ? ` · ${st.maxRounds} rodadas` : ""}
                  {st.playersPerGroup ? ` · ${st.playersPerGroup}/grupo` : ""}
                </p>
                {st.advanceCount && (
                  <p className="text-xs text-emerald-300">
                    Classifica {st.advanceCount}{" "}
                    {ADVANCE_SCOPE_LABELS[st.advanceScope] ?? ""}
                  </p>
                )}
                {st.releaseAllRoundsAtOnce && (
                  <p className="text-[11px] text-sky-300">
                    Todas as rodadas liberadas juntas
                  </p>
                )}
              </div>
            ))}
          </section>
        )}

        {message && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm ${
              message.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-red-500/40 bg-red-500/10 text-red-300"
            }`}
          >
            {message.text}
          </div>
        )}

        {/* PAINEL DE INSCRIÇÃO DO JOGADOR */}
        {tournament.status === "REGISTRATION_OPEN" &&
          tournament.registrationMode === "OPEN_SIGNUP" && (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-4">
              <h2 className="text-base font-bold">Sua Inscrição</h2>

              {!viewer.authenticated ? (
                <p className="text-sm text-zinc-400">
                  <Link href="/login" className="text-emerald-400 underline">
                    Entre na sua conta
                  </Link>{" "}
                  para se inscrever neste torneio.
                </p>
              ) : tournament.mode === "TEAM" ? (
                <TeamTournamentSignup
                  slug={tournament.slug}
                  minRoster={tournament.teamMatchSize ?? 6}
                  maxRoster={tournament.teamMaxRosterSize ?? 10}
                  onRegistered={loadAll}
             />) : viewer.isRegistered ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-emerald-300 font-medium">
                      ✔ Você está inscrito neste torneio.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleWithdraw()}
                      className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
                    >
                      Cancelar inscrição
                    </button>
                  </div>

                  {viewer.myShowSix && catalog && (
                    <ShowSixTeamCard
                      slots={viewer.myShowSix.pokemon}
                      speciesMap={speciesMap}
                      movesMap={catalog.moves}
                      compact
                    />
                  )}
                </div>
              ) : !tournament.requireShowSix ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSelfSignup}
                  className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  {busy ? "Inscrevendo..." : "Confirmar Inscrição"}
                </button>
              ) : (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSignupTeamTab("saved")}
                      className={`rounded-lg px-3.5 py-2 text-xs font-semibold border transition ${
                        signupTeamTab === "saved"
                          ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                          : "border-zinc-700 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      Usar time salvo ({savedTeams.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSignupTeamTab("new")}
                      className={`rounded-lg px-3.5 py-2 text-xs font-semibold border transition ${
                        signupTeamTab === "new"
                          ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                          : "border-zinc-700 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      + Criar novo time agora
                    </button>
                  </div>

                  {signupTeamTab === "saved" ? (
                    <div className="space-y-4">
                      {savedTeams.length === 0 ? (
                        <p className="text-sm text-amber-300">
                          Você ainda não tem times salvos. Use a aba &quot;+ Criar novo time agora&quot;.
                        </p>
                      ) : (
                        <>
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              Escolha um Time Show 6 da sua biblioteca
                            </label>
                            <select
                              value={selectedTeamId}
                              onChange={(e) => setSelectedTeamId(e.target.value)}
                              className="mt-1.5 w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                            >
                              {savedTeams.map((team) => (
                                <option key={team.id} value={team.id}>
                                  {team.name} ({BATTLE_FORMAT_LABELS[team.battleFormat]})
                                </option>
                              ))}
                            </select>
                          </div>

                          {selectedSavedTeam && catalog && (
                            <ShowSixTeamCard
                              slots={selectedSavedTeam.pokemon}
                              speciesMap={speciesMap}
                              movesMap={catalog.moves}
                              compact
                            />
                          )}

                          <button
                            type="button"
                            disabled={busy || !selectedTeamId}
                            onClick={handleSelfSignup}
                            className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                          >
                            {busy
                              ? "Inscrevendo..."
                              : "Confirmar Inscrição com Este Time"}
                          </button>
                        </>
                      )}
                    </div>
                  ) : (
                    catalog && (
                      <div className="space-y-4">
                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                            Nome do Time (será salvo também na sua biblioteca)
                          </label>
                          <input
                            type="text"
                            value={newTeamName}
                            onChange={(e) => setNewTeamName(e.target.value)}
                            placeholder={`Ex: ${tournament.name.slice(0, 30)}`}
                            maxLength={60}
                            className="mt-1.5 w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>

                        <ShowSixBuilder
                          catalog={catalog}
                          allowMegas={tournament.allowMegas}
                          maxMegasPerTeam={tournament.maxMegasPerTeam}
                          enforceSpeciesClause={true}
                          submitLabel="Salvar Time e Confirmar Inscrição"
                          onSave={handleSignupWithNewTeam}
                        />
                      </div>
                    )
                  )}
                </div>
              )}
            </section>
          )}

        {/* MEU SHOW 6 QUANDO TORNEIO JÁ ESTÁ EM ANDAMENTO */}
        {tournament.status !== "REGISTRATION_OPEN" &&
          viewer.myShowSix &&
          catalog && (
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">
                  Seu Time Show 6 Registrado
                </h2>
                {viewer.myShowSix.lockedAt && (
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/40 px-2.5 py-0.5 text-xs text-amber-300">
                    🔒 Travado para o torneio
                  </span>
                )}
              </div>
              <ShowSixTeamCard
                slots={viewer.myShowSix.pokemon}
                speciesMap={speciesMap}
                movesMap={catalog.moves}
                compact
              />
            </section>
          )}

        {/* CHAVEAMENTO, CONFRONTOS E CLASSIFICAÇÃO */}
        {(tournament.status === "IN_PROGRESS" ||
          tournament.status === "COMPLETED") && (
          <TournamentBracketPanel
            slug={tournament.slug}
            bestOf={tournament.bestOf}
            tournamentStatus={tournament.status}
            isAdmin={Boolean(viewer.adminRole)}
            catalog={catalog}
            onTournamentUpdated={loadAll}
          />
        )}

        {tournament.chatEnabled && (
          <TournamentChatPanel slug={tournament.slug} />
        )}

        {/* PAINEL DO ADMIN */}
        {viewer.adminRole && (
          <section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-emerald-300">
                  Painel do Administrador ({viewer.adminRole})
                </h2>
                <p className="text-xs text-zinc-400">
                  Controle o status do torneio e adicione jogadores manualmente pelo nick do Pokémon GO.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {tournament.status === "DRAFT" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleChangeStatus("REGISTRATION_OPEN")}
                    className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950"
                  >
                    Abrir Inscrições
                  </button>
                )}
                {tournament.status === "REGISTRATION_OPEN" && (
                  <button
                    type="button"
                    disabled={busy || participants.length < 2}
                    onClick={() => handleChangeStatus("IN_PROGRESS")}
                    className="rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-40"
                  >
                    Iniciar Torneio (Travar Show 6)
                  </button>
                )}
                {tournament.status === "IN_PROGRESS" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleChangeStatus("COMPLETED")}
                    className="rounded-lg bg-sky-400 px-3.5 py-2 text-xs font-semibold text-zinc-950"
                  >
                    Encerrar Torneio
                  </button>
                )}
              </div>
            </div>

            {(tournament.status === "DRAFT" ||
              tournament.status === "REGISTRATION_OPEN") && (
              <form onSubmit={handleManualAdd} className="space-y-2.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Adicionar jogadores manualmente (1 nick por linha ou separados por vírgula)
                </label>
                <textarea
                  rows={3}
                  value={manualNicks}
                  onChange={(e) => setManualNicks(e.target.value)}
                  placeholder={"TreinadorAlpha\nTreinadorBeta\nTreinadorGamma"}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-sm focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !manualNicks.trim()}
                  className="rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  Adicionar à lista
                </button>
              </form>
            )}
          </section>
        )}

        {/* LISTA DE PARTICIPANTES */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <h2 className="text-base font-bold">
            Participantes ({participants.length}
            {tournament.maxParticipants ? `/${tournament.maxParticipants}` : ""})
          </h2>

          {participants.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Nenhum participante inscrito ainda.
            </p>
          ) : (
            <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/50">
              {participants.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-xs font-mono text-zinc-500">
                      #{idx + 1}
                    </span>
                    <Link
                        href={`/players/${encodeURIComponent(p.displayNick)}`}
                        className="font-semibold text-zinc-100 hover:text-emerald-300"
                        >
                        {p.displayNick}
                    </Link>
                    <AwardBadge award={p.bestAward} />
                    {!p.hasAccount && (
                      <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                        Sem conta (aguardando vínculo)
                      </span>
                    )}
                    {p.hasShowSix && (
                      <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300">
                        {p.showSixLocked
                          ? "🔒 Show 6 travado"
                          : "✔ Show 6 enviado"}
                      </span>
                    )}
                  </div>

                  {viewer.adminRole &&
                    (tournament.status === "DRAFT" ||
                      tournament.status === "REGISTRATION_OPEN") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleWithdraw(p.id)}
                        className="text-xs text-red-400 hover:underline"
                      >
                        Remover
                      </button>
                    )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function TournamentDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando torneio...
        </main>
      }
    >
      <TournamentDetailContent />
    </Suspense>
  );
}