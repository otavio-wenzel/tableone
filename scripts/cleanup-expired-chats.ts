import { db } from "../src/prisma/db";

async function cleanupExpiredChats() {
  const now = new Date();
  const tournaments = await db.orm.public.Tournament.all();

  const expired = tournaments.filter(
    (t) => t.chatExpiresAt !== null && t.chatExpiresAt <= now
  );

  let cleanedTournaments = 0;
  for (const t of expired) {
    await db.orm.public.TournamentChatMessage
      .where({ tournamentId: t.id })
      .deleteAll();
    cleanedTournaments++;
  }

  console.log(
    `Limpeza concluída: ${cleanedTournaments} torneio(s) com chat expirado (>7 dias) limpos.`
  );
}

cleanupExpiredChats()
  .catch((err) => {
    console.error("Erro na limpeza de chats:", err);
    process.exit(1);
  })
  .finally(() => db.close());