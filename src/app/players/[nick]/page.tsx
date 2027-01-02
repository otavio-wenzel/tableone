"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AwardBadge } from "@/components/AwardBadge";
import { CountryBadge } from "@/components/CountryBadge";
import { CountrySelect } from "@/components/CountrySelect";
import { SquadTagBadge } from "@/components/SquadTagBadge";
import type { BestAwardBadge } from "@/lib/awards-constants";
import { formatFriendCode } from "@/lib/auth/nick";
import {
  BATTLE_FORMAT_LABELS,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";

interface PlayerSquadOption {
  id: string;
  tag: string;
  name: string;
}

interface PlayerProfileData {
  player: {
    id: string;
    displayNick: string;
    hasAccount: boolean;
    friendCode: string | null;
    countryCode: string | null;
    region: string | null;
    showPrimarySquadTag?: boolean;
    primarySquadId?: string | null;
  };
  primarySquad?: PlayerSquadOption | null;
  mySquads?: PlayerSquadOption[];
  isOwner: boolean;
  bestAward: BestAwardBadge | null;
  trophyCounts: {
    first: number;
    second: number;
    third: number;
    fourth: number;
  };
  stats: {
    tournamentsPlayed: number;
    wins: number;
    losses: number;
    winRate: number;
  };
  awards: Array<{
    id: string;
    awardedAt: string;
    badge: BestAwardBadge;
    tournamentName: string | null;
    tournamentSlug: string | null;
    leagueName: string | null;
    leagueSlug: string | null;
  }>;
  history: Array<{
    tournamentId: string;
    name: string;
    slug: string;
    battleFormat: string;
    status: string;
    finalPlacement: number | null;
  }>;
}

function PlayerProfileContent() {
  const params = useParams<{ nick: string }>();
  const nick = params.nick;

  const [data, setData] = useState<PlayerProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [friendCodeInput, setFriendCodeInput] = useState("");
  const [countryCodeInput, setCountryCodeInput] = useState("");
  const [regionInput, setRegionInput] = useState("");
  const [showSquadTagInput, setShowSquadTagInput] = useState(false);
  const [primarySquadIdInput, setPrimarySquadIdInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/players/${encodeURIComponent(nick)}`);
      if (!res.ok) {
        setData(null);
        return;
      }
      const json: PlayerProfileData = await res.json();
      setData(json);
      setFriendCodeInput(
        formatFriendCode(json.player.friendCode) ?? json.player.friendCode ?? ""
      );
      setCountryCodeInput(json.player.countryCode ?? "");
      setRegionInput(json.player.region ?? "");
      setShowSquadTagInput(Boolean(json.player.showPrimarySquadTag));
      setPrimarySquadIdInput(
        json.player.primarySquadId ?? json.mySquads?.[0]?.id ?? ""
      );
    } finally {
      setLoading(false);
    }
  }, [nick]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const squads = data?.mySquads ?? [];
      const chosenSquadId =
        showSquadTagInput && squads.length > 0
          ? squads.length === 1
            ? squads[0].id
            : primarySquadIdInput || null
          : primarySquadIdInput || null;

      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          friendCode: friendCodeInput,
          countryCode: countryCodeInput || null,
          region: regionInput,
          showPrimarySquadTag: showSquadTagInput,
          primarySquadId: chosenSquadId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error ?? "Erro ao salvar alterações.",
        });
        return;
      }
      setFeedback({ type: "ok", text: "Perfil atualizado com sucesso!" });
      await loadProfile();
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyFriendCode() {
    if (!data?.player.friendCode) return;
    await navigator.clipboard.writeText(data.player.friendCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
        Carregando perfil...
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center space-y-4">
        <p className="text-zinc-300">Treinador não encontrado.</p>
        <Link href="/" className="text-emerald-400 underline text-sm">
          Voltar para Table One
        </Link>
      </main>
    );
  }

  const {
    player,
    primarySquad,
    mySquads = [],
    isOwner,
    bestAward,
    trophyCounts,
    stats,
    awards,
    history,
  } = data;
  const formattedCode = formatFriendCode(player.friendCode);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-5xl px-4 py-8 space-y-6">
        <header className="border-b border-zinc-800 pb-5 space-y-3">
          <Link
            href="/"
            className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
          >
            ← Voltar para Table One
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-extrabold">
                  {player.displayNick}
                </h1>
                <CountryBadge countryCode={player.countryCode} />
                {primarySquad && (
                  <SquadTagBadge
                    tag={primarySquad.tag}
                    name={primarySquad.name}
                  />
                )}
                <AwardBadge award={bestAward} showLabel />
              </div>
              <p className="text-xs text-zinc-400">
                {player.hasAccount
                  ? "Conta verificada"
                  : "Perfil sem conta vinculada (aguardando vínculo)"}
                {player.region ? ` · ${player.region}` : ""}
              </p>
            </div>

            {formattedCode && (
              <button
                type="button"
                onClick={handleCopyFriendCode}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
              >
                {copied
                  ? "✔ Código copiado!"
                  : `📋 Código: ${formattedCode}`}
              </button>
            )}
          </div>
        </header>

        {/* RESUMO DE ESTATÍSTICAS */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">Torneios</p>
            <p className="mt-1 text-2xl font-bold">{stats.tournamentsPlayed}</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">Vitórias</p>
            <p className="mt-1 text-2xl font-bold text-emerald-400">
              {stats.wins}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">Derrotas</p>
            <p className="mt-1 text-2xl font-bold text-zinc-200">
              {stats.losses}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <p className="text-xs text-zinc-400">Aproveitamento</p>
            <p className="mt-1 text-2xl font-bold text-sky-300">
              {stats.winRate}%
            </p>
          </div>
        </section>

        {/* SALA DE TROFÉUS COMPLETA */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">Sala de Troféus</h2>
            <div className="flex gap-3 text-xs text-zinc-300">
              <span>🏆 {trophyCounts.first}× 1º</span>
              <span>🥈 {trophyCounts.second}× 2º</span>
              <span>🥉 {trophyCounts.third}× 3º</span>
              <span>🎖️ {trophyCounts.fourth}× 4º</span>
            </div>
          </div>

          {awards.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Nenhuma medalha de pódio conquistada ainda.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {awards.map((aw) => (
                <div
                  key={aw.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5"
                >
                  <div className="space-y-1">
                    <AwardBadge award={aw.badge} showLabel />
                    <p className="text-sm font-semibold text-zinc-100">
                      {aw.tournamentSlug ? (
                        <Link
                          href={`/tournaments/${aw.tournamentSlug}`}
                          className="hover:text-emerald-300"
                        >
                          {aw.tournamentName}
                        </Link>
                      ) : (
                        aw.leagueName ?? "Competição"
                      )}
                    </p>
                  </div>
                  <span className="text-[11px] text-zinc-500">
                    {new Date(aw.awardedAt).toLocaleDateString("pt-BR")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* CONFIGURAÇÕES DO PRÓPRIO TREINADOR */}
        {isOwner && (
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
            <h2 className="text-base font-bold">Meus Dados de Treinador</h2>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Código de Amizade (12 dígitos)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={friendCodeInput}
                    onChange={(e) => setFriendCodeInput(e.target.value)}
                    placeholder="1234 5678 9012"
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>

                <CountrySelect
                  value={countryCodeInput}
                  onChange={setCountryCodeInput}
                />

                <div>
                  <label className="block text-xs font-medium text-zinc-400">
                    Cidade / Estado (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={50}
                    value={regionInput}
                    onChange={(e) => setRegionInput(e.target.value)}
                    placeholder="Ex: Curitiba - PR"
                    className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* CONFIGURAÇÃO DE EXIBIÇÃO DA TAG DE ESQUADRÃO PRINCIPAL */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-3">
                <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={mySquads.length === 0}
                    checked={showSquadTagInput}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setShowSquadTagInput(next);
                      if (next && !primarySquadIdInput && mySquads[0]) {
                        setPrimarySquadIdInput(mySquads[0].id);
                      }
                    }}
                    className="mt-0.5 h-4 w-4 accent-emerald-500 disabled:opacity-50"
                  />
                  <span className="leading-snug text-zinc-200">
                    Exibir tag do meu esquadrão principal no perfil e nas classificações
                    <span className="block text-[11px] text-zinc-500">
                      {mySquads.length === 0
                        ? "Entre ou crie um esquadrão para habilitar sua tag ao lado da bandeira."
                        : mySquads.length === 1
                        ? `Exibirá a tag ${mySquads[0].tag} (${mySquads[0].name}) ao lado do seu nick.`
                        : "Como você participa de mais de um esquadrão, escolha abaixo qual será seu esquadrão principal."}
                    </span>
                  </span>
                </label>

                {showSquadTagInput && mySquads.length > 1 && (
                  <div className="max-w-sm pl-6">
                    <label className="block text-[11px] font-medium text-zinc-400">
                      Esquadrão Principal
                    </label>
                    <select
                      value={primarySquadIdInput}
                      onChange={(e) => setPrimarySquadIdInput(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">Selecione seu esquadrão principal...</option>
                      {mySquads.map((sq) => (
                        <option key={sq.id} value={sq.id}>
                          {sq.tag} — {sq.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                {feedback ? (
                  <p
                    className={`text-xs ${
                      feedback.type === "ok"
                        ? "text-emerald-300"
                        : "text-red-300"
                    }`}
                  >
                    {feedback.text}
                  </p>
                ) : (
                  <span />
                )}

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  {saving ? "Salvando..." : "Salvar Dados"}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* HISTÓRICO DE TORNEIOS */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3">
          <h2 className="text-base font-bold">Histórico de Torneios</h2>
          {history.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Nenhuma participação registrada ainda.
            </p>
          ) : (
            <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/60">
              {history.map((item) => (
                <Link
                  key={item.tournamentId}
                  href={`/tournaments/${item.slug}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-zinc-900/70"
                >
                  <div>
                    <p className="font-semibold text-zinc-100">{item.name}</p>
                    <p className="text-xs text-zinc-400">
                      {BATTLE_FORMAT_LABELS[item.battleFormat] ??
                        item.battleFormat}{" "}
                      · {TOURNAMENT_STATUS_LABELS[item.status] ?? item.status}
                    </p>
                  </div>
                  {item.finalPlacement && (
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                      {item.finalPlacement}º lugar
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function PlayerProfilePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-950 text-zinc-100 p-8 text-center text-sm text-zinc-400">
          Carregando perfil...
        </main>
      }
    >
      <PlayerProfileContent />
    </Suspense>
  );
}