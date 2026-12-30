"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CountryBadge } from "./CountryBadge";
import { AwardBadge } from "./AwardBadge";
import type {
  IndividualPlayerSquadTag,
  IndividualPlayerStatRow,
} from "@/lib/squad-stats";

type SortByOption = "matchWins" | "battleWins" | "winRate";

interface SquadIndividualRankingPanelProps {
  rows: IndividualPlayerStatRow[];
}

function getRowTeams(row: IndividualPlayerStatRow): IndividualPlayerSquadTag[] {
  if (row.teams && row.teams.length > 0) return row.teams;
  if (row.teamId && row.teamTag) {
    return [
      {
        id: row.teamId,
        tag: row.teamTag,
        name: row.teamName ?? "",
      },
    ];
  }
  return [];
}

export function SquadIndividualRankingPanel({
  rows,
}: SquadIndividualRankingPanelProps) {
  const [sortBy, setSortBy] = useState<SortByOption>("matchWins");
  const [squadFilter, setSquadFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const squadOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const r of rows) {
      for (const tm of getRowTeams(r)) {
        if (!map.has(tm.id)) {
          map.set(tm.id, {
            id: tm.id,
            label: `${tm.tag} ${tm.name}`.trim(),
          });
        }
      }
    }
    return [...map.values()].sort((a, b) =>
      a.label.localeCompare(b.label, "pt-BR")
    );
  }, [rows]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      const teams = getRowTeams(r);
      if (
        squadFilter !== "ALL" &&
        !teams.some((t) => t.id === squadFilter)
      ) {
        return false;
      }
      if (
        q &&
        !r.displayNick.toLowerCase().includes(q) &&
        !teams.some(
          (t) =>
            t.tag.toLowerCase().includes(q) ||
            t.name.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "battleWins") {
        if (b.battleWins !== a.battleWins) return b.battleWins - a.battleWins;
        if (b.battleDiff !== a.battleDiff) return b.battleDiff - a.battleDiff;
        if (b.matchWins !== a.matchWins) return b.matchWins - a.matchWins;
      } else if (sortBy === "winRate") {
        if (b.winRate !== a.winRate) return b.winRate - a.winRate;
        if (b.matchWins !== a.matchWins) return b.matchWins - a.matchWins;
        if (b.battleDiff !== a.battleDiff) return b.battleDiff - a.battleDiff;
      } else {
        if (b.matchWins !== a.matchWins) return b.matchWins - a.matchWins;
        if (b.battleWins !== a.battleWins) return b.battleWins - a.battleWins;
        if (b.battleDiff !== a.battleDiff) return b.battleDiff - a.battleDiff;
      }
      if (b.matchesPlayed !== a.matchesPlayed) {
        return b.matchesPlayed - a.matchesPlayed;
      }
      return a.displayNick.localeCompare(b.displayNick, "pt-BR");
    });
  }, [rows, sortBy, squadFilter, search]);

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-sky-200">
            ⭐ Ranking Individual dos Jogadores
          </h2>
          <p className="text-[11px] text-zinc-400">
            Desempenho individual em mesas (confrontos) e batalhas somadas ao longo do torneio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "matchWins" as const, label: "Por Mesas" },
            { id: "battleWins" as const, label: "Por Batalhas" },
            { id: "winRate" as const, label: "Aproveitamento" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSortBy(opt.id)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                sortBy === opt.id
                  ? "border-sky-400/60 bg-sky-500/15 text-sky-200"
                  : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* FILTROS */}
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar treinador ou esquadrão..."
          className="flex-1 min-w-44 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
        />

        {squadOptions.length > 1 && (
          <select
            value={squadFilter}
            onChange={(e) => setSquadFilter(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 focus:border-sky-500 focus:outline-none"
          >
            <option value="ALL">Todos os Esquadrões</option>
            {squadOptions.map((sq) => (
              <option key={sq.id} value={sq.id}>
                {sq.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {filteredAndSorted.length === 0 ? (
        <p className="py-6 text-center text-xs text-zinc-500">
          Nenhum jogador encontrado para este filtro.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-[10px] text-zinc-400 uppercase">
              <tr>
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Treinador</th>
                <th className="py-2 pr-2">Esquadrão</th>
                <th className="py-2 pr-2" title="Vitórias e derrotas em mesas">
                  Mesas (V–D)
                </th>
                <th
                  className="py-2 pr-2"
                  title="Vitórias e derrotas em batalhas individuais"
                >
                  Batalhas (V–D)
                </th>
                <th className="py-2 pr-2">Saldo</th>
                <th className="py-2 text-right">% Vit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {filteredAndSorted.map((row, idx) => {
                const teams = getRowTeams(row);
                const medal =
                  row.matchesPlayed > 0 && idx === 0
                    ? "🥇"
                    : row.matchesPlayed > 0 && idx === 1
                    ? "🥈"
                    : row.matchesPlayed > 0 && idx === 2
                    ? "🥉"
                    : null;

                return (
                  <tr key={row.playerId} className="text-zinc-200">
                    <td className="py-2 pr-2 font-mono text-zinc-400 whitespace-nowrap">
                      {medal ? `${medal} ` : ""}
                      {idx + 1}º
                    </td>
                    <td className="py-2 pr-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Link
                          href={`/players/${encodeURIComponent(row.displayNick)}`}
                          className="truncate font-semibold text-zinc-100 hover:text-emerald-300"
                        >
                          {row.displayNick}
                        </Link>
                        <CountryBadge countryCode={row.countryCode} />
                        <AwardBadge award={row.bestAward} />
                      </div>
                    </td>
                    <td className="py-2 pr-2">
                      {teams.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {teams.map((tm) => (
                            <Link
                              key={tm.id}
                              href={`/squads/${encodeURIComponent(tm.tag)}`}
                              title={tm.name}
                              className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200 hover:border-sky-500/50 whitespace-nowrap"
                            >
                              {tm.tag}
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <span className="text-zinc-500">—</span>
                      )}
                    </td>
                    <td className="py-2 pr-2 font-mono font-bold text-emerald-300 whitespace-nowrap">
                      {row.matchWins}–{row.matchLosses}
                    </td>
                    <td className="py-2 pr-2 font-mono text-zinc-200 whitespace-nowrap">
                      {row.battleWins}–{row.battleLosses}
                    </td>
                    <td className="py-2 pr-2 font-mono text-zinc-300 whitespace-nowrap">
                      {row.battleDiff > 0
                        ? `+${row.battleDiff}`
                        : row.battleDiff}
                    </td>
                    <td className="py-2 text-right font-mono text-zinc-300 whitespace-nowrap">
                      {row.matchesPlayed > 0 ? `${row.winRate}%` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}