import { db } from "@/prisma/db";
import { computeFinalTournamentStandings } from "@/lib/bracket-engine";
import {
isEliminationStageFormat,
recalculateTeamMatchFromSubMatches,
} from "@/lib/squads";
import { tryAutoAdvanceTournament } from "@/lib/tournament-progression";

export interface TimeoutSweepResult {
resolvedMatches: number;
resolvedSubMatches: number;
}

/**
* Resolve automaticamente confrontos cujo deadlineAt já expirou:
* - 1 lado reportou → valida o placar reportado como definitivo (NORMAL).
* - 0 lados reportaram:
*   - Grupos / Pontos Corridos / Suíço → anula o confronto (VOIDED, 0 pts).
*   - Eliminatórias → aplica W.O. (TIMEOUT_WO, 2 pts) para quem tiver melhor desempenho no torneio.
* - DISPUTED (placares divergentes) → permanece aguardando decisão manual do admin.
*/
export async function resolveExpiredMatchesForTournament(
    tournamentId: string,
    actorUserId?: string | null
): Promise<TimeoutSweepResult> {
    const tournament = await db.orm.public.Tournament
    .where({ id: tournamentId })
    .first();

    if (
    !tournament ||
    tournament.deletedAt ||
    tournament.status !== "IN_PROGRESS"
    ) {
    return { resolvedMatches: 0, resolvedSubMatches: 0 };
    }

    const now = new Date();
    const matchesRaw = await db.orm.public.Match
    .where({ tournamentId })
    .all();

    const expiredMatches = matchesRaw.filter(
    (m) =>
    m.deadlineAt !== null &&
    m.deadlineAt <= now &&
    m.status !== "COMPLETED" &&
    m.status !== "BYE" &&
    m.status !== "DISPUTED" &&
    m.participantAId !== null &&
    m.participantBId !== null
    );

    if (expiredMatches.length === 0) {
    return { resolvedMatches: 0, resolvedSubMatches: 0 };
    }

    const [stagesRaw, participantsRaw] = await Promise.all([
    db.orm.public.TournamentStage.where({ tournamentId }).all(),
    db.orm.public.Participant.where({ tournamentId }).all(),
    ]);

    const stageById = new Map(stagesRaw.map((s) => [s.id, s]));
    const participantById = new Map(participantsRaw.map((p) => [p.id, p]));
    const nickByParticipantId: Record<string, string> = {};
    for (const p of participantsRaw) nickByParticipantId[p.id] = p.id;

    // Ranking acumulado no torneio usado para desempate de W.O. em eliminatórias
    const performanceRanking = computeFinalTournamentStandings({
    stages: stagesRaw,
    participants: participantsRaw,
    nickByParticipantId,
    allMatches: matchesRaw,
    tiebreakerRules: tournament.tiebreakerRules,
    });
    const rankByParticipantId = new Map(
    performanceRanking.map((r) => [r.participantId, r.rank])
    );

    const pickBetterPerformer = (idA: string, idB: string): string => {
    const rankA = rankByParticipantId.get(idA) ?? 999999;
    const rankB = rankByParticipantId.get(idB) ?? 999999;
    if (rankA !== rankB) return rankA < rankB ? idA : idB;
    const seedA = participantById.get(idA)?.seed ?? 999999;
    const seedB = participantById.get(idB)?.seed ?? 999999;
    return seedA <= seedB ? idA : idB;
    };

    const winsNeeded = Math.floor(tournament.bestOf / 2) + 1;
    let resolvedMatches = 0;
    let resolvedSubMatches = 0;

    for (const m of expiredMatches) {
    const stage = stageById.get(m.stageId);
    const isElim = isEliminationStageFormat(stage?.format);
    const pAId = m.participantAId!;
    const pBId = m.participantBId!;

    if (tournament.mode === "TEAM") {
    const subMatches = await db.orm.public.SubMatch
        .where({ matchId: m.id })
        .all();

    // Caso nenhuma mesa tenha sido criada antes do prazo acabar
    if (subMatches.length === 0) {
        if (isElim) {
        const winnerId = pickBetterPerformer(pAId, pBId);
        await db.orm.public.Match
            .where({ id: m.id })
            .updateFirst({
            scoreA: 0,
            scoreB: 0,
            winnerId,
            status: "COMPLETED",
            resolution: "TIMEOUT_WO",
            version: m.version + 1,
            });
        } else {
        await db.orm.public.Match
            .where({ id: m.id })
            .updateFirst({
            scoreA: 0,
            scoreB: 0,
            winnerId: null,
            status: "COMPLETED",
            resolution: "VOIDED",
            version: m.version + 1,
            });
        }
        resolvedMatches++;
        await db.orm.public.AuditLog.create({
        actorUserId: actorUserId ?? null,
        entityType: "MATCH",
        entityId: m.id,
        action: "AUTO_RESOLVE_TIMEOUT",
        payload: { mode: "TEAM", reason: "no_submatches", isElim },
        });
        continue;
    }

    let hasDisputedSubMatch = false;

    for (const sm of subMatches) {
        if (sm.status === "DISPUTED") {
        hasDisputedSubMatch = true;
        continue;
        }
        if (sm.status === "COMPLETED" || sm.status === "BYE") continue;

        const aReported =
        sm.reportedScoreAByA !== null && sm.reportedScoreBByA !== null;
        const bReported =
        sm.reportedScoreAByB !== null && sm.reportedScoreBByB !== null;

        if (aReported && !bReported) {
        const sA = sm.reportedScoreAByA!;
        const sB = sm.reportedScoreBByA!;
        await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
            scoreA: sA,
            scoreB: sB,
            winnerPlayerId: sA > sB ? sm.playerAId : sm.playerBId,
            status: "COMPLETED",
            resolution: "NORMAL",
            version: sm.version + 1,
            });
        resolvedSubMatches++;
        } else if (bReported && !aReported) {
        const sA = sm.reportedScoreAByB!;
        const sB = sm.reportedScoreBByB!;
        await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
            scoreA: sA,
            scoreB: sB,
            winnerPlayerId: sA > sB ? sm.playerAId : sm.playerBId,
            status: "COMPLETED",
            resolution: "NORMAL",
            version: sm.version + 1,
            });
        resolvedSubMatches++;
        } else if (sm.playerAId && !sm.playerBId) {
        await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
            scoreA: winsNeeded,
            scoreB: 0,
            winnerPlayerId: sm.playerAId,
            status: "COMPLETED",
            resolution: "TIMEOUT_WO",
            version: sm.version + 1,
            });
        resolvedSubMatches++;
        } else if (!sm.playerAId && sm.playerBId) {
        await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
            scoreA: 0,
            scoreB: winsNeeded,
            winnerPlayerId: sm.playerBId,
            status: "COMPLETED",
            resolution: "TIMEOUT_WO",
            version: sm.version + 1,
            });
        resolvedSubMatches++;
        } else {
        // Nenhum dos lados reportou nesta mesa → anula a mesa
        await db.orm.public.SubMatch
            .where({ id: sm.id })
            .updateFirst({
            scoreA: 0,
            scoreB: 0,
            winnerPlayerId: null,
            status: "COMPLETED",
            resolution: "VOIDED",
            version: sm.version + 1,
            });
        resolvedSubMatches++;
        }
    }

    const recalc = await recalculateTeamMatchFromSubMatches(m.id, {
        allowTiebreakerBoard: false,
    });

    // Em eliminatória, se o prazo venceu empatado (e sem mesa em disputa), decide pelo melhor desempenho
    if (
        isElim &&
        !hasDisputedSubMatch &&
        recalc &&
        recalc.winnerId === null
    ) {
        const winnerId = pickBetterPerformer(pAId, pBId);
        await db.orm.public.Match
        .where({ id: m.id })
        .updateFirst({
            winnerId,
            status: "COMPLETED",
            resolution: "TIMEOUT_WO",
            version: m.version + 2,
        });
    }

    resolvedMatches++;
    await db.orm.public.AuditLog.create({
        actorUserId: actorUserId ?? null,
        entityType: "MATCH",
        entityId: m.id,
        action: "AUTO_RESOLVE_TIMEOUT",
        payload: {
        mode: "TEAM",
        resolvedSubMatches,
        isElim,
        },
    });
    continue;
    }

    // MODO SOLO
    const aReported =
    m.reportedScoreAByA !== null && m.reportedScoreBByA !== null;
    const bReported =
    m.reportedScoreAByB !== null && m.reportedScoreBByB !== null;

    if (aReported && !bReported) {
    const sA = m.reportedScoreAByA!;
    const sB = m.reportedScoreBByA!;
    await db.orm.public.Match
        .where({ id: m.id })
        .updateFirst({
        scoreA: sA,
        scoreB: sB,
        winnerId: sA > sB ? pAId : pBId,
        status: "COMPLETED",
        resolution: "NORMAL",
        version: m.version + 1,
        });
    resolvedMatches++;
    await db.orm.public.AuditLog.create({
        actorUserId: actorUserId ?? null,
        entityType: "MATCH",
        entityId: m.id,
        action: "AUTO_RESOLVE_TIMEOUT",
        payload: { mode: "SOLO", reason: "single_report_side_a", scoreA: sA, scoreB: sB },
    });
    } else if (bReported && !aReported) {
    const sA = m.reportedScoreAByB!;
    const sB = m.reportedScoreBByB!;
    await db.orm.public.Match
        .where({ id: m.id })
        .updateFirst({
        scoreA: sA,
        scoreB: sB,
        winnerId: sA > sB ? pAId : pBId,
        status: "COMPLETED",
        resolution: "NORMAL",
        version: m.version + 1,
        });
    resolvedMatches++;
    await db.orm.public.AuditLog.create({
        actorUserId: actorUserId ?? null,
        entityType: "MATCH",
        entityId: m.id,
        action: "AUTO_RESOLVE_TIMEOUT",
        payload: { mode: "SOLO", reason: "single_report_side_b", scoreA: sA, scoreB: sB },
    });
    } else if (!aReported && !bReported) {
    if (isElim) {
        const winnerId = pickBetterPerformer(pAId, pBId);
        await db.orm.public.Match
        .where({ id: m.id })
        .updateFirst({
            scoreA: 0,
            scoreB: 0,
            winnerId,
            status: "COMPLETED",
            resolution: "TIMEOUT_WO",
            version: m.version + 1,
        });
        resolvedMatches++;
        await db.orm.public.AuditLog.create({
        actorUserId: actorUserId ?? null,
        entityType: "MATCH",
        entityId: m.id,
        action: "AUTO_RESOLVE_TIMEOUT",
        payload: { mode: "SOLO", reason: "elim_best_performer_wo", winnerId },
        });
    } else {
        await db.orm.public.Match
        .where({ id: m.id })
        .updateFirst({
            scoreA: 0,
            scoreB: 0,
            winnerId: null,
            status: "COMPLETED",
            resolution: "VOIDED",
            version: m.version + 1,
        });
        resolvedMatches++;
        await db.orm.public.AuditLog.create({
        actorUserId: actorUserId ?? null,
        entityType: "MATCH",
        entityId: m.id,
        action: "AUTO_RESOLVE_TIMEOUT",
        payload: { mode: "SOLO", reason: "group_or_swiss_voided" },
        });
    }
    }
    }

    if (resolvedMatches > 0) {
    await tryAutoAdvanceTournament(tournamentId, actorUserId);
    }

    return { resolvedMatches, resolvedSubMatches };
}