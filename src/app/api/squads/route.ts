import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { isValidCountryInput, normalizeCountryCode } from "@/lib/countries";

const createTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "O nome da equipe deve ter pelo menos 3 caracteres.")
    .max(50, "O nome da equipe pode ter no máximo 50 caracteres."),
  tag: z
    .string()
    .trim()
    .min(2, "A TAG deve ter entre 2 e 5 caracteres.")
    .max(5, "A TAG deve ter entre 2 e 5 caracteres.")
    .regex(/^[a-zA-Z0-9]+$/, "Use apenas letras e números na TAG."),
  logoUrl: z.string().url("Informe uma URL válida para o escudo.").nullable().optional(),
  description: z.string().trim().max(400).nullable().optional(),
  countryCode: z
    .string()
    .trim()
    .max(10)
    .nullable()
    .optional()
    .refine((v) => isValidCountryInput(v), "Selecione um país válido."),
});

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const captainOnly = url.searchParams.get("captain") === "1";

    const session = await getCurrentUser();
    const [allTeams, allMembers] = await Promise.all([
      db.orm.public.Team.all(),
      db.orm.public.TeamMember.all(),
    ]);

    const activeTeams = allTeams.filter((t) => !t.deletedAt);
    const teamById: Record<string, (typeof activeTeams)[number]> = {};
    for (const t of activeTeams) teamById[t.id] = t;

    const acceptedCountByTeam: Record<string, number> = {};
    const myCaptainTeamIds = new Set<string>();
    const pendingInvites: Array<{
      inviteId: string;
      teamId: string;
      teamName: string;
      teamTag: string;
      joinedAt: Date;
    }> = [];

    for (const m of allMembers) {
      if (m.status === "ACCEPTED") {
        acceptedCountByTeam[m.teamId] =
          (acceptedCountByTeam[m.teamId] ?? 0) + 1;
        if (
          session &&
          m.playerId === session.player.id &&
          (m.isCaptain || m.role === "MASTER" || m.role === "ADMIN")
        ) {
          myCaptainTeamIds.add(m.teamId);
        }
      } else if (
        session &&
        m.playerId === session.player.id &&
        m.status === "PENDING"
      ) {
        const tm = teamById[m.teamId];
        if (tm) {
          pendingInvites.push({
            inviteId: m.id,
            teamId: tm.id,
            teamName: tm.name,
            teamTag: tm.tag,
            joinedAt: m.joinedAt,
          });
        }
      }
    }

    const filteredTeams = captainOnly
      ? activeTeams.filter((t) => myCaptainTeamIds.has(t.id))
      : activeTeams;

    // Quando captain=1, inclui também a lista de membros aceitos para facilitar a inscrição no torneio
    let membersByTeam: Record<
      string,
      Array<{
        playerId: string;
        displayNick: string;
        role: string;
        isCaptain: boolean;
      }>
    > = {};

    if (captainOnly && filteredTeams.length > 0) {
      const fIds = new Set(filteredTeams.map((t) => t.id));
      const relevantMembers = allMembers.filter(
        (m) => m.status === "ACCEPTED" && fIds.has(m.teamId)
      );
      const pIds = [...new Set(relevantMembers.map((m) => m.playerId))];
      const players =
        pIds.length > 0
          ? await db.orm.public.Player.where((p) => p.id.in(pIds)).all()
          : [];
      const nickById: Record<string, string> = {};
      for (const pl of players) nickById[pl.id] = pl.displayNick;

      for (const m of relevantMembers) {
        if (!membersByTeam[m.teamId]) membersByTeam[m.teamId] = [];
        membersByTeam[m.teamId].push({
          playerId: m.playerId,
          displayNick: nickById[m.playerId] ?? "Treinador",
          role: m.role,
          isCaptain: m.isCaptain,
        });
      }
    }

    return NextResponse.json({
      teams: filteredTeams
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((t) => ({
          id: t.id,
          name: t.name,
          tag: t.tag,
          logoUrl: t.logoUrl,
          memberCount: acceptedCountByTeam[t.id] ?? 0,
          isMyCaptainTeam: myCaptainTeamIds.has(t.id),
          members: captainOnly ? (membersByTeam[t.id] ?? []) : undefined,
        })),
      pendingInvites,
    });
  } catch (err) {
    console.error("Erro em GET /api/squads:", err);
    return NextResponse.json(
      { error: "Erro ao listar equipes." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para criar uma equipe." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const parsed = createTeamSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    const upperTag = parsed.data.tag.toUpperCase();
    const existing = await db.orm.public.Team.where({ tag: upperTag }).first();
    if (existing) {
      return NextResponse.json(
        { error: `A TAG ${upperTag} já está em uso por outro esquadrão.` },
        { status: 409 }
      );
    }

    const created = await db.orm.public.Team.create({
      name: parsed.data.name,
      tag: upperTag,
      logoUrl: parsed.data.logoUrl ?? null,
      description: parsed.data.description || null,
      countryCode: normalizeCountryCode(parsed.data.countryCode) ?? null,
    });

    await db.orm.public.TeamMember.create({
        teamId: created.id,
        playerId: session.player.id,
        role: "MASTER",
        isCaptain: true,
        status: "ACCEPTED",
    });

    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "TEAM",
      entityId: created.id,
      action: "CREATE_TEAM",
      payload: { name: created.name, tag: created.tag },
    });

    return NextResponse.json(
      { team: { id: created.id, name: created.name, tag: created.tag } },
      { status: 201 }
    );
  } catch (err) {
    console.error("Erro em POST /api/squads:", err);
    return NextResponse.json(
      { error: "Erro interno ao criar equipe." },
      { status: 500 }
    );
  }
}