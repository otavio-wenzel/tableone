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
      return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};

    if (parsed.data.friendCode !== undefined) {
      if (!parsed.data.friendCode || parsed.data.friendCode.trim() === "") {
        updateData.friendCode = null;
      } else {
        const clean = sanitizeFriendCode(parsed.data.friendCode);
        if (!clean) {
          return NextResponse.json(
            { error: "O código de amizade deve conter exatamente 12 números." },
            { status: 400 }
          );
        }
        updateData.friendCode = clean;
      }
    }

    if (parsed.data.countryCode !== undefined) {
      updateData.countryCode = normalizeCountryCode(parsed.data.countryCode);
    }

    if (parsed.data.region !== undefined) {
      updateData.region = parsed.data.region || null;
    }

    await db.orm.public.Player
      .where({ id: session.player.id })
      .updateFirst(updateData);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Erro em PATCH /api/profile:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar perfil." },
      { status: 500 }
    );
  }
}