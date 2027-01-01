import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";
import { validateShowSixTeam } from "@/lib/show-six";
import { getTournamentAdminRole } from "@/lib/tournaments";
import { getSquadMembership, canManageSquadCompetition } from "@/lib/squads";
import { ensureLeagueMembersForPlayers } from "@/lib/leagues";
import { disqualifyParticipant } from "@/lib/tournament-progression";
import {
  touchPlayerActivity,
  touchSquadActivity,
  touchTournamentActivity,
} from "@/lib/activity";

const selfSignupSchema = z.object({
  action: z.literal("self_signup"),
  savedShowSixId: z.string().uuid().optional(),
});

const selfSignupNewTeamSchema = z.object({
  action: z.literal("self_signup_new_team"),
  teamName: z
    .string()
    .trim()
    .min(2, "Dê um nome com pelo menos 2 caracteres ao time.")
    .max(60, "O nome do time pode ter no máximo 60 caracteres."),
  team: z.unknown(),
});

const manualAddSchema = z.object({
  action: z.literal("manual_add"),
  nicks: z.array(z.string().trim().min(3).max(15)).min(1).max(64),
});

const teamSignupSchema = z.object({
  action: z.literal("team_signup"),
  teamId: z.string().uuid(),
  rosterPlayerIds: z.array(z.string().uuid()).min(1).max(30),
});

const teamUpdateRosterSchema = z.object({
  action: z.literal("team_update_roster"),
  teamId: z.string().uuid(),
  rosterPlayerIds: z.array(z.string().uuid()).min(1).max(30),
});

const disqualifySchema = z.object({
  action: z.literal("disqualify"),
  participantId: z.string().uuid(),
});

