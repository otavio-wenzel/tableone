import { db } from "../src/prisma/db";

const PVPOKE_GAMEMASTER_URL =
  "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/gamemaster.json";

interface PvPokeMove {
  moveId: string;
  name: string;
  type: string;
  energyGain?: number;
  energy?: number;
}

interface PvPokePokemon {
  dex: number;
  speciesId: string;
  speciesName: string;
  types: string[];
  fastMoves: string[];
  chargedMoves: string[];
  tags?: string[];
}

const REGIONAL_TAGS = new Set(["alolan", "galarian", "hisuian", "paldean"]);

async function syncGameMaster() {
  console.log("Baixando gamemaster.json do PvPoke...");
  const response = await fetch(PVPOKE_GAMEMASTER_URL);
  if (!response.ok) {
    throw new Error(`Falha ao baixar GameMaster: HTTP ${response.status}`);
  }

  const data: { moves: PvPokeMove[]; pokemon: PvPokePokemon[] } =
    await response.json();

  // 1. Sincronizar Golpes
  console.log(`Processando ${data.moves.length} golpes...`);
  for (const move of data.moves) {
    const category = (move.energyGain ?? 0) > 0 ? "FAST" : "CHARGED";

    await db.orm.public.PokemonMove.upsert({
      create: {
        id: move.moveId,
        name: move.name,
        type: move.type,
        category,
        isActive: true,
      },
      update: {
        name: move.name,
        type: move.type,
        category,
        isActive: true,
      },
      conflictOn: ["id"],
    });
  }

  // Descobre quais espécies possuem forma Shadow publicada
  const shadowBaseIds = new Set<string>();
  for (const p of data.pokemon) {
    if (p.speciesId.endsWith("_shadow")) {
      shadowBaseIds.add(p.speciesId.replace(/_shadow$/, ""));
    }
  }

  // 2. Sincronizar Espécies (normais + regionais, Shadow consolidado na flag)
  const validPokemon = data.pokemon.filter((p) => {
    const tags = p.tags ?? [];
    if (tags.includes("shadow") || p.speciesId.endsWith("_shadow")) return false;
    if (tags.includes("mega") || tags.includes("duplicate")) return false;
    return true;
  });

  console.log(`Processando ${validPokemon.length} espécies...`);

  for (const p of validPokemon) {
    const tags = p.tags ?? [];
    const isRegional = tags.some((t) => REGIONAL_TAGS.has(t));
    const shadowEligible =
      tags.includes("shadoweligible") || shadowBaseIds.has(p.speciesId);

    const spriteUrl = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${p.dex}.png`;
    const types = p.types.filter((t) => t !== "none");

    await db.orm.public.PokemonSpecies.upsert({
      create: {
        id: p.speciesId,
        dex: p.dex,
        name: p.speciesName,
        types,
        isRegional,
        shadowEligible,
        fastMoveIds: p.fastMoves,
        chargedMoveIds: p.chargedMoves,
        spriteUrl,
        isActive: true,
      },
      update: {
        dex: p.dex,
        name: p.speciesName,
        types,
        isRegional,
        shadowEligible,
        fastMoveIds: p.fastMoves,
        chargedMoveIds: p.chargedMoves,
        spriteUrl,
        isActive: true,
      },
      conflictOn: ["id"],
    });
  }

  console.log("Sync concluído com sucesso!");
}

syncGameMaster()
  .catch((err) => {
    console.error("Erro no sync:", err);
    process.exit(1);
  })
  .finally(() => db.close());