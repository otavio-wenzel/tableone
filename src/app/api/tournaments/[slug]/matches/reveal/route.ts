import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";

const revealSchema = z.object({
  matchId: z.string().uuid().optional(),
  subMatchId: z.string().uuid().optional(),
  ready: z.boolean().default(true),
});

export async function POST(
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

    if (tournament.status !== "IN_PROGRESS") {
      return NextResponse.json(
        { error: "A revelação de times só funciona com o torneio em andamento." },
        { status: 409 }
      );
    }

    if (
      !tournament.requireShowSix ||
      tournament.showSixLockPolicy !== "PER_ROUND"
    ) {
      return NextResponse.json(
        {
          error:
            "A revelação por chave dupla aplica-se apenas a torneios com troca de Show 6 por rodada.",
        },
        { status: 400 }
      );
    }

    const body = await request.json();
    const parsed = revealSchema.safeParse(body);
    if (!parsed.success || (!parsed.data.matchId && !parsed.data.subMatchId)) {
      return NextResponse.json(
        { error: "Informe o confronto ou a mesa para revelar os times." },
        { status: 400 }
      );
    }

    const { matchId, subMatchId, ready } = parsed.data;
    const now = new Date();

    // =====================================================
    // CASO A: MESA DE ESQUADRÕES (SubMatch)
    // =====================================================
    if (subMatchId) {
      const subMatch = await db.orm.public.SubMatch
        .where({ id: subMatchId })
        .first();
      if (!subMatch) {
        return NextResponse.json(
          { error: "Mesa não encontrada." },
          { status: 404 }
        );
      }

      const match = await db.orm.public.Match
        .where({ id: subMatch.matchId, tournamentId: tournament.id })
        .first();
      if (!match) {
        return NextResponse.json(
          { error: "Confronto não encontrado." },
          { status: 404 }
        );
      }

      const isA = subMatch.playerAId === session.player.id;
      const isB = subMatch.playerBId === session.player.id;
      if (!isA && !isB) {
        return NextResponse.json(
          { error: "Apenas os jogadores desta mesa podem revelar os times." },
          { status: 403 }
        );
      }

      if (subMatch.status === "COMPLETED" || subMatch.status === "BYE") {
        return NextResponse.json(
          { error: "Esta mesa já foi finalizada." },
          { status: 409 }
        );
      }

      if (subMatch.teamsRevealedAt !== null) {
        if (!ready) {
          return NextResponse.json(
            {
              error:
                "Os times já foram revelados porque ambos os jogadores confirmaram. Não é mais possível alterar ou cancelar a revelação.",
            },
            { status: 409 }
          );
        }
        return NextResponse.json({
          ok: true,
          revealed: true,
          message: "Os times já foram revelados!",
        });
      }

      const stage = await db.orm.public.TournamentStage
        .where({ id: match.stageId })
        .first();
      const stageOrder = stage?.order ?? 1;

      if (!ready) {
        await db.orm.public.SubMatch
          .where({ id: subMatch.id })
          .updateFirst(
            isA
              ? { revealReadyA: false, version: subMatch.version + 1 }
              : { revealReadyB: false, version: subMatch.version + 1 }
          );
        return NextResponse.json({
          ok: true,
          revealed: false,
          message:
            "Revelação de time desativada. Edite ou troque seu time e confirme novamente quando estiver pronto.",
        });
      }

      // Valida se o jogador já cadastrou seu time para esta rodada/mesa
      const entries = await db.orm.public.ShowSixEntry
        .where({ tournamentId: tournament.id })
        .all();

      const findEntry = (pid: string | null) =>
        pid
          ? entries.find(
              (e) =>
                e.playerId === pid &&
                e.stageOrder === stageOrder &&
                e.roundNumber === match.roundNumber &&
                (e.boardNumber === subMatch.boardNumber || e.boardNumber === 0)
            ) ?? null
          : null;

      const myEntry = findEntry(session.player.id);
      if (!myEntry) {
        return NextResponse.json(
          {
            error:
              "Cadastre seu time Show 6 para esta mesa antes de clicar em Revelar Times.",
          },
          { status: 400 }
        );
      }

      const opponentId = isA ? subMatch.playerBId : subMatch.playerAId;
      const opponentReady = isA ? subMatch.revealReadyB : subMatch.revealReadyA;
      const opponentEntry = findEntry(opponentId);

      const bothReadyNow = Boolean(opponentReady && opponentEntry);

      await db.orm.public.SubMatch
        .where({ id: subMatch.id })
        .updateFirst({
          revealReadyA: isA ? true : subMatch.revealReadyA,
          revealReadyB: isB ? true : subMatch.revealReadyB,
          teamsRevealedAt: bothReadyNow ? now : null,
          version: subMatch.version + 1,
        });

      if (bothReadyNow) {
        await db.orm.public.ShowSixEntry
          .where({ id: myEntry.id })
          .updateFirst({ lockedAt: now });
        if (opponentEntry) {
          await db.orm.public.ShowSixEntry
            .where({ id: opponentEntry.id })
            .updateFirst({ lockedAt: now });
        }
      }

      return NextResponse.json({
        ok: true,
        revealed: bothReadyNow,
        message: bothReadyNow
          ? "Ambos confirmaram! Os times da mesa foram revelados e travados."
          : "Confirmação registrada! Os times serão revelados assim que seu adversário também clicar em Revelar Times.",
      });
    }

    // =====================================================
    // CASO B: CONFRONTO SOLO (Match)
    // =====================================================
    const match = await db.orm.public.Match
      .where({ id: matchId!, tournamentId: tournament.id })
      .first();

    if (!match || !match.participantAId || !match.participantBId) {
      return NextResponse.json(
        { error: "Confronto não encontrado." },
        { status: 404 }
      );
    }

    const [pA, pB] = await Promise.all([
      db.orm.public.Participant.where({ id: match.participantAId }).first(),
      db.orm.public.Participant.where({ id: match.participantBId }).first(),
    ]);

    const isA = pA?.playerId === session.player.id;
    const isB = pB?.playerId === session.player.id;

    if (!isA && !isB) {
      return NextResponse.json(
        { error: "Apenas os jogadores deste confronto podem revelar os times." },
        { status: 403 }
      );
    }

    if (match.status === "COMPLETED" || match.status === "BYE") {
      return NextResponse.json(
        { error: "Este confronto já foi finalizado." },
        { status: 409 }
      );
    }

    if (match.teamsRevealedAt !== null) {
      if (!ready) {
        return NextResponse.json(
          {
            error:
              "Os times já foram revelados porque ambos os jogadores confirmaram. Não é mais possível alterar ou cancelar a revelação.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json({
        ok: true,
        revealed: true,
        message: "Os times já foram revelados!",
      });
    }

    const stage = await db.orm.public.TournamentStage
      .where({ id: match.stageId })
      .first();
    const stageOrder = stage?.order ?? 1;

    if (!ready) {
      await db.orm.public.Match
        .where({ id: match.id })
        .updateFirst(
          isA
            ? { revealReadyA: false, version: match.version + 1 }
            : { revealReadyB: false, version: match.version + 1 }
        );

      return NextResponse.json({
        ok: true,
        revealed: false,
        message:
          "Revelação de time desativada. Edite ou troque seu time e confirme novamente quando estiver pronto.",
      });
    }

    const entries = await db.orm.public.ShowSixEntry
      .where({ tournamentId: tournament.id })
      .all();

    const findEntry = (pid: string | null | undefined) =>
      pid
        ? entries.find(
            (e) =>
              e.playerId === pid &&
              e.stageOrder === stageOrder &&
              e.roundNumber === match.roundNumber
          ) ?? null
        : null;

    const myEntry = findEntry(session.player.id);
    if (!myEntry) {
      return NextResponse.json(
        {
          error:
            "Cadastre seu time Show 6 para esta rodada antes de clicar em Revelar Times.",
        },
        { status: 400 }
      );
    }

    const opponentPlayerId = isA ? pB?.playerId : pA?.playerId;
    const opponentReady = isA ? match.revealReadyB : match.revealReadyA;
    const opponentEntry = findEntry(opponentPlayerId);

    const bothReadyNow = Boolean(opponentReady && opponentEntry);

    await db.orm.public.Match
      .where({ id: match.id })
      .updateFirst({
        revealReadyA: isA ? true : match.revealReadyA,
        revealReadyB: isB ? true : match.revealReadyB,
        teamsRevealedAt: bothReadyNow ? now : null,
        version: match.version + 1,
      });

    if (bothReadyNow) {
      await db.orm.public.ShowSixEntry
        .where({ id: myEntry.id })
        .updateFirst({ lockedAt: now });
      if (opponentEntry) {
        await db.orm.public.ShowSixEntry
          .where({ id: opponentEntry.id })
          .updateFirst({ lockedAt: now });
      }
    }

    return NextResponse.json({
      ok: true,
      revealed: bothReadyNow,
      message: bothReadyNow
        ? "Ambos confirmaram! Os times do confronto foram revelados e travados."
        : "Confirmação registrada! Os times serão revelados assim que seu adversário também clicar em Revelar Times.",
    });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/matches/reveal:", err);
    return NextResponse.json(
      { error: "Erro interno ao processar revelação dos times." },
      { status: 500 }
    );
  }
}