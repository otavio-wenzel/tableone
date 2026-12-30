import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { validateShowSixTeam } from "@/lib/show-six";

const updateShowSixSchema = z.object({
  savedShowSixId: z.string().uuid(),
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

    if (!tournament.requireShowSix) {
      return NextResponse.json(
        { error: "Este torneio não utiliza registro de Show 6." },
        { status: 400 }
      );
    }

    const participant = await db.orm.public.Participant
      .where({ tournamentId: tournament.id, playerId: session.player.id })
      .first();

    if (!participant || participant.disqualified || participant.dropped) {
      return NextResponse.json(
        { error: "Você não é um participante ativo deste torneio." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = updateShowSixSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Selecione um time válido." },
        { status: 400 }
      );
    }

    let targetStageOrder = 0;
    let targetRoundNumber = 0;

    if (tournament.status === "IN_PROGRESS") {
      if (tournament.showSixLockPolicy !== "PER_ROUND") {
        return NextResponse.json(
          {
            error:
              "Este torneio utiliza time fixo e já foi iniciado — o Show 6 está travado.",
          },
          { status: 409 }
        );
      }

      const [stagesRaw, matchesRaw] = await Promise.all([
        db.orm.public.TournamentStage
          .where({ tournamentId: tournament.id })
          .all(),
        db.orm.public.Match.where({ tournamentId: tournament.id }).all(),
      ]);

      const stages = stagesRaw.sort((a, b) => a.order - b.order);
      let activeStage = stages[0] ?? null;
      for (let i = stages.length - 1; i >= 0; i--) {
        if (matchesRaw.some((m) => m.stageId === stages[i].id)) {
          activeStage = stages[i];
          break;
        }
      }

      if (!activeStage) {
        return NextResponse.json(
          { error: "Nenhuma fase ativa encontrada." },
          { status: 409 }
        );
      }

      const stageMatches = matchesRaw.filter(
        (m) => m.stageId === activeStage.id
      );
      const currentRound =
        stageMatches.length > 0
          ? Math.max(...stageMatches.map((m) => m.roundNumber))
          : 1;

      const myCurrentMatch = stageMatches.find(
        (m) =>
          m.roundNumber === currentRound &&
          (m.participantAId === participant.id ||
            m.participantBId === participant.id)
      );

      if (
        myCurrentMatch &&
        (myCurrentMatch.status === "COMPLETED" ||
          myCurrentMatch.status === "BYE" ||
          myCurrentMatch.reportedScoreAByA !== null ||
          myCurrentMatch.reportedScoreAByB !== null)
      ) {
        return NextResponse.json(
          {
            error:
              "Seu confronto desta rodada já recebeu reporte ou foi encerrado; o time está travado nesta rodada.",
          },
          { status: 409 }
        );
      }

      targetStageOrder = activeStage.order;
      targetRoundNumber = currentRound;
    } else if (
      tournament.status !== "DRAFT" &&
      tournament.status !== "REGISTRATION_OPEN"
    ) {
      return NextResponse.json(
        { error: "Não é possível alterar o time após o encerramento do torneio." },
        { status: 409 }
      );
    }

    const savedTeam = await db.orm.public.SavedShowSix
      .where({ id: parsed.data.savedShowSixId, playerId: session.player.id })
      .first();

    if (!savedTeam) {
      return NextResponse.json(
        { error: "Time salvo não encontrado na sua biblioteca." },
        { status: 404 }
      );
    }

    const savedPokemon = await db.orm.public.SavedShowSixPokemon
      .where({ savedShowSixId: savedTeam.id })
      .all();

    const validation = await validateShowSixTeam(
      savedPokemon
        .sort((a, b) => a.slot - b.slot)
        .map((p) => ({
          slot: p.slot,
          speciesId: p.speciesId,
          isShadow: p.isShadow,
          fastMoveId: p.fastMoveId,
          chargedMove1Id: p.chargedMove1Id,
          chargedMove2Id: p.chargedMove2Id,
        })),
      {
        enforceSpeciesClause: true,
        allowMegas: tournament.allowMegas,
        maxMegasPerTeam: tournament.maxMegasPerTeam,
        battleFormat: tournament.battleFormat,
        allowedTags: tournament.allowedTags,
        bannedTags: tournament.bannedTags,
      }
    );

    if (!validation.ok) {
      return NextResponse.json(
        {
          error: `Seu time "${savedTeam.name}" não atende às regras deste torneio: ${validation.errors[0]}`,
          errors: validation.errors,
        },
        { status: 422 }
      );
    }

    // Remove entrada anterior do mesmo slot (stageOrder, roundNumber) se existir
    const existingEntries = await db.orm.public.ShowSixEntry
      .where({
        tournamentId: tournament.id,
        playerId: session.player.id,
      })
      .all();

    const toReplace = existingEntries.find(
      (e) =>
        e.stageOrder === targetStageOrder &&
        e.roundNumber === targetRoundNumber &&
        e.boardNumber === 0
    );

    if (toReplace) {
      await db.orm.public.ShowSixPokemon
        .where({ showSixEntryId: toReplace.id })
        .deleteAll();
      await db.orm.public.ShowSixEntry
        .where({ id: toReplace.id })
        .deleteFirst();
    }

    const createdEntry = await db.orm.public.ShowSixEntry.create({
      tournamentId: tournament.id,
      playerId: session.player.id,
      battleFormat: tournament.battleFormat,
      boardNumber: 0,
      stageOrder: targetStageOrder,
      roundNumber: targetRoundNumber,
      savedShowSixId: savedTeam.id,
    });

    await db.orm.public.ShowSixPokemon.createAll(
      validation.data.map((s) => ({
        showSixEntryId: createdEntry.id,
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

    return NextResponse.json({
      ok: true,
      message:
        targetRoundNumber > 0
          ? `Time "${savedTeam.name}" registrado para a Rodada ${targetRoundNumber}!`
          : `Time "${savedTeam.name}" atualizado com sucesso!`,
    });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/show-six:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar Show 6." },
      { status: 500 }
    );
  }
}