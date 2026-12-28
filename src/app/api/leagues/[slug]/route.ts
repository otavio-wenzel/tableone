import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import {
  awardLeaguePodium,
  getLeagueAdminRole,
  recalculateLeagueStandings,
} from "@/lib/leagues";
import { getBestAwardByPlayerIds } from "@/lib/awards";

const actionSchema = z.object({
  action: z.enum(["recalculate_standings", "award_podium"]),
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

    const [tournamentsRaw, standingsRaw] = await Promise.all([
      db.orm.public.Tournament.where({ leagueId: league.id }).all(),
      db.orm.public.LeagueStanding.where({ leagueId: league.id }).all(),
    ]);

    const tournaments = tournamentsRaw
      .filter((t) => !t.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const playerIds = standingsRaw
      .map((s) => s.playerId)
      .filter((id): id is string => Boolean(id));

    const teamIds = standingsRaw
      .map((s) => s.teamId)
      .filter((id): id is string => Boolean(id));

    const [players, teams, bestAwards] = await Promise.all([
      playerIds.length > 0
        ? db.orm.public.Player.where((p) => p.id.in(playerIds)).all()
        : Promise.resolve([]),
      teamIds.length > 0
        ? db.orm.public.Team.where((t) => t.id.in(teamIds)).all()
        : Promise.resolve([]),
      getBestAwardByPlayerIds(playerIds),
    ]);

    const playerMap: Record<string, (typeof players)[number]> = {};
    for (const pl of players) playerMap[pl.id] = pl;

    const teamMap: Record<string, (typeof teams)[number]> = {};
    for (const tm of teams) teamMap[tm.id] = tm;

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
          displayName: pl?.displayNick ?? (tm ? `[${tm.tag}] ${tm.name}` : "Competidor"),
          profileNick: pl?.displayNick ?? null,
          bestAward: s.playerId ? (bestAwards[s.playerId] ?? null) : null,
          points: s.points,
          wins: s.wins,
          losses: s.losses,
          draws: s.draws,
          tournamentsPlayed: s.tournamentsPlayed,
        };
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
      },
      standings,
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

    const role = await getLeagueAdminRole(league.id, session.user.id);
    if (!role) {
      return NextResponse.json(
        { error: "Apenas administradores da liga podem executar esta ação." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
    }

    if (parsed.data.action === "recalculate_standings") {
      const res = await recalculateLeagueStandings(league.id);
      return NextResponse.json({
        ok: true,
        message: `Ranking da liga atualizado (${res.count} competidor(es) ranqueados).`,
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