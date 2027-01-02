import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";
import { awardLeaguePodium, getLeagueAdminRole } from "@/lib/leagues";
import { getBestAwardByPlayerIds } from "@/lib/awards";
import { getPrimarySquadTagsByPlayerIds } from "@/lib/primary-squad";
import { isValidCountryInput, normalizeCountryCode } from "@/lib/countries";

const leagueActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("join_league"),
  }),
  z.object({
    action: z.literal("step_down_admin"),
  }),
  z.object({
    action: z.literal("add_admin"),
    nick: z.string().trim().min(3).max(15),
  }),
  z.object({
    action: z.literal("remove_admin"),
    userId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("transfer_master"),
    newMasterUserId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("award_podium"),
  }),
]);

const patchLeagueSchema = z.object({
  name: z.string().trim().min(3).max(80).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  region: z.string().trim().max(60).nullable().optional(),
  countryCode: z
    .string()
    .trim()
    .max(10)
    .nullable()
    .optional()
    .refine((v) => isValidCountryInput(v), "Selecione um país válido."),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const league = await db.orm.public.League.where({ slug }).first();

    if (!league || league.deletedAt) {
      return NextResponse.json(
        { error: "Liga não encontrada." },
        { status: 404 }
      );
    }

    const session = await getCurrentUser();
    const adminRole = session
      ? await getLeagueAdminRole(league.id, session.user.id)
      : null;

    const [tournamentsRaw, standingsRaw, membersRaw, adminsRaw] =
      await Promise.all([
        db.orm.public.Tournament.where({ leagueId: league.id }).all(),
        db.orm.public.LeagueStanding.where({ leagueId: league.id }).all(),
        db.orm.public.LeagueMember.where({ leagueId: league.id }).all(),
        db.orm.public.LeagueAdmin.where({ leagueId: league.id }).all(),
      ]);

    const tournaments = tournamentsRaw
      .filter((t) => !t.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const standingPlayerIds = standingsRaw
      .map((s) => s.playerId)
      .filter((id): id is string => Boolean(id));
    const memberPlayerIds = membersRaw.map((m) => m.playerId);
    const allPlayerIds = [...new Set([...standingPlayerIds, ...memberPlayerIds])];

    const teamIds = standingsRaw
      .map((s) => s.teamId)
      .filter((id): id is string => Boolean(id));
    const adminUserIds = [...new Set(adminsRaw.map((a) => a.userId))];
    const adminUserIdSet = new Set(adminUserIds);

    const [players, adminPlayers, teams, bestAwards, primarySquadByPlayerId] =
      await Promise.all([
        allPlayerIds.length > 0
          ? db.orm.public.Player.where((p) => p.id.in(allPlayerIds)).all()
          : Promise.resolve([]),
        adminUserIds.length > 0
          ? db.orm.public.Player.where((p) => p.userId.in(adminUserIds)).all()
          : Promise.resolve([]),
        teamIds.length > 0
          ? db.orm.public.Team.where((t) => t.id.in(teamIds)).all()
          : Promise.resolve([]),
        getBestAwardByPlayerIds(allPlayerIds),
        getPrimarySquadTagsByPlayerIds(allPlayerIds),
      ]);

    const playerMap: Record<string, (typeof players)[number]> = {};
    for (const pl of players) playerMap[pl.id] = pl;

    const playerByUserId: Record<string, (typeof adminPlayers)[number]> = {};
    for (const pl of adminPlayers) {
      if (pl.userId) playerByUserId[pl.userId] = pl;
    }

    const teamMap: Record<string, (typeof teams)[number]> = {};
    for (const tm of teams) teamMap[tm.id] = tm;

    const myMembership = session
      ? membersRaw.find((m) => m.playerId === session.player.id) ?? null
      : null;

    const canSeeMasterRole = Boolean(adminRole);

    const standings = standingsRaw
      .sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999))
      .map((s) => {
        const pl = s.playerId ? playerMap[s.playerId] : null;
        const tm = s.teamId ? teamMap[s.teamId] : null;
        return {
          id: s.id,
          rank: s.rank,
          playerId: s.playerId,
          teamId: s.teamId,
          teamTag: tm?.tag ?? null,
          primarySquad: s.playerId
            ? (primarySquadByPlayerId[s.playerId] ?? null)
            : null,
          displayName:
            pl?.displayNick ?? (tm ? `${tm.tag} ${tm.name}` : "Competidor"),
          profileNick: pl?.displayNick ?? null,
          countryCode: pl?.countryCode ?? tm?.countryCode ?? null,
          bestAward: s.playerId ? (bestAwards[s.playerId] ?? null) : null,
          points: s.points,
          wins: s.wins,
          losses: s.losses,
          draws: s.draws,
          tournamentsPlayed: s.tournamentsPlayed,
        };
      });

    const members = membersRaw
      .sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime())
      .map((m) => {
        const pl = playerMap[m.playerId];
        return {
          playerId: m.playerId,
          displayNick: pl?.displayNick ?? "Treinador",
          countryCode: pl?.countryCode ?? null,
          primarySquad: primarySquadByPlayerId[m.playerId] ?? null,
          hasAccount: Boolean(pl?.userId),
          isAdmin: Boolean(pl?.userId && adminUserIdSet.has(pl.userId)),
          viaTournament: m.viaTournament,
          joinedAt: m.joinedAt,
          bestAward: bestAwards[m.playerId] ?? null,
        };
      });

    const admins = adminsRaw
      .map((a) => {
        const pl = playerByUserId[a.userId];
        return {
          userId: canSeeMasterRole ? a.userId : undefined,
          displayNick: pl?.displayNick ?? "Organizador",
          countryCode: pl?.countryCode ?? null,
          role: canSeeMasterRole ? a.role : ("ADMIN" as const),
          isSelf: session ? a.userId === session.user.id : false,
        };
      })
      .sort((a, b) => {
        if (canSeeMasterRole) {
          if (a.role === "MASTER" && b.role !== "MASTER") return -1;
          if (b.role === "MASTER" && a.role !== "MASTER") return 1;
        }
        return a.displayNick.localeCompare(b.displayNick, "pt-BR");
      });

    return NextResponse.json({
      league: {
        id: league.id,
        name: league.name,
        slug: league.slug,
        description: league.description,
        countryCode: league.countryCode,
        region: league.region,
        createdAt: league.createdAt,
      },
      viewer: {
        authenticated: Boolean(session),
        adminRole,
        canSeeMasterRole,
        isMember: Boolean(myMembership),
        viaTournament: myMembership?.viaTournament ?? false,
      },
      standings,
      members,
      membersCount: members.length,
      admins,
      tournaments: tournaments.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
        mode: t.mode,
        battleFormat: t.battleFormat,
        isHybridFormat: t.isHybridFormat,
        allowMegas: t.allowMegas,
        startsAt: t.startsAt,
        createdAt: t.createdAt,
      })),
    });
  } catch (err) {
    console.error("Erro em GET /api/leagues/[slug]:", err);
    return NextResponse.json(
      { error: "Erro ao carregar liga." },
      { status: 500 }
    );
  }
}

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
    const league = await db.orm.public.League.where({ slug }).first();
    if (!league || league.deletedAt) {
      return NextResponse.json(
        { error: "Liga não encontrada." },
        { status: 404 }
      );
    }

    const body = await request.json();
    const parsed = leagueActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Ação inválida." },
        { status: 400 }
      );
    }

    const d = parsed.data;

    if (d.action === "join_league") {
      const existing = await db.orm.public.LeagueMember
        .where({ leagueId: league.id, playerId: session.player.id })
        .first();

      if (existing) {
        return NextResponse.json({
          ok: true,
          message: `Você já faz parte da comunidade de ${league.name}.`,
        });
      }

      await db.orm.public.LeagueMember.create({
        leagueId: league.id,
        playerId: session.player.id,
        viaTournament: false,
      });

      return NextResponse.json(
        {
          ok: true,
          message: `Você agora participa da liga ${league.name}!`,
        },
        { status: 201 }
      );
    }

    const myAdminRow = await db.orm.public.LeagueAdmin
      .where({ leagueId: league.id, userId: session.user.id })
      .first();

    if (!myAdminRow) {
      return NextResponse.json(
        { error: "Apenas administradores da liga podem executar esta ação." },
        { status: 403 }
      );
    }

    if (d.action === "step_down_admin") {
      if (myAdminRow.role === "MASTER") {
        return NextResponse.json(
          {
            error:
              "O Master precisa transferir o cargo para outro admin antes de deixar a administração.",
          },
          { status: 409 }
        );
      }

      await db.orm.public.LeagueAdmin
        .where({ id: myAdminRow.id })
        .deleteFirst();

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "LEAGUE",
        entityId: league.id,
        action: "STEP_DOWN_LEAGUE_ADMIN",
        payload: { userId: session.user.id },
      });

      return NextResponse.json({
        ok: true,
        message: "Você deixou a administração desta liga.",
      });
    }

    if (
      d.action === "add_admin" ||
      d.action === "remove_admin" ||
      d.action === "transfer_master"
    ) {
      if (myAdminRow.role !== "MASTER") {
        return NextResponse.json(
          { error: "Apenas o Master da liga pode gerenciar administradores." },
          { status: 403 }
        );
      }

      if (d.action === "add_admin") {
        const targetPlayer = await db.orm.public.Player
          .where({ normalizedNick: normalizeNick(d.nick) })
          .first();

        if (!targetPlayer || !targetPlayer.userId) {
          return NextResponse.json(
            {
              error: `Jogador "${d.nick}" não encontrado ou ainda não possui conta no Table One.`,
            },
            { status: 404 }
          );
        }

        const existingAdmin = await db.orm.public.LeagueAdmin
          .where({ leagueId: league.id, userId: targetPlayer.userId })
          .first();

        if (existingAdmin) {
          return NextResponse.json(
            { error: `${targetPlayer.displayNick} já é administrador desta liga.` },
            { status: 409 }
          );
        }

        await db.orm.public.LeagueAdmin.create({
          leagueId: league.id,
          userId: targetPlayer.userId,
          role: "ADMIN",
        });

        await db.orm.public.AuditLog.create({
          actorUserId: session.user.id,
          entityType: "LEAGUE",
          entityId: league.id,
          action: "ADD_LEAGUE_ADMIN",
          payload: {
            targetUserId: targetPlayer.userId,
            nick: targetPlayer.displayNick,
          },
        });

        return NextResponse.json(
          {
            ok: true,
            message: `${targetPlayer.displayNick} agora é administrador da liga!`,
          },
          { status: 201 }
        );
      }

      if (d.action === "remove_admin") {
        if (d.userId === session.user.id) {
          return NextResponse.json(
            { error: "O Master não pode remover a si mesmo." },
            { status: 400 }
          );
        }

        const targetRow = await db.orm.public.LeagueAdmin
          .where({ leagueId: league.id, userId: d.userId })
          .first();

        if (!targetRow) {
          return NextResponse.json(
            { error: "Administrador não encontrado nesta liga." },
            { status: 404 }
          );
        }

        if (targetRow.role === "MASTER") {
          return NextResponse.json(
            { error: "Não é possível remover um Master." },
            { status: 403 }
          );
        }

        await db.orm.public.LeagueAdmin
          .where({ id: targetRow.id })
          .deleteFirst();

        await db.orm.public.AuditLog.create({
          actorUserId: session.user.id,
          entityType: "LEAGUE",
          entityId: league.id,
          action: "REMOVE_LEAGUE_ADMIN",
          payload: { removedUserId: d.userId },
        });

        return NextResponse.json({
          ok: true,
          message: "Administrador removido da liga.",
        });
      }

      if (d.newMasterUserId === session.user.id) {
        return NextResponse.json(
          { error: "Você já é o Master desta liga." },
          { status: 400 }
        );
      }

      const targetAdmin = await db.orm.public.LeagueAdmin
        .where({ leagueId: league.id, userId: d.newMasterUserId })
        .first();

      if (!targetAdmin) {
        return NextResponse.json(
          {
            error:
              "O novo Master precisa já fazer parte da equipe de administradores da liga.",
          },
          { status: 404 }
        );
      }

      await db.orm.public.LeagueAdmin
        .where({ id: myAdminRow.id })
        .updateFirst({ role: "ADMIN" });

      await db.orm.public.LeagueAdmin
        .where({ id: targetAdmin.id })
        .updateFirst({ role: "MASTER" });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "LEAGUE",
        entityId: league.id,
        action: "TRANSFER_LEAGUE_MASTER",
        payload: {
          previousMasterUserId: session.user.id,
          newMasterUserId: d.newMasterUserId,
        },
      });

      return NextResponse.json({
        ok: true,
        message: "Cargo de Master transferido com sucesso!",
      });
    }

    const awarded = await awardLeaguePodium(league.id);
    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "LEAGUE",
      entityId: league.id,
      action: "AWARD_LEAGUE_PODIUM",
      payload: { awardedCount: awarded.awardedCount },
    });

    return NextResponse.json({
      ok: true,
      message: `Medalhas oficiais da liga emitidas para o Top ${awarded.awardedCount}!`,
    });
  } catch (err) {
    console.error("Erro em POST /api/leagues/[slug]:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar liga." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const { slug } = await context.params;
    const league = await db.orm.public.League.where({ slug }).first();
    if (!league || league.deletedAt) {
      return NextResponse.json(
        { error: "Liga não encontrada." },
        { status: 404 }
      );
    }

    const role = await getLeagueAdminRole(league.id, session.user.id);
    if (!role) {
      return NextResponse.json(
        { error: "Apenas administradores podem editar os dados da liga." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = patchLeagueSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    const updateData: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) updateData.name = parsed.data.name;
    if (parsed.data.description !== undefined) {
      updateData.description = parsed.data.description || null;
    }
    if (parsed.data.region !== undefined) {
      updateData.region = parsed.data.region || null;
    }
    if (parsed.data.countryCode !== undefined) {
      updateData.countryCode = normalizeCountryCode(parsed.data.countryCode);
    }

    await db.orm.public.League
      .where({ id: league.id })
      .updateFirst(updateData);

    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "LEAGUE",
      entityId: league.id,
      action: "UPDATE_LEAGUE",
      payload: parsed.data,
    });

    return NextResponse.json({ ok: true, message: "Liga atualizada!" });
  } catch (err) {
    console.error("Erro em PATCH /api/leagues/[slug]:", err);
    return NextResponse.json(
      { error: "Erro interno ao editar liga." },
      { status: 500 }
    );
  }
}