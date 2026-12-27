import { db } from "@/prisma/db";
import { buildAwardBadge, type BestAwardBadge } from "./awards-constants";

export type BestAwardMap = Record<string, BestAwardBadge>;

export async function getBestAwardByPlayerIds(
  playerIds: string[]
): Promise<BestAwardMap> {
  const uniqueIds = [...new Set(playerIds.filter(Boolean))];
  if (uniqueIds.length === 0) return {};

  const awards = await db.orm.public.Award
    .where((a) => a.playerId.in(uniqueIds))
    .all();

  const bestRowByPlayer: Record<string, (typeof awards)[number]> = {};

  for (const aw of awards) {
    if (!aw.playerId) continue;
    const current = bestRowByPlayer[aw.playerId];
    if (
      !current ||
      aw.priority > current.priority ||
      (aw.priority === current.priority &&
        aw.awardedAt.getTime() > current.awardedAt.getTime())
    ) {
      bestRowByPlayer[aw.playerId] = aw;
    }
  }

  const result: BestAwardMap = {};
  for (const [playerId, aw] of Object.entries(bestRowByPlayer)) {
    result[playerId] = buildAwardBadge(
      aw.placement,
      aw.priority,
      Boolean(aw.leagueId)
    );
  }

  return result;
}