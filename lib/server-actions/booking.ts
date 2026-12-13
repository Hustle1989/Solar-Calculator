"use server";

import { revalidatePath } from "next/cache";
import { and, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { assertViewer, AuthError } from "@/lib/auth/viewer";
import { isUniqueViolation, run, UserError, type ActionResult } from "@/lib/action-utils";
import { notify } from "@/lib/notify";
import { logBusinessEvent } from "@/lib/business-events";
import { LEAD_TIME_MS, lagosYmd, SLOT_MINUTES, slotsForDay } from "@/lib/booking/slots";
import { formatDateTime } from "@/lib/format";

const { availabilityRules, bookings } = schema;
const HHMM = /^([01]\d|2[0-3]):(00|30)$/;
const MAX_DAYS_AHEAD = 14;

// ---------- advisor availability ----------
const rulesSchema = z
  .array(z.object({ weekday: z.number().int().min(0).max(6), start: z.string().regex(HHMM), end: z.string().regex(HHMM) }))
  .max(7)
  .refine((rs) => rs.every((r) => r.start < r.end), "Each day's end time must be after its start time.")
  .refine((rs) => new Set(rs.map((r) => r.weekday)).size === rs.length, "Only one time range per day.");

export async function saveAvailability(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const viewer = await assertViewer(["rep", "admin"]);
    const rules = rulesSchema.parse(input);
    await db.transaction(async (tx) => {
      await tx.delete(availabilityRules).where(eq(availabilityRules.rep_id, viewer.userId));
      if (rules.length) await tx.insert(availabilityRules).values(rules.map((r) => ({ rep_id: viewer.userId, weekday: r.weekday, start_time: r.start, end_time: r.end })));
    });
    revalidatePath("/rep/availability");
  });
}

// ---------- booking ----------
const bookSchema = z.object({
  startsAt: z.coerce.date(),
  topic: z.string().trim().min(2).max(80),
  notes: z.string().trim().max(500).optional(),
  rescheduleId: z.string().uuid().optional(),
});

/** Checks the slot against the advisor's hours, lead time, window and existing bookings. */
async function assertSlotOpen(repId: string, startsAt: Date, ignoreBookingId?: string) {
  const now = new Date();
  if (startsAt.getTime() - now.getTime() < LEAD_TIME_MS) throw new UserError("Calls need to be booked at least 2 hours ahead.");
  if (startsAt.getTime() - now.getTime() > MAX_DAYS_AHEAD * 86_400_000) throw new UserError("You can book up to 14 days ahead.");
  const [rules, taken] = await Promise.all([
    db.select().from(availabilityRules).where(eq(availabilityRules.rep_id, repId)),
    db.select({ id: bookings.id, starts_at: bookings.starts_at }).from(bookings).where(and(eq(bookings.rep_id, repId), eq(bookings.status, "booked"), gte(bookings.starts_at, now))),
  ]);
  const open = slotsForDay(
    lagosYmd(startsAt),
    rules.map((r) => ({ weekday: r.weekday, start: r.start_time, end: r.end_time })),
    taken.filter((t) => t.id !== ignoreBookingId).map((t) => t.starts_at),
    now,
  );
  if (!open.some((s) => s.getTime() === startsAt.getTime())) throw new UserError("That time isn't available. Pick another slot.");
}

export async function bookCall(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const viewer = await assertViewer(["customer"]);
    const { startsAt, topic, notes, rescheduleId } = bookSchema.parse(input);
    const repId = viewer.profile.assigned_rep_id;
    if (!repId) throw new UserError("Booking opens once your advisor is assigned.");
    await assertSlotOpen(repId, startsAt, rescheduleId);

    try {
      await db.transaction(async (tx) => {
        if (rescheduleId) {
          const old = await tx
            .update(bookings)
            .set({ status: "cancelled", cancelled_by: viewer.profile.name })
            .where(and(eq(bookings.id, rescheduleId), eq(bookings.customer_id, viewer.userId), eq(bookings.status, "booked")))
            .returning();
          if (old.length === 0) throw new UserError("The call you're rescheduling no longer exists.");
          if (old[0].starts_at.getTime() - Date.now() < LEAD_TIME_MS) throw new UserError("Calls can only be moved up to 2 hours before they start.");
        }
        await tx.insert(bookings).values({
          customer_id: viewer.userId,
          rep_id: repId,
          starts_at: startsAt,
          ends_at: new Date(startsAt.getTime() + SLOT_MINUTES * 60_000),
          topic,
          notes: notes || null,
        });
        await notify(tx, [repId], {
          title: rescheduleId ? "Call rescheduled" : "New call booked",
          body: `${viewer.profile.name}: ${formatDateTime(startsAt)} · ${topic}`,
          href: `/rep/customers/${viewer.userId}`,
        });
        await notify(tx, [viewer.userId], {
          title: rescheduleId ? "Call moved" : "Call booked",
          body: `Video call on ${formatDateTime(startsAt)}. We'll remind you before it starts.`,
          href: "/dashboard/book",
        });
      });
    } catch (e) {
      // The unique index refuses a slot that someone else booked a moment ago.
      if (isUniqueViolation(e, "bookings_rep_slot_uq")) throw new UserError("That slot was just taken. Please pick another time.");
      throw e;
    }
    logBusinessEvent("booking_created", rescheduleId ? "Call rescheduled" : "Call booked", {
      "solar.rep.id": repId,
      "solar.booking.rescheduled": Boolean(rescheduleId),
    });
    revalidatePath("/dashboard", "layout");
  });
}

export async function cancelBooking(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const viewer = await assertViewer(["customer", "rep", "admin"]);
    const { bookingId } = z.object({ bookingId: z.string().uuid() }).parse(input);
    const b = await db.query.bookings.findFirst({ where: eq(bookings.id, bookingId) });
    if (!b || b.status !== "booked") throw new UserError("That call isn't booked any more.");
    const isParty = b.customer_id === viewer.userId || b.rep_id === viewer.userId || viewer.profile.role === "admin";
    if (!isParty) throw new AuthError(403, "You can't cancel this call.");
    if (viewer.profile.role === "customer" && b.starts_at.getTime() - Date.now() < LEAD_TIME_MS) {
      throw new UserError("Calls can only be cancelled up to 2 hours before they start. Message your advisor instead.");
    }
    await db.transaction(async (tx) => {
      await tx.update(bookings).set({ status: "cancelled", cancelled_by: viewer.profile.name }).where(eq(bookings.id, b.id));
      const other = viewer.userId === b.customer_id ? b.rep_id : b.customer_id;
      await notify(tx, [other], {
        title: "Call cancelled",
        body: `${viewer.profile.name} cancelled the call on ${formatDateTime(b.starts_at)}.`,
        href: other === b.rep_id ? `/rep/customers/${b.customer_id}` : "/dashboard/book",
      });
    });
    revalidatePath("/dashboard", "layout");
    revalidatePath("/rep", "layout");
  });
}

/** Marks a past call as completed (advisor). */
export async function completeBooking(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const viewer = await assertViewer(["rep", "admin"]);
    const { bookingId } = z.object({ bookingId: z.string().uuid() }).parse(input);
    const updated = await db
      .update(bookings)
      .set({ status: "completed" })
      .where(and(eq(bookings.id, bookingId), eq(bookings.status, "booked"), viewer.profile.role === "admin" ? undefined : eq(bookings.rep_id, viewer.userId)))
      .returning({ id: bookings.id, customer: bookings.customer_id });
    if (updated.length === 0) throw new UserError("That call can't be marked as done.");
    revalidatePath(`/rep/customers/${updated[0].customer}`);
  });
}

