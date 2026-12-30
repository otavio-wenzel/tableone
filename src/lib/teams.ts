import { db } from "@/prisma/db";
import type { ResolvedShowSixSlot } from "@/lib/show-six";
import type { BattleFormatCode } from "@/lib/battle-formats";

export interface TeamLockInfo {
  isLocked: boolean;
  lockedByTournaments: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
  }>;
  openEntriesToSync: Array<{
    entryId: string;
    tournamentId: string;
    tournamentName: string;
    battleFormat: BattleFormatCode;
    allowMegas: boolean;
    maxMegasPerTeam: number;
    allowedTags: string[];
    bannedTags: string[];
  }>;
}

export async function getSavedTeamLockInfo(
  savedShowSixId: string
): Promise<TeamLockInfo> {
  const entries = await db.orm.public.ShowSixEntry
    .where({ savedShowSixId })
    .all();

  if (entries.length === 0) {
    return {
      isLocked: false,
      lockedByTournaments: [],
      openEntriesToSync: [],
    };
  }

  const tournamentIds = [...new Set(entries.map((e) => e.tournamentId))];
  const tournaments = await db.orm.public.Tournament
    .where((t) => t.id.in(tournamentIds))
    .all();

  const tournamentMap = new Map(tournaments.map((t) => [t.id, t]));

  const lockedByMap = new Map<
    string,
    { id: string; name: string; slug: string; status: string }
  >();
  const openEntriesToSync: TeamLockInfo["openEntriesToSync"] = [];

  for (const entry of entries) {
    const t = tournamentMap.get(entry.tournamentId);
    if (!t || t.deletedAt) continue;

    // Torneio encerrado ou cancelado nunca trava o time salvo (histórico preservado no snapshot)
    if (t.status === "COMPLETED" || t.status === "CANCELLED") {
      continue;
    }

    const isFixedAndActive =
      t.status === "IN_PROGRESS" && t.showSixLockPolicy === "FIXED_TOURNAMENT";
    const isExplicitlyLocked = entry.lockedAt !== null;

    if (isFixedAndActive || isExplicitlyLocked) {
      lockedByMap.set(t.id, {
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
      });
    } else if (t.status === "DRAFT" || t.status === "REGISTRATION_OPEN") {
      openEntriesToSync.push({
        entryId: entry.id,
        tournamentId: t.id,
        tournamentName: t.name,
        battleFormat: t.battleFormat,
        allowMegas: t.allowMegas,
        maxMegasPerTeam: t.maxMegasPerTeam,
        allowedTags: [...t.allowedTags],
        bannedTags: [...t.bannedTags],
      });
    }
  }

  const lockedByTournaments = Array.from(lockedByMap.values());

  return {
    isLocked: lockedByTournaments.length > 0,
    lockedByTournaments,
    openEntriesToSync,
  };
}

/**
 * Replica os 6 Pokémon validados para um ShowSixEntry de torneio ainda aberto.
 */
export async function replaceShowSixEntryPokemon(
  showSixEntryId: string,
  slots: ResolvedShowSixSlot[]
) {
  await db.orm.public.ShowSixPokemon.where({ showSixEntryId }).deleteAll();

  await db.orm.public.ShowSixPokemon.createAll(
    slots.map((s) => ({
      showSixEntryId,
      slot: s.slot,
      speciesId: s.speciesId,
      isShadow: s.isShadow,
      fastMoveId: s.fastMoveId,
      chargedMove1Id: s.chargedMove1Id,
      chargedMove2Id: s.chargedMove2Id,
      chargedMove3Id: s.chargedMove3Id,
      movesetKey: s.movesetKey,
    }))
  );
}