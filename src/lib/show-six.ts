import { db } from "@/prisma/db";
import { z } from "zod";
import {
  isSpeciesEligibleForFormat,
  type BattleFormatCode,
} from "./battle-formats";

export const showSixSlotSchema = z.object({
  slot: z.number().int().min(1).max(6),
  speciesId: z.string().min(1),
  isShadow: z.boolean().default(false),
  fastMoveId: z.string().min(1),
  chargedMove1Id: z.string().min(1),
  chargedMove2Id: z.string().min(1).nullable().optional(),
  // chargedMove3Id NÃO existe no input: é 100% responsabilidade do servidor
});

export const showSixSubmissionSchema = z
  .array(showSixSlotSchema)
  .length(6, "O time Show 6 deve conter exatamente 6 Pokémon.");

export type ShowSixInput = z.infer<typeof showSixSubmissionSchema>;

export interface ResolvedShowSixSlot {
  slot: number;
  speciesId: string;
  isShadow: boolean;
  fastMoveId: string;
  chargedMove1Id: string;
  chargedMove2Id: string | null;
  chargedMove3Id: string | null;
  movesetKey: string;
}

export interface ShowSixValidationOptions {
  enforceSpeciesClause?: boolean;
  allowMegas?: boolean;
  maxMegasPerTeam?: number;
  battleFormat?: BattleFormatCode;
  allowedTags?: readonly string[];
  bannedTags?: readonly string[];
}

export function getAllowedChargedMoves(
  baseChargedMoveIds: readonly string[],
  shadowEligible: boolean,
  isShadow: boolean,
  isMega: boolean
): Set<string> {
  const allowed = new Set(baseChargedMoveIds);

  if (!isMega && shadowEligible) {
    if (isShadow) {
      allowed.add("FRUSTRATION");
      allowed.delete("RETURN");
    } else {
      // Regra silenciosa de purificado: libera Return sem exibir flag na UI
      allowed.add("RETURN");
      allowed.delete("FRUSTRATION");
    }
  }

  return allowed;
}

export function buildMovesetKey(
  fastMoveId: string,
  chargedMove1Id: string,
  chargedMove2Id?: string | null,
  chargedMove3Id?: string | null
): string {
  const charged = [chargedMove1Id, chargedMove2Id]
    .filter((m): m is string => Boolean(m))
    .sort();

  const base = `${fastMoveId}|${charged.join("+")}`;
  return chargedMove3Id ? `${base}|MEGA:${chargedMove3Id}` : base;
}

export async function validateShowSixTeam(
  rawInput: unknown,
  options: ShowSixValidationOptions = {},
  battleFormat?: BattleFormatCode,
  allowedTags?: readonly string[],
  bannedTags?: readonly string[]
) {
  const {
    enforceSpeciesClause = true,
    allowMegas = false,
    maxMegasPerTeam = 0,
  } = options;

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
  const resolved: ResolvedShowSixSlot[] = [];
  let megaCount = 0;

  for (const entry of team) {
    const species = speciesMap.get(entry.speciesId);
    if (!species) {
      errors.push(`Slot ${entry.slot}: Pokémon "${entry.speciesId}" inválido.`);
      continue;
    }

    if (
      options.battleFormat &&
      !isSpeciesEligibleForFormat(
        {
          types: species.types,
          tags: species.tags,
          isMega: species.isMega,
        },
        options.battleFormat,
        options.allowedTags ?? [],
        options.bannedTags ?? []
      )
    ) {
      errors.push(
        `Slot ${entry.slot}: ${species.name} não é permitido nas regras do meta selecionado.`
      );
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

    if (species.isMega) {
      megaCount++;
      if (!allowMegas) {
        errors.push(
          `Slot ${entry.slot}: ${species.name} não é permitido (Megas desativadas neste torneio).`
        );
      }
      if (entry.isShadow) {
        errors.push(
          `Slot ${entry.slot}: Pokémon Megaevoluídos não podem ser Shadow.`
        );
      }
    } else if (entry.isShadow && !species.shadowEligible) {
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
      entry.isShadow,
      species.isMega
    );

    if (!allowedCharged.has(entry.chargedMove1Id)) {
      errors.push(
        `Slot ${entry.slot}: Charged Move 1 "${entry.chargedMove1Id}" inválido para ${species.name}.`
      );
    }

    const chargedMove2Id = entry.chargedMove2Id ?? null;
    if (chargedMove2Id) {
      if (chargedMove2Id === entry.chargedMove1Id) {
        errors.push(
          `Slot ${entry.slot}: os dois golpes carregados não podem ser iguais.`
        );
      } else if (!allowedCharged.has(chargedMove2Id)) {
        errors.push(
          `Slot ${entry.slot}: Charged Move 2 "${chargedMove2Id}" inválido para ${species.name}.`
        );
      }
    }

    // 3º golpe atribuído 100% pelo servidor quando for Mega
    const chargedMove3Id = species.isMega ? (species.megaChargedMoveId ?? null) : null;

    resolved.push({
      slot: entry.slot,
      speciesId: entry.speciesId,
      isShadow: species.isMega ? false : entry.isShadow,
      fastMoveId: entry.fastMoveId,
      chargedMove1Id: entry.chargedMove1Id,
      chargedMove2Id,
      chargedMove3Id,
      movesetKey: buildMovesetKey(
        entry.fastMoveId,
        entry.chargedMove1Id,
        chargedMove2Id,
        chargedMove3Id
      ),
    });
  }

  if (allowMegas && megaCount > maxMegasPerTeam) {
    errors.push(
      `Limite de Megaevoluções excedido: máximo permitido é ${maxMegasPerTeam} por time.`
    );
  }

  if (errors.length > 0) {
    return { ok: false as const, errors };
  }

  return { ok: true as const, data: resolved };
}