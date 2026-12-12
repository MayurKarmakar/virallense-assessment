import { and, count, eq, gte, lt } from "drizzle-orm";
import type { DbOrTx } from "../../db/client.ts";
import { documents, questionUsage, users } from "../../db/schema.ts";

export async function findUserByEmail(db: DbOrTx, email: string) {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  return row ?? null;
}

export async function findUserById(db: DbOrTx, userId: string) {
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  return row ?? null;
}

/** Inserts the user, or returns null when the email is taken (unique violation). */
export async function insertUser(db: DbOrTx, email: string, passwordHash: string) {
  const rows = await db
    .insert(users)
    .values({ email, passwordHash })
    .onConflictDoNothing()
    .returning();
  return rows[0] ?? null;
}

/** Cascades remove every row the user owns: sessions, documents, versions, chunks, chats, citations. */
export async function deleteUser(db: DbOrTx, userId: string) {
  await db.delete(users).where(eq(users.id, userId));
}

export function startOfUtcDay(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function countDocuments(db: DbOrTx, userId: string) {
  const [row] = await db.select({ n: count() }).from(documents).where(eq(documents.userId, userId));
  return row?.n ?? 0;
}

/**
 * Questions asked today (UTC): by one user, or by everyone when userId is omitted. Counted from
 * question_usage, which deleting a conversation doesn't touch.
 */
export async function countQuestionsToday(db: DbOrTx, userId?: string) {
  const [row] = await db
    .select({ n: count() })
    .from(questionUsage)
    .where(
      and(
        userId ? eq(questionUsage.userId, userId) : undefined,
        gte(questionUsage.createdAt, startOfUtcDay()),
      ),
    );
  return row?.n ?? 0;
}

/** Record one question against the daily limits, and prune rows no limit looks at any more. */
export async function recordQuestion(db: DbOrTx, userId: string) {
  await db.insert(questionUsage).values({ userId });
  const twoDaysAgo = new Date(startOfUtcDay().getTime() - 2 * 86_400_000);
  await db.delete(questionUsage).where(lt(questionUsage.createdAt, twoDaysAgo));
}
