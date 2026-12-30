import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";
import { validateBestOfScore } from "@/lib/bracket-engine";
import { isEliminationStageFormat } from "@/lib/squads";
import { tryAutoAdvanceTournament } from "@/lib/tournament-progression";

const reportSchema = z.object({
  scoreA: z.number().int().min(0).max(99),
  scoreB: z.number().int().min(0).max(99),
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

    if (isTeamMode && !asAdmin) {
      return NextResponse.json(
        {
          error:
            "Em torneios de Esquadrões, os jogadores devem reportar o placar dentro de sua mesa.",
        },
        { status: 400 }
      );
    }

    let winnerId: string | null = null;

    if (isTeamMode) {
      // Em confrontos de Esquadrões, o placar do Match pai é a soma de batalhas de todas as mesas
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
      const scoreError = validateBestOfScore(scoreA, scoreB, tournament.bestOf);
      if (scoreError) {
        return NextResponse.json({ error: scoreError }, { status: 400 });
      }
      winnerId = scoreA > scoreB ? match.participantAId : match.participantBId;
    }

    const adminRole = await getTournamentAdminRole(
      tournament.id,
      session.user.id
    );

    // 1. OVERRIDE DIRETO PELO ADMIN (resolve disputas, W.O. ou partidas manuais)
    if (asAdmin) {
      if (!adminRole) {
        return NextResponse.json(
          { error: "Sem permissão de administrador." },
          { status: 403 }
        );
      }

      await db.orm.public.Match
        .where({ id: match.id })
        .updateFirst({
          scoreA,
          scoreB,
          winnerId,
          status: "COMPLETED",
          resolution: "NORMAL",
          adminOverride: true,
          version: match.version + 1,
        });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "MATCH",
        entityId: match.id,
        action: "ADMIN_SET_SCORE",
        payload: { mode: tournament.mode, scoreA, scoreB, winnerId },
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
          ? `Placar confirmado pelo administrador. ${autoRes.message}`
          : "Placar confirmado pelo administrador.",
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

      // Placares divergentes → Disputa para o admin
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

    // Apenas um lado reportou até agora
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