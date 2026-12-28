import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { parseUserPreferences } from "@/lib/user-preferences";

const patchPreferencesSchema = z.object({
  skipOrgModeConfirm: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    const body = await request.json();
    const parsed = patchPreferencesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Preferências inválidas." },
        { status: 400 }
      );
    }

    const current = parseUserPreferences(session.user.preferences);
    const next = {
      ...current,
      ...parsed.data,
    };

    await db.orm.public.User
      .where({ id: session.user.id })
      .updateFirst({ preferences: next });

    return NextResponse.json({ ok: true, preferences: next });
  } catch (err) {
    console.error("Erro em PATCH /api/auth/preferences:", err);
    return NextResponse.json(
      { error: "Erro ao salvar preferências." },
      { status: 500 }
    );
  }
}