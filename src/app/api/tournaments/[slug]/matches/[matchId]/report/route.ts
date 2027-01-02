import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import {
  isAdminWalkoverScore,
  validateBestOfScore,
} from "@/lib/bracket-engine";
import { isEliminationStageFormat } from "@/lib/squads";
import {
  finalizeTournamentAndAwards,
  tryAutoAdvanceTournament,
} from "@/lib/tournament-progression";

const reportSchema = z.object({
  scoreA: z.number().int().min(-1).max(99),
  scoreB: z.number().int().min(-1).max(99),
  asAdmin: z.boolean().default(false),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string; matchId: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para reportar placares." },
        { status: 401 }
      );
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
        { error: "Partida não encontrada." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Placar inválido." }, { status: 400 });
    }

    const { scoreA, scoreB, asAdmin } = parsed.data;
    const isTeamMode = tournament.mode === "TEAM";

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

    if (isTeamMode && !asAdmin) {
      return NextResponse.json(
        {
          error:
            "Em torneios de Esquadrões, os jogadores devem reportar o placar dentro de sua mesa.",
        },
        { status: 400 }
      );
    }

    const isWalkover = asAdmin && isAdminWalkoverScore(scoreA, scoreB);
    let winnerId: string | null = null;
    let resolution: "NORMAL" | "WALKOVER" = "NORMAL";

    if (isWalkover) {
      resolution = "WALKOVER";
      winnerId = scoreA === 0 ? match.participantAId : match.participantBId;
    } else if (isTeamMode) {
      if (scoreA < 0 || scoreB < 0) {
        return NextResponse.json(
          {
            error:
              "Para registrar W.O. administrativo, informe exatamente 0 × -1 ou -1 × 0.",
          },
          { status: 400 }
        );
      }

      if (scoreA === scoreB) {
        const stage = await db.orm.public.TournamentStage
          .where({ id: match.stageId })
          .first();
        if (isEliminationStageFormat(stage?.format)) {
          return NextResponse.json(
            {
              error:
                "Em fases eliminatórias não é possível encerrar o confronto empatado.",
            },
            { status: 400 }
          );
        }
        winnerId = null;
      } else {
        winnerId = scoreA > scoreB ? match.participantAId : match.participantBId;
      }
    } else {
      const scoreError = validateBestOfScore(scoreA, scoreB, tournament.bestOf, {
        isAdmin: asAdmin,
      });
      if (scoreError) {
        return NextResponse.json({ error: scoreError }, { status: 400 });
      }
      winnerId = scoreA > scoreB ? match.participantAId : match.participantBId;
    }

    // 1. OVERRIDE DIRETO PELO ADMIN (INCLUSIVE PÓS-FINALIZAÇÃO COM REAVALIAÇÃO AUTOMÁTICA)
    if (asAdmin) {
      const wasCompleted = tournament.status === "COMPLETED";

      await db.orm.public.Match
        .where({ id: match.id })
        .updateFirst({
          scoreA,
          scoreB,
          winnerId,
          status: "COMPLETED",
          resolution,
          adminOverride: true,
          version: match.version + 1,
        });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "MATCH",
        entityId: match.id,
        action: wasCompleted
          ? "ADMIN_POST_FINAL_OVERRIDE"
          : isWalkover
          ? "ADMIN_SET_WALKOVER"
          : "ADMIN_SET_SCORE",
        payload: {
          mode: tournament.mode,
          scoreA,
          scoreB,
          winnerId,
          resolution,
          postCompletion: wasCompleted,
        },
      });

      if (wasCompleted) {
        const reeval = await finalizeTournamentAndAwards(
          tournament.id,
          session.user.id,
          { isReevaluation: true }
        );
        return NextResponse.json({
          ok: true,
          status: "COMPLETED",
          resolution,
          autoAdvance: { advanced: true, finalized: true },
          message: reeval.ok
            ? `Resultado corrigido pelo administrador. ${reeval.message}`
            : "Resultado corrigido pelo administrador.",
        });
      }

      const autoRes = await tryAutoAdvanceTournament(
        tournament.id,
        session.user.id
      );

      const baseMsg = isWalkover
        ? "Vitória por W.O. registrada pelo administrador."
        : "Placar confirmado pelo administrador.";

      return NextResponse.json({
        ok: true,
        status: "COMPLETED",
        resolution,
        autoAdvance: autoRes,
        message: autoRes.message ? `${baseMsg} ${autoRes.message}` : baseMsg,
      });
    }

    // 2. REPORTE PELO PRÓPRIO JOGADOR (SOLO — DUPLA VALIDAÇÃO)
    if (match.status === "COMPLETED" || match.status === "BYE") {
      return NextResponse.json(
        { error: "Esta partida já foi finalizada." },
        { status: 409 }
      );
    }

    const myParticipant = await db.orm.public.Participant
      .where({ tournamentId: tournament.id, playerId: session.player.id })
      .first();

    if (
      !myParticipant ||
      (myParticipant.id !== match.participantAId &&
        myParticipant.id !== match.participantBId)
    ) {
      return NextResponse.json(
        { error: "Você não participa desta partida." },
        { status: 403 }
      );
    }

    const isSideA = myParticipant.id === match.participantAId;
    const nextRepAA = isSideA ? scoreA : match.reportedScoreAByA;
    const nextRepBA = isSideA ? scoreB : match.reportedScoreBByA;
    const nextRepAB = isSideA ? match.reportedScoreAByB : scoreA;
    const nextRepBB = isSideA ? match.reportedScoreBByB : scoreB;

    const bothReported =
      nextRepAA !== null &&
      nextRepBA !== null &&
      nextRepAB !== null &&
      nextRepBB !== null;

    if (bothReported) {
      if (nextRepAA === nextRepAB && nextRepBA === nextRepBB) {
        await db.orm.public.Match
          .where({ id: match.id })
          .updateFirst({
            reportedScoreAByA: nextRepAA,
            reportedScoreBByA: nextRepBA,
            reportedScoreAByB: nextRepAB,
            reportedScoreBByB: nextRepBB,
            scoreA: nextRepAA,
            scoreB: nextRepBA,
            winnerId,
            status: "COMPLETED",
            resolution: "NORMAL",
            version: match.version + 1,
          });

        const autoRes = await tryAutoAdvanceTournament(
          tournament.id,
          session.user.id
        );

        return NextResponse.json({
          ok: true,
          status: "COMPLETED",
          autoAdvance: autoRes,
          message: autoRes.message
            ? `Placar validado por ambos os jogadores! ${autoRes.message}`
            : "Placar validado por ambos os jogadores!",
        });
      }

      await db.orm.public.Match
        .where({ id: match.id })
        .updateFirst({
          reportedScoreAByA: nextRepAA,
          reportedScoreBByA: nextRepBA,
          reportedScoreAByB: nextRepAB,
          reportedScoreBByB: nextRepBB,
          status: "DISPUTED",
          version: match.version + 1,
        });

      return NextResponse.json({
        ok: true,
        status: "DISPUTED",
        message: "Placares divergentes! Partida marcada em disputa para o admin.",
      });
    }

    await db.orm.public.Match
      .where({ id: match.id })
      .updateFirst({
        reportedScoreAByA: nextRepAA,
        reportedScoreBByA: nextRepBA,
        reportedScoreAByB: nextRepAB,
        reportedScoreBByB: nextRepBB,
        status: "AWAITING_CONFIRMATION",
        version: match.version + 1,
      });

    return NextResponse.json({
      ok: true,
      status: "AWAITING_CONFIRMATION",
      message: "Placar enviado! Aguardando confirmação do adversário.",
    });
  } catch (err) {
    console.error(
      "Erro em POST /api/tournaments/[slug]/matches/[matchId]/report:",
      err
    );
    return NextResponse.json(
      { error: "Erro interno ao reportar placar." },
      { status: 500 }
    );
  }
}