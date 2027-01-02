import { NextResponse } from "next/server";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getTournamentAdminRole } from "@/lib/tournaments";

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

    const role = await getTournamentAdminRole(tournament.id, session.user.id);
    if (!role) {
      return NextResponse.json(
        { error: "Apenas administradores podem exportar o log do chat." },
        { status: 403 }
      );
    }

    const messages = await db.orm.public.TournamentChatMessage
      .where({ tournamentId: tournament.id })
      .all();

    const playerIds = [
      ...new Set(
        messages
          .map((m) => m.playerId)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const players =
      playerIds.length > 0
        ? await db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
        : [];
    const nickMap: Record<string, string> = {};
    for (const pl of players) nickMap[pl.id] = pl.displayNick;

    const exportPayload = {
      tournament: {
        id: tournament.id,
        name: tournament.name,
        slug: tournament.slug,
        status: tournament.status,
        completedAt: tournament.completedAt,
        chatExpiresAt: tournament.chatExpiresAt,
      },
      exportedAt: new Date().toISOString(),
      messageCount: messages.length,
      messages: messages
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((m) => ({
          id: m.id,
          createdAt: m.createdAt.toISOString(),
          isSystem: Boolean(m.isSystem || !m.playerId),
          senderNick:
            m.isSystem || !m.playerId
              ? "Table One (Sistema)"
              : (nickMap[m.playerId] ?? "Treinador"),
          content: m.content,
          mentionedPlayerIds: [...m.mentionedPlayerIds],
        })),
    };

    return new NextResponse(JSON.stringify(exportPayload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="chat-${tournament.slug}.json"`,
      },
    });
  } catch (err) {
    console.error("Erro em GET /api/tournaments/[slug]/chat/export:", err);
    return NextResponse.json(
      { error: "Erro ao exportar chat." },
      { status: 500 }
    );
  }
}