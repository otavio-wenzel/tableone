import { db } from "@/prisma/db";

export {
  BATTLE_FORMAT_LABELS,
  STAGE_FORMAT_LABELS,
  TOURNAMENT_STATUS_LABELS,
  DEFAULT_TIEBREAKERS,
  slugifyName,
} from "./tournament-constants";

export async function getTournamentAdminRole(
  tournamentId: string,
  userId: string
): Promise<"MASTER" | "ADMIN" | null> {
  const row = await db.orm.public.TournamentAdmin
    .where({ tournamentId, userId })
    .first();

  if (!row) return null;
  return row.role;
}