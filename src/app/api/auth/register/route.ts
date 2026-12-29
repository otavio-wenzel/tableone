import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { hashPassword } from "@/lib/auth/password";
import { createSessionCookie } from "@/lib/auth/session";
import { normalizeNick, sanitizeFriendCode } from "@/lib/auth/nick";
import { isValidCountryInput, normalizeCountryCode } from "@/lib/countries";

const registerSchema = z.object({
  email: z.string().trim().email("Informe um e-mail válido."),
  nick: z
    .string()
    .trim()
    .min(3, "O nick deve ter pelo menos 3 caracteres.")
    .max(15, "O nick do Pokémon GO tem no máximo 15 caracteres.")
    .regex(/^[a-zA-Z0-9]+$/, "Use apenas letras e números no nick (como no Pokémon GO)."),
  password: z
    .string()
    .min(8, "A senha deve ter no mínimo 8 caracteres."),
  friendCode: z.string().optional(),
  countryCode: z
    .string()
    .trim()
    .max(10)
    .nullable()
    .optional()
    .refine((v) => isValidCountryInput(v), "Selecione um país válido."),
  region: z.string().trim().max(50).optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const displayNick = parsed.data.nick;
    const normalizedNick = normalizeNick(displayNick);

    let friendCode: string | null = null;
    if (parsed.data.friendCode && parsed.data.friendCode.trim() !== "") {
      friendCode = sanitizeFriendCode(parsed.data.friendCode);
      if (!friendCode) {
        return NextResponse.json(
          { error: "O código de amizade deve conter exatamente 12 números." },
          { status: 400 }
        );
      }
    }

    // 1. Verificar duplicidade de e-mail
    const existingUser = await db.orm.public.User
      .where({ email })
      .first();
    if (existingUser) {
      return NextResponse.json(
        { error: "Este e-mail já está cadastrado." },
        { status: 409 }
      );
    }

    // 2. Verificar se o nick já existe na base (com ou sem conta vinculada)
    const existingPlayer = await db.orm.public.Player
      .where({ normalizedNick })
      .first();

    if (existingPlayer && existingPlayer.userId) {
      return NextResponse.json(
        {
          code: "NICK_ALREADY_CLAIMED",
          error:
            "Este nick já está vinculado a outra conta. Em breve você poderá solicitar a verificação de posse.",
        },
        { status: 409 }
      );
    }

    // 3. Criar conta de acesso (User)
    const passwordHash = await hashPassword(parsed.data.password);
    await db.orm.public.User.create({
      email,
      passwordHash,
    });

    const createdUser = await db.orm.public.User
      .where({ email })
      .first();

    if (!createdUser) {
      throw new Error("Falha ao recuperar usuário recém-criado.");
    }

    // 4. Criar novo Player OU reivindicar (claim) histórico existente sem conta
    const claimedExistingHistory = Boolean(existingPlayer);

    await db.orm.public.Player.upsert({
      create: {
        displayNick,
        normalizedNick,
        friendCode,
        countryCode: normalizeCountryCode(parsed.data.countryCode) ?? null,
        region: parsed.data.region ?? null,
        userId: createdUser.id,
      },
      update: {
        displayNick,
        friendCode: friendCode ?? existingPlayer?.friendCode ?? null,
        countryCode: normalizeCountryCode(parsed.data.countryCode) ?? existingPlayer?.countryCode ?? null,
        region: parsed.data.region ?? existingPlayer?.region ?? null,
        userId: createdUser.id,
      },
      conflictOn: ["normalizedNick"],
    });

    const player = await db.orm.public.Player
      .where({ normalizedNick })
      .first();

    if (!player) {
      throw new Error("Falha ao vincular perfil de jogador.");
    }

    if (claimedExistingHistory) {
      await db.orm.public.AuditLog.create({
        actorUserId: createdUser.id,
        entityType: "PLAYER",
        entityId: player.id,
        action: "AUTO_CLAIM_HISTORY",
        payload: { normalizedNick, displayNick },
      });
    }

    // 5. Iniciar sessão autenticada
    await createSessionCookie({
      userId: createdUser.id,
      playerId: player.id,
    });

    return NextResponse.json(
      {
        claimedExistingHistory,
        player: {
          id: player.id,
          displayNick: player.displayNick,
          normalizedNick: player.normalizedNick,
          friendCode: player.friendCode,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Erro em /api/auth/register:", err);
    return NextResponse.json(
      { error: "Erro interno ao criar conta." },
      { status: 500 }
    );
  }
}