const postSchema = z.discriminatedUnion("action", [
  selfSignupSchema,
  selfSignupNewTeamSchema,
  teamSignupSchema,
  teamUpdateRosterSchema,
  manualAddSchema,
  disqualifySchema,
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para participar ou gerenciar inscrições." },
        { status: 401 }
      );
    }

    const { slug } = await context.params;
    const tournament = await db.orm.public.Tournament.where({ slug }).first();
    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "disqualify") {
      const role = await getTournamentAdminRole(tournament.id, session.user.id);
      if (!role) {
        return NextResponse.json(
          { error: "Apenas administradores podem desqualificar participantes." },
          { status: 403 }
        );
      }
      const res = await disqualifyParticipant({
        tournamentId: tournament.id,
        participantId: parsed.data.participantId,
        actorUserId: session.user.id,
      });
      if (!res.ok) {
        return NextResponse.json(
          { error: res.error ?? "Não foi possível desqualificar." },
          { status: 409 }
        );
      }
      await touchTournamentActivity(tournament.id, tournament.leagueId);
      return NextResponse.json({
        ok: true,
        affectedMatches: res.affectedMatches ?? 0,
        message: res.message,
      });
    }

    const existingParticipants = await db.orm.public.Participant
      .where({ tournamentId: tournament.id })
      .all();

    // =====================================================
    // FLUXO 1: INSCRIÇÃO ABERTA PELO PRÓPRIO JOGADOR (SOLO)
    // =====================================================
    if (
      parsed.data.action === "self_signup" ||
      parsed.data.action === "self_signup_new_team"
    ) {
      if (tournament.mode === "TEAM") {
        return NextResponse.json(
          {
            error:
              "Este torneio é por esquadrões. Inscreva seu esquadrão pelo painel de capitão/admin.",
          },
          { status: 400 }
        );
      }

      if (tournament.registrationMode !== "OPEN_SIGNUP") {
        return NextResponse.json(
          { error: "Este torneio aceita apenas inscrições manuais pelo admin." },
          { status: 403 }
        );
      }

      if (tournament.status !== "REGISTRATION_OPEN") {
        return NextResponse.json(
          { error: "As inscrições deste torneio não estão abertas." },
          { status: 409 }
        );
      }

      const alreadyIn = existingParticipants.some(
        (p) => p.playerId === session.player.id
      );

      if (alreadyIn) {
        return NextResponse.json(
          { error: "Você já está inscrito neste torneio." },
          { status: 409 }
        );
      }

      if (
        tournament.maxParticipants &&
        existingParticipants.length >= tournament.maxParticipants
      ) {
        return NextResponse.json(
          { error: "Este torneio já atingiu o limite máximo de participantes." },
          { status: 409 }
        );
      }

      let validatedSlots = null;
      let savedTeamId: string | null = null;

      if (
        tournament.requireShowSix &&
        tournament.showSixLockPolicy === "FIXED_TOURNAMENT"
      ) {
        if (parsed.data.action === "self_signup_new_team") {
          const validation = await validateShowSixTeam(parsed.data.team, {
            enforceSpeciesClause: true,
            allowMegas: tournament.allowMegas,
            maxMegasPerTeam: tournament.maxMegasPerTeam,
            battleFormat: tournament.battleFormat,
            allowedTags: tournament.allowedTags,
            bannedTags: tournament.bannedTags,
          });

          if (!validation.ok) {
            return NextResponse.json(
              { error: validation.errors[0], errors: validation.errors },
              { status: 422 }
            );
          }

          const createdSaved = await db.orm.public.SavedShowSix.create({
            playerId: session.player.id,
            name: parsed.data.teamName,
            battleFormat: tournament.battleFormat,
            allowedTags: [...tournament.allowedTags],
            bannedTags: [...tournament.bannedTags],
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

          validatedSlots = validation.data;
          savedTeamId = createdSaved.id;
        } else if (parsed.data.savedShowSixId) {
          const savedTeam = await db.orm.public.SavedShowSix
            .where({
              id: parsed.data.savedShowSixId,
              playerId: session.player.id,
            })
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

          validatedSlots = validation.data;
          savedTeamId = savedTeam.id;
        }
      }

      await db.orm.public.Participant.create({
        tournamentId: tournament.id,
        playerId: session.player.id,
      });

      if (validatedSlots) {
        const entry = await db.orm.public.ShowSixEntry.create({
          tournamentId: tournament.id,
          playerId: session.player.id,
          battleFormat: tournament.battleFormat,
          stageOrder: 0,
          roundNumber: 0,
          savedShowSixId: savedTeamId,
        });

        await db.orm.public.ShowSixPokemon.createAll(
          validatedSlots.map((s) => ({
            showSixEntryId: entry.id,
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
      }

      await ensureLeagueMembersForPlayers(
        tournament.leagueId,
        [session.player.id],
        true
      );

      await Promise.all([
        touchPlayerActivity(session.player.id),
        touchTournamentActivity(tournament.id, tournament.leagueId),
      ]);

      return NextResponse.json(
        {
          ok: true,
          needsShowSixRegistration:
            tournament.requireShowSix &&
            tournament.showSixLockPolicy === "FIXED_TOURNAMENT" &&
            !validatedSlots,
        },
        { status: 201 }
      );
    }

    // =====================================================
    // FLUXO 2: INSCRIÇÃO DE ESQUADRÃO (CAPITÃO / ADMIN / MASTER)
    // =====================================================
    if (parsed.data.action === "team_signup") {
      if (tournament.mode !== "TEAM") {
        return NextResponse.json(
          { error: "Este torneio é individual (Solo)." },
          { status: 400 }
        );
      }
      if (tournament.status !== "REGISTRATION_OPEN") {
        return NextResponse.json(
          { error: "As inscrições deste torneio não estão abertas." },
          { status: 409 }
        );
      }

      const teamId = parsed.data.teamId;

      const membership = await getSquadMembership(teamId, session.player.id);
      if (!canManageSquadCompetition(membership)) {
        return NextResponse.json(
          {
            error:
              "Apenas o capitão ou admin do esquadrão pode inscrevê-lo no torneio.",
          },
          { status: 403 }
        );
      }

      const alreadyIn = existingParticipants.some((p) => p.teamId === teamId);
      if (alreadyIn) {
        return NextResponse.json(
          { error: "Este esquadrão já está inscrito no torneio." },
          { status: 409 }
        );
      }

      if (
        tournament.maxParticipants &&
        existingParticipants.length >= tournament.maxParticipants
      ) {
        return NextResponse.json(
          { error: "Este torneio já atingiu o limite máximo de esquadrões." },
          { status: 409 }
        );
      }

      const minRoster = tournament.teamMatchSize ?? 1;
      const maxRoster = tournament.teamMaxRosterSize ?? 30;
      const uniqueRoster = [...new Set(parsed.data.rosterPlayerIds)];

      if (uniqueRoster.length < minRoster || uniqueRoster.length > maxRoster) {
        return NextResponse.json(
          {
            error: `Selecione entre ${minRoster} e ${maxRoster} jogadores do elenco para este torneio.`,
          },
          { status: 400 }
        );
      }

      const acceptedMembers = await db.orm.public.TeamMember
        .where({ teamId, status: "ACCEPTED" })
        .all();
      const acceptedSet = new Set(acceptedMembers.map((m) => m.playerId));

      for (const pid of uniqueRoster) {
        if (!acceptedSet.has(pid)) {
          return NextResponse.json(
            {
              error:
                "Todos os jogadores escalados precisam ser membros ativos do esquadrão.",
            },
            { status: 400 }
          );
        }
      }

      if (!tournament.allowMultiSquadPlayer) {
        const existingTeamParticipants = existingParticipants.filter((p) =>
          Boolean(p.teamId)
        );
        if (existingTeamParticipants.length > 0) {
          const existingRosters = await db.orm.public.TournamentRoster
            .where((r) =>
              r.participantId.in(existingTeamParticipants.map((p) => p.id))
            )
            .all();

          const usedPlayerIds = new Set(existingRosters.map((r) => r.playerId));
          const conflicts = uniqueRoster.filter((pid) =>
            usedPlayerIds.has(pid)
          );

          if (conflicts.length > 0) {
            const conflictPlayers = await db.orm.public.Player
              .where((p) => p.id.in(conflicts))
              .all();
            const names = conflictPlayers.map((pl) => pl.displayNick).join(", ");
            return NextResponse.json(
              {
                error: `Conflito de elenco: ${names} já está(ão) inscrito(s) por outro esquadrão neste torneio.`,
              },
              { status: 409 }
            );
          }
        }
      }

      const createdPart = await db.orm.public.Participant.create({
        tournamentId: tournament.id,
        teamId,
        playerId: null,
      });

      await db.orm.public.TournamentRoster.createAll(
        uniqueRoster.map((playerId) => ({
          participantId: createdPart.id,
          playerId,
        }))
      );

      await ensureLeagueMembersForPlayers(
        tournament.leagueId,
        uniqueRoster,
        true
      );

      await Promise.all([
        touchPlayerActivity(session.player.id),
        touchSquadActivity(teamId),
        touchTournamentActivity(tournament.id, tournament.leagueId),
      ]);

      return NextResponse.json({ ok: true }, { status: 201 });
    }

    // =====================================================
    // FLUXO 2B: EDITAR ELENCO DE ESQUADRÃO JÁ INSCRITO (PRÉ-INÍCIO)
    // =====================================================
    if (parsed.data.action === "team_update_roster") {
      if (tournament.mode !== "TEAM") {
        return NextResponse.json(
          { error: "Este torneio é individual (Solo)." },
          { status: 400 }
        );
      }
      if (
        tournament.status !== "DRAFT" &&
        tournament.status !== "REGISTRATION_OPEN"
      ) {
        return NextResponse.json(
          {
            error:
              "Não é possível editar o elenco do esquadrão após o início do torneio.",
          },
          { status: 409 }
        );
      }

      const teamId = parsed.data.teamId;
      const membership = await getSquadMembership(teamId, session.player.id);
      if (!canManageSquadCompetition(membership)) {
        return NextResponse.json(
          {
            error:
              "Apenas o Master, Admin ou Capitão do esquadrão pode editar o elenco inscrito.",
          },
          { status: 403 }
        );
      }

      const participant = existingParticipants.find((p) => p.teamId === teamId);
      if (!participant) {
        return NextResponse.json(
          { error: "Este esquadrão não está inscrito neste torneio." },
          { status: 404 }
        );
      }

      const minRoster = tournament.teamMatchSize ?? 1;
      const maxRoster = tournament.teamMaxRosterSize ?? 30;
      const uniqueRoster = [...new Set(parsed.data.rosterPlayerIds)];

      if (uniqueRoster.length < minRoster || uniqueRoster.length > maxRoster) {
        return NextResponse.json(
          {
            error: `Selecione entre ${minRoster} e ${maxRoster} jogadores do elenco para este torneio.`,
          },
          { status: 400 }
        );
      }

      const acceptedMembers = await db.orm.public.TeamMember
        .where({ teamId, status: "ACCEPTED" })
        .all();
      const acceptedSet = new Set(acceptedMembers.map((m) => m.playerId));

      for (const pid of uniqueRoster) {
        if (!acceptedSet.has(pid)) {
          return NextResponse.json(
            {
              error:
                "Todos os jogadores escalados precisam ser membros ativos do esquadrão.",
            },
            { status: 400 }
          );
        }
      }

      if (!tournament.allowMultiSquadPlayer) {
        const otherTeamParticipants = existingParticipants.filter(
          (p) => Boolean(p.teamId) && p.id !== participant.id
        );
        if (otherTeamParticipants.length > 0) {
          const otherRosters = await db.orm.public.TournamentRoster
            .where((r) =>
              r.participantId.in(otherTeamParticipants.map((p) => p.id))
            )
            .all();

          const usedByOthers = new Set(otherRosters.map((r) => r.playerId));
          const conflicts = uniqueRoster.filter((pid) => usedByOthers.has(pid));

          if (conflicts.length > 0) {
            const conflictPlayers = await db.orm.public.Player
              .where((p) => p.id.in(conflicts))
              .all();
            const names = conflictPlayers.map((pl) => pl.displayNick).join(", ");
            return NextResponse.json(
              {
                error: `Conflito de elenco: ${names} já está(ão) inscrito(s) por outro esquadrão neste torneio.`,
              },
              { status: 409 }
            );
          }
        }
      }

      await db.orm.public.TournamentRoster
        .where({ participantId: participant.id })
        .deleteAll();

      await db.orm.public.TournamentRoster.createAll(
        uniqueRoster.map((playerId) => ({
          participantId: participant.id,
          playerId,
        }))
      );

      await ensureLeagueMembersForPlayers(
        tournament.leagueId,
        uniqueRoster,
        true
      );

      await Promise.all([
        touchPlayerActivity(session.player.id),
        touchSquadActivity(teamId),
        touchTournamentActivity(tournament.id, tournament.leagueId),
      ]);

      return NextResponse.json({
        ok: true,
        message: "Elenco do esquadrão atualizado com sucesso!",
      });
    }

    // =====================================================
    // FLUXO 3: INSCRIÇÃO MANUAL PELO ADMIN (COM OU SEM CONTA)
    // =====================================================
    const role = await getTournamentAdminRole(tournament.id, session.user.id);
    if (!role) {
      return NextResponse.json(
        { error: "Apenas admins podem adicionar jogadores manualmente." },
        { status: 403 }
      );
    }

    if (
      tournament.status !== "DRAFT" &&
      tournament.status !== "REGISTRATION_OPEN"
    ) {
      return NextResponse.json(
        {
          error:
            "Não é possível adicionar participantes após o início do torneio.",
        },
        { status: 409 }
      );
    }

    const existingPlayerIds = new Set(
      existingParticipants
        .map((p) => p.playerId)
        .filter((id): id is string => Boolean(id))
    );

    const added: string[] = [];
    const addedPlayerIds: string[] = [];
    const skipped: string[] = [];

    for (const rawNick of parsed.data.nicks) {
      const displayNick = rawNick.trim();
      if (!/^[a-zA-Z0-9]{3,15}$/.test(displayNick)) {
        skipped.push(`${displayNick} (nick inválido)`);
        continue;
      }

      if (
        tournament.maxParticipants &&
        existingPlayerIds.size >= tournament.maxParticipants
      ) {
        skipped.push(`${displayNick} (torneio lotado)`);
        continue;
      }

      const normalizedNick = normalizeNick(displayNick);
      let player = await db.orm.public.Player
        .where({ normalizedNick })
        .first();

      if (tournament.isAtomic && (!player || !player.userId)) {
        skipped.push(`${displayNick} (torneio atômico exige conta criada)`);
        continue;
      }

      if (!player) {
        player = await db.orm.public.Player.create({
          displayNick,
          normalizedNick,
          userId: null,
        });
      }

      if (existingPlayerIds.has(player.id)) {
        skipped.push(`${displayNick} (já inscrito)`);
        continue;
      }

      await db.orm.public.Participant.create({
        tournamentId: tournament.id,
        playerId: player.id,
      });

      existingPlayerIds.add(player.id);
      added.push(player.displayNick);
      addedPlayerIds.push(player.id);
    }

    if (addedPlayerIds.length > 0) {
      await ensureLeagueMembersForPlayers(
        tournament.leagueId,
        addedPlayerIds,
        true
      );
      await Promise.all([
        touchPlayerActivity(session.player.id),
        touchTournamentActivity(tournament.id, tournament.leagueId),
      ]);
    }

    return NextResponse.json({ ok: true, added, skipped }, { status: 201 });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/participants:", err);
    return NextResponse.json(
      { error: "Erro interno ao processar inscrição." },
      { status: 500 }
    );
  }
}

export async function DELETE(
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

    if (
      tournament.status !== "DRAFT" &&
      tournament.status !== "REGISTRATION_OPEN"
    ) {
      return NextResponse.json(
        {
          error:
            "Não é possível remover inscrições após o início do torneio.",
        },
        { status: 409 }
      );
    }

    const url = new URL(request.url);
    const targetParticipantId = url.searchParams.get("participantId");
    const targetTeamId = url.searchParams.get("teamId");

    let participant = null;
    if (targetParticipantId) {
      const role = await getTournamentAdminRole(tournament.id, session.user.id);
      if (!role) {
        return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
      }
      participant = await db.orm.public.Participant
        .where({ id: targetParticipantId, tournamentId: tournament.id })
        .first();
    } else if (targetTeamId) {
      const membership = await getSquadMembership(
        targetTeamId,
        session.player.id
      );
      if (!canManageSquadCompetition(membership)) {
        return NextResponse.json(
          {
            error:
              "Apenas Master, Admin ou Capitão do esquadrão pode cancelar esta inscrição.",
          },
          { status: 403 }
        );
      }
      participant = await db.orm.public.Participant
        .where({ tournamentId: tournament.id, teamId: targetTeamId })
        .first();
    } else {
      participant = await db.orm.public.Participant
        .where({ tournamentId: tournament.id, playerId: session.player.id })
        .first();
    }

    if (!participant) {
      return NextResponse.json(
        { error: "Inscrição não encontrada." },
        { status: 404 }
      );
    }

    if (participant.playerId) {
      await db.orm.public.ShowSixEntry
        .where({ tournamentId: tournament.id, playerId: participant.playerId })
        .deleteAll();
    }

    await db.orm.public.TournamentRoster
      .where({ participantId: participant.id })
      .deleteAll();

    await db.orm.public.Participant.where({ id: participant.id }).deleteFirst();

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erro em DELETE /api/tournaments/[slug]/participants:", err);
    return NextResponse.json(
      { error: "Erro interno ao remover inscrição." },
      { status: 500 }
    );
  }
}