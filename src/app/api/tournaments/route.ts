import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/prisma/db";
import { getCurrentUser } from "@/lib/auth/session";
import { DEFAULT_TIEBREAKERS, slugifyName } from "@/lib/tournaments";

const boardConfigSchema = z.object({
  boardNumber: z.number().int().min(1).max(15),
  battleFormat: z.enum(["GREAT", "ULTRA", "MASTER", "LIMITED_CUP"]),
  allowMegas: z.boolean().default(false),
  maxMegasPerTeam: z.number().int().min(0).max(6).default(0),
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

  battleFormat: z.enum(["GREAT", "ULTRA", "MASTER", "LIMITED_CUP"]).default("GREAT"),
  isHybridFormat: z.boolean().default(false),
  allowMegas: z.boolean().default(false),
  maxMegasPerTeam: z.number().int().min(0).max(6).default(0),

  requireShowSix: z.boolean().default(true),
  showSixVisibility: z.enum(["PUBLIC", "OPPONENT_ONLY"]).default("OPPONENT_ONLY"),
  showSixLockPolicy: z
    .enum(["FIXED_TOURNAMENT", "PER_ROUND"])
    .default("FIXED_TOURNAMENT"),

  isAtomic: z.boolean().default(false),
  roundDurationMinutes: z.number().int().min(10).max(20160).default(1440),
  autoAdvanceRound: z.boolean().default(false),
  autoAdvanceDelayMinutes: z.number().int().min(1).max(30).default(2),
  chatEnabled: z.boolean().default(false),

  startsAt: z.string().datetime().nullable().optional(),
  registrationClosesAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),

  stageFormat: z
    .enum([
      "SWISS",
      "SINGLE_ELIMINATION",
      "DOUBLE_ELIMINATION",
      "ROUND_ROBIN",
      "DOUBLE_ELIM_GROUPS",
    ])
    .default("SWISS"),
  maxRounds: z.number().int().min(1).max(20).nullable().optional(),
  groupCount: z.number().int().min(1).max(32).nullable().optional(),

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

    const countByTournament = new Map<string, number>();
    for (const p of participants) {
      countByTournament.set(
        p.tournamentId,
        (countByTournament.get(p.tournamentId) ?? 0) + 1
      );
    }

    const firstStageByTournament = new Map<string, (typeof stages)[number]>();
    for (const s of stages) {
      const current = firstStageByTournament.get(s.tournamentId);
      if (!current || s.order < current.order) {
        firstStageByTournament.set(s.tournamentId, s);
      }
    }

    const result = active.map((t) => {
      const primaryStage = firstStageByTournament.get(t.id);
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
        roundDurationMinutes: t.roundDurationMinutes,
        maxParticipants: t.maxParticipants,
        participantCount: countByTournament.get(t.id) ?? 0,
        primaryStageFormat: primaryStage?.format ?? null,
        startsAt: t.startsAt,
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

    // Regras de consistência do domínio
    const registrationMode = d.isAtomic ? "OPEN_SIGNUP" : d.registrationMode;
    const isHybridFormat = d.mode === "TEAM" ? d.isHybridFormat : false;
    const allowMegas = d.allowMegas;
    const maxMegasPerTeam = allowMegas ? Math.max(1, d.maxMegasPerTeam) : 0;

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
      tiebreakerRules: DEFAULT_TIEBREAKERS,
      teamMatchSize: d.mode === "TEAM" ? (d.teamMatchSize ?? 6) : null,
      teamMaxRosterSize: d.mode === "TEAM" ? (d.teamMaxRosterSize ?? 10) : null,
      teamLineupMode: d.mode === "TEAM" ? (d.teamLineupMode ?? "CAPTAIN") : null,
      isAtomic: d.isAtomic,
      roundDurationMinutes: d.roundDurationMinutes,
      autoAdvanceRound: d.isAtomic ? true : d.autoAdvanceRound,
      autoAdvanceDelayMinutes: d.autoAdvanceDelayMinutes,
      chatEnabled: d.chatEnabled,
      startsAt: d.startsAt ? new Date(d.startsAt) : null,
      registrationClosesAt: d.registrationClosesAt
        ? new Date(d.registrationClosesAt)
        : null,
      endsAt: d.endsAt ? new Date(d.endsAt) : null,
    });

    await db.orm.public.TournamentAdmin.create({
      tournamentId: created.id,
      userId: session.user.id,
      role: "MASTER",
    });

    await db.orm.public.TournamentStage.create({
      tournamentId: created.id,
      order: 1,
      name: "Fase Principal",
      format: d.stageFormat,
      maxRounds: d.stageFormat === "SWISS" ? (d.maxRounds ?? 4) : null,
      groupCount:
        d.stageFormat === "ROUND_ROBIN" || d.stageFormat === "DOUBLE_ELIM_GROUPS"
          ? (d.groupCount ?? 1)
          : null,
      advanceCount: null,
    });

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
      payload: { name: created.name, slug: created.slug, mode: created.mode },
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
