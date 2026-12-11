import { createDb } from "./db.ts";

/** A Prisma client for tests, plus a helper that empties every table. */
export function testDb() {
  const db = createDb();
  const reset = async () => {
    await db.$executeRawUnsafe(
      'TRUNCATE "Vote", "PollOption", "Poll", "TripDoc", "Member", "Trip" CASCADE',
    );
  };
  return { db, reset };
}
