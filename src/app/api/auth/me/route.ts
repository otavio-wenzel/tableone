import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getBestAwardByPlayerIds } from "@/lib/awards";
import { parseUserPreferences } from "@/lib/user-preferences";

export async function GET() {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ authenticated: false, player: null, preferences: null });
    }

    const awards = await getBestAwardByPlayerIds([session.player.id]);

    return NextResponse.json({
      authenticated: true,
      player: {
        id: session.player.id,
        displayNick: session.player.displayNick,
        bestAward: awards[session.player.id] ?? null,
        preferences: parseUserPreferences(session.user.preferences),
      },
    });
  } catch {
    return NextResponse.json({ authenticated: false, player: null });
  }
}