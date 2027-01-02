import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getLeagueAdminRole } from "@/lib/leagues";
import {
  BATTLE_FORMATS,
  getFormatMegaRules,
  sanitizeCupTags,
} from "@/lib/battle-formats";
import {
  getAllowedStageFormats,
  getDefaultTiebreakers,
  slugifyName,
  TIEBREAKER_CATALOG,
} from "@/lib/tournament-constants";

const VALID_TIEBREAKER_SET = new Set(TIEBREAKER_CATALOG.map((t) => t.code));

const boardConfigSchema = z.object({
  boardNumber: z.number().int().min(1).max(15),
  battleFormat: z.enum(BATTLE_FORMATS),
  allowedTags: z.array(z.string()).max(30).default([]),
  bannedTags: z.array(z.string()).max(30).default([]),
  customLabel: z.string().trim().max(60).nullable().optional(),
});

const stageInputSchema = z.object({
  name: z.string().trim().min(2).max(50),
  format: z.enum([
    "SWISS",
    "SINGLE_ELIMINATION",
    "DOUBLE_ELIMINATION",
    "ROUND_ROBIN",
    "DOUBLE_ELIM_GROUPS",
  ]),
  autoRounds: z.boolean().default(false),
  maxRounds: z.number().int().min(1).max(20).nullable().optional(),
  playersPerGroup: z.number().int().min(3).max(64).nullable().optional(),
  advanceCount: z.number().int().min(1).max(256).nullable().optional(),
  advanceScope: z.enum(["OVERALL", "PER_GROUP"]).default("OVERALL"),
  timeControlScope: z.enum(["PER_ROUND", "PER_STAGE"]).default("PER_ROUND"),
  durationMinutes: z.number().int().min(5).max(129600).default(1440),
  releaseAllRoundsAtOnce: z.boolean().default(false),
});

const createTournamentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "O nome do torneio deve ter pelo menos 3 caracteres.")
    .max(80, "O nome do torneio pode ter no máximo 80 caracteres."),
  description: z
    .string()
    .trim()
    .max(1500, "A descrição pode ter no máximo 1500 caracteres.")
    .nullable()
    .optional(),
  leagueId: z.string().uuid().nullable().optional(),
  mode: z.enum(["SOLO", "TEAM"]).default("SOLO"),
  registrationMode: z.enum(["MANUAL_ONLY", "OPEN_SIGNUP"]).default("OPEN_SIGNUP"),
  seedingMode: z.enum(["RANDOM", "MANUAL", "LEAGUE_RANK"]).default("RANDOM"),
  maxParticipants: z.number().int().min(2).max(512).nullable().optional(),
  bestOf: z.number().int().min(1).max(7).default(3),

  battleFormat: z.enum(BATTLE_FORMATS).default("GREAT"),
  isHybridFormat: z.boolean().default(false),
  allowedTags: z.array(z.string()).max(30).default([]),
  bannedTags: z.array(z.string()).max(30).default([]),
  customFormatName: z.string().trim().max(60).nullable().optional(),

  requireShowSix: z.boolean().default(true),
  showSixVisibility: z.enum(["PUBLIC", "OPPONENT_ONLY"]).default("OPPONENT_ONLY"),
  showSixLockPolicy: z
    .enum(["FIXED_TOURNAMENT", "PER_ROUND"])
    .default("FIXED_TOURNAMENT"),

  tiebreakerRules: z.array(z.string()).max(10).optional(),

  isAtomic: z.boolean().default(false),
  startMode: z.enum(["MANUAL", "AUTOMATIC"]).default("MANUAL"),
  autoAdvanceRound: z.boolean().default(false),
  autoAdvancePhase: z.boolean().default(false),
  autoAdvanceDelayMinutes: z.number().int().min(1).max(30).default(2),
  chatEnabled: z.boolean().default(false),

  registrationOpensAt: z.string().datetime().nullable().optional(),
  registrationClosesAt: z.string().datetime().nullable().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),

  stages: z.array(stageInputSchema).min(1).max(3),

  teamMatchSize: z.number().int().min(1).max(15).nullable().optional(),
  teamMaxRosterSize: z.number().int().min(1).max(30).nullable().optional(),
  teamLineupMode: z.enum(["CAPTAIN", "AUTO"]).nullable().optional(),
  allowMultiSquadPlayer: z.boolean().default(false),
  boardConfigs: z.array(boardConfigSchema).optional(),

  openImmediately: z.boolean().default(true),
});

