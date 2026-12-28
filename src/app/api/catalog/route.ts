import { NextResponse } from "next/server";
import { db } from "@/prisma/db";

export async function GET() {
  try {
    const [speciesRows, moveRows] = await Promise.all([
      db.orm.public.PokemonSpecies.where({ isActive: true }).all(),
      db.orm.public.PokemonMove.where({ isActive: true }).all(),
    ]);

    const species = speciesRows
      .map((s) => ({
        id: s.id,
        dex: s.dex,
        name: s.name,
        types: [...s.types],
        tags: [...s.tags],
        isRegional: s.isRegional,
        shadowEligible: s.shadowEligible,
        isMega: s.isMega,
        megaChargedMoveId: s.megaChargedMoveId,
        fastMoveIds: [...s.fastMoveIds],
        chargedMoveIds: [...s.chargedMoveIds],
        spriteUrl: s.spriteUrl,
      }))
      .sort((a, b) => a.dex - b.dex || a.name.localeCompare(b.name));

    const moves: Record<
      string,
      { id: string; name: string; type: string; category: string }
    > = {};

    for (const m of moveRows) {
      moves[m.id] = {
        id: m.id,
        name: m.name,
        type: m.type,
        category: m.category,
      };
    }

    return NextResponse.json(
      { species, moves },
      {
        headers: {
          "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
        },
      }
    );
  } catch (err) {
    console.error("Erro em /api/catalog:", err);
    return NextResponse.json(
      { error: "Erro ao carregar catálogo de Pokémon GO." },
      { status: 500 }
    );
  }
}