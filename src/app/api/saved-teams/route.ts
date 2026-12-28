import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { validateShowSixTeam } from "@/lib/show-six";
import { getSavedTeamLockInfo } from "@/lib/saved-teams";
import { BATTLE_FORMATS, VALID_CUP_TAG_SET, getFormatMegaRules } from "@/lib/battle-formats";

const createSavedTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Dê um nome com pelo menos 2 caracteres ao time.")
    .max(60, "O nome do time pode ter no máximo 60 caracteres."),
  battleFormat: z.enum(BATTLE_FORMATS).default("GREAT"),
  allowedTags: z.array(z.string()).max(30).default([]),
  bannedTags: z.array(z.string()).max(30).default([]),
  team: z.unknown(),
});

export async function GET() {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para acessar seus times salvos." },
        { status: 401 }
      );
    }

    const teams = await db.orm.public.SavedShowSix
      .where({ playerId: session.player.id })
      .all();

    if (teams.length === 0) {
      return NextResponse.json({ teams: [] });
    }

    const teamIds = teams.map((t) => t.id);
    const allSlots = await db.orm.public.SavedShowSixPokemon
      .where((p) => p.savedShowSixId.in(teamIds))
      .all();

    const slotsByTeam = new Map<string, typeof allSlots>();
    for (const slot of allSlots) {
      const list = slotsByTeam.get(slot.savedShowSixId) ?? [];
      list.push(slot);
      slotsByTeam.set(slot.savedShowSixId, list);
    }

    const lockResults = await Promise.all(
      teams.map(async (t) => [t.id, await getSavedTeamLockInfo(t.id)] as const)
    );
    const lockMap = new Map(lockResults);

    const payload = teams
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .map((t) => {
        const lock = lockMap.get(t.id);
        const pokemon = (slotsByTeam.get(t.id) ?? [])
          .sort((a, b) => a.slot - b.slot)
          .map((p) => ({
            slot: p.slot,
            speciesId: p.speciesId,
            isShadow: p.isShadow,
            fastMoveId: p.fastMoveId,
            chargedMove1Id: p.chargedMove1Id,
            chargedMove2Id: p.chargedMove2Id,
            chargedMove3Id: p.chargedMove3Id,
            movesetKey: p.movesetKey,
          }));

        return {
          id: t.id,
          name: t.name,
          battleFormat: t.battleFormat,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
          isLocked: lock?.isLocked ?? false,
          lockedByTournaments: lock?.lockedByTournaments ?? [],
          pokemon,
          allowedTags: [...t.allowedTags],
          bannedTags: [...t.bannedTags],
        };
      });

    return NextResponse.json({ teams: payload });
  } catch (err) {
    console.error("Erro em GET /api/saved-teams:", err);
    return NextResponse.json(
      { error: "Erro ao listar times salvos." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para salvar um time." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const parsed = createSavedTeamSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { errors: [parsed.error.issues[0]?.message ?? "Dados inválidos."] },
        { status: 400 }
      );
    }

    const allowedTags =
      parsed.data.battleFormat === "LIMITED_CUP"
        ? [...new Set(parsed.data.allowedTags.filter((t) => VALID_CUP_TAG_SET.has(t)))]
        : [];
    const bannedTags =
      parsed.data.battleFormat === "LIMITED_CUP"
        ? [...new Set(parsed.data.bannedTags.filter((t) => VALID_CUP_TAG_SET.has(t)))]
        : [];

    const megaRules = getFormatMegaRules(parsed.data.battleFormat, bannedTags);

    const validation = await validateShowSixTeam(parsed.data.team, {
      enforceSpeciesClause: true,
      allowMegas: megaRules.allowMegas,
      maxMegasPerTeam: megaRules.maxMegasPerTeam,
      battleFormat: parsed.data.battleFormat,
      allowedTags,
      bannedTags,
    });

    if (!validation.ok) {
      return NextResponse.json(
        { errors: validation.errors },
        { status: 422 }
      );
    }

    const created = await db.orm.public.SavedShowSix.create({
      playerId: session.player.id,
      name: parsed.data.name,
      battleFormat: parsed.data.battleFormat,
      allowedTags,
      bannedTags,
    });

    await db.orm.public.SavedShowSixPokemon.createAll(
      validation.data.map((s) => ({
        savedShowSixId: created.id,
        slot: s.slot,
        speciesId: s.speciesId,
        isShadow: s.isShadow,
        fastMoveId: s.fastMoveId,
        chargedMove1Id: s.chargedMove1Id,
        chargedMove2Id: s.chargedMove2Id,
        chargedMove3Id: s.chargedMove3Id,
        movesetKey: s.movesetKey,
      }))
    );

    return NextResponse.json(
      {
        team: {
          id: created.id,
          name: created.name,
          battleFormat: created.battleFormat,
          pokemon: validation.data,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Erro em POST /api/saved-teams:", err);
    return NextResponse.json(
      { errors: ["Erro interno ao salvar o time."] },
      { status: 500 }
    );
  }
}