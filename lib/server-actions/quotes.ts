"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { assertViewer, AuthError, canAccessCustomer } from "@/lib/auth/viewer";
import { isUniqueViolation, run, UserError, type ActionResult } from "@/lib/action-utils";
import { notify } from "@/lib/notify";
import { logBusinessEvent } from "@/lib/business-events";
import { getCatalog } from "@/lib/data";
import { computeQuoteTotals } from "@/lib/quotes";
import { naira } from "@/lib/format";
import type { Stage } from "@/lib/stages";

const { quotes, quoteItems, payments, profiles, stageEvents } = schema;

const itemSchema = z.object({
  description: z.string().trim().min(1, "Every line needs a description.").max(160),
  qty: z.number().int().min(1).max(10_000),
  unitKobo: z.number().int().min(0).max(1e13),
});
const saveSchema = z.object({
  customerId: z.string().min(1),
  quoteId: z.string().uuid().optional(),
  items: z.array(itemSchema).min(1, "Add at least one line item.").max(60),
  installPercent: z.number().min(0).max(0.5),
  note: z.string().trim().max(2000).optional(),
});

async function loadCustomerFor(viewerRoles: ("rep" | "admin")[], customerId: string) {
  const viewer = await assertViewer(viewerRoles);
  const customer = await db.query.profiles.findFirst({ where: and(eq(profiles.user_id, customerId), eq(profiles.role, "customer")) });
  if (!customer || !canAccessCustomer(viewer, customer)) throw new AuthError(403, "You don't have access to this customer.");
  return { viewer, customer };
}

/** Creates or updates a draft (or an unaccepted sent quote) and returns its id. Totals are computed here. */
export async function saveQuote(input: unknown): Promise<ActionResult<{ quoteId: string }>> {
  return run(async () => {
    const data = saveSchema.parse(input);
    const { viewer, customer } = await loadCustomerFor(["rep", "admin"], data.customerId);
    const { settings } = await getCatalog();
    const totals = computeQuoteTotals(data.items, data.installPercent, settings.depositPercent);

    const quoteId = await db.transaction(async (tx) => {
      let id = data.quoteId;
      if (id) {
        const existing = await tx.query.quotes.findFirst({ where: and(eq(quotes.id, id), eq(quotes.customer_id, customer.user_id)) });
        if (!existing) throw new UserError("Quote not found.");
        if (!["draft", "sent"].includes(existing.status)) throw new UserError("This quote has been accepted and can't be edited. Create a new one instead.");
        await tx
          .update(quotes)
          .set({ install_percent: data.installPercent, deposit_percent: settings.depositPercent, note: data.note || null, subtotal_kobo: totals.subtotal, total_kobo: totals.total, deposit_kobo: totals.deposit, updated_at: new Date() })
          .where(eq(quotes.id, id));
        await tx.delete(quoteItems).where(eq(quoteItems.quote_id, id));
      } else {
        const [created] = await tx
          .insert(quotes)
          .values({
            customer_id: customer.user_id,
            rep_id: customer.assigned_rep_id ?? viewer.userId,
            status: "draft",
            install_percent: data.installPercent,
            deposit_percent: settings.depositPercent,
            note: data.note || null,
            subtotal_kobo: totals.subtotal,
            total_kobo: totals.total,
            deposit_kobo: totals.deposit,
            valid_until: new Date(Date.now() + 14 * 86_400_000),
          })
          .returning({ id: quotes.id });
        id = created.id;
      }
      await tx.insert(quoteItems).values(data.items.map((it, i) => ({ quote_id: id!, position: i, description: it.description, qty: it.qty, unit_kobo: it.unitKobo })));
      return id!;
    });
    revalidatePath(`/rep/customers/${customer.user_id}`);
    return { quoteId };
  });
}

/** Sends a quote: older unaccepted quotes are replaced, the customer moves to "Quote ready" and is notified. */
export async function sendQuote(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const { quoteId } = z.object({ quoteId: z.string().uuid() }).parse(input);
    const q = await db.query.quotes.findFirst({ where: eq(quotes.id, quoteId) });
    if (!q) throw new UserError("Quote not found.");
    const { viewer, customer } = await loadCustomerFor(["rep", "admin"], q.customer_id);
    if (!["draft", "sent"].includes(q.status)) throw new UserError("Only a draft can be sent.");
    const itemCount = (await db.select({ id: quoteItems.id }).from(quoteItems).where(eq(quoteItems.quote_id, quoteId))).length;
    if (itemCount === 0 || q.total_kobo <= 0) throw new UserError("Add line items before sending.");

    await db.transaction(async (tx) => {
      await tx
        .update(quotes)
        .set({ status: "cancelled", updated_at: new Date() })
        .where(and(eq(quotes.customer_id, customer.user_id), ne(quotes.id, quoteId), inArray(quotes.status, ["draft", "sent"])));
      await tx.update(quotes).set({ status: "sent", sent_at: new Date(), valid_until: new Date(Date.now() + 14 * 86_400_000), updated_at: new Date() }).where(eq(quotes.id, quoteId));
      if (customer.stage === "assigned") {
        await tx.update(profiles).set({ stage: "quote_sent", updated_at: new Date() }).where(eq(profiles.user_id, customer.user_id));
        await tx.insert(stageEvents).values({ customer_id: customer.user_id, from_stage: "assigned", to_stage: "quote_sent", changed_by: viewer.profile.name, note: `Quote ${q.number} sent` });
      }
      await notify(tx, [customer.user_id], {
        title: "Your quote is ready",
        body: `${viewer.profile.name} sent quote ${q.number} for ${naira(q.total_kobo)}.`,
        href: `/dashboard/quotes/${quoteId}`,
      });
    });
    logBusinessEvent("quote_sent", "Quote sent", {
      "solar.quote.id": quoteId,
      "solar.customer.id": customer.user_id,
      "solar.quote.total_kobo": q.total_kobo,
    });
    revalidatePath(`/rep/customers/${customer.user_id}`);
  });
}

