import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import {
  BATTLE_FORMATS,
  DEFAULT_TIEBREAKERS,
  slugifyName,
} from "@/lib/tournament-constants";
import { getFormatMegaRules } from "@/lib/battle-formats";
import { getLeagueAdminRole } from "@/lib/leagues";

const ALLOWED_TIEBREAKERS = [
  "HEAD_TO_HEAD",
  "SONNEBORN_BERGER",
  "OWP",
  "LEAGUE_UPSET_SCORE",
  "GAME_DIFF",
  "LEAGUE_RANK",
] as const;

const boardConfigSchema = z.object({
  boardNumber: z.number().int().min(1).max(15),
  battleFormat: z.enum(BATTLE_FORMATS),
  allowMegas: z.boolean().default(false),
  maxMegasPerTeam: z.number().int().min(0).max(6).default(0),
});

const stageInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  format: z.enum([
    "SWISS",
    "SINGLE_ELIMINATION",
    "DOUBLE_ELIMINATION",
    "ROUND_ROBIN",
    "DOUBLE_ELIM_GROUPS",
  ]),
  maxRounds: z.number().int().min(1).max(20).nullable().optional(),
  playersPerGroup: z.number().int().min(2).max(64).nullable().optional(),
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
  mode: z.enum(["SOLO", "TEAM"]).default("SOLO"),
  registrationMode: z.enum(["MANUAL_ONLY", "OPEN_SIGNUP"]).default("OPEN_SIGNUP"),
  seedingMode: z.enum(["RANDOM", "MANUAL", "LEAGUE_RANK"]).default("RANDOM"),
  maxParticipants: z.number().int().min(2).max(512).nullable().optional(),
  bestOf: z.number().int().min(1).max(7).default(3),

  leagueId: z.string().uuid().nullable().optional(),

  battleFormat: z.enum(BATTLE_FORMATS).default("GREAT"),
  isHybridFormat: z.boolean().default(false),
  allowMegas: z.boolean().default(false),
  maxMegasPerTeam: z.number().int().min(0).max(6).default(0),

  requireShowSix: z.boolean().default(true),
  showSixVisibility: z
    .enum(["PUBLIC", "OPPONENT_ONLY"])
    .default("OPPONENT_ONLY"),
  showSixLockPolicy: z
    .enum(["FIXED_TOURNAMENT", "PER_ROUND"])
    .default("FIXED_TOURNAMENT"),

  tiebreakerRules: z.array(z.enum(ALLOWED_TIEBREAKERS)).optional(),

  isAtomic: z.boolean().default(false),
  startMode: z.enum(["MANUAL", "AUTOMATIC"]).default("MANUAL"),
  autoAdvanceRound: z.boolean().default(false),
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
  boardConfigs: z.array(boardConfigSchema).optional(),

  openImmediately: z.boolean().default(true),
});

