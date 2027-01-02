import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import {
  isAdminWalkoverScore,
  validateBestOfScore,
} from "@/lib/bracket-engine";
import { recalculateTeamMatchFromSubMatches } from "@/lib/squads";
import {
  finalizeTournamentAndAwards,
  tryAutoAdvanceTournament,
} from "@/lib/tournament-progression";

const reportSubMatchSchema = z.object({
  scoreA: z.number().int().min(-1).max(7),
  scoreB: z.number().int().min(-1).max(7),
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

    const match = await db.orm.public.Match
      .where({ id: matchId, tournamentId: tournament.id })
      .first();
    if (!match) {
      return NextResponse.json(
        { error: "Confronto não encontrado." },
        { status: 404 }
      );
    }

    const subMatch = await db.orm.public.SubMatch
      .where({ id: subMatchId, matchId: match.id })
      .first();
    if (!subMatch || !subMatch.playerAId || !subMatch.playerBId) {
      return NextResponse.json(
        { error: "Mesa do confronto não encontrada ou ainda sem escalação." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = reportSubMatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Placar inválido." }, { status: 400 });
    }

    const { scoreA, scoreB, asAdmin } = parsed.data;
    const adminRole = await getTournamentAdminRole(
      tournament.id,
      session.user.id
    );

    if (asAdmin && !adminRole) {
      return NextResponse.json(
        { error: "Sem permissão de administrador." },
        { status: 403 }
      );
    }

    if (asAdmin) {
      if (
        tournament.status !== "IN_PROGRESS" &&
        tournament.status !== "COMPLETED"
      ) {
        return NextResponse.json(
          { error: "Não é possível alterar placares neste status do torneio." },
          { status: 409 }
        );
      }
    } else if (tournament.status !== "IN_PROGRESS") {
      return NextResponse.json(
        { error: "O torneio não está em andamento." },
        { status: 409 }
      );
    }

    const scoreErr = validateBestOfScore(scoreA, scoreB, tournament.bestOf, {
      isAdmin: asAdmin,
    });
    if (scoreErr) {
      return NextResponse.json({ error: scoreErr }, { status: 400 });
    }

    const isWalkover = asAdmin && isAdminWalkoverScore(scoreA, scoreB);
    const winnerPlayerId = isWalkover
      ? scoreA === 0
        ? subMatch.playerAId
        : subMatch.playerBId
      : scoreA > scoreB
      ? subMatch.playerAId
      : subMatch.playerBId;

    // 1. OVERRIDE ADMIN (INCLUSIVE PÓS-FINALIZAÇÃO COM REAVALIAÇÃO AUTOMÁTICA)
    if (asAdmin) {
      const wasCompleted = tournament.status === "COMPLETED";

      await db.orm.public.SubMatch
        .where({ id: subMatch.id })
        .updateFirst({
          scoreA,
          scoreB,
          winnerPlayerId,
          status: "COMPLETED",
          resolution: isWalkover ? "WALKOVER" : "NORMAL",
          adminOverride: true,
          version: subMatch.version + 1,
        });

      const recalc = await recalculateTeamMatchFromSubMatches(match.id, {
        allowTiebreakerBoard: !wasCompleted,
      });

      if (wasCompleted) {
        const reeval =
          recalc?.status === "COMPLETED"
            ? await finalizeTournamentAndAwards(
                tournament.id,
                session.user.id,
                { isReevaluation: true }
              )
            : null;

        return NextResponse.json({
          ok: true,
          status: "COMPLETED",
          matchRecalc: recalc,
          autoAdvance: { advanced: true, finalized: Boolean(reeval?.ok) },
          message: reeval?.ok
            ? `Mesa corrigida pelo administrador. ${reeval.message}`
            : "Mesa corrigida pelo administrador. Verifique o placar do confronto.",
        });
      }

      const autoRes =
        recalc?.status === "COMPLETED"
          ? await tryAutoAdvanceTournament(tournament.id, session.user.id)
          : { advanced: false };

      const baseMsg = isWalkover
        ? "Vitória por W.O. na mesa registrada pelo administrador."
        : "Placar da mesa confirmado pelo administrador.";

      return NextResponse.json({
        ok: true,
        status: "COMPLETED",
        matchRecalc: recalc,
        autoAdvance: autoRes,
        message: autoRes.message
          ? `${baseMsg} ${autoRes.message}`
          : recalc?.tiebreakerBoardCreated
          ? `${baseMsg} Confronto empatado — Mesa de Desempate aberta automaticamente!`
          : baseMsg,
      });
    }

    // 2. REPORTE PELOS JOGADORES DA MESA (DUPLA VALIDAÇÃO)
    if (subMatch.status === "COMPLETED" || subMatch.status === "BYE") {
      return NextResponse.json(
        { error: "Esta mesa já foi finalizada." },
        { status: 409 }
      );
    }

    const isSideA = subMatch.playerAId === session.player.id;
    const isSideB = subMatch.playerBId === session.player.id;
    if (!isSideA && !isSideB) {
      return NextResponse.json(
        { error: "Você não é um dos jogadores escalados nesta mesa." },
        { status: 403 }
      );
    }

    const nextRepAA = isSideA ? scoreA : subMatch.reportedScoreAByA;
    const nextRepBA = isSideA ? scoreB : subMatch.reportedScoreBByA;
    const nextRepAB = isSideA ? subMatch.reportedScoreAByB : scoreA;
    const nextRepBB = isSideA ? subMatch.reportedScoreBByB : scoreB;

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
            resolution: "NORMAL",
            version: subMatch.version + 1,
          });

        const recalc = await recalculateTeamMatchFromSubMatches(match.id);
        const autoRes =
          recalc?.status === "COMPLETED"
            ? await tryAutoAdvanceTournament(tournament.id, session.user.id)
            : { advanced: false };

        return NextResponse.json({
          ok: true,
          status: "COMPLETED",
          matchRecalc: recalc,
          autoAdvance: autoRes,
          message: autoRes.message
            ? `Mesa validada por ambos! ${autoRes.message}`
            : recalc?.tiebreakerBoardCreated
            ? "Mesa validada por ambos! Confronto empatado — Mesa de Desempate aberta automaticamente!"
            : "Placar da mesa validado por ambos os jogadores!",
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

      await recalculateTeamMatchFromSubMatches(match.id);

      return NextResponse.json({
        ok: true,
        status: "DISPUTED",
        message: "Placares divergentes! Mesa marcada em disputa para o admin.",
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
      message: "Placar enviado! Aguardando confirmação do adversário.",
    });
  } catch (err) {
    console.error("Erro em POST report submatch:", err);
    return NextResponse.json(
      { error: "Erro interno ao reportar placar da mesa." },
      { status: 500 }
    );
  }
}