import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

type Exec = Pick<typeof db, "insert" | "select">;
export type NotificationInput = { title: string; body: string; href: string };

/** In-app notifications. The bell is a live query, so recipients see these instantly. */
export async function notify(exec: Exec, userIds: (string | null | undefined)[], n: NotificationInput) {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  if (ids.length === 0) return;
  await exec.insert(schema.notifications).values(ids.map((user_id) => ({ user_id, ...n })));
}

export async function notifyAdmins(exec: Exec, n: NotificationInput) {
  const admins = await exec
    .select({ id: schema.profiles.user_id })
    .from(schema.profiles)
    .where(and(eq(schema.profiles.role, "admin"), eq(schema.profiles.active, true)));
  await notify(
    exec,
    admins.map((a) => a.id),
    n,
  );
}
