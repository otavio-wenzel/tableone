import { db } from "../src/prisma/db";

const PVPOKE_GAMEMASTER_URL =
  "https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/gamemaster.json";
const POKEAPI_LIST_URL = "https://pokeapi.co/api/v2/pokemon?limit=2500";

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
  extraChargedMoves?: string[];
  tags?: string[];
}

const REGIONAL_TAGS = new Set(["alolan", "galarian", "hisuian", "paldean"]);

const SPECIAL_POKEAPI_ALIASES: Record<string, string> = {
  cherrim_sunny: "cherrim-sunshine",
  necrozma_dusk_mane: "necrozma-dusk",
  necrozma_dawn_wings: "necrozma-dawn",
  zacian_crowned_sword: "zacian-crowned",
  zamazenta_crowned_shield: "zamazenta-crowned",
  calyrex_ice_rider: "calyrex-ice",
  calyrex_shadow_rider: "calyrex-shadow",
  tauros_paldean_combat: "tauros-paldea-combat-breed",
  tauros_paldean_blaze: "tauros-paldea-blaze-breed",
  tauros_paldean_aqua: "tauros-paldea-aqua-breed",
  hoopa_confined: "hoopa",
  zygarde: "zygarde-50",
  zygarde_10: "zygarde-10-power-construct",
  oinkologne_male: "oinkologne",
  indeedee_male: "indeedee-male",
  meowstic_male: "meowstic-male",
  basculegion_male: "basculegion-male",
};

async function loadPokeApiSpriteMap() {
  console.log("Baixando índice de formas da PokéAPI...");
  const res = await fetch(POKEAPI_LIST_URL);
  if (!res.ok) {
    console.warn("Não foi possível consultar a PokéAPI; usando fallback por dex.");
    return new Map<string, number>();
  }

  const json: { results: Array<{ name: string; url: string }> } = await res.json();
  const map = new Map<string, number>();

  for (const item of json.results) {
    const match = item.url.match(/\/pokemon\/(\d+)\/?$/);
    if (match) {
      map.set(item.name, Number(match[1]));
    }
  }

  return map;
}

function resolveSpriteId(
  speciesId: string,
  dex: number,
  pokeApiMap: Map<string, number>
): number {
  const alias = SPECIAL_POKEAPI_ALIASES[speciesId];
  if (alias && pokeApiMap.has(alias)) {
    return pokeApiMap.get(alias)!;
  }

  const normalized = speciesId
    .replace(/_alolan\b/g, "-alola")
    .replace(/_galarian\b/g, "-galar")
    .replace(/_hisuian\b/g, "-hisui")
    .replace(/_paldean\b/g, "-paldea")
    .replace(/_/g, "-");

  if (pokeApiMap.has(normalized)) {
    return pokeApiMap.get(normalized)!;
  }

  return dex;
}

async function syncGameMaster() {
  const [gmResponse, pokeApiMap] = await Promise.all([
    fetch(PVPOKE_GAMEMASTER_URL),
    loadPokeApiSpriteMap(),
  ]);

  if (!gmResponse.ok) {
    throw new Error(`Falha ao baixar GameMaster: HTTP ${gmResponse.status}`);
  }

  const data: { moves: PvPokeMove[]; pokemon: PvPokePokemon[] } =
    await gmResponse.json();

  // 1. Sincronizar todos os golpes do PvPoke (incluindo os golpes "+" das Megas)
  console.log(`Processando ${data.moves.length} golpes do PvPoke...`);
  const syncedMoveIds = new Set<string>();

  for (const move of data.moves) {
    const category = (move.energyGain ?? 0) > 0 ? "FAST" : "CHARGED";
    syncedMoveIds.add(move.moveId);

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

  const shadowBaseIds = new Set<string>();
  for (const p of data.pokemon) {
    if (p.speciesId.endsWith("_shadow")) {
      shadowBaseIds.add(p.speciesId.replace(/_shadow$/, ""));
    }
  }

  // 2. Sincronizar espécies (normais, regionais e Megas com extraChargedMoves automático)
  const validPokemon = data.pokemon.filter((p) => {
    const tags = p.tags ?? [];
    if (tags.includes("shadow") || p.speciesId.endsWith("_shadow")) return false;
    if (tags.includes("duplicate") || tags.includes("duplicateeuic")) return false;
    return true;
  });

  console.log(`Processando ${validPokemon.length} espécies...`);

  let customFormSprites = 0;
  let megasWithSignatureMove = 0;

  for (const p of validPokemon) {
    const tags = p.tags ?? [];
    const isMega = tags.includes("mega");
    const isRegional = tags.some((t) => REGIONAL_TAGS.has(t));
    const shadowEligible =
      !isMega && (tags.includes("shadoweligible") || shadowBaseIds.has(p.speciesId));

    // Lê o 3º golpe fixo direto do PvPoke (extraChargedMoves) — zero lista manual
    const rawExtraMove = p.extraChargedMoves?.[0] ?? null;
    const megaChargedMoveId =
      isMega && rawExtraMove && syncedMoveIds.has(rawExtraMove)
        ? rawExtraMove
        : null;

    if (megaChargedMoveId) megasWithSignatureMove++;

    // Garante que o 3º golpe fixo nunca apareça como opção selecionável nos slots 1/2
    const chargedMoveIds = megaChargedMoveId
      ? p.chargedMoves.filter((m) => m !== megaChargedMoveId)
      : p.chargedMoves;

    const spriteId = resolveSpriteId(p.speciesId, p.dex, pokeApiMap);
    if (spriteId !== p.dex) customFormSprites++;

    const spriteUrl = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${spriteId}.png`;
    const types = p.types.filter((t) => t !== "none");

    const ALLOWED_SPECIES_TAGS = new Set([
      "mega",
      "legendary",
      "mythical",
      "ultrabeast",
      "shadoweligible",
      "regional",
      "alolan",
      "galarian",
      "hisuian",
      "paldean",
      "starter",
      "wildlegendary",
    ]);
    const cleanTags = [...new Set(tags.filter((t) => ALLOWED_SPECIES_TAGS.has(t)))];

    await db.orm.public.PokemonSpecies.upsert({
      create: {
        id: p.speciesId,
        dex: p.dex,
        name: p.speciesName,
        types,
        isRegional,
        shadowEligible,
        isMega,
        megaChargedMoveId,
        fastMoveIds: p.fastMoves,
        chargedMoveIds,
        spriteUrl,
        isActive: true,
        tags: cleanTags,
      },
      update: {
        dex: p.dex,
        name: p.speciesName,
        types,
        isRegional,
        shadowEligible,
        isMega,
        megaChargedMoveId,
        fastMoveIds: p.fastMoves,
        chargedMoveIds,
        spriteUrl,
        isActive: true,
        tags: cleanTags,
      },
      conflictOn: ["id"],
    });
  }

  console.log(
    `Sync concluído! ${customFormSprites} sprites de formas próprias e ${megasWithSignatureMove} Megas com 3º golpe (+) sincronizadas automaticamente.`
  );
}

syncGameMaster()
  .catch((err) => {
    console.error("Erro no sync:", err);
    process.exit(1);
  })
  .finally(() => db.close());