export async function GET() {
  try {
    const session = await getCurrentUser();
    const allTournaments = await db.orm.public.Tournament.all();
    const active = allTournaments
      .filter((t) => !t.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    if (active.length === 0) {
      return NextResponse.json({
        authenticated: Boolean(session),
        tournaments: [],
      });
    }

    const ids = active.map((t) => t.id);
    const leagueIds = [
      ...new Set(
        active
          .map((t) => t.leagueId)
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const [participants, stages, leagues, myRosters, mySquadMemberships] =
      await Promise.all([
        db.orm.public.Participant.where((p) => p.tournamentId.in(ids)).all(),
        db.orm.public.TournamentStage
          .where((s) => s.tournamentId.in(ids))
          .all(),
        leagueIds.length > 0
          ? db.orm.public.League.where((l) => l.id.in(leagueIds)).all()
          : Promise.resolve([]),
        session
          ? db.orm.public.TournamentRoster
              .where({ playerId: session.player.id })
              .all()
          : Promise.resolve([]),
        session
          ? db.orm.public.TeamMember
              .where({ playerId: session.player.id, status: "ACCEPTED" })
              .all()
          : Promise.resolve([]),
      ]);

    const leagueById = new Map(
      leagues.filter((l) => !l.deletedAt).map((l) => [l.id, l])
    );

    const myRosterPartIdSet = new Set(myRosters.map((r) => r.participantId));
    const myManagedTeamIdSet = new Set(
      mySquadMemberships
        .filter((m) => m.role === "MASTER" || m.role === "ADMIN" || m.isCaptain)
        .map((m) => m.teamId)
    );

    const registeredTournamentIds = new Set<string>();
    const countByTournament = new Map<string, number>();

    for (const p of participants) {
      countByTournament.set(
        p.tournamentId,
        (countByTournament.get(p.tournamentId) ?? 0) + 1
      );

      if (session) {
        if (
          p.playerId === session.player.id ||
          myRosterPartIdSet.has(p.id) ||
          (p.teamId && myManagedTeamIdSet.has(p.teamId))
        ) {
          registeredTournamentIds.add(p.tournamentId);
        }
      }
    }

    const stagesByTournament = new Map<string, typeof stages>();
    for (const s of stages) {
      const list = stagesByTournament.get(s.tournamentId) ?? [];
      list.push(s);
      stagesByTournament.set(s.tournamentId, list);
    }

    const result = active.map((t) => {
      const tStages = (stagesByTournament.get(t.id) ?? []).sort(
        (a, b) => a.order - b.order
      );
      const lg = t.leagueId ? (leagueById.get(t.leagueId) ?? null) : null;

      return {
        id: t.id,
        leagueId: t.leagueId,
        league: lg ? { id: lg.id, name: lg.name, slug: lg.slug } : null,
        name: t.name,
        description: t.description,
        slug: t.slug,
        status: t.status,
        mode: t.mode,
        registrationMode: t.registrationMode,
        battleFormat: t.battleFormat,
        isHybridFormat: t.isHybridFormat,
        allowMegas: t.allowMegas,
        allowMultiSquadPlayer: t.allowMultiSquadPlayer,
        customFormatName: t.customFormatName,
        allowedTags: [...t.allowedTags],
        bannedTags: [...t.bannedTags],
        requireShowSix: t.requireShowSix,
        isAtomic: t.isAtomic,
        startMode: t.startMode,
        autoAdvanceRound: t.autoAdvanceRound,
        autoAdvancePhase: t.autoAdvancePhase,
        roundDurationMinutes: t.roundDurationMinutes,
        maxParticipants: t.maxParticipants,
        participantCount: countByTournament.get(t.id) ?? 0,
        isRegistered: registeredTournamentIds.has(t.id),
        stageCount: tStages.length,
        primaryStageFormat: tStages[0]?.format ?? null,
        stageFormats: tStages.map((s) => s.format),
        startsAt: t.startsAt,
        endsAt: t.endsAt,
        createdAt: t.createdAt,
      };
    });

    return NextResponse.json({
      authenticated: Boolean(session),
      tournaments: result,
    });
  } catch (err) {
    console.error("Erro em GET /api/tournaments:", err);
    return NextResponse.json(
      { error: "Erro ao listar torneios." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { error: "Faça login para criar um torneio." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const parsed = createTournamentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Configuração inválida." },
        { status: 400 }
      );
    }

    const d = parsed.data;

    if (d.leagueId) {
      const leagueRole = await getLeagueAdminRole(d.leagueId, session.user.id);
      if (!leagueRole) {
        return NextResponse.json(
          {
            error:
              "Apenas administradores da liga podem criar torneios vinculados a ela.",
          },
          { status: 403 }
        );
      }
    }

    if (d.startMode === "AUTOMATIC" && !d.startsAt) {
      return NextResponse.json(
        {
          error:
            "Informe a data e hora de início para torneios com início automático.",
        },
        { status: 400 }
      );
    }

    if (d.startsAt && d.endsAt && new Date(d.endsAt) <= new Date(d.startsAt)) {
      return NextResponse.json(
        { error: "A data de término deve ser posterior à data de início." },
        { status: 400 }
      );
    }

    const totalStages = d.stages.length;
    for (let i = 0; i < totalStages; i++) {
      const stage = d.stages[i];
      const isLastStage = i === totalStages - 1;
      const allowedOptions = getAllowedStageFormats(totalStages, i);
      const option = allowedOptions.find((o) => o.value === stage.format);

      if (!option) {
        return NextResponse.json(
          {
            error: `Fase ${i + 1} (${stage.name}): formato "${stage.format}" não é permitido nesta posição.`,
          },
          { status: 400 }
        );
      }

      if (!isLastStage && !stage.advanceCount) {
        return NextResponse.json(
          {
            error: `Fase ${i + 1} (${stage.name}): informe quantos participantes se classificam para a próxima fase.`,
          },
          { status: 400 }
        );
      }

      if (option.isGroupFormat) {
        const minPerGroup = stage.format === "DOUBLE_ELIM_GROUPS" ? 4 : 3;
        const perGroup = stage.playersPerGroup ?? minPerGroup;
        if (perGroup < minPerGroup) {
          return NextResponse.json(
            {
              error: `Fase ${i + 1} (${stage.name}): o mínimo para este formato é ${minPerGroup} participantes por grupo.`,
            },
            { status: 400 }
          );
        }

        if (
          !isLastStage &&
          stage.advanceScope === "PER_GROUP" &&
          stage.advanceCount &&
          stage.advanceCount >= perGroup
        ) {
          return NextResponse.json(
            {
              error: `Fase ${i + 1} (${stage.name}): o número de classificados por grupo deve ser menor que o limite de participantes por grupo.`,
            },
            { status: 400 }
          );
        }
      }
    }

    const registrationMode = d.isAtomic ? "OPEN_SIGNUP" : d.registrationMode;
    const isHybridFormat = d.mode === "TEAM" ? d.isHybridFormat : false;
    const allowMultiSquadPlayer =
      d.mode === "TEAM" ? d.allowMultiSquadPlayer : false;
    const effectiveSeedingMode =
      !d.leagueId && d.seedingMode === "LEAGUE_RANK"
        ? "RANDOM"
        : d.seedingMode;

    const cleanAllowedTags =
      !isHybridFormat && d.battleFormat === "LIMITED_CUP"
        ? sanitizeCupTags(d.allowedTags)
        : [];
    const cleanBannedTags =
      !isHybridFormat && d.battleFormat === "LIMITED_CUP"
        ? sanitizeCupTags(d.bannedTags)
        : [];
    const customFormatName =
      !isHybridFormat && d.battleFormat === "LIMITED_CUP"
        ? d.customFormatName?.trim() || null
        : null;

    let normalizedBoards: Array<{
      boardNumber: number;
      battleFormat: (typeof BATTLE_FORMATS)[number];
      allowMegas: boolean;
      maxMegasPerTeam: number;
      allowedTags: string[];
      bannedTags: string[];
      customLabel: string | null;
    }> = [];

    if (d.mode === "TEAM" && isHybridFormat) {
      const expectedBoards = d.teamMatchSize ?? 6;
      if (!d.boardConfigs || d.boardConfigs.length !== expectedBoards) {
        return NextResponse.json(
          {
            error: `Torneios customizáveis por mesa exigem a configuração de todas as ${expectedBoards} mesas.`,
          },
          { status: 400 }
        );
      }

      normalizedBoards = d.boardConfigs
        .sort((a, b) => a.boardNumber - b.boardNumber)
        .map((b, idx) => {
          const bAllowed =
            b.battleFormat === "LIMITED_CUP"
              ? sanitizeCupTags(b.allowedTags)
              : [];
          const bBanned =
            b.battleFormat === "LIMITED_CUP"
              ? sanitizeCupTags(b.bannedTags)
              : [];
          const bMega = getFormatMegaRules(b.battleFormat, bBanned);
          return {
            boardNumber: idx + 1,
            battleFormat: b.battleFormat,
            allowMegas: bMega.allowMegas,
            maxMegasPerTeam: bMega.maxMegasPerTeam,
            allowedTags: bAllowed,
            bannedTags: bBanned,
            customLabel:
              b.battleFormat === "LIMITED_CUP"
                ? b.customLabel?.trim() || null
                : null,
          };
        });
    }

    const tournamentMega = isHybridFormat
      ? {
          allowMegas: normalizedBoards.some((b) => b.allowMegas),
          maxMegasPerTeam: normalizedBoards.some((b) => b.allowMegas) ? 1 : 0,
        }
      : getFormatMegaRules(d.battleFormat, cleanBannedTags);

    const rawTiebreakers = (d.tiebreakerRules ?? []).filter((code) => {
      if (!VALID_TIEBREAKER_SET.has(code)) return false;
      if (code === "LEAGUE_RANK" && !d.leagueId) return false;
      return true;
    });
    const tiebreakerRules =
      rawTiebreakers.length > 0
        ? [...new Set(rawTiebreakers)]
        : getDefaultTiebreakers(Boolean(d.leagueId));

    const slug = slugifyName(d.name);
    const firstStageDuration = d.stages[0].durationMinutes;
    const autoAdvanceRound = d.isAtomic ? true : d.autoAdvanceRound;
    const autoAdvancePhase = d.isAtomic ? true : d.autoAdvancePhase;

    const created = await db.orm.public.Tournament.create({
      leagueId: d.leagueId ?? null,
      name: d.name,
      description: d.description?.trim() || null,
      slug,
      status: d.openImmediately ? "REGISTRATION_OPEN" : "DRAFT",
      mode: d.mode,
      registrationMode,
      seedingMode: effectiveSeedingMode,
      maxParticipants: d.maxParticipants ?? null,
      bestOf: d.bestOf,
      battleFormat: isHybridFormat ? "LIMITED_CUP" : d.battleFormat,
      isHybridFormat,
      allowMegas: tournamentMega.allowMegas,
      maxMegasPerTeam: tournamentMega.maxMegasPerTeam,
      allowedTags: cleanAllowedTags,
      bannedTags: cleanBannedTags,
      customFormatName,
      requireShowSix: d.requireShowSix,
      showSixVisibility: d.showSixVisibility,
      showSixLockPolicy: d.showSixLockPolicy,
      tiebreakerRules,
      teamMatchSize: d.mode === "TEAM" ? (d.teamMatchSize ?? 6) : null,
      teamMaxRosterSize:
        d.mode === "TEAM" ? (d.teamMaxRosterSize ?? 10) : null,
      teamLineupMode: d.mode === "TEAM" ? (d.teamLineupMode ?? "CAPTAIN") : null,
      allowMultiSquadPlayer,
      isAtomic: d.isAtomic,
      startMode: d.startMode,
      roundDurationMinutes: firstStageDuration,
      autoAdvanceRound,
      autoAdvancePhase,
      autoAdvanceDelayMinutes: d.autoAdvanceDelayMinutes,
      chatEnabled: d.chatEnabled,
      registrationOpensAt: d.registrationOpensAt
        ? new Date(d.registrationOpensAt)
        : null,
      registrationClosesAt: d.registrationClosesAt
        ? new Date(d.registrationClosesAt)
        : null,
      startsAt: d.startsAt ? new Date(d.startsAt) : null,
      endsAt: d.endsAt ? new Date(d.endsAt) : null,
    });

    await db.orm.public.TournamentAdmin.create({
      tournamentId: created.id,
      userId: session.user.id,
      role: "MASTER",
    });

    await db.orm.public.TournamentStage.createAll(
      d.stages.map((st, idx) => {
        const isLast = idx === totalStages - 1;
        const option = getAllowedStageFormats(totalStages, idx).find(
          (o) => o.value === st.format
        );
        const isGroup = Boolean(option?.isGroupFormat);
        const isSwiss = st.format === "SWISS";
        const useAutoRounds = isSwiss && st.autoRounds;

        return {
          tournamentId: created.id,
          order: idx + 1,
          name: st.name,
          format: st.format,
          autoRounds: useAutoRounds,
          maxRounds: isSwiss
            ? useAutoRounds
              ? null
              : (st.maxRounds ?? 4)
            : null,
          groupCount: null,
          playersPerGroup: isGroup
            ? (st.playersPerGroup ??
                (st.format === "DOUBLE_ELIM_GROUPS" ? 8 : 4))
            : null,
          advanceCount: isLast ? null : (st.advanceCount ?? null),
          advanceScope: isGroup ? st.advanceScope : "OVERALL",
          timeControlScope: st.timeControlScope,
          durationMinutes: st.durationMinutes,
          releaseAllRoundsAtOnce:
            st.timeControlScope === "PER_STAGE"
              ? true
              : st.releaseAllRoundsAtOnce,
        };
      })
    );

    if (isHybridFormat && normalizedBoards.length > 0) {
      await db.orm.public.TournamentBoardConfig.createAll(
        normalizedBoards.map((b) => ({
          tournamentId: created.id,
          boardNumber: b.boardNumber,
          battleFormat: b.battleFormat,
          allowMegas: b.allowMegas,
          maxMegasPerTeam: b.maxMegasPerTeam,
          allowedTags: b.allowedTags,
          bannedTags: b.bannedTags,
          customLabel: b.customLabel,
        }))
      );
    }

    await db.orm.public.AuditLog.create({
      actorUserId: session.user.id,
      entityType: "TOURNAMENT",
      entityId: created.id,
      action: "CREATE_TOURNAMENT",
      payload: {
        name: created.name,
        slug: created.slug,
        stageCount: totalStages,
        battleFormat: created.battleFormat,
        isHybridFormat,
        allowMegas: created.allowMegas,
        allowMultiSquadPlayer,
        autoAdvanceRound,
        autoAdvancePhase,
      },
    });

    return NextResponse.json(
      {
        tournament: {
          id: created.id,
          slug: created.slug,
          name: created.name,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Erro em POST /api/tournaments:", err);
    return NextResponse.json(
      { error: "Erro interno ao criar torneio." },
      { status: 500 }
    );
  }
}