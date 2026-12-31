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

    if (t.status === "COMPLETED" || t.status === "CANCELLED") {
      continue;
    }

    if (t.status === "DRAFT" || t.status === "REGISTRATION_OPEN") {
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
      continue;
    }

    // Torneio IN_PROGRESS
    if (t.showSixLockPolicy === "FIXED_TOURNAMENT") {
      lockedByMap.set(t.id, {
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
      });
      continue;
    }

    // Torneio PER_ROUND em andamento: trava se o confronto daquela rodada ainda está ativo
    // e o jogador já confirmou revelação ou os times já foram revelados
    const [stages, matches] = await Promise.all([
      db.orm.public.TournamentStage.where({ tournamentId: t.id }).all(),
      db.orm.public.Match.where({ tournamentId: t.id }).all(),
    ]);

    const targetStage = stages.find((s) => s.order === entry.stageOrder);
    if (!targetStage) continue;

    const roundMatches = matches.filter(
      (m) =>
        m.stageId === targetStage.id &&
        m.roundNumber === entry.roundNumber &&
        m.status !== "COMPLETED" &&
        m.status !== "BYE"
    );

    if (roundMatches.length === 0) continue;

    if (t.mode === "SOLO") {
      const participant = await db.orm.public.Participant
        .where({ tournamentId: t.id, playerId: entry.playerId })
        .first();
      if (!participant) continue;

      const myOpenMatch = roundMatches.find(
        (m) =>
          m.participantAId === participant.id ||
          m.participantBId === participant.id
      );
      if (!myOpenMatch) continue;

      const isA = myOpenMatch.participantAId === participant.id;
      const confirmedByMe = isA
        ? myOpenMatch.revealReadyA
        : myOpenMatch.revealReadyB;

      if (
        confirmedByMe ||
        myOpenMatch.teamsRevealedAt !== null ||
        entry.lockedAt !== null
      ) {
        lockedByMap.set(t.id, {
          id: t.id,
          name: t.name,
          slug: t.slug,
          status: t.status,
        });
      }
    } else {
      // TEAM: checa SubMatches abertos do jogador nessa rodada/mesa
      const openMatchIds = roundMatches.map((m) => m.id);
      const subMatches = await db.orm.public.SubMatch
        .where((sm) => sm.matchId.in(openMatchIds))
        .all();

      const myOpenSub = subMatches.find(
        (sm) =>
          sm.status !== "COMPLETED" &&
          sm.status !== "BYE" &&
          (entry.boardNumber === 0 || sm.boardNumber === entry.boardNumber) &&
          (sm.playerAId === entry.playerId || sm.playerBId === entry.playerId)
      );

      if (!myOpenSub) continue;

      const isA = myOpenSub.playerAId === entry.playerId;
      const confirmedByMe = isA
        ? myOpenSub.revealReadyA
        : myOpenSub.revealReadyB;

      if (
        confirmedByMe ||
        myOpenSub.teamsRevealedAt !== null ||
        entry.lockedAt !== null
      ) {
        lockedByMap.set(t.id, {
          id: t.id,
          name: t.name,
          slug: t.slug,
          status: t.status,
        });
      }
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