import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import { generateNextRoundOrStage } from "@/lib/bracket-engine";
import { getBestAwardByPlayerIds } from "@/lib/awards";
import { getPrimarySquadTagsByPlayerIds } from "@/lib/primary-squad";
import {
  getLeagueAdminRole,
  recalculateLeagueStandings,
  snapshotLeagueRanksForTournament,
} from "@/lib/leagues";
import {
  formatBoardFormatSummary,
  formatCupRulesSummary,
} from "@/lib/battle-formats";
import { getAllowedStageFormats } from "@/lib/tournament-constants";
import {
  countPlayerFixedShowSix,
  findFixedEntryForSlot,
  getRequiredShowSixSlots,
  playerHasAllFixedShowSix,
} from "@/lib/show-six-requirements";

const stagePatchSchema = z.object({
  stageId: z.string().uuid(),
  name: z.string().trim().min(2).max(50).optional(),
  format: z
    .enum([
      "SWISS",
      "SINGLE_ELIMINATION",
      "DOUBLE_ELIMINATION",
      "ROUND_ROBIN",
      "DOUBLE_ELIM_GROUPS",
    ])
    .optional(),
  autoRounds: z.boolean().optional(),
  maxRounds: z.number().int().min(1).max(20).nullable().optional(),
  playersPerGroup: z.number().int().min(3).max(64).nullable().optional(),
  advanceCount: z.number().int().min(1).max(256).nullable().optional(),
  advanceScope: z.enum(["OVERALL", "PER_GROUP"]).optional(),
  timeControlScope: z.enum(["PER_ROUND", "PER_STAGE"]).optional(),
  durationMinutes: z.number().int().min(5).max(129600).optional(),
});

const roundDeadlineUpdateSchema = z.object({
  stageId: z.string().uuid(),
  roundNumber: z.number().int().min(1).max(99),
  deadlineAt: z.string().datetime(),
});

const activeStageDurationUpdateSchema = z.object({
  stageId: z.string().uuid(),
  durationMinutes: z.number().int().min(5).max(129600),
});

