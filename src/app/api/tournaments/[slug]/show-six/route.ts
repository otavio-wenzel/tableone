import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { validateShowSixTeam } from "@/lib/show-six";
import {
  touchPlayerActivity,
  touchTournamentActivity,
} from "@/lib/activity";

const updateShowSixSchema = z.object({
  savedShowSixId: z.string().uuid(),
  matchId: z.string().uuid().optional(),
  subMatchId: z.string().uuid().optional(),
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

    const body = await request.json();
    const parsed = updateShowSixSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Selecione um time válido." },
        { status: 400 }
      );
    }

    const { savedShowSixId, matchId, subMatchId } = parsed.data;

    let targetStageOrder = 0;
    let targetRoundNumber = 0;
    let targetBoardNumber = 0;
    let targetBattleFormat = tournament.battleFormat;
    let targetAllowMegas = tournament.allowMegas;
    let targetMaxMegas = tournament.maxMegasPerTeam;
    let targetAllowedTags: readonly string[] = tournament.allowedTags;
    let targetBannedTags: readonly string[] = tournament.bannedTags;
    let lockEntryImmediately = false;

    // =====================================================
    // FLUXO A: MESA INDIVIDUAL DE TORNEIO DE ESQUADRÕES
    // =====================================================
    if (tournament.mode === "TEAM" || subMatchId) {
      if (!subMatchId) {
        return NextResponse.json(
          { error: "Abra a sua mesa do confronto para registrar seu time Show 6." },
          { status: 400 }
        );
      }

      if (tournament.status !== "IN_PROGRESS") {
        return NextResponse.json(
          { error: "O registro de Show 6 por mesa só está disponível com o torneio em andamento." },
          { status: 409 }
        );
      }

      const subMatch = await db.orm.public.SubMatch
        .where({ id: subMatchId })
        .first();
      if (!subMatch) {
        return NextResponse.json(
          { error: "Mesa do confronto não encontrada." },
          { status: 404 }
        );
      }

      if (
        subMatch.playerAId !== session.player.id &&
        subMatch.playerBId !== session.player.id
      ) {
        return NextResponse.json(
          { error: "Apenas os jogadores escalados nesta mesa podem enviar o time." },
          { status: 403 }
        );
      }

      if (
        subMatch.status !== "SCHEDULED" ||
        subMatch.reportedScoreAByA !== null ||
        subMatch.reportedScoreAByB !== null
      ) {
        return NextResponse.json(
          {
            error:
              "Esta mesa já recebeu reporte ou foi encerrada; o Show 6 não pode mais ser alterado.",
          },
          { status: 409 }
        );
      }

      const match = await db.orm.public.Match
        .where({ id: subMatch.matchId, tournamentId: tournament.id })
        .first();
      if (!match) {
        return NextResponse.json(
          { error: "Confronto não pertence a este torneio." },
          { status: 404 }
        );
      }

      const [stage, boardCfg] = await Promise.all([
        db.orm.public.TournamentStage.where({ id: match.stageId }).first(),
        db.orm.public.TournamentBoardConfig
          .where({
            tournamentId: tournament.id,
            boardNumber: subMatch.boardNumber,
          })
          .first(),
      ]);

      targetBoardNumber = subMatch.boardNumber;
      targetBattleFormat = boardCfg?.battleFormat ?? subMatch.battleFormat;
      targetAllowMegas = boardCfg ? boardCfg.allowMegas : tournament.allowMegas;
      targetMaxMegas = boardCfg
        ? boardCfg.maxMegasPerTeam
        : tournament.maxMegasPerTeam;
      targetAllowedTags = boardCfg ? boardCfg.allowedTags : tournament.allowedTags;
      targetBannedTags = boardCfg ? boardCfg.bannedTags : tournament.bannedTags;

      if (tournament.showSixLockPolicy === "PER_ROUND") {
        targetStageOrder = stage?.order ?? 1;
        targetRoundNumber = match.roundNumber;
      } else {
        // FIXED_TOURNAMENT em Squad: jogador pode registrar na sua 1ª mesa daquela modalidade e depois trava
        targetStageOrder = 0;
        targetRoundNumber = 0;
        lockEntryImmediately = true;

        const existingFixed = await db.orm.public.ShowSixEntry
          .where({
            tournamentId: tournament.id,
            playerId: session.player.id,
          })
          .all();

        const lockedSameFormat = existingFixed.find(
          (e) => e.battleFormat === targetBattleFormat && e.lockedAt !== null
        );
        if (lockedSameFormat) {
          return NextResponse.json(
            {
              error:
                "Este torneio usa Show 6 fixo e seu time para esta modalidade já foi travado.",
            },
            { status: 409 }
          );
        }
      }
    } else {
      // =====================================================
      // FLUXO B: TORNEIO SOLO
      // =====================================================
      const participant = await db.orm.public.Participant
        .where({ tournamentId: tournament.id, playerId: session.player.id })
        .first();

      if (!participant || participant.disqualified || participant.dropped) {
        return NextResponse.json(
          { error: "Você não é um participante ativo deste torneio." },
          { status: 403 }
        );
      }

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
        const stageById = new Map(stages.map((s) => [s.id, s]));

        let targetMatch = matchId
          ? matchesRaw.find(
              (m) =>
                m.id === matchId &&
                (m.participantAId === participant.id ||
                  m.participantBId === participant.id)
            ) ?? null
          : null;

        if (targetMatch) {
          const st = stageById.get(targetMatch.stageId);
          targetStageOrder = st?.order ?? 1;
          targetRoundNumber = targetMatch.roundNumber;
        } else {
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

          targetMatch =
            stageMatches.find(
              (m) =>
                m.roundNumber === currentRound &&
                (m.participantAId === participant.id ||
                  m.participantBId === participant.id)
            ) ?? null;

          targetStageOrder = activeStage.order;
          targetRoundNumber = currentRound;
        }

        if (
          targetMatch &&
          (targetMatch.status === "COMPLETED" ||
            targetMatch.status === "BYE" ||
            targetMatch.reportedScoreAByA !== null ||
            targetMatch.reportedScoreAByB !== null)
        ) {
          return NextResponse.json(
            {
              error:
                "Seu confronto desta rodada já recebeu reporte ou foi encerrado; o time está travado nesta rodada.",
            },
            { status: 409 }
          );
        }
      } else if (
        tournament.status !== "DRAFT" &&
        tournament.status !== "REGISTRATION_OPEN"
      ) {
        return NextResponse.json(
          { error: "Não é possível alterar o time após o encerramento do torneio." },
          { status: 409 }
        );
      }
    }

    const savedTeam = await db.orm.public.SavedShowSix
      .where({ id: savedShowSixId, playerId: session.player.id })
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
        allowMegas: targetAllowMegas,
        maxMegasPerTeam: targetMaxMegas,
        battleFormat: targetBattleFormat,
        allowedTags: targetAllowedTags,
        bannedTags: targetBannedTags,
      }
    );

    if (!validation.ok) {
      return NextResponse.json(
        {
          error: `Seu time "${savedTeam.name}" não atende às regras desta mesa/torneio: ${validation.errors[0]}`,
          errors: validation.errors,
        },
        { status: 422 }
      );
    }

    // Remove entrada anterior conflitante para o mesmo jogador neste slot/rodada
    const existingEntries = await db.orm.public.ShowSixEntry
      .where({
        tournamentId: tournament.id,
        playerId: session.player.id,
      })
      .all();

    const toReplaceList = existingEntries.filter(
      (e) =>
        e.stageOrder === targetStageOrder &&
        e.roundNumber === targetRoundNumber &&
        (e.boardNumber === targetBoardNumber ||
          e.battleFormat === targetBattleFormat)
    );

    for (const old of toReplaceList) {
      await db.orm.public.ShowSixPokemon
        .where({ showSixEntryId: old.id })
        .deleteAll();
      await db.orm.public.ShowSixEntry.where({ id: old.id }).deleteFirst();
    }

    const createdEntry = await db.orm.public.ShowSixEntry.create({
      tournamentId: tournament.id,
      playerId: session.player.id,
      battleFormat: targetBattleFormat,
      boardNumber: targetBoardNumber,
      stageOrder: targetStageOrder,
      roundNumber: targetRoundNumber,
      savedShowSixId: savedTeam.id,
      lockedAt: lockEntryImmediately ? new Date() : null,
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

    await Promise.all([
      touchPlayerActivity(session.player.id),
      touchTournamentActivity(tournament.id, tournament.leagueId),
    ]);

    return NextResponse.json({
      ok: true,
      message:
        targetBoardNumber > 0
          ? `Time "${savedTeam.name}" registrado para a Mesa ${targetBoardNumber}!`
          : targetRoundNumber > 0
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