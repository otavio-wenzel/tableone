import { NextResponse } from "next/server";
import { db } from "@/prisma/db";
import { METAGAME_ENABLED } from "@/lib/feature-flags";

interface MovesetAcc {
  movesetKey: string;
  fastMoveId: string;
  chargedIds: string[];
  chargedMove3Id: string | null;
  count: number;
}

interface SpeciesAcc {
  speciesId: string;
  entryIds: Set<string>;
  shadowCount: number;
  normalCount: number;
  movesets: Record<string, MovesetAcc>;
}

export async function GET(request: Request) {
  if (!METAGAME_ENABLED) {
    return NextResponse.json(
      {
        disabled: true,
        error: "As estatísticas de metagame estão temporariamente desativadas.",
      },
      { status: 503 }
    );
  }

  try {
    const url = new URL(request.url);
    const tournamentIdParam = url.searchParams.get("tournamentId") || "";
    const tournamentSlugParam = url.searchParams.get("tournament") || "";
    const leagueIdParam = url.searchParams.get("leagueId") || "";
    const seasonIdParam = url.searchParams.get("seasonId") || "";
    const battleFormatParam = url.searchParams.get("battleFormat") || "ALL";
    const megaFilterParam = url.searchParams.get("megaFilter") || "ALL"; // ALL | ONLY_MEGA | NO_MEGA
    const dateFromParam = url.searchParams.get("dateFrom") || "";
    const dateToParam = url.searchParams.get("dateTo") || "";

    const [allTournaments, allLeagues, allSeasons] = await Promise.all([
      db.orm.public.Tournament.all(),
      db.orm.public.League.all(),
      db.orm.public.Season.all(),
    ]);

    // Privacidade: apenas torneios concluídos ou em andamento com Show 6 PÚBLICO
    const publicTournaments = allTournaments
      .filter(
        (t) =>
          !t.deletedAt &&
          (t.status === "COMPLETED" ||
            (t.status === "IN_PROGRESS" && t.showSixVisibility === "PUBLIC"))
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const activeLeagues = allLeagues
      .filter((l) => !l.deletedAt)
      .sort((a, b) => a.name.localeCompare(b.name));

    const sortedSeasons = [...allSeasons].sort(
      (a, b) => b.startsAt.getTime() - a.startsAt.getTime()
    );

    const dateFrom = dateFromParam
      ? new Date(`${dateFromParam}T00:00:00`)
      : null;
    const dateTo = dateToParam
      ? new Date(`${dateToParam}T23:59:59.999`)
      : null;

    // 1. Filtra os torneios públicos elegíveis que compõem o escopo
    const filteredTournaments = publicTournaments.filter((t) => {
      if (tournamentIdParam && t.id !== tournamentIdParam) return false;
      if (tournamentSlugParam && t.slug !== tournamentSlugParam) return false;
      if (leagueIdParam && t.leagueId !== leagueIdParam) return false;
      if (seasonIdParam && t.seasonId !== seasonIdParam) return false;

      if (megaFilterParam === "ONLY_MEGA" && !t.allowMegas) return false;
      if (megaFilterParam === "NO_MEGA" && t.allowMegas) return false;

      const refDate = t.startsAt ?? t.createdAt;
      if (dateFrom && !Number.isNaN(dateFrom.getTime()) && refDate < dateFrom) {
        return false;
      }
      if (dateTo && !Number.isNaN(dateTo.getTime()) && refDate > dateTo) {
        return false;
      }

      return true;
    });

    const filterOptions = {
      tournaments: publicTournaments.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        battleFormat: t.battleFormat,
        allowMegas: t.allowMegas,
      })),
      leagues: activeLeagues.map((l) => ({
        id: l.id,
        name: l.name,
        slug: l.slug,
      })),
      seasons: sortedSeasons.map((s) => ({
        id: s.id,
        name: s.name,
      })),
    };

    if (filteredTournaments.length === 0) {
      return NextResponse.json({
        sample: { teamsCount: 0, tournamentsCount: 0 },
        pokemon: [],
        filters: filterOptions,
      });
    }

    const filteredTournamentIds = filteredTournaments.map((t) => t.id);

    // 2. Busca ShowSixEntry e deduplica por (torneio, jogador, formato, mesa) para evitar inflar N em PER_ROUND
    const entriesRaw = await db.orm.public.ShowSixEntry
      .where((e) => e.tournamentId.in(filteredTournamentIds))
      .all();

    const formatFiltered =
      battleFormatParam !== "ALL"
        ? entriesRaw.filter((e) => e.battleFormat === battleFormatParam)
        : entriesRaw;

    const latestByUnit = new Map<string, (typeof formatFiltered)[number]>();
    for (const e of formatFiltered) {
      const unitKey = `${e.tournamentId}:${e.playerId}:${e.battleFormat}:${e.boardNumber}`;
      const prev = latestByUnit.get(unitKey);
      if (
        !prev ||
        e.stageOrder > prev.stageOrder ||
        (e.stageOrder === prev.stageOrder && e.roundNumber > prev.roundNumber)
      ) {
        latestByUnit.set(unitKey, e);
      }
    }

    const entries = [...latestByUnit.values()];

    if (entries.length === 0) {
      return NextResponse.json({
        sample: { teamsCount: 0, tournamentsCount: 0 },
        pokemon: [],
        filters: filterOptions,
      });
    }

    const entryIds = entries.map((e) => e.id);
    const tournamentsWithData = new Set(entries.map((e) => e.tournamentId));

    const slots = await db.orm.public.ShowSixPokemon
      .where((p) => p.showSixEntryId.in(entryIds))
      .all();

    const speciesIds = [...new Set(slots.map((s) => s.speciesId))];
    const moveIdsSet = new Set<string>();
    for (const s of slots) {
      moveIdsSet.add(s.fastMoveId);
      moveIdsSet.add(s.chargedMove1Id);
      if (s.chargedMove2Id) moveIdsSet.add(s.chargedMove2Id);
      if (s.chargedMove3Id) moveIdsSet.add(s.chargedMove3Id);
    }
    const moveIds = Array.from(moveIdsSet);

    const [speciesRows, moveRows] = await Promise.all([
      speciesIds.length > 0
        ? db.orm.public.PokemonSpecies
            .where((sp) => sp.id.in(speciesIds))
            .all()
        : Promise.resolve([]),
      moveIds.length > 0
        ? db.orm.public.PokemonMove.where((mv) => mv.id.in(moveIds)).all()
        : Promise.resolve([]),
    ]);

    const speciesById: Record<string, (typeof speciesRows)[number]> = {};
    for (const sp of speciesRows) speciesById[sp.id] = sp;

    const moveById: Record<string, (typeof moveRows)[number]> = {};
    for (const mv of moveRows) moveById[mv.id] = mv;

    // 3. Agrega uso por espécie, Shadow vs. Normal e distribuição de movesets
    const accBySpecies: Record<string, SpeciesAcc> = {};

    for (const slot of slots) {
      if (!accBySpecies[slot.speciesId]) {
        accBySpecies[slot.speciesId] = {
          speciesId: slot.speciesId,
          entryIds: new Set<string>(),
          shadowCount: 0,
          normalCount: 0,
          movesets: {},
        };
      }

      const acc = accBySpecies[slot.speciesId];
      acc.entryIds.add(slot.showSixEntryId);
      if (slot.isShadow) acc.shadowCount++;
      else acc.normalCount++;

      const fullKey = slot.chargedMove3Id
        ? `${slot.movesetKey}|${slot.chargedMove3Id}`
        : slot.movesetKey;

      if (!acc.movesets[fullKey]) {
        const chargedIds = [slot.chargedMove1Id, slot.chargedMove2Id]
          .filter((id): id is string => Boolean(id))
          .sort();

        acc.movesets[fullKey] = {
          movesetKey: fullKey,
          fastMoveId: slot.fastMoveId,
          chargedIds,
          chargedMove3Id: slot.chargedMove3Id,
          count: 0,
        };
      }
      acc.movesets[fullKey].count++;
    }

    const totalTeams = entries.length;

    const pokemonStats = Object.values(accBySpecies)
      .map((acc) => {
        const sp = speciesById[acc.speciesId];
        const totalUses = acc.shadowCount + acc.normalCount;
        const teamCount = acc.entryIds.size;

        const movesets = Object.values(acc.movesets)
          .sort((a, b) => b.count - a.count)
          .map((ms) => ({
            key: ms.movesetKey,
            fastMoveName: moveById[ms.fastMoveId]?.name ?? ms.fastMoveId,
            chargedMoveNames: ms.chargedIds.map(
              (id) => moveById[id]?.name ?? id
            ),
            megaMoveName: ms.chargedMove3Id
              ? (moveById[ms.chargedMove3Id]?.name ?? ms.chargedMove3Id)
              : null,
            count: ms.count,
            pct: Number(((ms.count / totalUses) * 100).toFixed(1)),
          }));

        return {
          speciesId: acc.speciesId,
          dex: sp?.dex ?? 0,
          name: sp?.name ?? acc.speciesId,
          spriteUrl: sp?.spriteUrl ?? null,
          types: sp ? [...sp.types] : [],
          isMega: sp?.isMega ?? false,
          shadowEligible: sp?.shadowEligible ?? false,
          teamCount,
          usagePct: Number(((teamCount / totalTeams) * 100).toFixed(1)),
          shadowCount: acc.shadowCount,
          normalCount: acc.normalCount,
          shadowPct: Number(((acc.shadowCount / totalUses) * 100).toFixed(1)),
          normalPct: Number(((acc.normalCount / totalUses) * 100).toFixed(1)),
          movesets,
        };
      })
      .sort(
        (a, b) =>
          b.teamCount - a.teamCount ||
          b.shadowCount - a.shadowCount ||
          a.name.localeCompare(b.name)
      );

    return NextResponse.json({
      sample: {
        teamsCount: totalTeams,
        tournamentsCount: tournamentsWithData.size,
      },
      pokemon: pokemonStats,
      filters: filterOptions,
    });
  } catch (err) {
    console.error("Erro em GET /api/metagame:", err);
    return NextResponse.json(
      { error: "Erro ao calcular estatísticas de metagame." },
      { status: 500 }
    );
  }
}