export async function GET() {
  try {
    const allTournaments = await db.orm.public.Tournament.all();
    const active = allTournaments
      .filter((t) => !t.deletedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    if (active.length === 0) {
      return NextResponse.json({ tournaments: [] });
    }

    const ids = active.map((t) => t.id);
    const [participants, stages] = await Promise.all([
      db.orm.public.Participant.where((p) => p.tournamentId.in(ids)).all(),
      db.orm.public.TournamentStage.where((s) => s.tournamentId.in(ids)).all(),
    ]);

    const countByTournament: Record<string, number> = {};
    for (const p of participants) {
      countByTournament[p.tournamentId] =
        (countByTournament[p.tournamentId] ?? 0) + 1;
    }

    const stagesByTournament: Record<string, typeof stages> = {};
    for (const s of stages) {
      if (!stagesByTournament[s.tournamentId]) {
        stagesByTournament[s.tournamentId] = [];
      }
      stagesByTournament[s.tournamentId].push(s);
    }

    const result = active.map((t) => {
      const tStages = (stagesByTournament[t.id] ?? []).sort(
        (a, b) => a.order - b.order
      );
      return {
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
        mode: t.mode,
        registrationMode: t.registrationMode,
        battleFormat: t.battleFormat,
        isHybridFormat: t.isHybridFormat,
        allowMegas: t.allowMegas,
        requireShowSix: t.requireShowSix,
        isAtomic: t.isAtomic,
        startMode: t.startMode,
        roundDurationMinutes: t.roundDurationMinutes,
        maxParticipants: t.maxParticipants,
        participantCount: countByTournament[t.id] ?? 0,
        stageCount: tStages.length,
        primaryStageFormat: tStages[0]?.format ?? null,
        stageFormats: tStages.map((s) => s.format),
        leagueId: t.leagueId,
        startsAt: t.startsAt,
        endsAt: t.endsAt,
        createdAt: t.createdAt,
      };
    });

    return NextResponse.json({ tournaments: result });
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

    // Blindagem: só permite vincular a uma Liga se o criador for admin ativo dela
    let validatedLeagueId: string | null = null;
    if (d.leagueId) {
      const league = await db.orm.public.League
        .where({ id: d.leagueId })
        .first();
      if (!league || league.deletedAt) {
        return NextResponse.json(
          { error: "Liga informada não encontrada." },
          { status: 404 }
        );
      }

      const leagueRole = await getLeagueAdminRole(league.id, session.user.id);
      if (!leagueRole) {
        return NextResponse.json(
          {
            error:
              "Apenas administradores da liga podem vincular torneios a ela.",
          },
          { status: 403 }
        );
      }

      validatedLeagueId = league.id;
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

    if (
      d.registrationOpensAt &&
      d.registrationClosesAt &&
      new Date(d.registrationClosesAt) <= new Date(d.registrationOpensAt)
    ) {
      return NextResponse.json(
        {
          error:
            "O fechamento das inscrições deve ser posterior à abertura das inscrições.",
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

    for (let i = 0; i < d.stages.length; i++) {
      const stage = d.stages[i];
      const isLastStage = i === d.stages.length - 1;
      const isGroupStage =
        stage.format === "ROUND_ROBIN" || stage.format === "DOUBLE_ELIM_GROUPS";

      if (!isLastStage && !stage.advanceCount) {
        return NextResponse.json(
          {
            error: `Fase ${i + 1} (${stage.name}): informe quantos participantes se classificam para a próxima fase.`,
          },
          { status: 400 }
        );
      }

      if (
        isGroupStage &&
        stage.playersPerGroup &&
        stage.advanceScope === "PER_GROUP" &&
        stage.advanceCount &&
        stage.advanceCount >= stage.playersPerGroup
      ) {
        return NextResponse.json(
          {
            error: `Fase ${i + 1} (${stage.name}): o número de classificados por grupo deve ser menor que o limite de jogadores por grupo.`,
          },
          { status: 400 }
        );
      }
    }

    const registrationMode = d.isAtomic ? "OPEN_SIGNUP" : d.registrationMode;
    const isHybridFormat = d.mode === "TEAM" ? d.isHybridFormat : false;
    const formatMegaRules = getFormatMegaRules(d.battleFormat);
    const allowMegas =
      d.battleFormat === "LIMITED_CUP"
        ? d.allowMegas
        : formatMegaRules.allowMegas;
    const maxMegasPerTeam = allowMegas
      ? Math.max(1, d.maxMegasPerTeam || formatMegaRules.maxMegasPerTeam)
      : 0;

    if (d.mode === "TEAM" && isHybridFormat) {
      const expectedBoards = d.teamMatchSize ?? 6;
      if (!d.boardConfigs || d.boardConfigs.length !== expectedBoards) {
        return NextResponse.json(
          {
            error: `Torneios híbridos exigem a configuração de todas as ${expectedBoards} mesas.`,
          },
          { status: 400 }
        );
      }
    }

    const slug = slugifyName(d.name);
    const firstStageDuration = d.stages[0].durationMinutes;
    const tiebreakerRules =
      d.tiebreakerRules && d.tiebreakerRules.length > 0
        ? [...new Set(d.tiebreakerRules)]
        : DEFAULT_TIEBREAKERS;

    if (d.leagueId) {
    const leagueRole = await getLeagueAdminRole(d.leagueId, session.user.id);
    if (!leagueRole) {
        return NextResponse.json(
        { error: "Apenas administradores da liga podem criar edições vinculadas a ela." },
        { status: 403 }
        );
    }
    }

    const created = await db.orm.public.Tournament.create({
      name: d.name,
      slug,
      status: d.openImmediately ? "REGISTRATION_OPEN" : "DRAFT",
      mode: d.mode,
      registrationMode,
      seedingMode: d.seedingMode,
      maxParticipants: d.maxParticipants ?? null,
      bestOf: d.bestOf,
      battleFormat: d.battleFormat,
      isHybridFormat,
      allowMegas,
      maxMegasPerTeam,
      requireShowSix: d.requireShowSix,
      showSixVisibility: d.showSixVisibility,
      showSixLockPolicy: d.showSixLockPolicy,
      tiebreakerRules,
      teamMatchSize: d.mode === "TEAM" ? (d.teamMatchSize ?? 6) : null,
      teamMaxRosterSize: d.mode === "TEAM" ? (d.teamMaxRosterSize ?? 10) : null,
      teamLineupMode: d.mode === "TEAM" ? (d.teamLineupMode ?? "CAPTAIN") : null,
      isAtomic: d.isAtomic,
      startMode: d.startMode,
      roundDurationMinutes: firstStageDuration,
      autoAdvanceRound: d.isAtomic ? true : d.autoAdvanceRound,
      autoAdvanceDelayMinutes: d.autoAdvanceDelayMinutes,
      chatEnabled: d.chatEnabled,
      leagueId: validatedLeagueId,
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
        const isLast = idx === d.stages.length - 1;
        const isGroup =
          st.format === "ROUND_ROBIN" || st.format === "DOUBLE_ELIM_GROUPS";

        return {
          tournamentId: created.id,
          order: idx + 1,
          name: st.name,
          format: st.format,
          maxRounds: st.format === "SWISS" ? (st.maxRounds ?? 4) : null,
          groupCount: null,
          playersPerGroup: isGroup ? (st.playersPerGroup ?? 4) : null,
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

    if (isHybridFormat && d.boardConfigs && d.boardConfigs.length > 0) {
      await db.orm.public.TournamentBoardConfig.createAll(
        d.boardConfigs.map((b) => ({
          tournamentId: created.id,
          boardNumber: b.boardNumber,
          battleFormat: b.battleFormat,
          allowMegas: b.allowMegas,
          maxMegasPerTeam: b.allowMegas ? Math.max(1, b.maxMegasPerTeam) : 0,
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
        stageCount: d.stages.length,
      },
    });

    return NextResponse.json(
      { tournament: { id: created.id, slug: created.slug, name: created.name } },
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