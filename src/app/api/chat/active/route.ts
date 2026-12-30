import { NextResponse } from "next/server";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";

const ACTIVE_CHAT_STATUSES = new Set([
  "DRAFT",
  "REGISTRATION_OPEN",
  "IN_PROGRESS",
]);

export async function GET() {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ chats: [] });
    }

    const [soloParticipations, rosterRows, adminRows] = await Promise.all([
      db.orm.public.Participant.where({ playerId: session.player.id }).all(),
      db.orm.public.TournamentRoster
        .where({ playerId: session.player.id })
        .all(),
      db.orm.public.TournamentAdmin
        .where({ userId: session.user.id })
        .all(),
    ]);

    const rosterParticipantIds = [
      ...new Set(rosterRows.map((r) => r.participantId)),
    ];
    const teamParticipations =
      rosterParticipantIds.length > 0
        ? await db.orm.public.Participant
            .where((p) => p.id.in(rosterParticipantIds))
            .all()
        : [];

    const adminTournamentSet = new Set(adminRows.map((a) => a.tournamentId));
    const candidateIds = [
      ...new Set([
        ...soloParticipations
          .filter((p) => !p.disqualified && !p.dropped)
          .map((p) => p.tournamentId),
        ...teamParticipations
          .filter((p) => !p.disqualified && !p.dropped)
          .map((p) => p.tournamentId),
        ...adminRows.map((a) => a.tournamentId),
      ]),
    ];

    if (candidateIds.length === 0) {
      return NextResponse.json({ chats: [] });
    }

    const now = new Date();
    const tournamentsRaw = await db.orm.public.Tournament
      .where((t) => t.id.in(candidateIds))
      .all();

    const activeTournaments = tournamentsRaw.filter(
      (t) =>
        !t.deletedAt &&
        t.chatEnabled &&
        ACTIVE_CHAT_STATUSES.has(t.status) &&
        (t.chatExpiresAt === null || t.chatExpiresAt > now)
    );

    if (activeTournaments.length === 0) {
      return NextResponse.json({ chats: [] });
    }

    const activeIds = activeTournaments.map((t) => t.id);
    const messagesRaw = await db.orm.public.TournamentChatMessage
      .where((m) => m.tournamentId.in(activeIds))
      .all();

    const latestByTournament = new Map<
      string,
      (typeof messagesRaw)[number]
    >();
    const countByTournament = new Map<string, number>();

    for (const m of messagesRaw) {
      countByTournament.set(
        m.tournamentId,
        (countByTournament.get(m.tournamentId) ?? 0) + 1
      );
      const prev = latestByTournament.get(m.tournamentId);
      if (!prev || m.createdAt.getTime() > prev.createdAt.getTime()) {
        latestByTournament.set(m.tournamentId, m);
      }
    }

    const chats = activeTournaments
      .map((t) => {
        const last = latestByTournament.get(t.id) ?? null;
        return {
          tournamentId: t.id,
          slug: t.slug,
          name: t.name,
          status: t.status,
          isAdmin: adminTournamentSet.has(t.id),
          messageCount: countByTournament.get(t.id) ?? 0,
          lastMessageAt: last ? last.createdAt.toISOString() : null,
          lastMessageSenderId: last ? last.playerId : null,
          lastMessagePreview: last ? last.content.slice(0, 60) : null,
        };
      })
      .sort((a, b) => {
        const tA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
        const tB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
        return tB - tA || a.name.localeCompare(b.name, "pt-BR");
      });

    return NextResponse.json({
      myPlayerId: session.player.id,
      chats,
    });
  } catch (err) {
    console.error("Erro em GET /api/chat/active:", err);
    return NextResponse.json(
      { error: "Erro ao listar chats ativos." },
      { status: 500 }
    );
  }
}