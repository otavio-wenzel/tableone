"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BATTLE_FORMAT_LABELS,
  STAGE_FORMAT_LABELS,
  TOURNAMENT_STATUS_LABELS,
} from "@/lib/tournament-constants";

interface TournamentListItem {
  id: string;
  name: string;
  slug: string;
  status: string;
  mode: string;
  registrationMode: string;
  battleFormat: string;
  isHybridFormat: boolean;
  allowMegas: boolean;
  requireShowSix: boolean;
  isAtomic: boolean;
  roundDurationMinutes: number;
  maxParticipants: number | null;
  participantCount: number;
  primaryStageFormat: string | null;
}

export default function TournamentsPage() {
  const [tournaments, setTournaments] = useState<TournamentListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/tournaments")
      .then((r) => r.json())
      .then((d) => setTournaments(d.tournaments ?? []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-5xl px-4 py-8 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-5">
          <div>
            <Link
              href="/"
              className="text-xs font-semibold uppercase tracking-wider text-emerald-400 hover:underline"
            >
              ← Voltar para Table One
            </Link>
            <h1 className="mt-1 text-2xl font-bold">Torneios</h1>
            <p className="text-sm text-zinc-400">
              Torneios atômicos rápidos, copas comunitárias e confrontos de equipes.
            </p>
          </div>

          <Link
            href="/tournaments/new"
            className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            + Criar Torneio
          </Link>
        </header>

        {loading ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-10 text-center text-sm text-zinc-400">
            Carregando torneios...
          </div>
        ) : tournaments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center space-y-3">
            <p className="text-zinc-300 font-medium">
              Nenhum torneio criado ainda.
            </p>
            <Link
              href="/tournaments/new"
              className="inline-block rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950"
            >
              Criar o primeiro torneio
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {tournaments.map((t) => (
              <Link
                key={t.id}
                href={`/tournaments/${t.slug}`}
                className="block rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 transition hover:border-emerald-500/50"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-lg font-bold text-zinc-100">{t.name}</h2>
                  <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                    {TOURNAMENT_STATUS_LABELS[t.status] ?? t.status}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-zinc-200">
                    {t.isHybridFormat
                      ? "Híbrido (Equipes)"
                      : BATTLE_FORMAT_LABELS[t.battleFormat] ?? t.battleFormat}
                  </span>
                  {t.primaryStageFormat && (
                    <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-zinc-300">
                      {STAGE_FORMAT_LABELS[t.primaryStageFormat]}
                    </span>
                  )}
                  {t.isAtomic && (
                    <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-amber-300">
                      ⚡ Atômico ({t.roundDurationMinutes} min)
                    </span>
                  )}
                  {t.allowMegas && (
                    <span className="rounded-md bg-pink-500/15 border border-pink-500/30 px-2 py-0.5 text-pink-300">
                      Mega Liberada
                    </span>
                  )}
                  {!t.requireShowSix && (
                    <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-zinc-400">
                      Sem Show 6
                    </span>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    Inscritos:{" "}
                    <strong className="text-zinc-200">
                      {t.participantCount}
                      {t.maxParticipants ? `/${t.maxParticipants}` : ""}
                    </strong>
                  </span>
                  <span>
                    {t.registrationMode === "MANUAL_ONLY"
                      ? "Inscrição Manual"
                      : "Inscrição Aberta"}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}