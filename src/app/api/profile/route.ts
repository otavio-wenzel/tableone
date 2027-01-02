import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { sanitizeFriendCode } from "@/lib/auth/nick";
import { isValidCountryInput, normalizeCountryCode } from "@/lib/countries";

const updateProfileSchema = z.object({
  friendCode: z.string().nullable().optional(),
  countryCode: z
    .string()
    .trim()
    .max(10)
    .nullable()
    .optional()
    .refine((v) => isValidCountryInput(v), "Selecione um país válido."),
  region: z.string().trim().max(50).nullable().optional(),
  showPrimarySquadTag: z.boolean().optional(),
  primarySquadId: z.string().uuid().nullable().optional(),
});

export async function PATCH(request: Request) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const body = await request.json();
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const updateData: Record<string, unknown> = {};

    if (d.friendCode !== undefined) {
      if (!d.friendCode || d.friendCode.trim() === "") {
        updateData.friendCode = null;
      } else {
        const clean = sanitizeFriendCode(d.friendCode);
        if (!clean) {
          return NextResponse.json(
            { error: "O código de amizade deve conter exatamente 12 números." },
            { status: 400 }
          );
        }
        updateData.friendCode = clean;
      }
    }

    if (d.countryCode !== undefined) {
      updateData.countryCode = normalizeCountryCode(d.countryCode);
    }

    if (d.region !== undefined) {
      updateData.region = d.region || null;
    }

    if (
      d.showPrimarySquadTag !== undefined ||
      d.primarySquadId !== undefined
    ) {
      const currentPlayer = await db.orm.public.Player
        .where({ id: session.player.id })
        .first();

      const nextShow =
        d.showPrimarySquadTag !== undefined
          ? d.showPrimarySquadTag
          : Boolean(currentPlayer?.showPrimarySquadTag);

      let nextSquadId =
        d.primarySquadId !== undefined
          ? d.primarySquadId
          : (currentPlayer?.primarySquadId ?? null);

      const memberships = await db.orm.public.TeamMember
        .where({ playerId: session.player.id, status: "ACCEPTED" })
        .all();

      const teamIds = memberships.map((m) => m.teamId);
      const activeTeams =
        teamIds.length > 0
          ? (
              await db.orm.public.Team.where((t) => t.id.in(teamIds)).all()
            ).filter((t) => !t.deletedAt)
          : [];
      const activeTeamIdSet = new Set(activeTeams.map((t) => t.id));

      if (!nextShow) {
        updateData.showPrimarySquadTag = false;
        if (d.primarySquadId !== undefined) {
          updateData.primarySquadId =
            nextSquadId && activeTeamIdSet.has(nextSquadId)
              ? nextSquadId
              : null;
        }
      } else {
        if (activeTeams.length === 0) {
          return NextResponse.json(
            {
              error:
                "Você precisa fazer parte de pelo menos um esquadrão para exibir a tag.",
            },
            { status: 400 }
          );
        }

        if (activeTeams.length === 1) {
          nextSquadId = activeTeams[0].id;
        } else {
          if (!nextSquadId || !activeTeamIdSet.has(nextSquadId)) {
            return NextResponse.json(
              {
                error:
                  "Como você participa de mais de um esquadrão, selecione qual será seu esquadrão principal.",
              },
              { status: 400 }
            );
          }
        }

        updateData.showPrimarySquadTag = true;
        updateData.primarySquadId = nextSquadId;
      }
    }

    if (Object.keys(updateData).length > 0) {
      await db.orm.public.Player
        .where({ id: session.player.id })
        .updateFirst(updateData);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erro em PATCH /api/profile:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar perfil." },
      { status: 500 }
    );
  }
}