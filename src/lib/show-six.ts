import { db } from "@/prisma/db";
import { z } from "zod";

export const showSixSlotSchema = z.object({
  slot: z.number().int().min(1).max(6),
  speciesId: z.string().min(1),
  isShadow: z.boolean().default(false),
  fastMoveId: z.string().min(1),
  chargedMove1Id: z.string().min(1),
  chargedMove2Id: z.string().min(1).nullable().optional(),
});

export const showSixSubmissionSchema = z
  .array(showSixSlotSchema)
  .length(6, "O time Show 6 deve conter exatamente 6 Pokémon.");

export type ShowSixInput = z.infer<typeof showSixSubmissionSchema>;

export function getAllowedChargedMoves(
  baseChargedMoveIds: string[],
  shadowEligible: boolean,
  isShadow: boolean
): Set<string> {
  const allowed = new Set(baseChargedMoveIds);

  if (shadowEligible) {
    if (isShadow) {
      allowed.add("FRUSTRATION");
      allowed.delete("RETURN");
    } else {
      // Regra silenciosa de purificado: libera Return sem exigir flag visual
      allowed.add("RETURN");
      allowed.delete("FRUSTRATION");
    }
  }

  return allowed;
}

export async function validateShowSixTeam(
  rawInput: unknown,
  enforceSpeciesClause = true
) {
  const parsed = showSixSubmissionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      errors: parsed.error.issues.map((i) => i.message),
    };
  }

  const team = parsed.data;
  const errors: string[] = [];

  const slots = new Set(team.map((p) => p.slot));
  if (slots.size !== 6) {
    errors.push("Os slots devem ser numerados de 1 a 6 sem duplicidade.");
  }

  const speciesIds = [...new Set(team.map((p) => p.speciesId))];
  const speciesList = await db.orm.public.PokemonSpecies
    .where((s) => s.id.in(speciesIds))
    .where({ isActive: true })
    .all();

  const speciesMap = new Map(speciesList.map((s) => [s.id, s]));
  const seenDexNumbers = new Set<number>();

  for (const entry of team) {
    const species = speciesMap.get(entry.speciesId);
    if (!species) {
      errors.push(`Slot ${entry.slot}: Pokémon "${entry.speciesId}" inválido.`);
      continue;
    }

    if (enforceSpeciesClause) {
      if (seenDexNumbers.has(species.dex)) {
        errors.push(
          `Slot ${entry.slot}: ${species.name} repete espécie já escolhida.`
        );
      }
      seenDexNumbers.add(species.dex);
    }

    if (entry.isShadow && !species.shadowEligible) {
      errors.push(
        `Slot ${entry.slot}: ${species.name} não possui forma Shadow liberada.`
      );
    }

    if (!species.fastMoveIds.includes(entry.fastMoveId)) {
      errors.push(
        `Slot ${entry.slot}: Fast Move "${entry.fastMoveId}" inválido para ${species.name}.`
      );
    }

    const allowedCharged = getAllowedChargedMoves(
      species.chargedMoveIds,
      species.shadowEligible,
      entry.isShadow
    );

    if (!allowedCharged.has(entry.chargedMove1Id)) {
      errors.push(
        `Slot ${entry.slot}: Charged Move 1 "${entry.chargedMove1Id}" inválido para ${species.name}.`
      );
    }

    if (entry.chargedMove2Id) {
      if (entry.chargedMove2Id === entry.chargedMove1Id) {
        errors.push(
          `Slot ${entry.slot}: os dois golpes carregados não podem ser iguais.`
        );
      } else if (!allowedCharged.has(entry.chargedMove2Id)) {
        errors.push(
          `Slot ${entry.slot}: Charged Move 2 "${entry.chargedMove2Id}" inválido para ${species.name}.`
        );
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false as const, errors };
  }

  return { ok: true as const, data: team };
}