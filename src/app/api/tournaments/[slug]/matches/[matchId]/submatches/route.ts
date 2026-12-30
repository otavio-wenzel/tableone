import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import {
  canManageSquadCompetition,
  getSquadMembership,
} from "@/lib/squads";
import {
  formatBoardFormatSummary,
  type BattleFormatCode,
} from "@/lib/battle-formats";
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
      db.orm.public.ShowSixEntry.where({ tournamentId: tournament.id }).all(),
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

    // Bloqueia escalação regular para squads assim que qualquer mesa regular tiver reporte ou resultado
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

    // Trava multi-squad no mesmo confronto: quem escalar primeiro fixa o jogador para o seu lado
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

    // Resolve visibilidade do Show 6 por mesa/jogador
    const stageOrder = stage?.order ?? 1;
    const roundNumber = match.roundNumber;

    const pickEntry = (playerId: string, boardNumber: number) => {
      const playerEntries = showSixEntries.filter(
        (e) => e.playerId === playerId
      );
      if (playerEntries.length === 0) return null;

      if (tournament.showSixLockPolicy === "PER_ROUND") {
        const exact = playerEntries.find(
          (e) =>
            e.stageOrder === stageOrder &&
            e.roundNumber === roundNumber &&
            (e.boardNumber === boardNumber || e.boardNumber === 0)
        );
        if (exact) return exact;
      }

      const boardMatch = playerEntries.find(
        (e) => e.boardNumber === boardNumber
      );
      if (boardMatch) return boardMatch;

      return playerEntries.sort(
        (a, b) => b.stageOrder - a.stageOrder || b.roundNumber - a.roundNumber
      )[0];
    };

    const showSixKeyEntries: Array<{
      key: string;
      entry: (typeof showSixEntries)[number];
    }> = [];

    const isStartedOrEnded =
      tournament.status === "IN_PROGRESS" || tournament.status === "COMPLETED";

    for (const sm of subMatchesRaw) {
      const entryA = sm.playerAId
        ? pickEntry(sm.playerAId, sm.boardNumber)
        : null;
      const entryB = sm.playerBId
        ? pickEntry(sm.playerBId, sm.boardNumber)
        : null;

      const viewerIsA = Boolean(session && sm.playerAId === session.player.id);
      const viewerIsB = Boolean(session && sm.playerBId === session.player.id);

      const canSeeA = Boolean(
        entryA &&
          (adminRole ||
            viewerIsA ||
            (tournament.showSixVisibility === "PUBLIC" && isStartedOrEnded) ||
            (viewerIsB &&
              isStartedOrEnded &&
              (tournament.showSixLockPolicy !== "PER_ROUND" || Boolean(entryB))))
      );

      const canSeeB = Boolean(
        entryB &&
          (adminRole ||
            viewerIsB ||
            (tournament.showSixVisibility === "PUBLIC" && isStartedOrEnded) ||
            (viewerIsA &&
              isStartedOrEnded &&
              (tournament.showSixLockPolicy !== "PER_ROUND" || Boolean(entryA))))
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
      rosterA: rosterA.map((r) => ({
        playerId: r.playerId,
        displayNick: playerById[r.playerId]?.displayNick ?? "Treinador",
      })),
      rosterB: rosterB.map((r) => ({
        playerId: r.playerId,
        displayNick: playerById[r.playerId]?.displayNick ?? "Treinador",
      })),
      showSixByBoardPlayer,
      subMatches: subMatchesRaw
        .sort((a, b) => a.boardNumber - b.boardNumber)
        .map((sm) => ({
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
          reportedScoreAByA: sm.reportedScoreAByA,
          reportedScoreBByA: sm.reportedScoreBByA,
          reportedScoreAByB: sm.reportedScoreAByB,
          reportedScoreBByB: sm.reportedScoreBByB,
          hasShowSixA: Boolean(
            sm.playerAId && pickEntry(sm.playerAId, sm.boardNumber)
          ),
          hasShowSixB: Boolean(
            sm.playerBId && pickEntry(sm.playerBId, sm.boardNumber)
          ),
        })),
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

    const existingSubMatches = await db.orm.public.SubMatch
      .where({ matchId: match.id })
      .all();

    const body = await request.json();
    const parsed = lineupActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados de escalação inválidos." },
        { status: 400 }
      );
    }

    const [rosterA, rosterB, boardConfigsRaw] = await Promise.all([
      db.orm.public.TournamentRoster
        .where({ participantId: match.participantAId })
        .all(),
      db.orm.public.TournamentRoster
        .where({ participantId: match.participantBId })
        .all(),
      db.orm.public.TournamentBoardConfig
        .where({ tournamentId: tournament.id })
        .all(),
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

    // Helper que atualiza apenas 1 lado (A ou B) sem sobrescrever o adversário,
    // sem repetir jogadores no mesmo lado e respeitando jogadores já fixados pelo lado adversário
    const upsertSideLineup = async (
      side: "A" | "B",
      assignments: Array<{ boardNumber: number; playerId: string }>,
      extraBlockedByOpponent?: ReadonlySet<string>
    ) => {
      const allowedSet = side === "A" ? rosterASet : rosterBSet;
      const targetBoardSet = new Set(assignments.map((a) => a.boardNumber));

      // Jogadores já escalados em OUTRAS mesas pelo mesmo lado
      const lockedPlayersOnOtherBoards = new Set<string>();
      // Jogadores já escalados em QUALQUER mesa pelo lado ADVERSÁRIO (quem escalar primeiro fixa)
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
                "A primeira mesa já recebeu reporte/resultado. A escalação regular está bloqueada.",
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

    const d = parsed.data;

    // 1. ESCALAÇÃO INDEPENDENTE DE UM LADO (ESQUADRÃO A OU B)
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

      await Promise.all([
        touchPlayerActivity(session.player.id),
        touchSquadActivity(d.side === "A" ? pA?.teamId : pB?.teamId),
        touchTournamentActivity(tournament.id, tournament.leagueId),
      ]);

      return NextResponse.json({
        ok: true,
        message: `Escalação do seu esquadrão confirmada (${res.count} mesa(s))!`,
      });
    }

    // 2. ESCALAÇÃO AUTOMÁTICA (MESAS REGULARES DO PRÓPRIO LADO, OU AMBOS SE ADMIN)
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
        const available = rosterA.filter((r) => !blockedByB.has(r.playerId));
        const shuffled = [...available].sort(() => Math.random() - 0.5);
        const count = Math.min(baseBoardCount, shuffled.length);
        if (count === 0) {
          return NextResponse.json(
            {
              error:
                "Não há jogadores disponíveis no elenco (todos já foram fixados pelo adversário).",
            },
            { status: 409 }
          );
        }
        const res = await upsertSideLineup(
          "A",
          shuffled.slice(0, count).map((r, i) => ({
            boardNumber: i + 1,
            playerId: r.playerId,
          }))
        );
        if (!res.ok) {
          return NextResponse.json({ error: res.error }, { status: 400 });
        }
        await Promise.all([
          touchPlayerActivity(session.player.id),
          touchSquadActivity(pA?.teamId),
          touchTournamentActivity(tournament.id, tournament.leagueId),
        ]);
        return NextResponse.json({
          ok: true,
          message: `Escalação automática do seu esquadrão aplicada (${count} mesa(s))!`,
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
        const available = rosterB.filter((r) => !blockedByA.has(r.playerId));
        const shuffled = [...available].sort(() => Math.random() - 0.5);
        const count = Math.min(baseBoardCount, shuffled.length);
        if (count === 0) {
          return NextResponse.json(
            {
              error:
                "Não há jogadores disponíveis no elenco (todos já foram fixados pelo adversário).",
            },
            { status: 409 }
          );
        }
        const res = await upsertSideLineup(
          "B",
          shuffled.slice(0, count).map((r, i) => ({
            boardNumber: i + 1,
            playerId: r.playerId,
          }))
        );
        if (!res.ok) {
          return NextResponse.json({ error: res.error }, { status: 400 });
        }
        await Promise.all([
          touchPlayerActivity(session.player.id),
          touchSquadActivity(pB?.teamId),
          touchTournamentActivity(tournament.id, tournament.leagueId),
        ]);
        return NextResponse.json({
          ok: true,
          message: `Escalação automática do seu esquadrão aplicada (${count} mesa(s))!`,
        });
      }

      // Admin do torneio sorteando ambos os lados (garantindo que nenhum jogador caia nos 2 lados)
      const listA = [...rosterA].sort(() => Math.random() - 0.5);
      const countA = Math.min(baseBoardCount, listA.length);
      const chosenA = listA.slice(0, countA);
      const chosenASet = new Set(chosenA.map((r) => r.playerId));

      const listB = rosterB
        .filter((r) => !chosenASet.has(r.playerId))
        .sort(() => Math.random() - 0.5);
      const countB = Math.min(baseBoardCount, listB.length);
      const chosenB = listB.slice(0, countB);

      if (countA === 0 || countB === 0) {
        return NextResponse.json(
          {
            error:
              "Ambos os esquadrões precisam ter jogadores distintos disponíveis para o sorteio.",
          },
          { status: 400 }
        );
      }

      // Limpa escalação anterior se houver conflito cruzado antes de aplicar novo sorteio do admin
      for (const sm of existingSubMatches) {
        if (sm.boardNumber <= baseBoardCount && sm.status === "SCHEDULED") {
          await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({ playerAId: null, playerBId: null });
          sm.playerAId = null;
          sm.playerBId = null;
        }
      }

      const resA = await upsertSideLineup(
        "A",
        chosenA.map((r, i) => ({
          boardNumber: i + 1,
          playerId: r.playerId,
        }))
      );
      if (!resA.ok) {
        return NextResponse.json({ error: resA.error }, { status: 400 });
      }

      const resB = await upsertSideLineup(
        "B",
        chosenB.map((r, i) => ({
          boardNumber: i + 1,
          playerId: r.playerId,
        })),
        chosenASet
      );
      if (!resB.ok) {
        return NextResponse.json({ error: resB.error }, { status: 400 });
      }

      await touchTournamentActivity(tournament.id, tournament.leagueId);
      return NextResponse.json({
        ok: true,
        message: "Escalação automática aplicada para ambos os esquadrões!",
      });
    }

    // 3. LEGADO / ADMIN: DEFINIR AMBOS OS LADOS DE UMA VEZ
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

    await touchTournamentActivity(tournament.id, tournament.leagueId);
    return NextResponse.json({
      ok: true,
      message: `Escalação confirmada (${d.boards.length} mesa(s))!`,
    });
  } catch (err) {
    console.error("Erro em POST submatches:", err);
    return NextResponse.json(
      { error: "Erro interno ao salvar escalação." },
      { status: 500 }
    );
  }
}