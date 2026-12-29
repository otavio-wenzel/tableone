import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";

const adminActionSchema = z.discriminatedUnion("action", [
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
    action: z.literal("step_down_admin"),
  }),
]);

export async function GET(
  _request: Request,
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

    const adminsRaw = await db.orm.public.TournamentAdmin
      .where({ tournamentId: tournament.id })
      .all();

    const myAdminRow = adminsRaw.find((a) => a.userId === session.user.id);
    if (!myAdminRow) {
      return NextResponse.json(
        { error: "Apenas administradores deste torneio podem ver esta lista." },
        { status: 403 }
      );
    }

    const userIds = adminsRaw.map((a) => a.userId);
    const players =
      userIds.length > 0
        ? await db.orm.public.Player.where((p) => p.userId.in(userIds)).all()
        : [];

    const nickByUserId: Record<string, string> = {};
    for (const pl of players) {
      if (pl.userId) nickByUserId[pl.userId] = pl.displayNick;
    }

    const admins = adminsRaw
      .sort((a, b) =>
        a.role === "MASTER" ? -1 : b.role === "MASTER" ? 1 : 0
      )
      .map((a) => ({
        userId: a.userId,
        displayNick: nickByUserId[a.userId] ?? "Organizador",
        role: a.role,
        isSelf: a.userId === session.user.id,
      }));

    return NextResponse.json({
      myRole: myAdminRow.role,
      admins,
    });
  } catch (err) {
    console.error("Erro em GET /api/tournaments/[slug]/admins:", err);
    return NextResponse.json(
      { error: "Erro ao carregar administradores do torneio." },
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
    const tournament = await db.orm.public.Tournament.where({ slug }).first();
    if (!tournament || tournament.deletedAt) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const myAdminRow = await db.orm.public.TournamentAdmin
      .where({ tournamentId: tournament.id, userId: session.user.id })
      .first();

    if (!myAdminRow) {
      return NextResponse.json(
        { error: "Apenas administradores deste torneio podem executar esta ação." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = adminActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Ação inválida." },
        { status: 400 }
      );
    }

    const d = parsed.data;

    // 1. DEIXAR DE SER ADMIN (QUALQUER ADMIN QUE NÃO SEJA MASTER)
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

      await db.orm.public.TournamentAdmin
        .where({ id: myAdminRow.id })
        .deleteFirst();

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TOURNAMENT",
        entityId: tournament.id,
        action: "STEP_DOWN_TOURNAMENT_ADMIN",
        payload: { userId: session.user.id },
      });

      return NextResponse.json({
        ok: true,
        message: "Você deixou a administração deste torneio.",
      });
    }

    // AÇÕES EXCLUSIVAS DO MASTER
    if (myAdminRow.role !== "MASTER") {
      return NextResponse.json(
        { error: "Apenas o Master do torneio pode gerenciar administradores." },
        { status: 403 }
      );
    }

    // 2. ADICIONAR ADMIN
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

      const existing = await db.orm.public.TournamentAdmin
        .where({ tournamentId: tournament.id, userId: targetPlayer.userId })
        .first();

      if (existing) {
        return NextResponse.json(
          { error: `${targetPlayer.displayNick} já é administrador deste torneio.` },
          { status: 409 }
        );
      }

      await db.orm.public.TournamentAdmin.create({
        tournamentId: tournament.id,
        userId: targetPlayer.userId,
        role: "ADMIN",
      });

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TOURNAMENT",
        entityId: tournament.id,
        action: "ADD_TOURNAMENT_ADMIN",
        payload: {
          targetUserId: targetPlayer.userId,
          nick: targetPlayer.displayNick,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          message: `${targetPlayer.displayNick} foi adicionado como administrador do torneio!`,
        },
        { status: 201 }
      );
    }

    // 3. REMOVER ADMIN
    if (d.action === "remove_admin") {
      if (d.userId === session.user.id) {
        return NextResponse.json(
          { error: "O Master não pode remover a si mesmo." },
          { status: 400 }
        );
      }

      const targetRow = await db.orm.public.TournamentAdmin
        .where({ tournamentId: tournament.id, userId: d.userId })
        .first();

      if (!targetRow) {
        return NextResponse.json(
          { error: "Administrador não encontrado neste torneio." },
          { status: 404 }
        );
      }

      if (targetRow.role === "MASTER") {
        return NextResponse.json(
          { error: "Não é possível remover um Master." },
          { status: 403 }
        );
      }

      await db.orm.public.TournamentAdmin
        .where({ id: targetRow.id })
        .deleteFirst();

      await db.orm.public.AuditLog.create({
        actorUserId: session.user.id,
        entityType: "TOURNAMENT",
        entityId: tournament.id,
        action: "REMOVE_TOURNAMENT_ADMIN",
        payload: { removedUserId: d.userId },
      });

      return NextResponse.json({
        ok: true,
        message: "Administrador removido do torneio.",
      });
    }

    // 4. TRANSFERIR MASTER
    if (d.newMasterUserId === session.user.id) {
      return NextResponse.json(
        { error: "Você já é o Master deste torneio." },
        { status: 400 }
      );
    }

    const targetAdmin = await db.orm.public.TournamentAdmin
      .where({ tournamentId: tournament.id, userId: d.newMasterUserId })
      .first();

    if (!targetAdmin) {
      return NextResponse.json(
        {
          error:
            "O novo Master precisa já fazer parte da equipe de administradores do torneio.",
        },
        { status: 404 }
      );
    }

    await db.orm.public.TournamentAdmin
      .where({ id: myAdminRow.id })
      .updateFirst({ role: "ADMIN" });

    await db.orm.public.TournamentAdmin
      .where({ id: targetAdmin.id })
      .updateFirst({ role: "MASTER" });

    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "TOURNAMENT",
      entityId: tournament.id,
      action: "TRANSFER_TOURNAMENT_MASTER",
      payload: {
        previousMasterUserId: session.user.id,
        newMasterUserId: d.newMasterUserId,
      },
    });

    return NextResponse.json({
      ok: true,
      message: "Cargo de Master transferido com sucesso!",
    });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/admins:", err);
    return NextResponse.json(
      { error: "Erro interno ao gerenciar administradores do torneio." },
      { status: 500 }
    );
  }
}