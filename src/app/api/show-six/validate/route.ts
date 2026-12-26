import { NextResponse } from "next/server";
import { z } from "zod";
import { validateShowSixTeam } from "@/lib/show-six";

const requestSchema = z.object({
  team: z.unknown(),
  allowMegas: z.boolean().default(false),
  maxMegasPerTeam: z.number().int().min(0).max(6).default(0),
  enforceSpeciesClause: z.boolean().default(true),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = requestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, errors: ["Formato de requisição inválido."] },
        { status: 400 }
      );
    }

    const result = await validateShowSixTeam(parsed.data.team, {
      allowMegas: parsed.data.allowMegas,
      maxMegasPerTeam: parsed.data.maxMegasPerTeam,
      enforceSpeciesClause: parsed.data.enforceSpeciesClause,
    });

    if (!result.ok) {
      return NextResponse.json(result, { status: 422 });
    }

    return NextResponse.json(result);
  } catch (err) {
    console.error("Erro em /api/show-six/validate:", err);
    return NextResponse.json(
      { ok: false, errors: ["Erro interno ao validar o time Show 6."] },
      { status: 500 }
    );
  }
}