import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { validateShowSixTeam, type ResolvedShowSixSlot } from "@/lib/show-six";
import {
  getSavedTeamLockInfo,
  replaceShowSixEntryPokemon,
} from "@/lib/teams";
import {
  BATTLE_FORMATS,
  VALID_CUP_TAG_SET,
  getFormatMegaRules,
} from "@/lib/battle-formats";

const updateSavedTeamSchema = z.object({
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

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { errors: ["Faça login para editar este time."] },
        { status: 401 }
      );
    }

    const { id } = await context.params;
    const existing = await db.orm.public.SavedShowSix
      .where({ id, playerId: session.player.id })
      .first();

    if (!existing) {
      return NextResponse.json(
        { errors: ["Time salvo não encontrado."] },
        { status: 404 }
      );
    }

    const lockInfo = await getSavedTeamLockInfo(existing.id);
    if (lockInfo.isLocked) {
      const names = lockInfo.lockedByTournaments.map((t) => t.name).join(", ");
      return NextResponse.json(
        {
          code: "TEAM_LOCKED_IN_ACTIVE_TOURNAMENT",
          errors: [
            `Este time está travado em torneio ativo (${names}) e não pode ser editado. Use "Duplicar" para criar uma cópia editável.`,
          ],
        },
        { status: 409 }
      );
    }

    const body = await request.json();
    const parsed = updateSavedTeamSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { errors: [parsed.error.issues[0]?.message ?? "Dados inválidos."] },
        { status: 400 }
      );
    }

    const allowedTags =
      parsed.data.battleFormat === "LIMITED_CUP"
        ? [
            ...new Set(
              parsed.data.allowedTags.filter((t) => VALID_CUP_TAG_SET.has(t))
            ),
          ]
        : [];
    const bannedTags =
      parsed.data.battleFormat === "LIMITED_CUP"
        ? [
            ...new Set(
              parsed.data.bannedTags.filter((t) => VALID_CUP_TAG_SET.has(t))
            ),
          ]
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

    // Revalida o novo time contra TODOS os torneios abertos onde ele já está inscrito
    const validatedOpenSyncs: Array<{
      entryId: string;
      slots: ResolvedShowSixSlot[];
    }> = [];

    for (const openEntry of lockInfo.openEntriesToSync) {
      const entryValidation = await validateShowSixTeam(parsed.data.team, {
        enforceSpeciesClause: true,
        allowMegas: openEntry.allowMegas,
        maxMegasPerTeam: openEntry.maxMegasPerTeam,
        battleFormat: openEntry.battleFormat,
        allowedTags: openEntry.allowedTags,
        bannedTags: openEntry.bannedTags,
      });

      if (!entryValidation.ok) {
        return NextResponse.json(
          {
            errors: [
              `Este time está inscrito no torneio "${openEntry.tournamentName}" e a alteração viola as regras dele: ${entryValidation.errors[0]} (Use "Duplicar" para criar um time separado.)`,
            ],
          },
          { status: 422 }
        );
      }

      validatedOpenSyncs.push({
        entryId: openEntry.entryId,
        slots: entryValidation.data,
      });
    }

    await db.orm.public.SavedShowSix
      .where({ id: existing.id })
      .updateFirst({
        name: parsed.data.name,
        battleFormat: parsed.data.battleFormat,
        allowedTags,
        bannedTags,
      });

    await db.orm.public.SavedShowSixPokemon
      .where({ savedShowSixId: existing.id })
      .deleteAll();

    await db.orm.public.SavedShowSixPokemon.createAll(
      validation.data.map((s) => ({
        savedShowSixId: existing.id,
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

    for (const sync of validatedOpenSyncs) {
      await replaceShowSixEntryPokemon(sync.entryId, sync.slots);
    }

    return NextResponse.json({
      ok: true,
      team: {
        id: existing.id,
        name: parsed.data.name,
        battleFormat: parsed.data.battleFormat,
        allowedTags,
        bannedTags,
        pokemon: validation.data,
      },
    });
  } catch (err) {
    console.error("Erro em PUT /api/teams/[id]:", err);
    return NextResponse.json(
      { errors: ["Erro interno ao atualizar o time."] },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para excluir este time." },
        { status: 401 }
      );
    }

    const { id } = await context.params;
    const existing = await db.orm.public.SavedShowSix
      .where({ id, playerId: session.player.id })
      .first();

    if (!existing) {
      return NextResponse.json(
        { error: "Time salvo não encontrado." },
        { status: 404 }
      );
    }

    const lockInfo = await getSavedTeamLockInfo(existing.id);
    if (lockInfo.isLocked) {
      const names = lockInfo.lockedByTournaments.map((t) => t.name).join(", ");
      return NextResponse.json(
        {
          error: `Este time está em uso em torneio ativo (${names}) e não pode ser excluído até o fim do torneio.`,
        },
        { status: 409 }
      );
    }

    await db.orm.public.SavedShowSix.where({ id: existing.id }).deleteFirst();

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erro em DELETE /api/teams/[id]:", err);
    return NextResponse.json(
      { error: "Erro interno ao excluir o time." },
      { status: 500 }
    );
  }
}