const patchTournamentSchema = z.object({
  status: z
    .enum([
      "DRAFT",
      "REGISTRATION_OPEN",
      "IN_PROGRESS",
      "COMPLETED",
      "CANCELLED",
    ])
    .optional(),
  description: z.string().trim().max(1500).nullable().optional(),
  leagueId: z.string().uuid().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  chatEnabled: z.boolean().optional(),
  autoAdvanceRound: z.boolean().optional(),
  autoAdvancePhase: z.boolean().optional(),
  registrationOpensAt: z.string().datetime().nullable().optional(),
  registrationClosesAt: z.string().datetime().nullable().optional(),
  name: z.string().trim().min(3).max(80).optional(),
  bestOf: z.number().int().min(1).max(7).optional(),
  registrationMode: z.enum(["MANUAL_ONLY", "OPEN_SIGNUP"]).optional(),
  seedingMode: z.enum(["RANDOM", "MANUAL", "LEAGUE_RANK"]).optional(),
  maxParticipants: z.number().int().min(2).max(512).nullable().optional(),
  requireShowSix: z.boolean().optional(),
  showSixVisibility: z.enum(["PUBLIC", "OPPONENT_ONLY"]).optional(),
  showSixLockPolicy: z.enum(["FIXED_TOURNAMENT", "PER_ROUND"]).optional(),
  allowMultiSquadPlayer: z.boolean().optional(),
  startMode: z.enum(["MANUAL", "AUTOMATIC"]).optional(),
  startsAt: z.string().datetime().nullable().optional(),
  isAtomic: z.boolean().optional(),
  autoAdvanceDelayMinutes: z.number().int().min(1).max(30).optional(),
  stageUpdate: stagePatchSchema.optional(),
  roundDeadlineUpdate: roundDeadlineUpdateSchema.optional(),
  activeStageDurationUpdate: activeStageDurationUpdateSchema.optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const tournament = await db.orm.public.Tournament.where({ slug }).first();

    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const session = await getCurrentUser();
    const adminRole = session
      ? await getTournamentAdminRole(tournament.id, session.user.id)
      : null;

    const [
      linkedLeague,
      stagesRaw,
      boardConfigsRaw,
      participants,
      showSixEntries,
      matchesRaw,
    ] = await Promise.all([
      tournament.leagueId
        ? db.orm.public.League.where({ id: tournament.leagueId }).first()
        : Promise.resolve(null),
      db.orm.public.TournamentStage
        .where({ tournamentId: tournament.id })
        .all(),
      db.orm.public.TournamentBoardConfig
        .where({ tournamentId: tournament.id })
        .all(),
      db.orm.public.Participant.where({ tournamentId: tournament.id }).all(),
      db.orm.public.ShowSixEntry.where({ tournamentId: tournament.id }).all(),
      db.orm.public.Match.where({ tournamentId: tournament.id }).all(),
    ]);

    const stages = stagesRaw.sort((a, b) => a.order - b.order);
    const matchCountByStage = new Map<string, number>();
    for (const m of matchesRaw) {
      matchCountByStage.set(
        m.stageId,
        (matchCountByStage.get(m.stageId) ?? 0) + 1
      );
    }

    let activeStageObj = stages[0] ?? null;
    for (let i = stages.length - 1; i >= 0; i--) {
      if ((matchCountByStage.get(stages[i].id) ?? 0) > 0) {
        activeStageObj = stages[i];
        break;
      }
    }

    const activeStageMatches = activeStageObj
      ? matchesRaw.filter((m) => m.stageId === activeStageObj.id)
      : [];
    const activeRoundNumber =
      activeStageMatches.length > 0
        ? Math.max(...activeStageMatches.map((m) => m.roundNumber))
        : 0;

    const openRoundsMap = new Map<
      string,
      {
        stageId: string;
        stageOrder: number;
        stageName: string;
        roundNumber: number;
        openMatchesCount: number;
        deadlineAt: string | null;
      }
    >();
    const stageById = new Map(stages.map((s) => [s.id, s]));

    for (const m of matchesRaw) {
      if (m.status === "COMPLETED" || m.status === "BYE") continue;
      const st = stageById.get(m.stageId);
      if (!st) continue;
      const key = `${m.stageId}:${m.roundNumber}`;
      const existing = openRoundsMap.get(key);
      const isoDeadline = m.deadlineAt ? m.deadlineAt.toISOString() : null;
      if (!existing) {
        openRoundsMap.set(key, {
          stageId: st.id,
          stageOrder: st.order,
          stageName: st.name,
          roundNumber: m.roundNumber,
          openMatchesCount: 1,
          deadlineAt: isoDeadline,
        });
      } else {
        existing.openMatchesCount += 1;
        if (
          isoDeadline &&
          (!existing.deadlineAt || isoDeadline > existing.deadlineAt)
        ) {
          existing.deadlineAt = isoDeadline;
        }
      }
    }

    const openRounds = [...openRoundsMap.values()].sort(
      (a, b) => a.stageOrder - b.stageOrder || a.roundNumber - b.roundNumber
    );

    const teamIds = participants
      .map((p) => p.teamId)
      .filter((id): id is string => Boolean(id));

    const teamParticipantIds = participants
      .filter((p) => Boolean(p.teamId))
      .map((p) => p.id);

    const [teams, rostersRaw, viewerSquadMemberships] = await Promise.all([
      teamIds.length > 0
        ? db.orm.public.Team.where((t) => t.id.in(teamIds)).all()
        : Promise.resolve([]),
      teamParticipantIds.length > 0
        ? db.orm.public.TournamentRoster
            .where((r) => r.participantId.in(teamParticipantIds))
            .all()
        : Promise.resolve([]),
      session && teamIds.length > 0
        ? db.orm.public.TeamMember
            .where((m) => m.teamId.in(teamIds))
            .where({ playerId: session.player.id, status: "ACCEPTED" })
            .all()
        : Promise.resolve([]),
    ]);

    const hasRegisteredSquad = viewerSquadMemberships.some(
      (m) => m.role === "MASTER" || m.role === "ADMIN" || m.isCaptain
    );

    const teamMap: Record<string, (typeof teams)[number]> = {};
    for (const tm of teams) teamMap[tm.id] = tm;

    const playerIds = [
      ...new Set(
        [
          ...participants.map((p) => p.playerId),
          ...rostersRaw.map((r) => r.playerId),
        ].filter((id): id is string => Boolean(id))
      ),
    ];

    const [players, bestAwards, primarySquadByPlayerId] = await Promise.all([
      playerIds.length > 0
        ? db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
        : Promise.resolve([]),
      getBestAwardByPlayerIds(playerIds),
      tournament.mode === "SOLO"
        ? getPrimarySquadTagsByPlayerIds(playerIds)
        : Promise.resolve({} as Record<string, { teamId: string; tag: string; name: string }>),
    ]);

    const playerMap = new Map(players.map((p) => [p.id, p]));

    const requiresFixedShowSix =
      tournament.requireShowSix &&
      tournament.showSixLockPolicy === "FIXED_TOURNAMENT";

    const requiredShowSixSlots = requiresFixedShowSix
      ? getRequiredShowSixSlots(tournament, boardConfigsRaw)
      : [];

    const hasShowSixByPlayerId = new Map<string, boolean>();
    const fixedSubmittedCountByPlayerId = new Map<string, number>();

    if (requiresFixedShowSix && requiredShowSixSlots.length > 0) {
      for (const pid of playerIds) {
        const count = countPlayerFixedShowSix(
          showSixEntries,
          pid,
          requiredShowSixSlots
        );
        fixedSubmittedCountByPlayerId.set(pid, count);
        hasShowSixByPlayerId.set(pid, count >= 1);
      }
    }

    const rosterByParticipantId: Record<
      string,
      Array<{
        playerId: string;
        displayNick: string;
        countryCode: string | null;
        hasAccount: boolean;
        hasShowSix: boolean;
        showSixCount: number;
        requiredShowSixCount: number;
        bestAward: (typeof bestAwards)[string] | null;
      }>
    > = {};

    for (const r of rostersRaw) {
      const pl = playerMap.get(r.playerId);
      if (!rosterByParticipantId[r.participantId]) {
        rosterByParticipantId[r.participantId] = [];
      }
      rosterByParticipantId[r.participantId].push({
        playerId: r.playerId,
        displayNick: pl?.displayNick ?? "Treinador",
        countryCode: pl?.countryCode ?? null,
        hasAccount: Boolean(pl?.userId),
        hasShowSix: requiresFixedShowSix
          ? (hasShowSixByPlayerId.get(r.playerId) ?? false)
          : false,
        showSixCount: fixedSubmittedCountByPlayerId.get(r.playerId) ?? 0,
        requiredShowSixCount: requiredShowSixSlots.length,
        bestAward: bestAwards[r.playerId] ?? null,
      });
    }

    const participantByIdMap = new Map(participants.map((p) => [p.id, p]));
    const rosterPlayerAcc = new Map<
      string,
      {
        playerId: string;
        displayNick: string;
        countryCode: string | null;
        hasAccount: boolean;
        hasShowSix: boolean;
        showSixCount: number;
        requiredShowSixCount: number;
        bestAward: (typeof bestAwards)[string] | null;
        participantId: string;
        teams: Array<{
          id: string;
          tag: string;
          name: string;
          disqualified: boolean;
        }>;
      }
    >();

    for (const r of rostersRaw) {
      const pl = playerMap.get(r.playerId);
      const part = participantByIdMap.get(r.participantId);
      const tm = part?.teamId ? teamMap[part.teamId] : null;

      let acc = rosterPlayerAcc.get(r.playerId);
      if (!acc) {
        acc = {
          playerId: r.playerId,
          displayNick: pl?.displayNick ?? "Treinador",
          countryCode: pl?.countryCode ?? null,
          hasAccount: Boolean(pl?.userId),
          hasShowSix: requiresFixedShowSix
            ? (hasShowSixByPlayerId.get(r.playerId) ?? false)
            : false,
          showSixCount: fixedSubmittedCountByPlayerId.get(r.playerId) ?? 0,
          requiredShowSixCount: requiredShowSixSlots.length,
          bestAward: bestAwards[r.playerId] ?? null,
          participantId: r.participantId,
          teams: [],
        };
        rosterPlayerAcc.set(r.playerId, acc);
      }

      if (tm && !acc.teams.some((t) => t.id === tm.id)) {
        acc.teams.push({
          id: tm.id,
          tag: tm.tag,
          name: tm.name,
          disqualified: Boolean(part?.disqualified),
        });
      }
    }

    const rosterPlayers = [...rosterPlayerAcc.values()]
      .map((acc) => {
        const sortedTeams = [...acc.teams].sort((a, b) =>
          a.tag.localeCompare(b.tag, "pt-BR")
        );
        const primary = sortedTeams[0] ?? null;
        return {
          playerId: acc.playerId,
          displayNick: acc.displayNick,
          countryCode: acc.countryCode,
          hasAccount: acc.hasAccount,
          hasShowSix: acc.hasShowSix,
          showSixCount: acc.showSixCount,
          requiredShowSixCount: acc.requiredShowSixCount,
          bestAward: acc.bestAward,
          participantId: acc.participantId,
          teams: sortedTeams,
          teamId: primary?.id ?? null,
          teamTag: primary?.tag ?? null,
          teamName: primary?.name ?? null,
          squadDisqualified:
            sortedTeams.length > 0 && sortedTeams.every((t) => t.disqualified),
        };
      })
      .sort((a, b) => a.displayNick.localeCompare(b.displayNick, "pt-BR"));

    const latestShowSixByPlayer = new Map<
      string,
      (typeof showSixEntries)[number]
    >();
    for (const entry of showSixEntries) {
      const prev = latestShowSixByPlayer.get(entry.playerId);
      if (
        !prev ||
        entry.stageOrder > prev.stageOrder ||
        (entry.stageOrder === prev.stageOrder &&
          entry.roundNumber > prev.roundNumber)
      ) {
        latestShowSixByPlayer.set(entry.playerId, entry);
      }
    }

    const participantList = participants
      .sort(
        (a, b) =>
          (a.seed ?? 9999) - (b.seed ?? 9999) ||
          a.createdAt.getTime() - b.createdAt.getTime()
      )
      .map((p) => {
        const player = p.playerId ? playerMap.get(p.playerId) : null;
        const entry = p.playerId ? latestShowSixByPlayer.get(p.playerId) : null;
        const squadRoster = [...(rosterByParticipantId[p.id] ?? [])].sort(
          (a, b) => a.displayNick.localeCompare(b.displayNick, "pt-BR")
        );

        const readyRosterCount = squadRoster.filter((m) => m.hasShowSix).length;
        const missingRosterCount = squadRoster.length - readyRosterCount;
        const hasShowSix = p.teamId
          ? requiresFixedShowSix
            ? squadRoster.length > 0 && missingRosterCount === 0
            : false
          : requiresFixedShowSix
          ? (hasShowSixByPlayerId.get(p.playerId ?? "") ?? false)
          : Boolean(entry);

        return {
          id: p.id,
          playerId: p.playerId,
          teamId: p.teamId,
          teamTag: p.teamId ? (teamMap[p.teamId]?.tag ?? null) : null,
          primarySquad:
            p.playerId && tournament.mode === "SOLO"
              ? (primarySquadByPlayerId[p.playerId] ?? null)
              : null,
          displayNick: p.teamId
            ? `${teamMap[p.teamId]?.tag ?? "SQUAD"} ${teamMap[p.teamId]?.name ?? "Esquadrão"}`
            : (player?.displayNick ?? "Desconhecido"),
          countryCode: p.teamId
            ? (teamMap[p.teamId]?.countryCode ?? null)
            : (player?.countryCode ?? null),
          hasAccount: Boolean(player?.userId),
          bestAward: p.playerId ? (bestAwards[p.playerId] ?? null) : null,
          seed: p.seed,
          checkedIn: p.checkedIn,
          dropped: p.dropped,
          disqualified: p.disqualified,
          hasShowSix,
          showSixLocked: Boolean(entry?.lockedAt),
          rosterCount: squadRoster.length,
          readyRosterCount,
          missingRosterCount,
          roster: squadRoster,
        };
      });

    const missingShowSixCount = !requiresFixedShowSix
      ? 0
      : tournament.mode === "TEAM"
      ? rosterPlayers.filter((pl) => !pl.hasShowSix && !pl.squadDisqualified)
          .length
      : participantList.filter((p) => !p.hasShowSix && !p.disqualified).length;

    const myParticipant = session
      ? participants.find((p) => p.playerId === session.player.id) ?? null
      : null;

    const mySquadRosterEntry =
      session && tournament.mode === "TEAM"
        ? rosterPlayers.find((pl) => pl.playerId === session.player.id) ?? null
        : null;

    const isViewerParticipantOrRoster = Boolean(
      myParticipant || mySquadRosterEntry
    );

    const myShowSixBySlotKey: Record<
      string,
      {
        entryId: string;
        savedShowSixId: string | null;
        lockedAt: Date | null;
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
    > = {};

    let myShowSix = null;

    if (session && isViewerParticipantOrRoster) {
      if (requiresFixedShowSix && requiredShowSixSlots.length > 0) {
        const matchedEntries = requiredShowSixSlots
          .map((slot) => ({
            slot,
            entry: findFixedEntryForSlot(
              showSixEntries,
              session.player.id,
              slot
            ),
          }))
          .filter(
            (x): x is {
              slot: (typeof requiredShowSixSlots)[number];
              entry: (typeof showSixEntries)[number];
            } => Boolean(x.entry)
          );

        const matchedIds = matchedEntries.map((x) => x.entry.id);
        const allMyPokemon =
          matchedIds.length > 0
            ? await db.orm.public.ShowSixPokemon
                .where((pk) => pk.showSixEntryId.in(matchedIds))
                .all()
            : [];

        const pkByEntry = new Map<string, typeof allMyPokemon>();
        for (const pk of allMyPokemon) {
          const arr = pkByEntry.get(pk.showSixEntryId) ?? [];
          arr.push(pk);
          pkByEntry.set(pk.showSixEntryId, arr);
        }

        for (const { slot, entry } of matchedEntries) {
          const sortedPk = (pkByEntry.get(entry.id) ?? [])
            .sort((a, b) => a.slot - b.slot)
            .map((pk) => ({
              slot: pk.slot,
              speciesId: pk.speciesId,
              isShadow: pk.isShadow,
              fastMoveId: pk.fastMoveId,
              chargedMove1Id: pk.chargedMove1Id,
              chargedMove2Id: pk.chargedMove2Id,
              chargedMove3Id: pk.chargedMove3Id,
            }));

          myShowSixBySlotKey[slot.slotKey] = {
            entryId: entry.id,
            savedShowSixId: entry.savedShowSixId,
            lockedAt: entry.lockedAt,
            pokemon: sortedPk,
          };
        }

        const primarySlot = requiredShowSixSlots[0];
        const primaryEntry = primarySlot
          ? myShowSixBySlotKey[primarySlot.slotKey]
          : null;

        if (primaryEntry) {
          myShowSix = {
            entryId: primaryEntry.entryId,
            savedShowSixId: primaryEntry.savedShowSixId,
            stageOrder: 0,
            roundNumber: 0,
            lockedAt: primaryEntry.lockedAt,
            canChangeThisRound:
              tournament.status === "DRAFT" ||
              tournament.status === "REGISTRATION_OPEN",
            pokemon: primaryEntry.pokemon,
          };
        }
      } else if (myParticipant && tournament.showSixLockPolicy === "PER_ROUND") {
        const myEntries = showSixEntries.filter(
          (e) => e.playerId === session.player.id
        );
        const chosenEntry =
          activeStageObj && activeRoundNumber > 0
            ? myEntries.find(
                (e) =>
                  e.stageOrder === activeStageObj.order &&
                  e.roundNumber === activeRoundNumber
              ) ?? null
            : null;

        if (chosenEntry) {
          const myPokemon = await db.orm.public.ShowSixPokemon
            .where({ showSixEntryId: chosenEntry.id })
            .all();

          const myCurrentMatch = activeStageMatches.find(
            (m) =>
              m.roundNumber === activeRoundNumber &&
              (m.participantAId === myParticipant.id ||
                m.participantBId === myParticipant.id)
          );
          const lockedByMatch = Boolean(
            myCurrentMatch &&
              (myCurrentMatch.teamsRevealedAt !== null ||
                myCurrentMatch.status === "COMPLETED" ||
                myCurrentMatch.status === "BYE" ||
                myCurrentMatch.reportedScoreAByA !== null ||
                myCurrentMatch.reportedScoreAByB !== null)
          );

          myShowSix = {
            entryId: chosenEntry.id,
            savedShowSixId: chosenEntry.savedShowSixId,
            stageOrder: chosenEntry.stageOrder,
            roundNumber: chosenEntry.roundNumber,
            lockedAt: chosenEntry.lockedAt,
            canChangeThisRound:
              tournament.status === "IN_PROGRESS" && !lockedByMatch,
            pokemon: myPokemon
              .sort((a, b) => a.slot - b.slot)
              .map((pk) => ({
                slot: pk.slot,
                speciesId: pk.speciesId,
                isShadow: pk.isShadow,
                fastMoveId: pk.fastMoveId,
                chargedMove1Id: pk.chargedMove1Id,
                chargedMove2Id: pk.chargedMove2Id,
                chargedMove3Id: pk.chargedMove3Id,
              })),
          };
        }
      }
    }

    const cupRulesSummary =
      !tournament.isHybridFormat && tournament.battleFormat === "LIMITED_CUP"
        ? formatCupRulesSummary(
            tournament.allowedTags,
            tournament.bannedTags,
            tournament.customFormatName
          )
        : null;

    const leagueInfo =
      linkedLeague && !linkedLeague.deletedAt
        ? {
            id: linkedLeague.id,
            name: linkedLeague.name,
            slug: linkedLeague.slug,
            region: linkedLeague.region,
            countryCode: linkedLeague.countryCode,
          }
        : null;

    return NextResponse.json({
      tournament: {
        id: tournament.id,
        leagueId: tournament.leagueId,
        name: tournament.name,
        description: tournament.description,
        slug: tournament.slug,
        status: tournament.status,
        mode: tournament.mode,
        registrationMode: tournament.registrationMode,
        seedingMode: tournament.seedingMode,
        maxParticipants: tournament.maxParticipants,
        bestOf: tournament.bestOf,
        battleFormat: tournament.battleFormat,
        isHybridFormat: tournament.isHybridFormat,
        allowMegas: tournament.allowMegas,
        maxMegasPerTeam: tournament.maxMegasPerTeam,
        allowedTags: [...tournament.allowedTags],
        bannedTags: [...tournament.bannedTags],
        customFormatName: tournament.customFormatName,
        cupRulesSummary,
        requireShowSix: tournament.requireShowSix,
        showSixVisibility: tournament.showSixVisibility,
        showSixLockPolicy: tournament.showSixLockPolicy,
        tiebreakerRules: [...tournament.tiebreakerRules],
        isAtomic: tournament.isAtomic,
        roundDurationMinutes: tournament.roundDurationMinutes,
        autoAdvanceRound: tournament.autoAdvanceRound,
        autoAdvancePhase: tournament.autoAdvancePhase,
        autoAdvanceDelayMinutes: tournament.autoAdvanceDelayMinutes,
        chatEnabled: tournament.chatEnabled,
        chatExpiresAt: tournament.chatExpiresAt,
        teamMatchSize: tournament.teamMatchSize,
        teamMaxRosterSize: tournament.teamMaxRosterSize,
        teamLineupMode: tournament.teamLineupMode,
        allowMultiSquadPlayer: tournament.allowMultiSquadPlayer,
        startsAt: tournament.startsAt,
        endsAt: tournament.endsAt,
        registrationOpensAt: tournament.registrationOpensAt,
        registrationClosesAt: tournament.registrationClosesAt,
        startMode: tournament.startMode,
      },
      league: leagueInfo,
      activeStage: activeStageObj
        ? {
            id: activeStageObj.id,
            order: activeStageObj.order,
            name: activeStageObj.name,
            format: activeStageObj.format,
            durationMinutes: activeStageObj.durationMinutes,
            currentRound: activeRoundNumber,
          }
        : null,
      openRounds,
      stages: stages.map((st) => ({
        ...st,
        matchCount: matchCountByStage.get(st.id) ?? 0,
      })),
      boardConfigs: boardConfigsRaw
        .sort((a, b) => a.boardNumber - b.boardNumber)
        .map((b) => ({
          boardNumber: b.boardNumber,
          battleFormat: b.battleFormat,
          allowMegas: b.allowMegas,
          maxMegasPerTeam: b.maxMegasPerTeam,
          allowedTags: [...b.allowedTags],
          bannedTags: [...b.bannedTags],
          customLabel: b.customLabel,
          summary: formatBoardFormatSummary({
            battleFormat: b.battleFormat,
            allowedTags: b.allowedTags,
            bannedTags: b.bannedTags,
            customLabel: b.customLabel,
          }),
        })),
      requiredShowSixSlots,
      participants: participantList,
      missingShowSixCount,
      rosterPlayers,
      viewer: {
        authenticated: Boolean(session),
        playerId: session?.player.id ?? null,
        adminRole,
        isRegistered: Boolean(myParticipant),
        isInSquadRoster: Boolean(mySquadRosterEntry),
        hasRegisteredSquad,
        mySquadTags: mySquadRosterEntry?.teams ?? [],
        myShowSix,
        myShowSixBySlotKey,
      },
    });
  } catch (err) {
    console.error("Erro em GET /api/tournaments/[slug]:", err);
    return NextResponse.json(
      { error: "Erro ao carregar torneio." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const { slug } = await context.params;
    const tournament = await db.orm.public.Tournament.where({ slug }).first();
    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const role = await getTournamentAdminRole(tournament.id, session.user.id);
    if (!role) {
      return NextResponse.json(
        { error: "Apenas administradores do torneio podem alterá-lo." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = patchTournamentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const isPreStart =
      tournament.status === "DRAFT" ||
      tournament.status === "REGISTRATION_OPEN";
    const isInProgress = tournament.status === "IN_PROGRESS";
    const isEnded =
      tournament.status === "COMPLETED" || tournament.status === "CANCELLED";

    if (isEnded && !d.status && d.description === undefined) {
      return NextResponse.json(
        { error: "Torneios encerrados ou cancelados não podem ser editados." },
        { status: 409 }
      );
    }

    if (d.roundDeadlineUpdate) {
      if (!isInProgress) {
        return NextResponse.json(
          {
            error:
              "O prazo de rodadas só pode ser ajustado com o torneio em andamento.",
          },
          { status: 409 }
        );
      }

      const { stageId, roundNumber, deadlineAt } = d.roundDeadlineUpdate;
      const nextDeadline = new Date(deadlineAt);
      if (Number.isNaN(nextDeadline.getTime())) {
        return NextResponse.json(
          { error: "Data/hora de prazo inválida." },
          { status: 400 }
        );
      }

      const roundMatches = await db.orm.public.Match
        .where({ tournamentId: tournament.id, stageId, roundNumber })
        .all();

      const openMatches = roundMatches.filter(
        (m) => m.status !== "COMPLETED" && m.status !== "BYE"
      );

      if (openMatches.length === 0) {
        return NextResponse.json(
          {
            error:
              "Não há partidas em aberto nesta rodada para alterar o prazo.",
          },
          { status: 409 }
        );
      }

      for (const m of openMatches) {
        await db.orm.public.Match
          .where({ id: m.id })
          .updateFirst({ deadlineAt: nextDeadline, version: m.version + 1 });
      }

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TOURNAMENT",
        entityId: tournament.id,
        action: "UPDATE_ROUND_DEADLINE",
        payload: {
          stageId,
          roundNumber,
          deadlineAt: nextDeadline.toISOString(),
          affectedMatches: openMatches.length,
        },
      });

      return NextResponse.json({
        ok: true,
        message: `Prazo da Rodada ${roundNumber} atualizado (${openMatches.length} partida(s) em aberto)!`,
      });
    }

    if (d.activeStageDurationUpdate) {
      if (isEnded) {
        return NextResponse.json(
          { error: "Torneio encerrado." },
          { status: 409 }
        );
      }

      const stage = await db.orm.public.TournamentStage
        .where({
          id: d.activeStageDurationUpdate.stageId,
          tournamentId: tournament.id,
        })
        .first();

      if (!stage) {
        return NextResponse.json(
          { error: "Fase não encontrada neste torneio." },
          { status: 404 }
        );
      }

      await db.orm.public.TournamentStage
        .where({ id: stage.id })
        .updateFirst({
          durationMinutes: d.activeStageDurationUpdate.durationMinutes,
        });

      await db.orm.public.Tournament
        .where({ id: tournament.id })
        .updateFirst({
          roundDurationMinutes: d.activeStageDurationUpdate.durationMinutes,
        });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TOURNAMENT",
        entityId: tournament.id,
        action: "UPDATE_ACTIVE_STAGE_DURATION",
        payload: d.activeStageDurationUpdate,
      });

      return NextResponse.json({
        ok: true,
        message: `Duração padrão das próximas rodadas da fase "${stage.name}" atualizada!`,
      });
    }

    if (d.stageUpdate) {
      const stagesAll = (
        await db.orm.public.TournamentStage
          .where({ tournamentId: tournament.id })
          .all()
      ).sort((a, b) => a.order - b.order);

      const stageIdx = stagesAll.findIndex(
        (s) => s.id === d.stageUpdate!.stageId
      );
      if (stageIdx === -1) {
        return NextResponse.json(
          { error: "Fase não encontrada neste torneio." },
          { status: 404 }
        );
      }

      const stageMatches = await db.orm.public.Match
        .where({ stageId: d.stageUpdate.stageId })
        .all();

      if (stageMatches.length > 0) {
        return NextResponse.json(
          {
            error:
              "Esta fase já iniciou e possui partidas geradas; suas regras estruturais não podem mais ser alteradas.",
          },
          { status: 409 }
        );
      }

      const targetStage = stagesAll[stageIdx];
      const nextFormat = d.stageUpdate.format ?? targetStage.format;
      const allowed = getAllowedStageFormats(stagesAll.length, stageIdx);
      const option = allowed.find((o) => o.value === nextFormat);
      if (!option) {
        return NextResponse.json(
          {
            error: `O formato "${nextFormat}" não é permitido na Fase ${targetStage.order}.`,
          },
          { status: 400 }
        );
      }

      const stagePatch: Record<string, unknown> = {};
      if (d.stageUpdate.name !== undefined) stagePatch.name = d.stageUpdate.name;
      if (d.stageUpdate.format !== undefined) stagePatch.format = nextFormat;

      if (nextFormat === "SWISS") {
        const useAuto =
          d.stageUpdate.autoRounds ?? targetStage.autoRounds ?? false;
        stagePatch.autoRounds = useAuto;
        stagePatch.maxRounds = useAuto
          ? null
          : (d.stageUpdate.maxRounds ?? targetStage.maxRounds ?? 4);
      } else {
        stagePatch.autoRounds = false;
        stagePatch.maxRounds = null;
      }

      if (option.isGroupFormat) {
        const minPerGroup = nextFormat === "DOUBLE_ELIM_GROUPS" ? 4 : 3;
        const perGroup = Math.max(
          minPerGroup,
          d.stageUpdate.playersPerGroup ??
            targetStage.playersPerGroup ??
            minPerGroup
        );
        stagePatch.playersPerGroup = perGroup;
        if (d.stageUpdate.advanceScope !== undefined) {
          stagePatch.advanceScope = d.stageUpdate.advanceScope;
        }
      } else {
        stagePatch.playersPerGroup = null;
        stagePatch.advanceScope = "OVERALL";
      }

      const isLastStage = stageIdx === stagesAll.length - 1;
      if (!isLastStage && d.stageUpdate.advanceCount !== undefined) {
        stagePatch.advanceCount = d.stageUpdate.advanceCount;
      }

      if (d.stageUpdate.timeControlScope !== undefined) {
        stagePatch.timeControlScope = d.stageUpdate.timeControlScope;
        stagePatch.releaseAllRoundsAtOnce =
          d.stageUpdate.timeControlScope === "PER_STAGE";
      }

      if (d.stageUpdate.durationMinutes !== undefined) {
        stagePatch.durationMinutes = d.stageUpdate.durationMinutes;
      }

      await db.orm.public.TournamentStage
        .where({ id: targetStage.id })
        .updateFirst(stagePatch);

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TOURNAMENT",
        entityId: tournament.id,
        action: "UPDATE_FUTURE_STAGE",
        payload: JSON.parse(JSON.stringify(d.stageUpdate)),
      });

      return NextResponse.json({
        ok: true,
        message: `Fase "${d.stageUpdate.name ?? targetStage.name}" atualizada!`,
      });
    }

    const touchesPreStartFields =
      d.name !== undefined ||
      d.bestOf !== undefined ||
      d.registrationMode !== undefined ||
      d.registrationOpensAt !== undefined ||
      d.registrationClosesAt !== undefined ||
      d.seedingMode !== undefined ||
      d.maxParticipants !== undefined ||
      d.requireShowSix !== undefined ||
      d.showSixVisibility !== undefined ||
      d.showSixLockPolicy !== undefined ||
      d.allowMultiSquadPlayer !== undefined ||
      d.startMode !== undefined ||
      d.startsAt !== undefined ||
      d.isAtomic !== undefined;

    if (touchesPreStartFields && !isPreStart) {
      return NextResponse.json(
        {
          error:
            "Configurações de pré-início (nome, agendamento de inscrições, Bo3/Bo5, Show 6, vagas, seeding e modo de início) são travadas definitivamente após o torneio iniciar.",
        },
        { status: 409 }
      );
    }

    if (
      d.allowMultiSquadPlayer === false &&
      tournament.mode === "TEAM" &&
      tournament.allowMultiSquadPlayer
    ) {
      const teamParticipants = (
        await db.orm.public.Participant
          .where({ tournamentId: tournament.id })
          .all()
      ).filter((p) => Boolean(p.teamId));

      if (teamParticipants.length > 1) {
        const rosters = await db.orm.public.TournamentRoster
          .where((r) => r.participantId.in(teamParticipants.map((p) => p.id)))
          .all();

        const seen = new Set<string>();
        let hasDuplicate = false;
        for (const r of rosters) {
          if (seen.has(r.playerId)) {
            hasDuplicate = true;
            break;
          }
          seen.add(r.playerId);
        }

        if (hasDuplicate) {
          return NextResponse.json(
            {
              error:
                "Já existem jogadores inscritos em mais de um esquadrão neste torneio. Remova os conflitos antes de desativar esta regra.",
            },
            { status: 409 }
          );
        }
      }
    }

    const updateData: Record<string, unknown> = {};
    const now = new Date();
    const isStartingNow =
      d.status === "IN_PROGRESS" && tournament.status !== "IN_PROGRESS";
    let autoRejectedSoloCount = 0;

    if (d.status) {
      updateData.status = d.status;

      if (isStartingNow) {
        const [allParticipants, allEntries, boardConfigsRaw] =
          await Promise.all([
            db.orm.public.Participant
              .where({ tournamentId: tournament.id })
              .all(),
            db.orm.public.ShowSixEntry
              .where({ tournamentId: tournament.id })
              .all(),
            db.orm.public.TournamentBoardConfig
              .where({ tournamentId: tournament.id })
              .all(),
          ]);

        const requiresFixedShowSix =
          tournament.requireShowSix &&
          tournament.showSixLockPolicy === "FIXED_TOURNAMENT";

        if (requiresFixedShowSix && tournament.mode === "SOLO") {
          const requiredSlots = getRequiredShowSixSlots(
            tournament,
            boardConfigsRaw
          );
          const validParticipants = allParticipants.filter(
            (p) =>
              p.playerId &&
              playerHasAllFixedShowSix(allEntries, p.playerId, requiredSlots)
          );
          const missingParticipants = allParticipants.filter(
            (p) =>
              !p.playerId ||
              !playerHasAllFixedShowSix(allEntries, p.playerId, requiredSlots)
          );

          if (validParticipants.length < 2) {
            return NextResponse.json(
              {
                error: `Apenas ${validParticipants.length} participante(s) cadastraram o Time Show 6. São necessários pelo menos 2 jogadores com time cadastrado para iniciar.`,
              },
              { status: 400 }
            );
          }

          for (const mp of missingParticipants) {
            await db.orm.public.Participant.where({ id: mp.id }).deleteFirst();
          }
          autoRejectedSoloCount = missingParticipants.length;

          if (autoRejectedSoloCount > 0) {
            await db.orm.public.AuditLog.create({
              actorUserId: session.user.id,
              entityType: "TOURNAMENT",
              entityId: tournament.id,
              action: "AUTO_REJECT_MISSING_SHOW_SIX",
              payload: {
                mode: "SOLO",
                rejectedPlayersCount: autoRejectedSoloCount,
              },
            });
          }

          await db.orm.public.ShowSixEntry
            .where({ tournamentId: tournament.id })
            .updateAll({ lockedAt: now });
        } else {
          if (allParticipants.length < 2) {
            return NextResponse.json(
              {
                error:
                  tournament.mode === "TEAM"
                    ? "É necessário pelo menos 2 esquadrões inscritos para iniciar o torneio."
                    : "É necessário pelo menos 2 participantes para iniciar o torneio.",
              },
              { status: 400 }
            );
          }

          if (requiresFixedShowSix) {
            await db.orm.public.ShowSixEntry
              .where({ tournamentId: tournament.id })
              .updateAll({ lockedAt: now });
          }
        }

        if (!tournament.startsAt) updateData.startsAt = now;
      }

      if (d.status === "COMPLETED") {
        updateData.completedAt = now;
        if (tournament.chatEnabled) {
          updateData.chatExpiresAt = new Date(
            now.getTime() + 7 * 24 * 60 * 60 * 1000
          );
        }
      }
    }

    if (d.description !== undefined) {
      updateData.description = d.description?.trim() || null;
    }

    if (d.name !== undefined) updateData.name = d.name;
    if (d.bestOf !== undefined) updateData.bestOf = d.bestOf;
    if (d.registrationMode !== undefined) {
      updateData.registrationMode = d.registrationMode;
    }
    if (d.registrationOpensAt !== undefined) {
      updateData.registrationOpensAt = d.registrationOpensAt
        ? new Date(d.registrationOpensAt)
        : null;
    }
    if (d.registrationClosesAt !== undefined) {
      updateData.registrationClosesAt = d.registrationClosesAt
        ? new Date(d.registrationClosesAt)
        : null;
    }
    if (d.seedingMode !== undefined) updateData.seedingMode = d.seedingMode;
    if (d.maxParticipants !== undefined) {
      updateData.maxParticipants = d.maxParticipants;
    }
    if (d.requireShowSix !== undefined) {
      updateData.requireShowSix = d.requireShowSix;
    }
    if (d.showSixVisibility !== undefined) {
      updateData.showSixVisibility = d.showSixVisibility;
    }
    if (d.showSixLockPolicy !== undefined) {
      updateData.showSixLockPolicy = d.showSixLockPolicy;
    }
    if (d.allowMultiSquadPlayer !== undefined && tournament.mode === "TEAM") {
      updateData.allowMultiSquadPlayer = d.allowMultiSquadPlayer;
    }
    if (d.startMode !== undefined) updateData.startMode = d.startMode;
    if (d.startsAt !== undefined) {
      updateData.startsAt = d.startsAt ? new Date(d.startsAt) : null;
    }
    if (d.isAtomic !== undefined) {
      updateData.isAtomic = d.isAtomic;
      if (d.isAtomic) {
        updateData.registrationMode = "OPEN_SIGNUP";
        updateData.autoAdvanceRound = true;
        updateData.autoAdvancePhase = true;
      }
    }
    if (d.autoAdvanceDelayMinutes !== undefined) {
      updateData.autoAdvanceDelayMinutes = d.autoAdvanceDelayMinutes;
    }

    if (d.endsAt !== undefined) {
      updateData.endsAt = d.endsAt ? new Date(d.endsAt) : null;
    }
    if (d.chatEnabled !== undefined) {
      updateData.chatEnabled = d.chatEnabled;
    }
    if (d.autoAdvanceRound !== undefined) {
      updateData.autoAdvanceRound = tournament.isAtomic
        ? true
        : d.autoAdvanceRound;
    }
    if (d.autoAdvancePhase !== undefined) {
      updateData.autoAdvancePhase = tournament.isAtomic
        ? true
        : d.autoAdvancePhase;
    }

    if (d.leagueId !== undefined) {
      if (role !== "MASTER") {
        return NextResponse.json(
          {
            error:
              "Apenas o Master do torneio pode alterar o vínculo com liga.",
          },
          { status: 403 }
        );
      }

      if (d.leagueId !== null) {
        const league = await db.orm.public.League
          .where({ id: d.leagueId })
          .first();
        if (!league || league.deletedAt) {
          return NextResponse.json(
            { error: "Liga não encontrada." },
            { status: 404 }
          );
        }
        const leagueRole = await getLeagueAdminRole(league.id, session.user.id);
        if (!leagueRole) {
          return NextResponse.json(
            {
              error:
                "Você precisa ser administrador da liga para vincular este torneio a ela.",
            },
            { status: 403 }
          );
        }
      }

      updateData.leagueId = d.leagueId;
    }

    if (Object.keys(updateData).length > 0) {
      await db.orm.public.Tournament
        .where({ id: tournament.id })
        .updateFirst(updateData);
    }

    const effectiveLeagueId =
      d.leagueId !== undefined ? d.leagueId : tournament.leagueId;
    const effectiveChatEnabled =
      d.chatEnabled !== undefined ? d.chatEnabled : tournament.chatEnabled;

    if (d.status === "COMPLETED" && effectiveLeagueId) {
      await recalculateLeagueStandings(effectiveLeagueId);
    }

    if (isStartingNow) {
      if (effectiveLeagueId) {
        await snapshotLeagueRanksForTournament(tournament.id, effectiveLeagueId);
      }
      await generateNextRoundOrStage(tournament.id, {
        actorUserId: session.user.id,
      });

      // Mensagem de sistema automática no chat ao iniciar o torneio
      if (effectiveChatEnabled) {
        await db.orm.public.TournamentChatMessage.create({
          tournamentId: tournament.id,
          playerId: null,
          isSystem: true,
          content: `🚀 O torneio "${tournament.name}" foi iniciado! A Rodada 1 já está liberada e o chat está aberto para todos os participantes. Boa sorte!`,
          mentionedPlayerIds: [],
        });
      }
    }

    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "TOURNAMENT",
      entityId: tournament.id,
      action: "UPDATE_TOURNAMENT",
      payload: JSON.parse(JSON.stringify(d)),
    });

    const msg =
      isStartingNow && autoRejectedSoloCount > 0
        ? `Torneio iniciado! ${autoRejectedSoloCount} inscrito(s) sem Show 6 foram removidos automaticamente.`
        : isStartingNow
        ? "Torneio iniciado e chaveamento da Fase 1 gerado!"
        : "Configurações atualizadas!";

    return NextResponse.json({
      ok: true,
      autoRejectedSoloCount,
      message: msg,
    });
  } catch (err) {
    console.error("Erro em PATCH /api/tournaments/[slug]:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar torneio." },
      { status: 500 }
    );
  }
}