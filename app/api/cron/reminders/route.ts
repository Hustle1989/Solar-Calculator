// Call reminders, run every 5 minutes by a scheduler (Cloudways cron or cron-job.org):
//   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/cron/reminders
// Each reminder is claimed (INSERT … ON CONFLICT DO NOTHING) before it's created, so overlapping or repeated
// runs never notify twice. Reminders are in-app notifications for now; email joins in Phase 2.
import { timingSafeEqual } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { pool } from "@/lib/db";
import { formatDateTime } from "@/lib/format";

// Sentry Crons alerts when a run is missed (the scheduler stopped calling us) or fails.
// Sentry creates or updates the "call-reminders" monitor from this config on each check-in.
const MONITOR_CONFIG: Parameters<typeof Sentry.withMonitor>[2] = {
  schedule: { type: "crontab", value: "*/5 * * * *" },
  checkinMargin: 3, // minutes late before a run counts as missed
  maxRuntime: 4, // minutes a run may take before it counts as failed
  timezone: "Africa/Lagos",
  failureIssueThreshold: 2, // two missed or failed runs in a row before an issue opens
  recoveryThreshold: 1,
};

const WINDOWS = [
  { kind: "24h", label: "tomorrow", minMs: 60 * 60_000, maxMs: 24 * 60 * 60_000 },
  { kind: "1h", label: "in about an hour", minMs: 0, maxMs: 60 * 60_000 },
] as const;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 16) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function runReminders() {
  const sent: { booking: string; kind: string }[] = [];
  for (const w of WINDOWS) {
    // Claim due reminders atomically; only claimed rows get a notification.
    const claimed = await pool.query<{ booking_id: string; starts_at: Date; customer_id: string; rep_id: string; customer_name: string; rep_name: string }>(
      `WITH due AS (
         SELECT b.id FROM bookings b
         WHERE b.status = 'booked'
           AND b.starts_at > now() + ($1 || ' milliseconds')::interval
           AND b.starts_at <= now() + ($2 || ' milliseconds')::interval
       ), claim AS (
         INSERT INTO reminders_sent (booking_id, kind) SELECT id, $3 FROM due
         ON CONFLICT DO NOTHING RETURNING booking_id
       )
       SELECT b.id AS booking_id, b.starts_at, b.customer_id, b.rep_id, c.name AS customer_name, r.name AS rep_name
       FROM claim JOIN bookings b ON b.id = claim.booking_id
       JOIN profiles c ON c.user_id = b.customer_id JOIN profiles r ON r.user_id = b.rep_id`,
      [String(w.minMs), String(w.maxMs), w.kind],
    );
    for (const b of claimed.rows) {
      await pool.query(
        `INSERT INTO notifications (user_id, title, body, href) VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)`,
        [
          b.customer_id, `Your call is ${w.label}`, `Video call with ${b.rep_name} on ${formatDateTime(b.starts_at)}.`, "/dashboard/book",
          b.rep_id, `Call ${w.label}`, `With ${b.customer_name} on ${formatDateTime(b.starts_at)}.`, `/rep/customers/${b.customer_id}`,
        ],
      );
      sent.push({ booking: b.booking_id, kind: w.kind });
    }
  }
  return sent;
}

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  // Local runs skip the check-in: nothing calls this every 5 minutes in dev, so Sentry would report missed runs.
  const sent =
    process.env.NODE_ENV === "development" ? await runReminders() : await Sentry.withMonitor("call-reminders", runReminders, MONITOR_CONFIG);
  Sentry.logger.info("Call reminders run finished", { "solar.reminders.sent": sent.length });
  return Response.json({ ok: true, sent: sent.length, reminders: sent }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = POST;
