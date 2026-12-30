import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import { validateBestOfScore } from "@/lib/bracket-engine";
import { recalculateTeamMatchFromSubMatches } from "@/lib/squads";
import { tryAutoAdvanceTournament } from "@/lib/tournament-progression";

const reportSubMatchSchema = z.object({
  scoreA: z.number().int().min(0).max(7),
  scoreB: z.number().int().min(0).max(7),
  asAdmin: z.boolean().default(false),
});

export async function POST(
  request: Request,
  context: {
    params: Promise<{ slug: string; matchId: string; subMatchId: string }>;
  }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para reportar o placar da mesa." },
        { status: 401 }
      );
    }

    const { slug, matchId, subMatchId } = await context.params;
    const tournament = await db.orm.public.Tournament.where({ slug }).first();
    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const subMatch = await db.orm.public.SubMatch
      .where({ id: subMatchId, matchId })
      .first();

    if (!subMatch) {
      return NextResponse.json(
        { error: "Mesa (SubMatch) não encontrada." },
        { status: 404 }
      );
    }

    if (!subMatch.playerAId || !subMatch.playerBId) {
      return NextResponse.json(
        {
          error:
            "Ambos os esquadrões precisam escalar seus jogadores nesta mesa antes de reportar placar.",
        },
        { status: 409 }
      );
    }

    const body = await request.json();
    const parsed = reportSubMatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Placar inválido." }, { status: 400 });
    }

    const { scoreA, scoreB, asAdmin } = parsed.data;
    const scoreError = validateBestOfScore(scoreA, scoreB, tournament.bestOf);
    if (scoreError) {
      return NextResponse.json({ error: scoreError }, { status: 400 });
    }

    const winnerPlayerId =
      scoreA > scoreB ? subMatch.playerAId : subMatch.playerBId;

    if (asAdmin) {
      const role = await getTournamentAdminRole(tournament.id, session.user.id);
      if (!role) {
        return NextResponse.json(
          { error: "Sem permissão de administrador." },
          { status: 403 }
        );
      }

      await db.orm.public.SubMatch
        .where({ id: subMatch.id })
        .updateFirst({
          scoreA,
          scoreB,
          winnerPlayerId,
          status: "COMPLETED",
          adminOverride: true,
          version: subMatch.version + 1,
        });

      await recalculateTeamMatchFromSubMatches(matchId);

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "SUB_MATCH",
        entityId: subMatch.id,
        action: "ADMIN_SET_SUBMATCH_SCORE",
        payload: { matchId, boardNumber: subMatch.boardNumber, scoreA, scoreB },
      });

      const parentMatch = await db.orm.public.Match
        .where({ id: matchId })
        .first();
      const autoRes =
        parentMatch?.status === "COMPLETED"
          ? await tryAutoAdvanceTournament(tournament.id, session.user.id)
          : null;

      return NextResponse.json({
        ok: true,
        status: "COMPLETED",
        autoAdvance: autoRes,
        message: autoRes?.message
          ? `Mesa ${subMatch.boardNumber} confirmada pelo admin! ${autoRes.message}`
          : `Mesa ${subMatch.boardNumber} confirmada pelo admin!`,
      });
    }

    if (subMatch.status === "COMPLETED") {
      return NextResponse.json(
        { error: "Esta mesa já foi encerrada." },
        { status: 409 }
      );
    }

    const isPlayerA = session.player.id === subMatch.playerAId;
    const isPlayerB = session.player.id === subMatch.playerBId;
    if (!isPlayerA && !isPlayerB) {
      return NextResponse.json(
        { error: "Apenas os jogadores escalados nesta mesa podem reportar." },
        { status: 403 }
      );
    }

    const nextRepAA = isPlayerA ? scoreA : subMatch.reportedScoreAByA;
    const nextRepBA = isPlayerA ? scoreB : subMatch.reportedScoreBByA;
    const nextRepAB = isPlayerA ? subMatch.reportedScoreAByB : scoreA;
    const nextRepBB = isPlayerA ? subMatch.reportedScoreBByB : scoreB;

    const bothReported =
      nextRepAA !== null &&
      nextRepBA !== null &&
      nextRepAB !== null &&
      nextRepBB !== null;

    if (bothReported) {
      if (nextRepAA === nextRepAB && nextRepBA === nextRepBB) {
        await db.orm.public.SubMatch
          .where({ id: subMatch.id })
          .updateFirst({
            reportedScoreAByA: nextRepAA,
            reportedScoreBByA: nextRepBA,
            reportedScoreAByB: nextRepAB,
            reportedScoreBByB: nextRepBB,
            scoreA: nextRepAA,
            scoreB: nextRepBA,
            winnerPlayerId,
            status: "COMPLETED",
            version: subMatch.version + 1,
          });

        await recalculateTeamMatchFromSubMatches(matchId);

        const parentMatch = await db.orm.public.Match
          .where({ id: matchId })
          .first();
        const autoRes =
          parentMatch?.status === "COMPLETED"
            ? await tryAutoAdvanceTournament(tournament.id, session.user.id)
            : null;

        return NextResponse.json({
          ok: true,
          status: "COMPLETED",
          autoAdvance: autoRes,
          message: autoRes?.message
            ? `Placar da Mesa ${subMatch.boardNumber} validado por ambos os jogadores! ${autoRes.message}`
            : `Placar da Mesa ${subMatch.boardNumber} validado por ambos os jogadores!`,
        });
      }

      await db.orm.public.SubMatch
        .where({ id: subMatch.id })
        .updateFirst({
          reportedScoreAByA: nextRepAA,
          reportedScoreBByA: nextRepBA,
          reportedScoreAByB: nextRepAB,
          reportedScoreBByB: nextRepBB,
          status: "DISPUTED",
          version: subMatch.version + 1,
        });

      await recalculateTeamMatchFromSubMatches(matchId);

      return NextResponse.json({
        ok: true,
        status: "DISPUTED",
        message: "Placares divergentes nesta mesa! Encaminhada para o admin.",
      });
    }

    await db.orm.public.SubMatch
      .where({ id: subMatch.id })
      .updateFirst({
        reportedScoreAByA: nextRepAA,
        reportedScoreBByA: nextRepBA,
        reportedScoreAByB: nextRepAB,
        reportedScoreBByB: nextRepBB,
        status: "AWAITING_CONFIRMATION",
        version: subMatch.version + 1,
      });

    return NextResponse.json({
      ok: true,
      status: "AWAITING_CONFIRMATION",
      message: "Placar enviado! Aguardando confirmação do adversário da mesa.",
    });
  } catch (err) {
    console.error("Erro em POST report submatch:", err);
    return NextResponse.json(
      { error: "Erro interno ao reportar placar da mesa." },
      { status: 500 }
    );
  }
}