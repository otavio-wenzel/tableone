import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { slugifyName } from "@/lib/tournament-constants";
import { isValidCountryInput, normalizeCountryCode } from "@/lib/countries";

const createLeagueSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "O nome da liga deve ter pelo menos 3 caracteres.")
    .max(80, "O nome da liga pode ter no máximo 80 caracteres."),
  description: z.string().trim().max(400).nullable().optional(),
  countryCode: z
  .string()
  .trim()
  .max(10)
  .nullable()
  .optional()
  .refine((v) => isValidCountryInput(v), "Selecione um país válido."),
  region: z.string().trim().max(60).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const mineOnly = url.searchParams.get("mine") === "1";

    const session = await getCurrentUser();
    let allowedLeagueIds: Set<string> | null = null;

    if (mineOnly) {
      if (!session) {
        return NextResponse.json({ leagues: [] });
      }
      const adminRows = await db.orm.public.LeagueAdmin
        .where({ userId: session.user.id })
        .all();
      allowedLeagueIds = new Set(adminRows.map((a) => a.leagueId));
      if (allowedLeagueIds.size === 0) {
        return NextResponse.json({ leagues: [] });
      }
    }

    const allLeagues = await db.orm.public.League.all();
    const active = allLeagues
      .filter(
        (l) =>
          !l.deletedAt &&
          (allowedLeagueIds === null || allowedLeagueIds.has(l.id))
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    if (active.length === 0) {
      return NextResponse.json({ leagues: [] });
    }

    const ids = active.map((l) => l.id);
    const [tournaments, standings] = await Promise.all([
      db.orm.public.Tournament.where((t) => t.leagueId.in(ids)).all(),
      db.orm.public.LeagueStanding.where((s) => s.leagueId.in(ids)).all(),
    ]);

    const tCount: Record<string, number> = {};
    for (const t of tournaments) {
      if (t.deletedAt || !t.leagueId) continue;
      tCount[t.leagueId] = (tCount[t.leagueId] ?? 0) + 1;
    }

    const sCount: Record<string, number> = {};
    for (const s of standings) {
      sCount[s.leagueId] = (sCount[s.leagueId] ?? 0) + 1;
    }

    return NextResponse.json({
      leagues: active.map((l) => ({
        id: l.id,
        name: l.name,
        slug: l.slug,
        description: l.description,
        countryCode: l.countryCode,
        region: l.region,
        tournamentCount: tCount[l.id] ?? 0,
        rankedPlayersCount: sCount[l.id] ?? 0,
        createdAt: l.createdAt,
      })),
    });
  } catch (err) {
    console.error("Erro em GET /api/leagues:", err);
    return NextResponse.json(
      { error: "Erro ao listar ligas." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para criar uma liga." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const parsed = createLeagueSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    const slug = slugifyName(parsed.data.name);

    const created = await db.orm.public.League.create({
      name: parsed.data.name,
      slug,
      description: parsed.data.description || null,
      countryCode: normalizeCountryCode(parsed.data.countryCode) ?? null,
      region: parsed.data.region || null,
    });

    await db.orm.public.LeagueAdmin.create({
      leagueId: created.id,
      userId: session.user.id,
      role: "MASTER",
    });

    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "LEAGUE",
      entityId: created.id,
      action: "CREATE_LEAGUE",
      payload: { name: created.name, slug: created.slug },
    });

    return NextResponse.json(
      { league: { id: created.id, slug: created.slug, name: created.name } },
      { status: 201 }
    );
  } catch (err) {
    console.error("Erro em POST /api/leagues:", err);
    return NextResponse.json(
      { error: "Erro interno ao criar liga." },
      { status: 500 }
    );
  }
}