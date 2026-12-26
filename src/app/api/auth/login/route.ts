import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { verifyPassword } from "@/lib/auth/password";
import { createSessionCookie } from "@/lib/auth/session";
import { normalizeNick } from "@/lib/auth/nick";

const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Informe seu e-mail ou nick do Pokémon GO."),
  password: z.string().min(1, "Informe sua senha."),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Credenciais inválidas." },
        { status: 400 }
      );
    }

    const { identifier, password } = parsed.data;

    let user = null;
    let player = null;

    if (identifier.includes("@")) {
      user = await db.orm.public.User
        .where({ email: identifier.toLowerCase() })
        .first();
      if (user) {
        player = await db.orm.public.Player
          .where({ userId: user.id })
          .first();
      }
    } else {
      player = await db.orm.public.Player
        .where({ normalizedNick: normalizeNick(identifier) })
        .first();
      if (player?.userId) {
        user = await db.orm.public.User
          .where({ id: player.userId })
          .first();
      }
    }

    if (!user || !player) {
      return NextResponse.json(
        { error: "E-mail/nick ou senha incorretos." },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: "E-mail/nick ou senha incorretos." },
        { status: 401 }
      );
    }

    await createSessionCookie({
      userId: user.id,
      playerId: player.id,
    });

    return NextResponse.json({
      player: {
        id: player.id,
        displayNick: player.displayNick,
        normalizedNick: player.normalizedNick,
        friendCode: player.friendCode,
      },
    });
  } catch (err) {
    console.error("Erro em /api/auth/login:", err);
    return NextResponse.json(
      { error: "Erro interno ao fazer login." },
      { status: 500 }
    );
  }
}