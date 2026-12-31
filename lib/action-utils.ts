import "server-only";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { AuthError } from "@/lib/auth/viewer";

export type ActionResult<T = void> = { ok: true; data?: T } | { ok: false; error: string };

/** A message safe to show the user. */
export class UserError extends Error {}

/** Runs a server action body and turns known errors into a friendly result. Unknown errors go to Sentry, not the user. */
export async function run<T = void>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return data === undefined ? { ok: true } : { ok: true, data };
  } catch (e) {
    if (e instanceof AuthError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input." };
    if (e instanceof UserError) return { ok: false, error: e.message };
    // Caught here, so Next.js never sees it: report it ourselves or it's invisible in Sentry.
    Sentry.captureException(e);
    console.error("[action]", e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/** Postgres unique-violation check (e.g. a slot that was just booked by someone else). */
export function isUniqueViolation(e: unknown, constraint?: string) {
  const err = (e as { cause?: unknown })?.cause ?? e;
  const pg = err as { code?: string; constraint?: string };
  return pg?.code === "23505" && (!constraint || pg.constraint === constraint);
}
