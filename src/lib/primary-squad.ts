import { db } from "@/prisma/db";

export interface PrimarySquadTag {
  teamId: string;
  tag: string;
  name: string;
}

/**
 * Retorna a tag do esquadrão principal de cada jogador que optou por exibi-la.
 * - Se o jogador tiver apenas 1 esquadrão ativo e a exibição ligada, usa esse esquadrão automaticamente.
 * - Se tiver mais de 1, exibe apenas o definido em `primarySquadId` (validando se ainda é membro ativo).
 */
export async function getPrimarySquadTagsByPlayerIds(
  playerIds: readonly string[]
): Promise<Record<string, PrimarySquadTag>> {
  const uniqueIds = [...new Set(playerIds.filter(Boolean))];
  if (uniqueIds.length === 0) return {};

  const players = await db.orm.public.Player
    .where((p) => p.id.in(uniqueIds))
    .all();

  const enabledPlayers = players.filter((p) => p.showPrimarySquadTag);
  if (enabledPlayers.length === 0) return {};

  const enabledIds = enabledPlayers.map((p) => p.id);
  const memberships = await db.orm.public.TeamMember
    .where((m) => m.playerId.in(enabledIds))
    .where({ status: "ACCEPTED" })
    .all();

  if (memberships.length === 0) return {};

  const teamIds = [...new Set(memberships.map((m) => m.teamId))];
  const teams = await db.orm.public.Team
    .where((t) => t.id.in(teamIds))
    .all();

  const activeTeamById = new Map(
    teams.filter((t) => !t.deletedAt).map((t) => [t.id, t])
  );

  const activeTeamsByPlayerId = new Map<string, typeof teams>();
  for (const m of memberships) {
    const team = activeTeamById.get(m.teamId);
    if (!team) continue;
    const list = activeTeamsByPlayerId.get(m.playerId) ?? [];
    list.push(team);
    activeTeamsByPlayerId.set(m.playerId, list);
  }

  const result: Record<string, PrimarySquadTag> = {};

  for (const pl of enabledPlayers) {
    const myTeams = activeTeamsByPlayerId.get(pl.id) ?? [];
    if (myTeams.length === 0) continue;

    let chosen = pl.primarySquadId
      ? myTeams.find((t) => t.id === pl.primarySquadId) ?? null
      : null;

    if (!chosen && myTeams.length === 1) {
      chosen = myTeams[0];
    }

    if (chosen) {
      result[pl.id] = {
        teamId: chosen.id,
        tag: chosen.tag,
        name: chosen.name,
      };
    }
  }

  return result;
}