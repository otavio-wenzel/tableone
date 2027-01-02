import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";
import { getTournamentAdminRole } from "@/lib/tournaments";
import { getBestAwardByPlayerIds } from "@/lib/awards";
import {
  touchPlayerActivity,
  touchTournamentActivity,
} from "@/lib/activity";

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

  if (isExpired) {
    await db.orm.public.TournamentChatMessage
      .where({ tournamentId: tournament.id })
      .deleteAll();
  }

  return { tournament, isExpired };
}

async function getEligibleChatPlayerIds(tournamentId: string) {
  const participants = await db.orm.public.Participant
    .where({ tournamentId })
    .all();

  const activeParticipants = participants.filter(
    (p) => !p.disqualified && !p.dropped
  );

  const soloPlayerIds = activeParticipants
    .map((p) => p.playerId)
    .filter((id): id is string => Boolean(id));

  const teamParticipantIds = activeParticipants
    .filter((p) => Boolean(p.teamId))
    .map((p) => p.id);

  const teamIds = activeParticipants
    .map((p) => p.teamId)
    .filter((id): id is string => Boolean(id));

  const [rosters, teamMembers] = await Promise.all([
    teamParticipantIds.length > 0
      ? db.orm.public.TournamentRoster
          .where((r) => r.participantId.in(teamParticipantIds))
          .all()
      : Promise.resolve([]),
    teamIds.length > 0
      ? db.orm.public.TeamMember.where((m) => m.teamId.in(teamIds)).all()
      : Promise.resolve([]),
  ]);

  const rosterPlayerIds = rosters.map((r) => r.playerId);
  const squadLeaderIds = teamMembers
    .filter(
      (m) =>
        m.status === "ACCEPTED" &&
        (m.role === "MASTER" || m.role === "ADMIN" || m.isCaptain)
    )
    .map((m) => m.playerId);

  return new Set<string>([
    ...soloPlayerIds,
    ...rosterPlayerIds,
    ...squadLeaderIds,
  ]);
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

    const [eligiblePlayerIds, admins, messagesRaw] = await Promise.all([
      getEligibleChatPlayerIds(tournament.id),
      db.orm.public.TournamentAdmin.where({ tournamentId: tournament.id }).all(),
      isExpired
        ? Promise.resolve([])
        : db.orm.public.TournamentChatMessage
            .where({ tournamentId: tournament.id })
            .all(),
    ]);

    const isPreStartAdminOnly =
      tournament.status === "DRAFT" ||
      tournament.status === "REGISTRATION_OPEN";

    const isParticipantOrSquadMember = Boolean(
      session && eligiblePlayerIds.has(session.player.id)
    );

    const canPost = Boolean(
      session &&
        !isExpired &&
        (adminRole || (!isPreStartAdminOnly && isParticipantOrSquadMember))
    );

    const adminUserIds = new Set(admins.map((a) => a.userId));
    const allPlayerIds = [
      ...new Set(
        [
          ...eligiblePlayerIds,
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
        if (m.isSystem || !m.playerId) {
          return {
            id: m.id,
            content: m.content,
            isSystem: true,
            mentionedPlayerIds: [...m.mentionedPlayerIds],
            createdAt: m.createdAt,
            sender: {
              playerId: null,
              displayNick: "Table One",
              isAdmin: false,
              isSystem: true,
              bestAward: null,
            },
          };
        }

        const sender = playerById[m.playerId];
        return {
          id: m.id,
          content: m.content,
          isSystem: false,
          mentionedPlayerIds: [...m.mentionedPlayerIds],
          createdAt: m.createdAt,
          sender: {
            playerId: m.playerId,
            displayNick: sender?.displayNick ?? "Treinador",
            isAdmin: Boolean(sender?.userId && adminUserIds.has(sender.userId)),
            isSystem: false,
            bestAward: bestAwards[m.playerId] ?? null,
          },
        };
      });

    const mentions = [...eligiblePlayerIds]
      .map((pid) => playerById[pid])
      .filter((pl): pl is (typeof players)[number] => Boolean(pl))
      .map((pl) => ({
        playerId: pl.id,
        displayNick: pl.displayNick,
      }))
      .sort((a, b) => a.displayNick.localeCompare(b.displayNick, "pt-BR"));

    return NextResponse.json({
      enabled: true,
      expired: isExpired,
      chatExpiresAt: tournament.chatExpiresAt,
      tournamentStatus: tournament.status,
      isPreStartAdminOnly,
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

    const [adminRole, eligiblePlayerIds] = await Promise.all([
      getTournamentAdminRole(tournament.id, session.user.id),
      getEligibleChatPlayerIds(tournament.id),
    ]);

    const isPreStartAdminOnly =
      tournament.status === "DRAFT" ||
      tournament.status === "REGISTRATION_OPEN";

    if (isPreStartAdminOnly && !adminRole) {
      return NextResponse.json(
        {
          error:
            "Apenas administradores podem enviar mensagens neste chat até que o torneio inicie.",
        },
        { status: 403 }
      );
    }

    if (!adminRole && !eligiblePlayerIds.has(session.player.id)) {
      return NextResponse.json(
        {
          error:
            "Apenas jogadores inscritos (Solo ou Esquadrão) e administradores podem interagir neste chat.",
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
      isSystem: false,
      content: parsed.data.content,
      mentionedPlayerIds,
    });

    await Promise.all([
      touchPlayerActivity(session.player.id),
      touchTournamentActivity(tournament.id, tournament.leagueId),
    ]);

    return NextResponse.json({ ok: true, id: created.id }, { status: 201 });
  } catch (err) {
    console.error("Erro em POST /api/tournaments/[slug]/chat:", err);
    return NextResponse.json(
      { error: "Erro interno ao enviar mensagem." },
      { status: 500 }
    );
  }
}