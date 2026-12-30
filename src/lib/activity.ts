import { db } from "@/prisma/db";

export async function touchPlayerActivity(playerId: string | null | undefined) {
  if (!playerId) return;
  try {
    await db.orm.public.Player
      .where({ id: playerId })
      .updateFirst({ lastActivityAt: new Date() });
  } catch {
    // silencioso
  }
}

export async function touchSquadActivity(teamId: string | null | undefined) {
  if (!teamId) return;
  try {
    await db.orm.public.Team
      .where({ id: teamId })
      .updateFirst({ lastActivityAt: new Date() });
  } catch {
    // silencioso
  }
}

export async function touchLeagueActivity(leagueId: string | null | undefined) {
  if (!leagueId) return;
  try {
    await db.orm.public.League
      .where({ id: leagueId })
      .updateFirst({ lastActivityAt: new Date() });
  } catch {
    // silencioso
  }
}

export async function touchTournamentActivity(
  tournamentId: string | null | undefined,
  leagueId?: string | null
) {
  if (!tournamentId) return;
  try {
    await db.orm.public.Tournament
      .where({ id: tournamentId })
      .updateFirst({ lastActivityAt: new Date() });
    if (leagueId) {
      await touchLeagueActivity(leagueId);
    }
  } catch {
    // silencioso
  }
}