import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { db } from "@/prisma/db";

const SESSION_COOKIE_NAME = "tableone_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 dias

function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET ausente ou muito curto no .env");
  }
  return new TextEncoder().encode(secret);
}

export interface SessionPayload {
  userId: string;
  playerId: string;
}

export async function createSessionCookie(payload: SessionPayload) {
  const token = await new SignJWT({
    playerId: payload.playerId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getSecretKey());

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getSessionPayload(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (typeof payload.sub !== "string" || typeof payload.playerId !== "string") {
      return null;
    }
    return {
      userId: payload.sub,
      playerId: payload.playerId,
    };
  } catch {
    return null;
  }
}

export async function getCurrentUser() {
  const session = await getSessionPayload();
  if (!session) return null;

  const user = await db.orm.public.User
    .where({ id: session.userId })
    .first();
  if (!user) return null;

  const player = await db.orm.public.Player
    .where({ userId: user.id })
    .first();
  if (!player) return null;

  return {
    user: {
      id: user.id,
      email: user.email,
      preferences: user.preferences,
    },
    player: {
      id: player.id,
      displayNick: player.displayNick,
      normalizedNick: player.normalizedNick,
      friendCode: player.friendCode,
      countryCode: player.countryCode,
      region: player.region,
    },
  };
}