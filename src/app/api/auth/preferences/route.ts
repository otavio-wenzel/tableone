import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { parseUserPreferences } from "@/lib/user-preferences";

const patchPreferencesSchema = z.object({
  skipOrgModeConfirm: z.boolean().optional(),
  chatBubbleVisible: z.boolean().optional(),
  chatsEnabled: z.boolean().optional(),
  mutedTournamentIds: z.array(z.string().uuid()).max(200).optional(),
  muteTournamentId: z.string().uuid().optional(),
  unmuteTournamentId: z.string().uuid().optional(),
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
    const d = parsed.data;

    let mutedSet = new Set(
      d.mutedTournamentIds !== undefined
        ? d.mutedTournamentIds
        : current.mutedTournamentIds
    );
    if (d.muteTournamentId) mutedSet.add(d.muteTournamentId);
    if (d.unmuteTournamentId) mutedSet.delete(d.unmuteTournamentId);

    const next = {
      skipOrgModeConfirm:
        d.skipOrgModeConfirm !== undefined
          ? d.skipOrgModeConfirm
          : current.skipOrgModeConfirm,
      chatBubbleVisible:
        d.chatBubbleVisible !== undefined
          ? d.chatBubbleVisible
          : current.chatBubbleVisible,
      chatsEnabled:
        d.chatsEnabled !== undefined ? d.chatsEnabled : current.chatsEnabled,
      mutedTournamentIds: [...mutedSet],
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