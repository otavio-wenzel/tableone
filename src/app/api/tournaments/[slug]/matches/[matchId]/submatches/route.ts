import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import { getSquadMembership, canManageSquadCompetition } from "@/lib/squads";
import { type BattleFormatCode } from "@/lib/battle-formats";
import { formatBoardFormatSummary } from "@/lib/battle-formats";

const setLineupSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("auto_lineup"),
  }),
  z.object({
    action: z.literal("set_lineup"),
    boards: z
      .array(
        z.object({
          boardNumber: z.number().int().min(1).max(15),
          playerAId: z.string().uuid(),
          playerBId: z.string().uuid(),
        })
      )
      .min(1)
      .max(15),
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

    const [pA, pB, boardConfigsRaw, subMatchesRaw, rosterA, rosterB] =
      await Promise.all([
        db.orm.public.Participant.where({ id: match.participantAId }).first(),
        db.orm.public.Participant.where({ id: match.participantBId }).first(),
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
      ]);

    const playerIds = [
      ...new Set([
        ...rosterA.map((r) => r.playerId),
        ...rosterB.map((r) => r.playerId),
        ...subMatchesRaw.map((sm) => sm.playerAId),
        ...subMatchesRaw.map((sm) => sm.playerBId),
      ]),
    ];

    const [players, roleA, roleB] = await Promise.all([
      playerIds.length > 0
        ? db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
        : Promise.resolve([]),
      session && pA?.teamId
        ? getSquadMembership(pA.teamId, session.player.id)
        : Promise.resolve(null),
      session && pB?.teamId
        ? getSquadMembership(pB.teamId, session.player.id)
        : Promise.resolve(null),
    ]);

    const nickById: Record<string, string> = {};
    for (const pl of players) nickById[pl.id] = pl.displayNick;

    const boardCount = tournament.teamMatchSize ?? 6;
    const boardConfigByNum: Record<number, (typeof boardConfigsRaw)[number]> = {};
    for (const b of boardConfigsRaw) boardConfigByNum[b.boardNumber] = b;

    const boards = Array.from({ length: boardCount }, (_, idx) => {
      const boardNumber = idx + 1;
      const cfg = boardConfigByNum[boardNumber];
      const battleFormat = cfg?.battleFormat ?? tournament.battleFormat;
      const allowedTags = cfg ? [...cfg.allowedTags] : [...tournament.allowedTags];
      const bannedTags = cfg ? [...cfg.bannedTags] : [...tournament.bannedTags];
      const customLabel = cfg ? cfg.customLabel : tournament.customFormatName;
      return {
        boardNumber,
        battleFormat,
        allowMegas: cfg ? cfg.allowMegas : tournament.allowMegas,
        allowedTags,
        bannedTags,
        customLabel,
        summary: formatBoardFormatSummary({
          battleFormat,
          allowedTags,
          bannedTags,
          customLabel,
        }),
      };
    });

    return NextResponse.json({
      matchId: match.id,
      bestOf: tournament.bestOf,
      teamLineupMode: tournament.teamLineupMode ?? "CAPTAIN",
      canManageLineup: Boolean(adminRole || canManageSquadCompetition(roleA) || canManageSquadCompetition(roleB)),
      isAdmin: Boolean(adminRole),
      myPlayerId: session?.player.id ?? null,
      boards,
      rosterA: rosterA.map((r) => ({
        playerId: r.playerId,
        displayNick: nickById[r.playerId] ?? "Treinador",
      })),
      rosterB: rosterB.map((r) => ({
        playerId: r.playerId,
        displayNick: nickById[r.playerId] ?? "Treinador",
      })),
      subMatches: subMatchesRaw
        .sort((a, b) => a.boardNumber - b.boardNumber)
        .map((sm) => ({
          id: sm.id,
          boardNumber: sm.boardNumber,
          battleFormat: sm.battleFormat,
          playerAId: sm.playerAId,
          playerANick: nickById[sm.playerAId] ?? "Treinador",
          playerBId: sm.playerBId,
          playerBNick: nickById[sm.playerBId] ?? "Treinador",
          scoreA: sm.scoreA,
          scoreB: sm.scoreB,
          winnerPlayerId: sm.winnerPlayerId,
          status: sm.status,
          reportedScoreAByA: sm.reportedScoreAByA,
          reportedScoreBByA: sm.reportedScoreBByA,
          reportedScoreAByB: sm.reportedScoreAByB,
          reportedScoreBByB: sm.reportedScoreBByB,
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

    const [roleA, roleB] = await Promise.all([
      pA?.teamId
        ? getSquadMembership(pA.teamId, session.player.id)
        : Promise.resolve(null),
      pB?.teamId
        ? getSquadMembership(pB.teamId, session.player.id)
        : Promise.resolve(null),
    ]);

    if (!adminRole && !canManageSquadCompetition(roleA) && !canManageSquadCompetition(roleB)) {
      return NextResponse.json(
        { error: "Apenas capitães ou administradores podem definir a escalação." },
        { status: 403 }
      );
    }

    const existingSubMatches = await db.orm.public.SubMatch
      .where({ matchId: match.id })
      .all();

    const anyStarted = existingSubMatches.some((sm) => sm.status !== "SCHEDULED");
    if (anyStarted && !adminRole) {
      return NextResponse.json(
        {
          error:
            "Já existem mesas com placar reportado. Apenas o admin pode redefinir a escalação.",
        },
        { status: 409 }
      );
    }

    const body = await request.json();
    const parsed = setLineupSchema.safeParse(body);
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

    const boardCount = tournament.teamMatchSize ?? 6;
    const boardConfigByNum: Record<number, (typeof boardConfigsRaw)[number]> = {};
    for (const b of boardConfigsRaw) boardConfigByNum[b.boardNumber] = b;

    const rosterASet = new Set(rosterA.map((r) => r.playerId));
    const rosterBSet = new Set(rosterB.map((r) => r.playerId));

    let pairsToCreate: Array<{
      boardNumber: number;
      battleFormat: BattleFormatCode;
      playerAId: string;
      playerBId: string;
    }> = [];

    if (parsed.data.action === "auto_lineup") {
      const count = Math.min(boardCount, rosterA.length, rosterB.length);
      if (count === 0) {
        return NextResponse.json(
          { error: "Ambas as equipes precisam ter jogadores inscritos no elenco." },
          { status: 400 }
        );
      }

      const listA = [...rosterA].sort(() => Math.random() - 0.5);
      const listB = [...rosterB].sort(() => Math.random() - 0.5);

      for (let i = 0; i < count; i++) {
        const boardNumber = i + 1;
        pairsToCreate.push({
          boardNumber,
          battleFormat:
            boardConfigByNum[boardNumber]?.battleFormat ?? tournament.battleFormat,
          playerAId: listA[i].playerId,
          playerBId: listB[i].playerId,
        });
      }
    } else {
      const usedA = new Set<string>();
      const usedB = new Set<string>();

      for (const item of parsed.data.boards) {
        if (!rosterASet.has(item.playerAId) || !rosterBSet.has(item.playerBId)) {
          return NextResponse.json(
            { error: `Mesa ${item.boardNumber}: jogador não pertence ao elenco inscrito.` },
            { status: 400 }
          );
        }
        if (usedA.has(item.playerAId) || usedB.has(item.playerBId)) {
          return NextResponse.json(
            { error: "Um jogador não pode ser escalado em duas mesas na mesma rodada." },
            { status: 400 }
          );
        }
        usedA.add(item.playerAId);
        usedB.add(item.playerBId);

        pairsToCreate.push({
          boardNumber: item.boardNumber,
          battleFormat:
            boardConfigByNum[item.boardNumber]?.battleFormat ??
            tournament.battleFormat,
          playerAId: item.playerAId,
          playerBId: item.playerBId,
        });
      }
    }

    await db.orm.public.SubMatch.where({ matchId: match.id }).deleteAll();
    await db.orm.public.SubMatch.createAll(
      pairsToCreate.map((item) => ({
        matchId: match.id,
        boardNumber: item.boardNumber,
        battleFormat: item.battleFormat,
        playerAId: item.playerAId,
        playerBId: item.playerBId,
      }))
    );

    return NextResponse.json({
      ok: true,
      message: `Escalação confirmada (${pairsToCreate.length} mesa(s) gerada(s)).`,
    });
  } catch (err) {
    console.error("Erro em POST submatches:", err);
    return NextResponse.json(
      { error: "Erro interno ao salvar escalação." },
      { status: 500 }
    );
  }
}