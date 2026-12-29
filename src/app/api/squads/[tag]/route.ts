import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";
import { getSquadMembership, isSquadAdmin } from "@/lib/squads";
import { getBestAwardByPlayerIds } from "@/lib/awards";

const teamActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("invite_player"),
    nick: z.string().trim().min(3).max(15),
  }),
  z.object({
    action: z.literal("respond_invite"),
    accept: z.boolean(),
  }),
  z.object({
    action: z.literal("leave_team"),
  }),
  z.object({
    action: z.literal("step_down_admin"),
  }),
  z.object({
    action: z.literal("remove_member"),
    playerId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("set_admin"),
    playerId: z.string().uuid(),
    makeAdmin: z.boolean(),
  }),
  z.object({
    action: z.literal("transfer_master"),
    newMasterPlayerId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("transfer_captain"),
    newCaptainPlayerId: z.string().uuid(),
  }),
]);

function getMemberSortPriority(m: { role: string; isCaptain: boolean }): number {
  if (m.role === "MASTER") return 0;
  if (m.role === "ADMIN") return 1;
  if (m.isCaptain) return 2;
  return 3;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ tag: string }> }
) {
  try {
    const { tag } = await context.params;
    const upperTag = decodeURIComponent(tag).toUpperCase();

    const team = await db.orm.public.Team.where({ tag: upperTag }).first();
    if (!team || team.deletedAt) {
      return NextResponse.json(
        { error: "Esquadrão não encontrado." },
        { status: 404 }
      );
    }

    const session = await getCurrentUser();

    const [membersRaw, participations] = await Promise.all([
      db.orm.public.TeamMember.where({ teamId: team.id }).all(),
      db.orm.public.Participant.where({ teamId: team.id }).all(),
    ]);

    const playerIds = [...new Set(membersRaw.map((m) => m.playerId))];
    const tournamentIds = [...new Set(participations.map((p) => p.tournamentId))];
    const participantIds = participations.map((p) => p.id);

    const [players, bestAwards, tournaments, matchesA, matchesB] =
      await Promise.all([
        playerIds.length > 0
          ? db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
          : Promise.resolve([]),
        getBestAwardByPlayerIds(playerIds),
        tournamentIds.length > 0
          ? db.orm.public.Tournament
              .where((t) => t.id.in(tournamentIds))
              .all()
          : Promise.resolve([]),
        participantIds.length > 0
          ? db.orm.public.Match
              .where((m) => m.participantAId.in(participantIds))
              .all()
          : Promise.resolve([]),
        participantIds.length > 0
          ? db.orm.public.Match
              .where((m) => m.participantBId.in(participantIds))
              .all()
          : Promise.resolve([]),
      ]);

    const playerById: Record<string, (typeof players)[number]> = {};
    for (const pl of players) playerById[pl.id] = pl;

    const tournamentById: Record<string, (typeof tournaments)[number]> = {};
    for (const t of tournaments) tournamentById[t.id] = t;

    const myMembership = session
      ? membersRaw.find((m) => m.playerId === session.player.id) ?? null
      : null;

    const myParticipantIdSet = new Set(participantIds);
    const seenMatches = new Set<string>();
    let wins = 0;
    let losses = 0;
    for (const m of [...matchesA, ...matchesB]) {
      if (seenMatches.has(m.id)) continue;
      seenMatches.add(m.id);
      if (m.status !== "COMPLETED" || !m.winnerId) continue;
      if (myParticipantIdSet.has(m.winnerId)) wins++;
      else losses++;
    }

    const canSeeStaffRoles = myMembership?.status === "ACCEPTED";

    const acceptedMembers = membersRaw
      .filter((m) => m.status === "ACCEPTED")
      .sort((a, b) => {
        if (canSeeStaffRoles) {
          const diff = getMemberSortPriority(a) - getMemberSortPriority(b);
          if (diff !== 0) return diff;
        }
        if (a.isCaptain !== b.isCaptain) return a.isCaptain ? -1 : 1;
        return a.joinedAt.getTime() - b.joinedAt.getTime();
      })
      .map((m) => ({
        playerId: m.playerId,
        displayNick: playerById[m.playerId]?.displayNick ?? "Treinador",
        role: canSeeStaffRoles ? m.role : null,
        isCaptain: m.isCaptain,
        joinedAt: m.joinedAt,
        bestAward: bestAwards[m.playerId] ?? null,
      }));

    const viewerIsAcceptedAdmin =
      myMembership?.status === "ACCEPTED" &&
      (myMembership.role === "MASTER" || myMembership.role === "ADMIN");

    const pendingInvites = viewerIsAcceptedAdmin
      ? membersRaw
          .filter((m) => m.status === "PENDING")
          .map((m) => ({
            playerId: m.playerId,
            displayNick: playerById[m.playerId]?.displayNick ?? "Treinador",
            joinedAt: m.joinedAt,
          }))
      : [];

    const history = participations
      .map((p) => {
        const t = tournamentById[p.tournamentId];
        if (!t || t.deletedAt) return null;
        return {
          tournamentId: t.id,
          name: t.name,
          slug: t.slug,
          status: t.status,
          finalPlacement: p.finalPlacement,
          createdAt: t.createdAt,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return NextResponse.json({
      team: {
        id: team.id,
        name: team.name,
        tag: team.tag,
        logoUrl: team.logoUrl,
        createdAt: team.createdAt,
      },
      viewer: {
        authenticated: Boolean(session),
        role: myMembership?.status === "ACCEPTED" ? myMembership.role : null,
        isCaptain:
          myMembership?.status === "ACCEPTED" ? myMembership.isCaptain : false,
        canSeeStaffRoles,
        hasPendingInvite: myMembership?.status === "PENDING",
      },
      stats: {
        tournamentsPlayed: history.length,
        wins,
        losses,
      },
      members: acceptedMembers,
      pendingInvites,
      history,
    });
  } catch (err) {
    console.error("Erro em GET /api/squads/[tag]:", err);
    return NextResponse.json(
      { error: "Erro ao carregar esquadrão." },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tag: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const { tag } = await context.params;
    const team = await db.orm.public.Team
      .where({ tag: decodeURIComponent(tag).toUpperCase() })
      .first();

    if (!team || team.deletedAt) {
      return NextResponse.json(
        { error: "Esquadrão não encontrado." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = teamActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Ação inválida." },
        { status: 400 }
      );
    }

    const d = parsed.data;

    // 1. RESPONDER CONVITE
    if (d.action === "respond_invite") {
      const invite = await db.orm.public.TeamMember
        .where({
          teamId: team.id,
          playerId: session.player.id,
          status: "PENDING",
        })
        .first();

      if (!invite) {
        return NextResponse.json(
          { error: "Convite pendente não encontrado." },
          { status: 404 }
        );
      }

      await db.orm.public.TeamMember
        .where({ id: invite.id })
        .updateFirst({ status: d.accept ? "ACCEPTED" : "DECLINED" });

      return NextResponse.json({
        ok: true,
        message: d.accept
          ? `Você agora faz parte do esquadrão [${team.tag}] ${team.name}!`
          : "Convite recusado.",
      });
    }

    // 2. SAIR DO ESQUADRÃO
    if (d.action === "leave_team") {
      const membership = await db.orm.public.TeamMember
        .where({
          teamId: team.id,
          playerId: session.player.id,
          status: "ACCEPTED",
        })
        .first();

      if (!membership) {
        return NextResponse.json(
          { error: "Você não faz parte deste esquadrão." },
          { status: 404 }
        );
      }

      const activeMembers = await db.orm.public.TeamMember
        .where({ teamId: team.id, status: "ACCEPTED" })
        .all();

      if (membership.role === "MASTER") {
        return NextResponse.json(
          {
            error:
              "O Master não pode sair do esquadrão sem antes transferir o cargo de Master para outro membro.",
          },
          { status: 409 }
        );
      }

      // Se era Capitão, transfere a capitania automaticamente para o Master
      if (membership.isCaptain) {
        const masterMember = activeMembers.find(
          (m) => m.role === "MASTER" && m.id !== membership.id
        );
        if (masterMember) {
          await db.orm.public.TeamMember
            .where({ id: masterMember.id })
            .updateFirst({ isCaptain: true });
        }
      }

      await db.orm.public.TeamMember.where({ id: membership.id }).deleteFirst();
      return NextResponse.json({
        ok: true,
        message: "Você saiu do esquadrão.",
      });
    }

    // A partir daqui, o usuário precisa ser membro ativo do esquadrão
    const myMembership = await getSquadMembership(team.id, session.player.id);
    if (!myMembership) {
      return NextResponse.json(
        { error: "Você não tem permissão neste esquadrão." },
        { status: 403 }
      );
    }

    // 3. DEIXAR DE SER ADMIN (QUALQUER ADMIN QUE NÃO SEJA MASTER)
    if (d.action === "step_down_admin") {
      if (myMembership.role === "MASTER") {
        return NextResponse.json(
          {
            error:
              "O Master precisa transferir o cargo antes de deixar a administração.",
          },
          { status: 409 }
        );
      }
      if (myMembership.role !== "ADMIN") {
        return NextResponse.json(
          { error: "Você não possui cargo de Admin neste esquadrão." },
          { status: 400 }
        );
      }

      await db.orm.public.TeamMember
        .where({ id: myMembership.id })
        .updateFirst({ role: "MEMBER" });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TEAM",
        entityId: team.id,
        action: "STEP_DOWN_SQUAD_ADMIN",
        payload: { playerId: session.player.id },
      });

      return NextResponse.json({
        ok: true,
        message: "Você deixou o cargo de Admin deste esquadrão.",
      });
    }

    // 4. TRANSFERIR CAPITANIA (MASTER OU ATUAL CAPITÃO)
    if (d.action === "transfer_captain") {
      if (myMembership.role !== "MASTER" && !myMembership.isCaptain) {
        return NextResponse.json(
          {
            error:
              "Apenas o Master ou o Capitão atual pode transferir a capitania.",
          },
          { status: 403 }
        );
      }

      const targetMember = await db.orm.public.TeamMember
        .where({
          teamId: team.id,
          playerId: d.newCaptainPlayerId,
          status: "ACCEPTED",
        })
        .first();

      if (!targetMember) {
        return NextResponse.json(
          { error: "O novo capitão precisa ser um membro ativo do esquadrão." },
          { status: 404 }
        );
      }

      if (targetMember.isCaptain) {
        return NextResponse.json({
          ok: true,
          message: "Este membro já é o capitão do esquadrão.",
        });
      }

      const currentCaptains = await db.orm.public.TeamMember
        .where({ teamId: team.id, isCaptain: true })
        .all();

      for (const cap of currentCaptains) {
        await db.orm.public.TeamMember
          .where({ id: cap.id })
          .updateFirst({ isCaptain: false });
      }

      await db.orm.public.TeamMember
        .where({ id: targetMember.id })
        .updateFirst({ isCaptain: true });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TEAM",
        entityId: team.id,
        action: "TRANSFER_SQUAD_CAPTAIN",
        payload: { newCaptainPlayerId: d.newCaptainPlayerId },
      });

      return NextResponse.json({
        ok: true,
        message: "Capitania transferida com sucesso!",
      });
    }

    // 5. PROMOVER / REBAIXAR ADMIN (EXCLUSIVO MASTER)
    if (d.action === "set_admin") {
      if (myMembership.role !== "MASTER") {
        return NextResponse.json(
          { error: "Apenas o Master pode gerenciar cargos de Admin." },
          { status: 403 }
        );
      }

      if (d.playerId === session.player.id) {
        return NextResponse.json(
          { error: "Não é possível alterar o próprio cargo por esta ação." },
          { status: 400 }
        );
      }

      const targetMember = await db.orm.public.TeamMember
        .where({
          teamId: team.id,
          playerId: d.playerId,
          status: "ACCEPTED",
        })
        .first();

      if (!targetMember) {
        return NextResponse.json(
          { error: "Membro ativo não encontrado no esquadrão." },
          { status: 404 }
        );
      }

      if (targetMember.role === "MASTER") {
        return NextResponse.json(
          { error: "Não é possível alterar o cargo de outro Master." },
          { status: 409 }
        );
      }

      const nextRole = d.makeAdmin ? "ADMIN" : "MEMBER";
      await db.orm.public.TeamMember
        .where({ id: targetMember.id })
        .updateFirst({ role: nextRole });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TEAM",
        entityId: team.id,
        action: d.makeAdmin ? "GRANT_SQUAD_ADMIN" : "REVOKE_SQUAD_ADMIN",
        payload: { targetPlayerId: d.playerId },
      });

      return NextResponse.json({
        ok: true,
        message: d.makeAdmin
          ? "Membro promovido a Admin do esquadrão."
          : "Cargo de Admin removido do membro.",
      });
    }

    // 6. TRANSFERIR MASTER (EXCLUSIVO MASTER)
    if (d.action === "transfer_master") {
      if (myMembership.role !== "MASTER") {
        return NextResponse.json(
          { error: "Apenas o Master atual pode transferir o cargo de Master." },
          { status: 403 }
        );
      }

      if (d.newMasterPlayerId === session.player.id) {
        return NextResponse.json(
          { error: "Você já é o Master deste esquadrão." },
          { status: 400 }
        );
      }

      const targetMember = await db.orm.public.TeamMember
        .where({
          teamId: team.id,
          playerId: d.newMasterPlayerId,
          status: "ACCEPTED",
        })
        .first();

      if (!targetMember) {
        return NextResponse.json(
          { error: "O novo Master precisa ser um membro ativo do esquadrão." },
          { status: 404 }
        );
      }

      await db.orm.public.TeamMember
        .where({ id: myMembership.id })
        .updateFirst({ role: "ADMIN" });

      await db.orm.public.TeamMember
        .where({ id: targetMember.id })
        .updateFirst({ role: "MASTER" });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TEAM",
        entityId: team.id,
        action: "TRANSFER_SQUAD_MASTER",
        payload: {
          previousMasterPlayerId: session.player.id,
          newMasterPlayerId: d.newMasterPlayerId,
        },
      });

      return NextResponse.json({
        ok: true,
        message: "Cargo de Master transferido com sucesso!",
      });
    }

    // AÇÕES DE GESTÃO DE MEMBROS (MASTER E ADMIN)
    if (!isSquadAdmin(myMembership)) {
      return NextResponse.json(
        { error: "Apenas Master ou Admin do esquadrão pode executar esta ação." },
        { status: 403 }
      );
    }

    // 7. CONVIDAR JOGADOR
    if (d.action === "invite_player") {
      const targetPlayer = await db.orm.public.Player
        .where({ normalizedNick: normalizeNick(d.nick) })
        .first();

      if (!targetPlayer || !targetPlayer.userId) {
        return NextResponse.json(
          {
            error: `Jogador "${d.nick}" não encontrado ou ainda não possui conta criada no Table One.`,
          },
          { status: 404 }
        );
      }

      const existing = await db.orm.public.TeamMember
        .where({ teamId: team.id, playerId: targetPlayer.id })
        .first();

      if (existing) {
        if (existing.status === "ACCEPTED") {
          return NextResponse.json(
            { error: `${targetPlayer.displayNick} já faz parte do esquadrão.` },
            { status: 409 }
          );
        }
        if (existing.status === "PENDING") {
          return NextResponse.json(
            {
              error: `Já existe um convite pendente para ${targetPlayer.displayNick}.`,
            },
            { status: 409 }
          );
        }

        await db.orm.public.TeamMember
          .where({ id: existing.id })
          .updateFirst({ status: "PENDING", role: "MEMBER", isCaptain: false });
      } else {
        await db.orm.public.TeamMember.create({
          teamId: team.id,
          playerId: targetPlayer.id,
          role: "MEMBER",
          isCaptain: false,
          status: "PENDING",
        });
      }

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TEAM",
        entityId: team.id,
        action: "INVITE_SQUAD_MEMBER",
        payload: { targetPlayerId: targetPlayer.id, nick: targetPlayer.displayNick },
      });

      return NextResponse.json(
        {
          ok: true,
          message: `Convite enviado para ${targetPlayer.displayNick}!`,
        },
        { status: 201 }
      );
    }

    // 8. REMOVER MEMBRO OU CANCELAR CONVITE
    if (d.playerId === session.player.id) {
      return NextResponse.json(
        { error: "Use a opção 'Sair do esquadrão' para remover a si mesmo." },
        { status: 400 }
      );
    }

    const targetRow = await db.orm.public.TeamMember
      .where({ teamId: team.id, playerId: d.playerId })
      .first();

    if (!targetRow) {
      return NextResponse.json(
        { error: "Membro ou convite não encontrado." },
        { status: 404 }
      );
    }

    if (targetRow.role === "MASTER") {
      return NextResponse.json(
        { error: "O Master do esquadrão não pode ser removido." },
        { status: 403 }
      );
    }

    if (myMembership.role === "ADMIN" && targetRow.role === "ADMIN") {
      return NextResponse.json(
        { error: "Apenas o Master pode remover outro Admin do esquadrão." },
        { status: 403 }
      );
    }

    // Se o membro removido era o Capitão, devolve a capitania ao Master
    if (targetRow.status === "ACCEPTED" && targetRow.isCaptain) {
      const masterRow = await db.orm.public.TeamMember
        .where({ teamId: team.id, role: "MASTER", status: "ACCEPTED" })
        .first();
      if (masterRow) {
        await db.orm.public.TeamMember
          .where({ id: masterRow.id })
          .updateFirst({ isCaptain: true });
      }
    }

    await db.orm.public.TeamMember.where({ id: targetRow.id }).deleteFirst();

    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "TEAM",
      entityId: team.id,
      action: "REMOVE_SQUAD_MEMBER",
      payload: { removedPlayerId: d.playerId, previousStatus: targetRow.status },
    });

    return NextResponse.json({
      ok: true,
      message: "Membro/convite removido.",
    });
  } catch (err) {
    console.error("Erro em POST /api/squads/[tag]:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar esquadrão." },
      { status: 500 }
    );
  }
}