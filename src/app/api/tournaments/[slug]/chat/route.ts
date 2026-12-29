import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";
import { getTournamentAdminRole } from "@/lib/tournaments";
import { getBestAwardByPlayerIds } from "@/lib/awards";

const sendMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Digite uma mensagem.")
    .max(500, "A mensagem pode ter no máximo 500 caracteres."),
});

async function getChatContext(slug: string) {
  const tournament = await db.orm.public.Tournament.where({ slug }).first();
  if (!tournament || tournament.deletedAt) return null;

  const now = new Date();
  const isExpired =
    tournament.chatExpiresAt !== null && tournament.chatExpiresAt <= now;

  // Limpeza automática sob demanda caso o prazo de 7 dias já tenha expirado
  if (isExpired) {
    await db.orm.public.TournamentChatMessage
      .where({ tournamentId: tournament.id })
      .deleteAll();
  }

  return { tournament, isExpired };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const ctx = await getChatContext(slug);
    if (!ctx) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const { tournament, isExpired } = ctx;
    if (!tournament.chatEnabled) {
      return NextResponse.json(
        { enabled: false, expired: false, messages: [], mentions: [] },
        { status: 200 }
      );
    }

    const session = await getCurrentUser();
    const adminRole = session
      ? await getTournamentAdminRole(tournament.id, session.user.id)
      : null;

    const [participants, admins, messagesRaw] = await Promise.all([
      db.orm.public.Participant.where({ tournamentId: tournament.id }).all(),
      db.orm.public.TournamentAdmin.where({ tournamentId: tournament.id }).all(),
      isExpired
        ? Promise.resolve([])
        : db.orm.public.TournamentChatMessage
            .where({ tournamentId: tournament.id })
            .all(),
    ]);

    const isParticipant = Boolean(
      session && participants.some((p) => p.playerId === session.player.id)
    );
    const canPost = Boolean(
      session && !isExpired && (isParticipant || adminRole)
    );

    const adminUserIds = new Set(admins.map((a) => a.userId));
    const allPlayerIds = [
      ...new Set(
        [
          ...participants.map((p) => p.playerId),
          ...messagesRaw.map((m) => m.playerId),
        ].filter((id): id is string => Boolean(id))
      ),
    ];

    const [players, bestAwards] = await Promise.all([
      allPlayerIds.length > 0
        ? db.orm.public.Player.where((p) => p.id.in(allPlayerIds)).all()
        : Promise.resolve([]),
      getBestAwardByPlayerIds(allPlayerIds),
    ]);

    const playerById: Record<string, (typeof players)[number]> = {};
    for (const pl of players) playerById[pl.id] = pl;

    const messages = messagesRaw
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(-200)
      .map((m) => {
        const sender = playerById[m.playerId];
        return {
          id: m.id,
          content: m.content,
          mentionedPlayerIds: [...m.mentionedPlayerIds],
          createdAt: m.createdAt,
          sender: {
            playerId: m.playerId,
            displayNick: sender?.displayNick ?? "Treinador",
            isAdmin: Boolean(
              adminRole && sender?.userId && adminUserIds.has(sender.userId)
            ),
            bestAward: bestAwards[m.playerId] ?? null,
          },
        };
      });

    const mentions = participants
      .map((p) => (p.playerId ? playerById[p.playerId] : null))
      .filter((pl): pl is (typeof players)[number] => Boolean(pl))
      .map((pl) => ({
        playerId: pl.id,
        displayNick: pl.displayNick,
      }))
      .sort((a, b) => a.displayNick.localeCompare(b.displayNick));

    return NextResponse.json({
      enabled: true,
      expired: isExpired,
      chatExpiresAt: tournament.chatExpiresAt,
      canPost,
      isAdmin: Boolean(adminRole),
      myPlayerId: session?.player.id ?? null,
      myFriendCode: session?.player.friendCode ?? null,
      messages,
      mentions,
    });
  } catch (err) {
    console.error("Erro em GET /api/tournaments/[slug]/chat:", err);
    return NextResponse.json(
      { error: "Erro ao carregar chat do torneio." },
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
      return NextResponse.json(
        { error: "Faça login para enviar mensagens no chat." },
        { status: 401 }
      );
    }

    const { slug } = await context.params;
    const ctx = await getChatContext(slug);
    if (!ctx) {
      return NextResponse.json(
        { error: "Torneio não encontrado." },
        { status: 404 }
      );
    }

    const { tournament, isExpired } = ctx;
    if (!tournament.chatEnabled) {
      return NextResponse.json(
        { error: "O chat está desativado neste torneio." },
        { status: 403 }
      );
    }
    if (isExpired) {
      return NextResponse.json(
        { error: "Este chat expirou após o prazo de 7 dias do encerramento." },
        { status: 410 }
      );
    }

    const [adminRole, participant] = await Promise.all([
      getTournamentAdminRole(tournament.id, session.user.id),
      db.orm.public.Participant
        .where({ tournamentId: tournament.id, playerId: session.player.id })
        .first(),
    ]);

    if (!adminRole && !participant) {
      return NextResponse.json(
        {
          error:
            "Apenas jogadores inscritos e administradores podem interagir neste chat.",
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = sendMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Mensagem inválida." },
        { status: 400 }
      );
    }

    // Extrai menções @nick e resolve os Player IDs
    const rawMentions = parsed.data.content.match(/@([a-zA-Z0-9]{3,15})/g) ?? [];
    const normalizedMentions = [
      ...new Set(rawMentions.map((m) => normalizeNick(m.slice(1)))),
    ];

    let mentionedPlayerIds: string[] = [];
    if (normalizedMentions.length > 0) {
      const matchedPlayers = await db.orm.public.Player
        .where((p) => p.normalizedNick.in(normalizedMentions))
        .all();
      mentionedPlayerIds = matchedPlayers.map((p) => p.id);
    }

    const created = await db.orm.public.TournamentChatMessage.create({
      tournamentId: tournament.id,
      playerId: session.player.id,
      content: parsed.data.content,
      mentionedPlayerIds,
    });

    return NextResponse.json({ ok: true, id: created.id }, { status: 201 });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/chat:", err);
    return NextResponse.json(
      { error: "Erro interno ao enviar mensagem." },
      { status: 500 }
    );
  }
}