/** The customer accepts a sent quote. It's locked from here on; the deposit is due. */
export async function acceptQuote(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const viewer = await assertViewer(["customer"]);
    const { quoteId } = z.object({ quoteId: z.string().uuid() }).parse(input);
    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .update(quotes)
        .set({ status: "accepted", accepted_at: new Date(), updated_at: new Date() })
        .where(and(eq(quotes.id, quoteId), eq(quotes.customer_id, viewer.userId), eq(quotes.status, "sent")))
        .returning();
      const q = rows[0];
      if (!q) return null;
      if (q.valid_until.getTime() < Date.now()) throw new UserError("This quote has expired. Ask your advisor for an updated one.");
      await tx.insert(stageEvents).values({ customer_id: viewer.userId, from_stage: viewer.profile.stage, to_stage: viewer.profile.stage, changed_by: viewer.profile.name, note: `Accepted quote ${q.number}` });
      await notify(tx, [q.rep_id], {
        title: "Quote accepted",
        body: `${viewer.profile.name} accepted ${q.number}. Deposit of ${naira(q.deposit_kobo)} is due.`,
        href: `/rep/customers/${viewer.userId}`,
      });
      return q;
    });
    if (!updated) throw new UserError("This quote can't be accepted (it may have been replaced or already accepted).");
    revalidatePath(`/dashboard/quotes/${quoteId}`);
  });
}

const depositSchema = z.object({ quoteId: z.string().uuid(), reference: z.string().trim().min(3, "Enter the transfer or receipt reference.").max(80) });

/**
 * Admin records a deposit received offline (e.g. bank transfer). Paystack will record online deposits into the
 * same table later. Moves the customer to "Deposit paid".
 */
export async function recordDeposit(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const viewer = await assertViewer(["admin"]);
    const { quoteId, reference } = depositSchema.parse(input);
    const q = await db.query.quotes.findFirst({ where: eq(quotes.id, quoteId) });
    if (!q) throw new UserError("Quote not found.");
    if (q.status !== "accepted") throw new UserError("The customer must accept the quote before a deposit is recorded.");
    const customer = await db.query.profiles.findFirst({ where: eq(profiles.user_id, q.customer_id) });
    try {
      await db.transaction(async (tx) => {
        await tx.insert(payments).values({ quote_id: q.id, kind: "deposit", method: "manual", reference: `manual:${reference}`, amount_kobo: q.deposit_kobo, status: "success", recorded_by: viewer.profile.name, paid_at: new Date() });
        const moved = await tx.update(quotes).set({ status: "deposit_paid", deposit_paid_at: new Date(), updated_at: new Date() }).where(and(eq(quotes.id, q.id), eq(quotes.status, "accepted"))).returning({ id: quotes.id });
        if (moved.length === 0) throw new UserError("This deposit was already recorded.");
        const from = (customer?.stage ?? "quote_sent") as Stage;
        await tx.update(profiles).set({ stage: "deposit_paid", updated_at: new Date() }).where(eq(profiles.user_id, q.customer_id));
        await tx.insert(stageEvents).values({ customer_id: q.customer_id, from_stage: from, to_stage: "deposit_paid", changed_by: viewer.profile.name, note: `Deposit ${naira(q.deposit_kobo)} received (ref ${reference})` });
        await notify(tx, [q.customer_id], { title: "Deposit received", body: `We've received your ${naira(q.deposit_kobo)} deposit. Your site survey is next.`, href: "/dashboard" });
        await notify(tx, [q.rep_id], { title: "Deposit paid", body: `${customer?.name ?? "Your customer"} paid the ${q.number} deposit. Schedule the site survey.`, href: `/rep/customers/${q.customer_id}` });
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError("That reference has already been recorded.");
      throw e;
    }
    logBusinessEvent("deposit_paid", "Deposit recorded", {
      "solar.quote.id": q.id,
      "solar.customer.id": q.customer_id,
      "solar.payment.amount_kobo": q.deposit_kobo,
      "solar.payment.method": "manual",
    });
    revalidatePath("/admin", "layout");
    revalidatePath(`/rep/customers/${q.customer_id}`);
  });
}

/** Rep or admin records that the balance was paid (offline, after installation). */
export async function markBalancePaid(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const { quoteId, reference } = z.object({ quoteId: z.string().uuid(), reference: z.string().trim().max(80).optional() }).parse(input);
    const q = await db.query.quotes.findFirst({ where: eq(quotes.id, quoteId) });
    if (!q) throw new UserError("Quote not found.");
    const { viewer } = await loadCustomerFor(["rep", "admin"], q.customer_id);
    if (q.status !== "deposit_paid") throw new UserError("The deposit must be paid first.");
    if (q.balance_paid_at) return;
    await db.transaction(async (tx) => {
      await tx.insert(payments).values({ quote_id: q.id, kind: "balance", method: "manual", reference: `manual-balance:${q.id}${reference ? `:${reference}` : ""}`, amount_kobo: q.total_kobo - q.deposit_kobo, status: "success", recorded_by: viewer.profile.name, paid_at: new Date() });
      await tx.update(quotes).set({ balance_paid_at: new Date(), updated_at: new Date() }).where(eq(quotes.id, q.id));
      await notify(tx, [q.customer_id], { title: "Balance received", body: `Thank you! Your ${naira(q.total_kobo - q.deposit_kobo)} balance is recorded as paid.`, href: "/dashboard" });
    });
    revalidatePath(`/rep/customers/${q.customer_id}`);
  });
}
