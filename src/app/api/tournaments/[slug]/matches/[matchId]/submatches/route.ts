import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import {
  canManageSquadCompetition,
  getSquadMembership,
  recalculateTeamMatchFromSubMatches,
} from "@/lib/squads";
import { tryAutoAdvanceTournament } from "@/lib/tournament-progression";
import {
  formatBoardFormatSummary,
  type BattleFormatCode,
} from "@/lib/battle-formats";
import {
  countPlayerFixedShowSix,
  findFixedEntryForSlot,
  getPlayerEligibleFixedBoardNumbers,
  getRequiredShowSixSlots,
  playerHasFixedShowSixForBoard,
} from "@/lib/show-six-requirements";
import {
  touchPlayerActivity,
  touchSquadActivity,
  touchTournamentActivity,
} from "@/lib/activity";

const lineupActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_side_lineup"),
    side: z.enum(["A", "B"]),
    boards: z
      .array(
        z.object({
          boardNumber: z.number().int().min(1).max(20),
          playerId: z.string().uuid(),
        })
      )
      .min(1)
      .max(20),
  }),
  z.object({
    action: z.literal("auto_lineup"),
    side: z.enum(["A", "B"]).optional(),
  }),
  z.object({
    action: z.literal("set_lineup"),
    boards: z
      .array(
        z.object({
          boardNumber: z.number().int().min(1).max(20),
          playerAId: z.string().uuid(),
          playerBId: z.string().uuid(),
        })
      )
      .min(1)
      .max(20),
  }),
]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string; matchId: string }> }
) {
  try {
    const { slug, matchId } = await context.params;
    const tournament = await db.orm.public.Tournament.where({ slug }).first();
    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const match = await db.orm.public.Match
      .where({ id: matchId, tournamentId: tournament.id })
      .first();

    if (!match || !match.participantAId || !match.participantBId) {
      return NextResponse.json(
        { error: "Confronto não encontrado." },
        { status: 404 }
      );
    }

    const session = await getCurrentUser();
    const adminRole = session
      ? await getTournamentAdminRole(tournament.id, session.user.id)
      : null;

    const [
      pA,
      pB,
      stage,
      boardConfigsRaw,
      subMatchesRaw,
      rosterA,
      rosterB,
      showSixEntries,
    ] = await Promise.all([
      db.orm.public.Participant.where({ id: match.participantAId }).first(),
      db.orm.public.Participant.where({ id: match.participantBId }).first(),
      db.orm.public.TournamentStage.where({ id: match.stageId }).first(),
      db.orm.public.TournamentBoardConfig
        .where({ tournamentId: tournament.id })
        .all(),
      db.orm.public.SubMatch.where({ matchId: match.id }).all(),
      db.orm.public.TournamentRoster
        .where({ participantId: match.participantAId })
        .all(),
      db.orm.public.TournamentRoster
        .where({ participantId: match.participantBId })
        .all(),
      tournament.requireShowSix
        ? db.orm.public.ShowSixEntry.where({ tournamentId: tournament.id }).all()
        : Promise.resolve([]),
    ]);

    const playerIds = [
      ...new Set(
        [
          ...rosterA.map((r) => r.playerId),
          ...rosterB.map((r) => r.playerId),
          ...subMatchesRaw.map((sm) => sm.playerAId),
          ...subMatchesRaw.map((sm) => sm.playerBId),
        ].filter((id): id is string => Boolean(id))
      ),
    ];

    const teamIds = [pA?.teamId, pB?.teamId].filter((id): id is string =>
      Boolean(id)
    );

    const [players, teams, memA, memB] = await Promise.all([
      playerIds.length > 0
        ? db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
        : Promise.resolve([]),
      teamIds.length > 0
        ? db.orm.public.Team.where((t) => t.id.in(teamIds)).all()
        : Promise.resolve([]),
      session && pA?.teamId
        ? getSquadMembership(pA.teamId, session.player.id)
        : Promise.resolve(null),
      session && pB?.teamId
        ? getSquadMembership(pB.teamId, session.player.id)
        : Promise.resolve(null),
    ]);

    const playerById: Record<string, (typeof players)[number]> = {};
    for (const pl of players) playerById[pl.id] = pl;

    const teamById: Record<string, (typeof teams)[number]> = {};
    for (const tm of teams) teamById[tm.id] = tm;

    const isSquadManagerA = canManageSquadCompetition(memA);
    const isSquadManagerB = canManageSquadCompetition(memB);

    const baseBoardCount = tournament.teamMatchSize ?? 6;
    const maxExistingBoard =
      subMatchesRaw.length > 0
        ? Math.max(...subMatchesRaw.map((sm) => sm.boardNumber))
        : 0;
    const totalBoards = Math.max(baseBoardCount, maxExistingBoard);

    const lineupLockedForSquads = subMatchesRaw.some(
      (sm) =>
        sm.boardNumber <= baseBoardCount &&
        (sm.status !== "SCHEDULED" ||
          sm.reportedScoreAByA !== null ||
          sm.reportedScoreAByB !== null)
    );

    const canEditSideA = Boolean(
      adminRole || (isSquadManagerA && !lineupLockedForSquads)
    );
    const canEditSideB = Boolean(
      adminRole || (isSquadManagerB && !lineupLockedForSquads)
    );

    const boardConfigByNum: Record<number, (typeof boardConfigsRaw)[number]> =
      {};
    for (const b of boardConfigsRaw) boardConfigByNum[b.boardNumber] = b;

    const boards = Array.from({ length: totalBoards }, (_, idx) => {
      const boardNumber = idx + 1;
      const isTiebreaker = boardNumber > baseBoardCount;
      const cfg = boardConfigByNum[boardNumber];
      const battleFormat = cfg?.battleFormat ?? tournament.battleFormat;
      const allowedTags = cfg
        ? [...cfg.allowedTags]
        : [...tournament.allowedTags];
      const bannedTags = cfg ? [...cfg.bannedTags] : [...tournament.bannedTags];
      const customLabel = cfg ? cfg.customLabel : tournament.customFormatName;
      const baseSummary = formatBoardFormatSummary({
        battleFormat,
        allowedTags,
        bannedTags,
        customLabel,
      });

      return {
        boardNumber,
        isTiebreaker,
        battleFormat,
        allowMegas: cfg ? cfg.allowMegas : tournament.allowMegas,
        maxMegasPerTeam: cfg ? cfg.maxMegasPerTeam : tournament.maxMegasPerTeam,
        allowedTags,
        bannedTags,
        customLabel,
        summary: isTiebreaker ? `Desempate · ${baseSummary}` : baseSummary,
      };
    });

    const openTiebreakerBoardNumbers = subMatchesRaw
      .filter(
        (sm) =>
          sm.boardNumber > baseBoardCount &&
          sm.status === "SCHEDULED" &&
          sm.reportedScoreAByA === null &&
          sm.reportedScoreAByB === null
      )
      .map((sm) => sm.boardNumber);

    const canEditTiebreakerSideA = Boolean(
      openTiebreakerBoardNumbers.length > 0 && (adminRole || isSquadManagerA)
    );
    const canEditTiebreakerSideB = Boolean(
      openTiebreakerBoardNumbers.length > 0 && (adminRole || isSquadManagerB)
    );

    const usedPlayerIdsA = [
      ...new Set(
        subMatchesRaw
          .filter(
            (sm) => sm.boardNumber <= baseBoardCount || sm.status !== "SCHEDULED"
          )
          .map((sm) => sm.playerAId)
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const usedPlayerIdsB = [
      ...new Set(
        subMatchesRaw
          .filter(
            (sm) => sm.boardNumber <= baseBoardCount || sm.status !== "SCHEDULED"
          )
          .map((sm) => sm.playerBId)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const lockedByOtherSideForA = [
      ...new Set(
        subMatchesRaw
          .map((sm) => sm.playerBId)
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const lockedByOtherSideForB = [
      ...new Set(
        subMatchesRaw
          .map((sm) => sm.playerAId)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const stageOrder = stage?.order ?? 1;
    const roundNumber = match.roundNumber;
    const isPerRound =
      tournament.requireShowSix &&
      tournament.showSixLockPolicy === "PER_ROUND";
    const isFixedRequired =
      tournament.requireShowSix &&
      tournament.showSixLockPolicy === "FIXED_TOURNAMENT";
    const isPublic = tournament.showSixVisibility === "PUBLIC";
    const isStartedOrEnded =
      tournament.status === "IN_PROGRESS" || tournament.status === "COMPLETED";

    const fixedSlots = isFixedRequired
      ? getRequiredShowSixSlots(tournament, boardConfigsRaw)
      : [];

    const pickEntry = (
      playerId: string,
      boardNumber: number,
      boardBattleFormat: string
    ) => {
      if (!tournament.requireShowSix) return null;

      if (isPerRound) {
        return (
          showSixEntries.find(
            (e) =>
              e.playerId === playerId &&
              e.stageOrder === stageOrder &&
              e.roundNumber === roundNumber &&
              (e.boardNumber === boardNumber || e.boardNumber === 0)
          ) ?? null
        );
      }

      const matchingSlot =
        fixedSlots.find((s) => s.coveredBoardNumbers.includes(boardNumber)) ??
        fixedSlots.find((s) => s.battleFormat === boardBattleFormat) ??
        fixedSlots[0] ??
        null;

      if (matchingSlot) {
        return findFixedEntryForSlot(showSixEntries, playerId, matchingSlot);
      }

      return (
        showSixEntries.find(
          (e) =>
            e.playerId === playerId &&
            e.stageOrder === 0 &&
            e.roundNumber === 0 &&
            e.battleFormat === boardBattleFormat
        ) ?? null
      );
    };

    const showSixByBoardPlayer: Record<
      string,
      Array<{
        slot: number;
        speciesId: string;
        isShadow: boolean;
        fastMoveId: string;
        chargedMove1Id: string;
        chargedMove2Id: string | null;
        chargedMove3Id: string | null;
      }>
    > = {};

    if (tournament.requireShowSix) {
      const showSixKeyEntries: Array<{
        key: string;
        entry: (typeof showSixEntries)[number];
      }> = [];

      for (const sm of subMatchesRaw) {
        const cfg = boardConfigByNum[sm.boardNumber];
        const bFormat = cfg?.battleFormat ?? sm.battleFormat;
        const entryA = sm.playerAId
          ? pickEntry(sm.playerAId, sm.boardNumber, bFormat)
          : null;
        const entryB = sm.playerBId
          ? pickEntry(sm.playerBId, sm.boardNumber, bFormat)
          : null;

        const viewerIsA = Boolean(
          session && sm.playerAId === session.player.id
        );
        const viewerIsB = Boolean(
          session && sm.playerBId === session.player.id
        );
        const revealedOrDone =
          sm.teamsRevealedAt !== null || sm.status === "COMPLETED";

        // Privacidade estrita: em OPPONENT_ONLY nem Master/Admin nem colegas fora da mesa veem o time
        const canSeeA = Boolean(
          entryA &&
            (viewerIsA ||
              (isPublic &&
                isStartedOrEnded &&
                (!isPerRound || revealedOrDone)) ||
              (viewerIsB &&
                isStartedOrEnded &&
                (!isPerRound || revealedOrDone)))
        );

        const canSeeB = Boolean(
          entryB &&
            (viewerIsB ||
              (isPublic &&
                isStartedOrEnded &&
                (!isPerRound || revealedOrDone)) ||
              (viewerIsA &&
                isStartedOrEnded &&
                (!isPerRound || revealedOrDone)))
        );

        if (canSeeA && entryA) {
          showSixKeyEntries.push({
            key: `${sm.boardNumber}:${sm.playerAId}`,
            entry: entryA,
          });
        }
        if (canSeeB && entryB) {
          showSixKeyEntries.push({
            key: `${sm.boardNumber}:${sm.playerBId}`,
            entry: entryB,
          });
        }
      }

      const entryIds = [...new Set(showSixKeyEntries.map((x) => x.entry.id))];
      const showSixPokemonRaw =
        entryIds.length > 0
          ? await db.orm.public.ShowSixPokemon
              .where((pk) => pk.showSixEntryId.in(entryIds))
              .all()
          : [];

      const pokemonByEntry: Record<string, typeof showSixPokemonRaw> = {};
      for (const pk of showSixPokemonRaw) {
        if (!pokemonByEntry[pk.showSixEntryId]) {
          pokemonByEntry[pk.showSixEntryId] = [];
        }
        pokemonByEntry[pk.showSixEntryId].push(pk);
      }

      for (const item of showSixKeyEntries) {
        showSixByBoardPlayer[item.key] = (pokemonByEntry[item.entry.id] ?? [])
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
      }
    }

    const allBoardNumbers = boards.map((b) => b.boardNumber);
    const serializeRosterMember = (playerId: string) => ({
      playerId,
      displayNick: playerById[playerId]?.displayNick ?? "Treinador",
      totalFixedShowSixCount: isFixedRequired
        ? countPlayerFixedShowSix(showSixEntries, playerId, fixedSlots)
        : 0,
      eligibleBoardNumbers: isFixedRequired
        ? getPlayerEligibleFixedBoardNumbers({
            entries: showSixEntries,
            playerId,
            boards,
            requiredSlots: fixedSlots,
            baseBoardCount,
          })
        : allBoardNumbers,
    });

    const teamA = pA?.teamId ? teamById[pA.teamId] : null;
    const teamB = pB?.teamId ? teamById[pB.teamId] : null;

    return NextResponse.json({
      matchId: match.id,
      stageOrder,
      roundNumber,
      deadlineAt: match.deadlineAt,
      bestOf: tournament.bestOf,
      requireShowSix: tournament.requireShowSix,
      showSixLockPolicy: tournament.showSixLockPolicy,
      showSixVisibility: tournament.showSixVisibility,
      teamLineupMode: tournament.teamLineupMode ?? "CAPTAIN",
      teamAName: teamA ? `${teamA.tag} ${teamA.name}` : "Esquadrão A",
      teamBName: teamB ? `${teamB.tag} ${teamB.name}` : "Esquadrão B",
      canManageLineup:
        canEditSideA ||
        canEditSideB ||
        canEditTiebreakerSideA ||
        canEditTiebreakerSideB,
      canEditSideA,
      canEditSideB,
      isSquadManagerA,
      isSquadManagerB,
      lineupLockedForSquads,
      baseBoardCount,
      openTiebreakerBoardNumbers,
      canEditTiebreakerSideA,
      canEditTiebreakerSideB,
      usedPlayerIdsA,
      usedPlayerIdsB,
      lockedByOtherSideForA,
      lockedByOtherSideForB,
      isAdmin: Boolean(adminRole),
      myPlayerId: session?.player.id ?? null,
      boards,
      rosterA: rosterA.map((r) => serializeRosterMember(r.playerId)),
      rosterB: rosterB.map((r) => serializeRosterMember(r.playerId)),
      showSixByBoardPlayer,
      subMatches: subMatchesRaw
        .sort((a, b) => a.boardNumber - b.boardNumber)
        .map((sm) => {
          const cfg = boardConfigByNum[sm.boardNumber];
          const bFormat = cfg?.battleFormat ?? sm.battleFormat;
          return {
            id: sm.id,
            boardNumber: sm.boardNumber,
            battleFormat: sm.battleFormat,
            playerAId: sm.playerAId,
            playerANick: sm.playerAId
              ? (playerById[sm.playerAId]?.displayNick ?? "Treinador")
              : null,
            playerAFriendCode: sm.playerAId
              ? (playerById[sm.playerAId]?.friendCode ?? null)
              : null,
            playerBId: sm.playerBId,
            playerBNick: sm.playerBId
              ? (playerById[sm.playerBId]?.displayNick ?? "Treinador")
              : null,
            playerBFriendCode: sm.playerBId
              ? (playerById[sm.playerBId]?.friendCode ?? null)
              : null,
            scoreA: sm.scoreA,
            scoreB: sm.scoreB,
            winnerPlayerId: sm.winnerPlayerId,
            status: sm.status,
            resolution: sm.resolution,
            revealReadyA: sm.revealReadyA,
            revealReadyB: sm.revealReadyB,
            teamsRevealedAt: sm.teamsRevealedAt,
            reportedScoreAByA: sm.reportedScoreAByA,
            reportedScoreBByA: sm.reportedScoreBByA,
            reportedScoreAByB: sm.reportedScoreAByB,
            reportedScoreBByB: sm.reportedScoreBByB,
            hasShowSixA: Boolean(
              tournament.requireShowSix &&
                sm.playerAId &&
                pickEntry(sm.playerAId, sm.boardNumber, bFormat)
            ),
            hasShowSixB: Boolean(
              tournament.requireShowSix &&
                sm.playerBId &&
                pickEntry(sm.playerBId, sm.boardNumber, bFormat)
            ),
          };
        }),
    });
  } catch (err) {
    console.error("Erro em GET submatches:", err);
    return NextResponse.json(
      { error: "Erro ao carregar mesas do confronto." },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string; matchId: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const { slug, matchId } = await context.params;
    const tournament = await db.orm.public.Tournament.where({ slug }).first();
    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    if (tournament.status !== "IN_PROGRESS") {
      return NextResponse.json(
        {
          error:
            "A escalação só pode ser alterada com o torneio em andamento.",
        },
        { status: 409 }
      );
    }

    const match = await db.orm.public.Match
      .where({ id: matchId, tournamentId: tournament.id })
      .first();

    if (!match || !match.participantAId || !match.participantBId) {
      return NextResponse.json(
        { error: "Confronto não encontrado." },
        { status: 404 }
      );
    }

    const [pA, pB, adminRole] = await Promise.all([
      db.orm.public.Participant.where({ id: match.participantAId }).first(),
      db.orm.public.Participant.where({ id: match.participantBId }).first(),
      getTournamentAdminRole(tournament.id, session.user.id),
    ]);

    const [memA, memB] = await Promise.all([
      pA?.teamId
        ? getSquadMembership(pA.teamId, session.player.id)
        : Promise.resolve(null),
      pB?.teamId
        ? getSquadMembership(pB.teamId, session.player.id)
        : Promise.resolve(null),
    ]);

    const canManageA = Boolean(adminRole || canManageSquadCompetition(memA));
    const canManageB = Boolean(adminRole || canManageSquadCompetition(memB));

    if (!canManageA && !canManageB) {
      return NextResponse.json(
        {
          error:
            "Apenas Master/Admin/Capitão do esquadrão ou admin do torneio podem escalar.",
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = lineupActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados de escalação inválidos." },
        { status: 400 }
      );
    }

    const [existingSubMatches, rosterA, rosterB, boardConfigsRaw, showSixEntries] =
      await Promise.all([
        db.orm.public.SubMatch.where({ matchId: match.id }).all(),
        db.orm.public.TournamentRoster
          .where({ participantId: match.participantAId })
          .all(),
        db.orm.public.TournamentRoster
          .where({ participantId: match.participantBId })
          .all(),
        db.orm.public.TournamentBoardConfig
          .where({ tournamentId: tournament.id })
          .all(),
        tournament.requireShowSix
          ? db.orm.public.ShowSixEntry
              .where({ tournamentId: tournament.id })
              .all()
          : Promise.resolve([]),
      ]);

    const baseBoardCount = tournament.teamMatchSize ?? 6;
    const maxExistingBoard =
      existingSubMatches.length > 0
        ? Math.max(...existingSubMatches.map((sm) => sm.boardNumber))
        : baseBoardCount;
    const boardCount = Math.max(baseBoardCount, maxExistingBoard);

    const anyRegularReported = existingSubMatches.some(
      (sm) =>
        sm.boardNumber <= baseBoardCount &&
        (sm.status !== "SCHEDULED" ||
          sm.reportedScoreAByA !== null ||
          sm.reportedScoreAByB !== null)
    );

    const boardConfigByNum: Record<number, (typeof boardConfigsRaw)[number]> =
      {};
    for (const b of boardConfigsRaw) boardConfigByNum[b.boardNumber] = b;

    const existingByBoard = new Map(
      existingSubMatches.map((sm) => [sm.boardNumber, sm])
    );

    const rosterASet = new Set(rosterA.map((r) => r.playerId));
    const rosterBSet = new Set(rosterB.map((r) => r.playerId));

    const getBoardFormat = (boardNumber: number): BattleFormatCode =>
      (boardConfigByNum[boardNumber]?.battleFormat ??
        tournament.battleFormat) as BattleFormatCode;

    const isFixedRequired =
      tournament.requireShowSix &&
      tournament.showSixLockPolicy === "FIXED_TOURNAMENT";
    const requiredFixedSlots = isFixedRequired
      ? getRequiredShowSixSlots(tournament, boardConfigsRaw)
      : [];

    const applyAutoWalkoversForMissingTeams = async () => {
      if (!isFixedRequired) return { autoWoCount: 0, autoVoidCount: 0 };

      const freshSubMatches = await db.orm.public.SubMatch
        .where({ matchId: match.id })
        .all();

      let autoWoCount = 0;
      let autoVoidCount = 0;

      for (const sm of freshSubMatches) {
        if (sm.status !== "SCHEDULED") continue;
        if (!sm.playerAId || !sm.playerBId) continue;

        const bFormat = getBoardFormat(sm.boardNumber);
        const validA = playerHasFixedShowSixForBoard({
          entries: showSixEntries,
          playerId: sm.playerAId,
          boardNumber: sm.boardNumber,
          boardBattleFormat: bFormat,
          requiredSlots: requiredFixedSlots,
          baseBoardCount,
        });
        const validB = playerHasFixedShowSixForBoard({
          entries: showSixEntries,
          playerId: sm.playerBId,
          boardNumber: sm.boardNumber,
          boardBattleFormat: bFormat,
          requiredSlots: requiredFixedSlots,
          baseBoardCount,
        });

        if (!validA && validB) {
          await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
              scoreA: -1,
              scoreB: 0,
              winnerPlayerId: sm.playerBId,
              status: "COMPLETED",
              resolution: "WALKOVER",
              version: sm.version + 1,
            });
          autoWoCount++;
        } else if (validA && !validB) {
          await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
              scoreA: 0,
              scoreB: -1,
              winnerPlayerId: sm.playerAId,
              status: "COMPLETED",
              resolution: "WALKOVER",
              version: sm.version + 1,
            });
          autoWoCount++;
        } else if (!validA && !validB) {
          await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
              scoreA: 0,
              scoreB: 0,
              winnerPlayerId: null,
              status: "COMPLETED",
              resolution: "VOIDED",
              version: sm.version + 1,
            });
          autoVoidCount++;
        }
      }

      if (autoWoCount > 0 || autoVoidCount > 0) {
        const recalc = await recalculateTeamMatchFromSubMatches(match.id);
        if (recalc?.status === "COMPLETED") {
          await tryAutoAdvanceTournament(tournament.id, session.user.id);
        }
      }

      return { autoWoCount, autoVoidCount };
    };

    const upsertSideLineup = async (
      side: "A" | "B",
      assignments: Array<{ boardNumber: number; playerId: string }>,
      extraBlockedByOpponent?: ReadonlySet<string>
    ) => {
      const allowedSet = side === "A" ? rosterASet : rosterBSet;
      const targetBoardSet = new Set(assignments.map((a) => a.boardNumber));

      const lockedPlayersOnOtherBoards = new Set<string>();
      const lockedByOppositeSide = new Set<string>(extraBlockedByOpponent);

      for (const sm of existingSubMatches) {
        const oppPid = side === "A" ? sm.playerBId : sm.playerAId;
        if (oppPid) lockedByOppositeSide.add(oppPid);

        if (targetBoardSet.has(sm.boardNumber)) continue;
        const ownPid = side === "A" ? sm.playerAId : sm.playerBId;
        if (ownPid) lockedPlayersOnOtherBoards.add(ownPid);
      }

      const used = new Set<string>();

      for (const item of assignments) {
        if (item.boardNumber < 1 || item.boardNumber > boardCount) {
          return {
            ok: false as const,
            error: `Mesa ${item.boardNumber} inválida.`,
          };
        }

        const existing = existingByBoard.get(item.boardNumber);
        const isTiebreakerBoard = item.boardNumber > baseBoardCount;

        if (!adminRole) {
          if (!isTiebreakerBoard && anyRegularReported) {
            return {
              ok: false as const,
              error:
                "Uma mesa já recebeu reporte/resultado. A escalação regular está bloqueada.",
            };
          }
          if (
            isTiebreakerBoard &&
            existing &&
            (existing.status !== "SCHEDULED" ||
              existing.reportedScoreAByA !== null ||
              existing.reportedScoreAByB !== null)
          ) {
            return {
              ok: false as const,
              error:
                "Esta mesa de desempate já recebeu reporte e não pode mais ser alterada.",
            };
          }
        }

        if (!allowedSet.has(item.playerId)) {
          return {
            ok: false as const,
            error: `Mesa ${item.boardNumber}: jogador não pertence ao elenco inscrito deste esquadrão.`,
          };
        }

        if (lockedByOppositeSide.has(item.playerId)) {
          const conflictPlayer = await db.orm.public.Player
            .where({ id: item.playerId })
            .first();
          const nick = conflictPlayer?.displayNick ?? "Este jogador";
          return {
            ok: false as const,
            error: `${nick} já foi escalado pelo esquadrão adversário neste confronto e está fixado para o outro lado.`,
          };
        }

        if (isFixedRequired) {
          const totalFixed = countPlayerFixedShowSix(
            showSixEntries,
            item.playerId,
            requiredFixedSlots
          );
          const validForBoard = playerHasFixedShowSixForBoard({
            entries: showSixEntries,
            playerId: item.playerId,
            boardNumber: item.boardNumber,
            boardBattleFormat: getBoardFormat(item.boardNumber),
            requiredSlots: requiredFixedSlots,
            baseBoardCount,
          });

          if (totalFixed > 0 && !validForBoard) {
            const pl = await db.orm.public.Player
              .where({ id: item.playerId })
              .first();
            const nick = pl?.displayNick ?? "Este jogador";
            return {
              ok: false as const,
              error: `Mesa ${item.boardNumber}: ${nick} não possui time Show 6 cadastrado para a modalidade desta mesa.`,
            };
          }
        }

        if (
          used.has(item.playerId) ||
          lockedPlayersOnOtherBoards.has(item.playerId)
        ) {
          return {
            ok: false as const,
            error:
              "Um jogador não pode ser escalado novamente neste mesmo confronto/rodada.",
          };
        }
        used.add(item.playerId);
      }

      for (const item of assignments) {
        const existing = existingByBoard.get(item.boardNumber);
        if (existing) {
          await db.orm.public.SubMatch
            .where({ id: existing.id })
            .updateFirst(
              side === "A"
                ? { playerAId: item.playerId }
                : { playerBId: item.playerId }
            );
        } else {
          await db.orm.public.SubMatch.create({
            matchId: match.id,
            boardNumber: item.boardNumber,
            battleFormat: getBoardFormat(item.boardNumber),
            playerAId: side === "A" ? item.playerId : null,
            playerBId: side === "B" ? item.playerId : null,
          });
        }
      }

      return { ok: true as const, count: assignments.length };
    };

    const buildSmartAutoAssignments = (
      roster: ReadonlyArray<{ playerId: string }>,
      blockedIds: ReadonlySet<string>
    ) => {
      const pool = roster
        .filter((r) => !blockedIds.has(r.playerId))
        .sort(() => Math.random() - 0.5);

      const used = new Set<string>();
      const assignments: Array<{ boardNumber: number; playerId: string }> = [];

      for (let boardNumber = 1; boardNumber <= baseBoardCount; boardNumber++) {
        const bFormat = getBoardFormat(boardNumber);
        let picked = pool.find(
          (r) =>
            !used.has(r.playerId) &&
            (!isFixedRequired ||
              playerHasFixedShowSixForBoard({
                entries: showSixEntries,
                playerId: r.playerId,
                boardNumber,
                boardBattleFormat: bFormat,
                requiredSlots: requiredFixedSlots,
                baseBoardCount,
              }))
        );

        if (!picked && isFixedRequired) {
          picked = pool.find(
            (r) =>
              !used.has(r.playerId) &&
              countPlayerFixedShowSix(
                showSixEntries,
                r.playerId,
                requiredFixedSlots
              ) === 0
          );
        }

        if (picked) {
          used.add(picked.playerId);
          assignments.push({ boardNumber, playerId: picked.playerId });
        }
      }

      return assignments;
    };

    const formatWoSuffix = (wo: {
      autoWoCount: number;
      autoVoidCount: number;
    }) => {
      const parts: string[] = [];
      if (wo.autoWoCount > 0) {
        parts.push(
          `${wo.autoWoCount} mesa(s) encerrada(s) por W.O. automático (jogador sem Show 6)`
        );
      }
      if (wo.autoVoidCount > 0) {
        parts.push(`${wo.autoVoidCount} mesa(s) anulada(s) (ambos sem Show 6)`);
      }
      return parts.length > 0 ? ` ${parts.join("; ")}.` : "";
    };

    const d = parsed.data;

    if (d.action === "set_side_lineup") {
      if (d.side === "A" && !canManageA) {
        return NextResponse.json(
          {
            error:
              "Você só pode escalar os jogadores do seu próprio esquadrão.",
          },
          { status: 403 }
        );
      }
      if (d.side === "B" && !canManageB) {
        return NextResponse.json(
          {
            error:
              "Você só pode escalar os jogadores do seu próprio esquadrão.",
          },
          { status: 403 }
        );
      }

      const res = await upsertSideLineup(d.side, d.boards);
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: 400 });
      }

      const wo = await applyAutoWalkoversForMissingTeams();

      await Promise.all([
        touchPlayerActivity(session.player.id),
        touchSquadActivity(d.side === "A" ? pA?.teamId : pB?.teamId),
        touchTournamentActivity(tournament.id, tournament.leagueId),
      ]);

      return NextResponse.json({
        ok: true,
        message: `Escalação do seu esquadrão confirmada (${res.count} mesa(s))!${formatWoSuffix(
          wo
        )}`,
      });
    }

    if (d.action === "auto_lineup") {
      if (anyRegularReported && !adminRole) {
        return NextResponse.json(
          {
            error:
              "A escalação regular já está bloqueada. Escale manualmente a mesa de desempate, se houver.",
          },
          { status: 409 }
        );
      }

      const targetSide =
        d.side ??
        (adminRole ? null : canManageA && !canManageB ? "A" : "B");

      if (targetSide === "A") {
        if (!canManageA) {
          return NextResponse.json(
            { error: "Sem permissão para o lado A." },
            { status: 403 }
          );
        }
        const blockedByB = new Set(
          existingSubMatches
            .map((sm) => sm.playerBId)
            .filter((id): id is string => Boolean(id))
        );
        const assignments = buildSmartAutoAssignments(rosterA, blockedByB);
        if (assignments.length === 0) {
          return NextResponse.json(
            { error: "Não há jogadores elegíveis disponíveis no elenco." },
            { status: 409 }
          );
        }
        const res = await upsertSideLineup("A", assignments);
        if (!res.ok) {
          return NextResponse.json({ error: res.error }, { status: 400 });
        }
        const wo = await applyAutoWalkoversForMissingTeams();
        await Promise.all([
          touchPlayerActivity(session.player.id),
          touchSquadActivity(pA?.teamId),
          touchTournamentActivity(tournament.id, tournament.leagueId),
        ]);
        return NextResponse.json({
          ok: true,
          message: `Escalação automática aplicada (${assignments.length} mesa(s))!${formatWoSuffix(
            wo
          )}`,
        });
      }

      if (targetSide === "B") {
        if (!canManageB) {
          return NextResponse.json(
            { error: "Sem permissão para o lado B." },
            { status: 403 }
          );
        }
        const blockedByA = new Set(
          existingSubMatches
            .map((sm) => sm.playerAId)
            .filter((id): id is string => Boolean(id))
        );
        const assignments = buildSmartAutoAssignments(rosterB, blockedByA);
        if (assignments.length === 0) {
          return NextResponse.json(
            { error: "Não há jogadores elegíveis disponíveis no elenco." },
            { status: 409 }
          );
        }
        const res = await upsertSideLineup("B", assignments);
        if (!res.ok) {
          return NextResponse.json({ error: res.error }, { status: 400 });
        }
        const wo = await applyAutoWalkoversForMissingTeams();
        await Promise.all([
          touchPlayerActivity(session.player.id),
          touchSquadActivity(pB?.teamId),
          touchTournamentActivity(tournament.id, tournament.leagueId),
        ]);
        return NextResponse.json({
          ok: true,
          message: `Escalação automática aplicada (${assignments.length} mesa(s))!${formatWoSuffix(
            wo
          )}`,
        });
      }

      const assignmentsA = buildSmartAutoAssignments(rosterA, new Set());
      const chosenASet = new Set(assignmentsA.map((a) => a.playerId));
      const assignmentsB = buildSmartAutoAssignments(rosterB, chosenASet);

      if (assignmentsA.length === 0 || assignmentsB.length === 0) {
        return NextResponse.json(
          {
            error:
              "Ambos os esquadrões precisam ter jogadores elegíveis disponíveis para o sorteio.",
          },
          { status: 400 }
        );
      }

      for (const sm of existingSubMatches) {
        if (sm.boardNumber <= baseBoardCount && sm.status === "SCHEDULED") {
          await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({ playerAId: null, playerBId: null });
          sm.playerAId = null;
          sm.playerBId = null;
        }
      }

      const resA = await upsertSideLineup("A", assignmentsA);
      if (!resA.ok) {
        return NextResponse.json({ error: resA.error }, { status: 400 });
      }

      const resB = await upsertSideLineup("B", assignmentsB, chosenASet);
      if (!resB.ok) {
        return NextResponse.json({ error: resB.error }, { status: 400 });
      }

      const wo = await applyAutoWalkoversForMissingTeams();
      await touchTournamentActivity(tournament.id, tournament.leagueId);
      return NextResponse.json({
        ok: true,
        message: `Escalação automática aplicada para ambos os esquadrões!${formatWoSuffix(
          wo
        )}`,
      });
    }

    if (!adminRole) {
      return NextResponse.json(
        {
          error:
            "Apenas administradores do torneio podem escalar os dois lados juntos.",
        },
        { status: 403 }
      );
    }

    const sideAIds = new Set(d.boards.map((b) => b.playerAId));
    for (const b of d.boards) {
      if (sideAIds.has(b.playerBId)) {
        return NextResponse.json(
          {
            error:
              "Um mesmo jogador não pode ser escalado pelos dois esquadrões no mesmo confronto.",
          },
          { status: 400 }
        );
      }
    }

    const resA = await upsertSideLineup(
      "A",
      d.boards.map((b) => ({ boardNumber: b.boardNumber, playerId: b.playerAId }))
    );
    if (!resA.ok) {
      return NextResponse.json({ error: resA.error }, { status: 400 });
    }

    const resB = await upsertSideLineup(
      "B",
      d.boards.map((b) => ({ boardNumber: b.boardNumber, playerId: b.playerBId })),
      sideAIds
    );
    if (!resB.ok) {
      return NextResponse.json({ error: resB.error }, { status: 400 });
    }

    const wo = await applyAutoWalkoversForMissingTeams();
    await touchTournamentActivity(tournament.id, tournament.leagueId);
    return NextResponse.json({
      ok: true,
      message: `Escalação confirmada (${d.boards.length} mesa(s))!${formatWoSuffix(
        wo
      )}`,
    });
  } catch (err) {
    console.error("Erro em POST submatches:", err);
    return NextResponse.json(
      { error: "Erro interno ao salvar escalação." },
      { status: 500 }
    );
  }
}