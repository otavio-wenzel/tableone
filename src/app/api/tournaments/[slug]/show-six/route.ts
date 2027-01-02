import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { validateShowSixTeam } from "@/lib/show-six";
import { getRequiredShowSixSlots } from "@/lib/show-six-requirements";
import {
  touchPlayerActivity,
  touchTournamentActivity,
} from "@/lib/activity";

const updateShowSixSchema = z.object({
  savedShowSixId: z.string().uuid().optional(),
  team: z.unknown().optional(),
  saveToLibrary: z.boolean().default(false),
  teamName: z.string().trim().max(60).optional(),
  slotKey: z.string().trim().max(60).optional(),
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
        { error: "Dados do time Show 6 inválidos." },
        { status: 400 }
      );
    }

    const {
      savedShowSixId,
      team,
      saveToLibrary,
      teamName,
      slotKey,
      matchId,
      subMatchId,
    } = parsed.data;

    if (!savedShowSixId && !team) {
      return NextResponse.json(
        { error: "Selecione um time salvo ou monte os 6 Pokémon para enviar." },
        { status: 400 }
      );
    }

    const isPreStart =
      tournament.status === "DRAFT" ||
      tournament.status === "REGISTRATION_OPEN";

    let targetStageOrder = 0;
    let targetRoundNumber = 0;
    let targetBoardNumber = 0;
    let targetBattleFormat = tournament.battleFormat;
    let targetAllowMegas = tournament.allowMegas;
    let targetMaxMegas = tournament.maxMegasPerTeam;
    let targetAllowedTags: readonly string[] = tournament.allowedTags;
    let targetBannedTags: readonly string[] = tournament.bannedTags;
    let revealWasDeactivated = false;

    let soloMatchToUnready: { id: string; isSideA: boolean } | null = null;
    let subMatchToUnready: { id: string; isSideA: boolean } | null = null;

    // =====================================================
    // FLUXO 1: CADASTRO PRÉ-INÍCIO DE SHOW 6 FIXO (SOLO OU ESQUADRÃO)
    // =====================================================
    if (isPreStart && !subMatchId && !matchId) {
      if (tournament.showSixLockPolicy !== "FIXED_TOURNAMENT") {
        return NextResponse.json(
          {
            error:
              "Neste torneio o time é cadastrado diretamente dentro de cada rodada/mesa após o início.",
          },
          { status: 409 }
        );
      }

      if (tournament.mode === "TEAM") {
        // Verifica se o jogador pertence ao elenco (titular ou reserva) de algum esquadrão inscrito
        const teamParticipants = (
          await db.orm.public.Participant
            .where({ tournamentId: tournament.id })
            .all()
        ).filter((p) => Boolean(p.teamId) && !p.disqualified && !p.dropped);

        const teamPartIds = teamParticipants.map((p) => p.id);
        const rosterRow =
          teamPartIds.length > 0
            ? (
                await db.orm.public.TournamentRoster
                  .where((r) => r.participantId.in(teamPartIds))
                  .all()
              ).find((r) => r.playerId === session.player.id)
            : null;

        if (!rosterRow) {
          return NextResponse.json(
            {
              error:
                "Apenas jogadores inscritos no elenco de um esquadrão participante podem cadastrar o Show 6.",
            },
            { status: 403 }
          );
        }

        const boardConfigs = await db.orm.public.TournamentBoardConfig
          .where({ tournamentId: tournament.id })
          .all();
        const requiredSlots = getRequiredShowSixSlots(tournament, boardConfigs);
        const chosenSlot = slotKey
          ? requiredSlots.find((s) => s.slotKey === slotKey) ?? null
          : requiredSlots[0] ?? null;

        if (!chosenSlot) {
          return NextResponse.json(
            { error: "Modalidade/slot de Show 6 não encontrado para este torneio." },
            { status: 400 }
          );
        }

        targetStageOrder = 0;
        targetRoundNumber = 0;
        targetBoardNumber = chosenSlot.boardNumber;
        targetBattleFormat = chosenSlot.battleFormat;
        targetAllowMegas = chosenSlot.allowMegas;
        targetMaxMegas = chosenSlot.maxMegasPerTeam;
        targetAllowedTags = chosenSlot.allowedTags;
        targetBannedTags = chosenSlot.bannedTags;
      } else {
        const participant = await db.orm.public.Participant
          .where({ tournamentId: tournament.id, playerId: session.player.id })
          .first();

        if (!participant || participant.disqualified || participant.dropped) {
          return NextResponse.json(
            { error: "Você não é um participante ativo deste torneio." },
            { status: 403 }
          );
        }
      }
    } else if (tournament.mode === "TEAM" || subMatchId) {
      // =====================================================
      // FLUXO 2: MESA INDIVIDUAL DE ESQUADRÕES (APENAS EM ANDAMENTO + PER_ROUND)
      // =====================================================
      if (tournament.showSixLockPolicy === "FIXED_TOURNAMENT") {
        return NextResponse.json(
          {
            error:
              "Este torneio utiliza Show 6 fixo e já foi iniciado — os times estão travados.",
          },
          { status: 409 }
        );
      }

      if (!subMatchId) {
        return NextResponse.json(
          {
            error:
              "Abra a sua mesa do confronto para registrar seu time Show 6.",
          },
          { status: 400 }
        );
      }

      if (tournament.status !== "IN_PROGRESS") {
        return NextResponse.json(
          {
            error:
              "O registro de Show 6 por mesa só está disponível com o torneio em andamento.",
          },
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

      const isSideA = subMatch.playerAId === session.player.id;
      const isSideB = subMatch.playerBId === session.player.id;

      if (!isSideA && !isSideB) {
        return NextResponse.json(
          {
            error:
              "Apenas os jogadores escalados nesta mesa podem enviar o time.",
          },
          { status: 403 }
        );
      }

      if (subMatch.teamsRevealedAt !== null) {
        return NextResponse.json(
          {
            error:
              "Os times desta mesa já foram revelados por ambos os jogadores. Não é mais possível alterar o time.",
          },
          { status: 409 }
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
      targetStageOrder = stage?.order ?? 1;
      targetRoundNumber = match.roundNumber;

      const myReady = isSideA ? subMatch.revealReadyA : subMatch.revealReadyB;
      if (myReady) {
        subMatchToUnready = { id: subMatch.id, isSideA };
      }
    } else {
      // =====================================================
      // FLUXO 3: CONFRONTO SOLO EM ANDAMENTO (PER_ROUND)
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

      if (tournament.status !== "IN_PROGRESS") {
        return NextResponse.json(
          {
            error:
              "Não é possível alterar o time após o encerramento do torneio.",
          },
          { status: 409 }
        );
      }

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

      if (targetMatch) {
        if (targetMatch.teamsRevealedAt !== null) {
          return NextResponse.json(
            {
              error:
                "Os times deste confronto já foram revelados porque ambos os jogadores confirmaram. Não é mais possível alterar o time nesta rodada.",
            },
            { status: 409 }
          );
        }

        if (
          targetMatch.status === "COMPLETED" ||
          targetMatch.status === "BYE" ||
          targetMatch.reportedScoreAByA !== null ||
          targetMatch.reportedScoreAByB !== null
        ) {
          return NextResponse.json(
            {
              error:
                "Seu confronto desta rodada já recebeu reporte ou foi encerrado; o time está travado nesta rodada.",
            },
            { status: 409 }
          );
        }

        const isSideA = targetMatch.participantAId === participant.id;
        const myReady = isSideA
          ? targetMatch.revealReadyA
          : targetMatch.revealReadyB;
        if (myReady) {
          soloMatchToUnready = { id: targetMatch.id, isSideA };
        }
      }
    }

    // =====================================================
    // VALIDAÇÃO DOS 6 POKÉMON (TIME SALVO OU MONTADO NA HORA)
    // =====================================================
    let rawTeamPayload: unknown = null;
    let resolvedSavedTeamId: string | null = null;
    let resolvedLabel = "Show 6";

    if (savedShowSixId) {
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

      rawTeamPayload = savedPokemon
        .sort((a, b) => a.slot - b.slot)
        .map((p) => ({
          slot: p.slot,
          speciesId: p.speciesId,
          isShadow: p.isShadow,
          fastMoveId: p.fastMoveId,
          chargedMove1Id: p.chargedMove1Id,
          chargedMove2Id: p.chargedMove2Id,
        }));
      resolvedSavedTeamId = savedTeam.id;
      resolvedLabel = `"${savedTeam.name}"`;
    } else {
      rawTeamPayload = team;
      if (saveToLibrary && (!teamName || teamName.trim().length < 2)) {
        return NextResponse.json(
          {
            error:
              "Informe um nome com pelo menos 2 caracteres para salvar o time na sua biblioteca.",
          },
          { status: 400 }
        );
      }
    }

    const validation = await validateShowSixTeam(rawTeamPayload, {
      enforceSpeciesClause: true,
      allowMegas: targetAllowMegas,
      maxMegasPerTeam: targetMaxMegas,
      battleFormat: targetBattleFormat,
      allowedTags: targetAllowedTags,
      bannedTags: targetBannedTags,
    });

    if (!validation.ok) {
      return NextResponse.json(
        {
          error: `Este time não atende às regras da rodada/torneio: ${validation.errors[0]}`,
          errors: validation.errors,
        },
        { status: 422 }
      );
    }

    if (soloMatchToUnready) {
      const fresh = await db.orm.public.Match
        .where({ id: soloMatchToUnready.id })
        .first();
      if (fresh?.teamsRevealedAt) {
        return NextResponse.json(
          {
            error:
              "Seu adversário confirmou a revelação enquanto você editava e os times já foram revelados. Alteração cancelada.",
          },
          { status: 409 }
        );
      }
      await db.orm.public.Match
        .where({ id: soloMatchToUnready.id })
        .updateFirst(
          soloMatchToUnready.isSideA
            ? { revealReadyA: false }
            : { revealReadyB: false }
        );
      revealWasDeactivated = true;
    }

    if (subMatchToUnready) {
      const fresh = await db.orm.public.SubMatch
        .where({ id: subMatchToUnready.id })
        .first();
      if (fresh?.teamsRevealedAt) {
        return NextResponse.json(
          {
            error:
              "Seu adversário confirmou a revelação enquanto você editava e os times já foram revelados. Alteração cancelada.",
          },
          { status: 409 }
        );
      }
      await db.orm.public.SubMatch
        .where({ id: subMatchToUnready.id })
        .updateFirst(
          subMatchToUnready.isSideA
            ? { revealReadyA: false }
            : { revealReadyB: false }
        );
      revealWasDeactivated = true;
    }

    if (!savedShowSixId && saveToLibrary && teamName && teamName.trim().length >= 2) {
      const createdSaved = await db.orm.public.SavedShowSix.create({
        playerId: session.player.id,
        name: teamName.trim(),
        battleFormat: targetBattleFormat,
        allowedTags: [...targetAllowedTags],
        bannedTags: [...targetBannedTags],
      });

      await db.orm.public.SavedShowSixPokemon.createAll(
        validation.data.map((s) => ({
          savedShowSixId: createdSaved.id,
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

      resolvedSavedTeamId = createdSaved.id;
      resolvedLabel = `"${createdSaved.name}"`;
    }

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
        e.boardNumber === targetBoardNumber &&
        e.battleFormat === targetBattleFormat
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
      savedShowSixId: resolvedSavedTeamId,
      lockedAt: null,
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

    const baseMessage =
      targetRoundNumber > 0 && targetBoardNumber > 0
        ? `Time ${resolvedLabel} registrado para a Mesa ${targetBoardNumber}!`
        : targetRoundNumber > 0
        ? `Time ${resolvedLabel} registrado para a Rodada ${targetRoundNumber}!`
        : `Time ${resolvedLabel} salvo com sucesso!`;

    return NextResponse.json({
      ok: true,
      revealWasDeactivated,
      message: revealWasDeactivated
        ? `${baseMessage} Sua confirmação de revelação foi desativada — clique em "Revelar Times" novamente quando estiver pronto.`
        : baseMessage,
    });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/show-six:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar Show 6." },
      { status: 500 }
    );
  }
}