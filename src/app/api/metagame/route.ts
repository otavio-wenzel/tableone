import { NextResponse } from "next/server";
import { db } from "@/prisma/db";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const tournamentIdParam = url.searchParams.get("tournamentId")?.trim() || "";
    const tournamentSlugParam = url.searchParams.get("tournament")?.trim() || "";
    const leagueIdParam = url.searchParams.get("leagueId")?.trim() || "";
    const seasonIdParam = url.searchParams.get("seasonId")?.trim() || "";
    const battleFormatParam = url.searchParams.get("battleFormat")?.trim() || "ALL";
    const megaFilterParam = url.searchParams.get("megaFilter")?.trim() || "ALL";
    const dateFromParam = url.searchParams.get("dateFrom")?.trim() || "";
    const dateToParam = url.searchParams.get("dateTo")?.trim() || "";

    const [allTournaments, allLeagues, allSeasons] = await Promise.all([
      db.orm.public.Tournament.all(),
      db.orm.public.League.all(),
      db.orm.public.Season.all(),
    ]);

    // BLINDAGEM DE PRIVACIDADE:
    // - Exclui torneios deletados, sem Show 6, ou ainda não iniciados (DRAFT / REGISTRATION_OPEN / CANCELLED).
    // - Exclui QUALQUER torneio com showSixVisibility === "OPPONENT_ONLY" para nunca vazar times privados.
    const publicEligibleTournaments = allTournaments.filter(
      (t) =>
        !t.deletedAt &&
        t.requireShowSix &&
        t.showSixVisibility === "PUBLIC" &&
        (t.status === "IN_PROGRESS" || t.status === "COMPLETED")
    );

    const dateFromMs = dateFromParam ? new Date(dateFromParam).getTime() : null;
    const dateToMs = dateToParam
      ? new Date(`${dateToParam}T23:59:59.999Z`).getTime()
      : null;

    const matchedTournaments = publicEligibleTournaments.filter((t) => {
      if (tournamentIdParam && t.id !== tournamentIdParam) return false;
      if (tournamentSlugParam && t.slug !== tournamentSlugParam) return false;
      if (leagueIdParam && t.leagueId !== leagueIdParam) return false;
      if (seasonIdParam && t.seasonId !== seasonIdParam) return false;
      if (megaFilterParam === "ONLY_MEGA" && !t.allowMegas) return false;
      if (megaFilterParam === "NO_MEGA" && t.allowMegas) return false;

      const refDate = t.startsAt ?? t.createdAt;
      if (dateFromMs && refDate.getTime() < dateFromMs) return false;
      if (dateToMs && refDate.getTime() > dateToMs) return false;
      return true;
    });

    const filtersPayload = {
      tournaments: publicEligibleTournaments
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((t) => ({
          id: t.id,
          name: t.name,
          slug: t.slug,
          battleFormat: t.battleFormat,
          allowMegas: t.allowMegas,
        })),
      leagues: allLeagues
        .filter((l) => !l.deletedAt)
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
        .map((l) => ({ id: l.id, name: l.name, slug: l.slug })),
      seasons: allSeasons
        .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
        .map((s) => ({ id: s.id, name: s.name })),
    };

    if (matchedTournaments.length === 0) {
      return NextResponse.json({
        sample: { teamsCount: 0, tournamentsCount: 0 },
        pokemon: [],
        filters: filtersPayload,
      });
    }

    const tournamentById = new Map(matchedTournaments.map((t) => [t.id, t]));
    const matchedIds = matchedTournaments.map((t) => t.id);

    const rawEntries = await db.orm.public.ShowSixEntry
      .where((e) => e.tournamentId.in(matchedIds))
      .all();

    // Filtra entradas:
    // - Respeita battleFormat selecionado
    // - Em torneios PER_ROUND ainda IN_PROGRESS, só conta entradas já reveladas/travadas (lockedAt !== null)
    const eligibleEntries = rawEntries.filter((e) => {
      const t = tournamentById.get(e.tournamentId);
      if (!t) return false;
      if (battleFormatParam !== "ALL" && e.battleFormat !== battleFormatParam) {
        return false;
      }
      if (
        t.status === "IN_PROGRESS" &&
        t.showSixLockPolicy === "PER_ROUND" &&
        e.lockedAt === null
      ) {
        return false;
      }
      return true;
    });

    if (eligibleEntries.length === 0) {
      return NextResponse.json({
        sample: { teamsCount: 0, tournamentsCount: matchedTournaments.length },
        pokemon: [],
        filters: filtersPayload,
      });
    }

    const entryIds = eligibleEntries.map((e) => e.id);
    const allSlots = await db.orm.public.ShowSixPokemon
      .where((pk) => pk.showSixEntryId.in(entryIds))
      .all();

    const speciesIds = [...new Set(allSlots.map((s) => s.speciesId))];
    const moveIds = [
      ...new Set(
        allSlots
          .flatMap((s) => [
            s.fastMoveId,
            s.chargedMove1Id,
            s.chargedMove2Id,
            s.chargedMove3Id,
          ])
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const [speciesList, movesList] = await Promise.all([
      speciesIds.length > 0
        ? db.orm.public.PokemonSpecies
            .where((sp) => sp.id.in(speciesIds))
            .all()
        : Promise.resolve([]),
      moveIds.length > 0
        ? db.orm.public.PokemonMove.where((mv) => mv.id.in(moveIds)).all()
        : Promise.resolve([]),
    ]);

    const speciesById = new Map(speciesList.map((s) => [s.id, s]));
    const moveById = new Map(movesList.map((m) => [m.id, m]));

    const teamsCount = eligibleEntries.length;
    const activeTournamentIds = new Set(
      eligibleEntries.map((e) => e.tournamentId)
    );

    interface AccPokemon {
      speciesId: string;
      teamIds: Set<string>;
      shadowCount: number;
      normalCount: number;
      movesets: Map<
        string,
        {
          fastMoveId: string;
          chargedMoveIds: string[];
          megaMoveId: string | null;
          count: number;
        }
      >;
    }

    const accBySpecies = new Map<string, AccPokemon>();

    for (const slot of allSlots) {
      let acc = accBySpecies.get(slot.speciesId);
      if (!acc) {
        acc = {
          speciesId: slot.speciesId,
          teamIds: new Set(),
          shadowCount: 0,
          normalCount: 0,
          movesets: new Map(),
        };
        accBySpecies.set(slot.speciesId, acc);
      }

      acc.teamIds.add(slot.showSixEntryId);
      if (slot.isShadow) acc.shadowCount += 1;
      else acc.normalCount += 1;

      const charged = [slot.chargedMove1Id, slot.chargedMove2Id]
        .filter((id): id is string => Boolean(id))
        .sort();
      const msKey = `${slot.fastMoveId}|${charged.join("+")}${
        slot.chargedMove3Id ? `|${slot.chargedMove3Id}` : ""
      }`;

      const prevMs = acc.movesets.get(msKey);
      if (prevMs) {
        prevMs.count += 1;
      } else {
        acc.movesets.set(msKey, {
          fastMoveId: slot.fastMoveId,
          chargedMoveIds: charged,
          megaMoveId: slot.chargedMove3Id,
          count: 1,
        });
      }
    }

    const pokemon = [...accBySpecies.values()]
      .map((acc) => {
        const sp = speciesById.get(acc.speciesId);
        const teamCount = acc.teamIds.size;
        const totalInstances = acc.shadowCount + acc.normalCount;

        const movesets = [...acc.movesets.entries()]
          .sort((a, b) => b[1].count - a[1].count)
          .slice(0, 6)
          .map(([key, ms]) => ({
            key,
            fastMoveName: moveById.get(ms.fastMoveId)?.name ?? ms.fastMoveId,
            chargedMoveNames: ms.chargedMoveIds.map(
              (id) => moveById.get(id)?.name ?? id
            ),
            megaMoveName: ms.megaMoveId
              ? (moveById.get(ms.megaMoveId)?.name ?? ms.megaMoveId)
              : null,
            count: ms.count,
            pct:
              totalInstances > 0
                ? Number(((ms.count / totalInstances) * 100).toFixed(1))
                : 0,
          }));

        return {
          speciesId: acc.speciesId,
          dex: sp?.dex ?? 0,
          name: sp?.name ?? acc.speciesId,
          spriteUrl: sp?.spriteUrl ?? null,
          types: sp ? [...sp.types] : [],
          isMega: Boolean(sp?.isMega),
          shadowEligible: Boolean(sp?.shadowEligible),
          teamCount,
          usagePct: Number(((teamCount / teamsCount) * 100).toFixed(1)),
          shadowCount: acc.shadowCount,
          normalCount: acc.normalCount,
          shadowPct:
            totalInstances > 0
              ? Number(((acc.shadowCount / totalInstances) * 100).toFixed(1))
              : 0,
          normalPct:
            totalInstances > 0
              ? Number(((acc.normalCount / totalInstances) * 100).toFixed(1))
              : 0,
          movesets,
        };
      })
      .sort((a, b) => b.teamCount - a.teamCount || a.dex - b.dex);

    return NextResponse.json({
      sample: {
        teamsCount,
        tournamentsCount: activeTournamentIds.size,
      },
      pokemon,
      filters: filtersPayload,
    });
  } catch (err) {
    console.error("Erro em GET /api/metagame:", err);
    return NextResponse.json(
      { error: "Erro ao calcular estatísticas de metagame." },
      { status: 500 }
    );
  }
}