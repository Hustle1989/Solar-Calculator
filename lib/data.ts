import "server-only";
import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toEquipment, toSizingSettings } from "@/lib/catalog";
import type { Appliance, ApplianceCategory, Customer, Rep } from "@/lib/mock-data";
import { settings as fallbackSettings } from "@/lib/mock-data";
import type { Profile } from "@/lib/db/schema";

const { profiles, calculations, stageEvents } = schema;

// ---------- catalog ----------
export async function getCatalog() {
  const [settingsRow, equipmentRows, applianceRows] = await Promise.all([
    db.query.settings.findFirst(),
    db.select().from(schema.equipment).orderBy(asc(schema.equipment.kind), asc(schema.equipment.spec)),
    db.select().from(schema.appliances).orderBy(asc(schema.appliances.sort)),
  ]);
  return {
    settings: settingsRow ? toSizingSettings(settingsRow) : fallbackSettings,
    equipment: equipmentRows.map(toEquipment),
    appliances: applianceRows.map<Appliance & { active: boolean }>((a) => ({
      id: a.id,
      name: a.name,
      watts: a.watts,
      hours: a.hours,
      category: a.category as ApplianceCategory,
      active: a.active,
    })),
  };
}

// ---------- people ----------
async function latestCalcs(customerIds: string[]) {
  if (customerIds.length === 0) return new Map<string, typeof calculations.$inferSelect>();
  const rows = await db.select().from(calculations).where(inArray(calculations.customer_id, customerIds)).orderBy(desc(calculations.created_at));
  const map = new Map<string, typeof calculations.$inferSelect>();
  for (const r of rows) if (!map.has(r.customer_id)) map.set(r.customer_id, r);
  return map;
}

/** Customers in the shape the UI tables use. Pass a rep id to list only that rep's customers. */
export async function listCustomers(opts: { repId?: string } = {}): Promise<Customer[]> {
  const rows = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.role, "customer"), opts.repId ? eq(profiles.assigned_rep_id, opts.repId) : undefined))
    .orderBy(desc(profiles.created_at));
  const calcs = await latestCalcs(rows.map((r) => r.user_id));
  return rows.map((p) => toCustomer(p, calcs.get(p.user_id)));
}

export function toCustomer(p: Profile, calc?: typeof calculations.$inferSelect): Customer {
  return {
    id: p.user_id,
    name: p.name,
    email: p.email,
    phone: p.phone ?? "",
    city: p.city ?? "",
    address: p.address ?? "",
    propertyType: (p.property_type as Customer["propertyType"]) ?? "Home",
    stage: p.stage,
    repId: p.assigned_rep_id,
    signedUp: p.created_at,
    systemKva: calc?.result.inverterKva ?? 0,
    estimateKobo: calc?.result.totalKobo ?? 0,
    lastActivity: p.updated_at,
  };
}

export type RepOption = { id: string; name: string; online?: boolean; open: number };

export async function listReps(): Promise<(Rep & { open: number })[]> {
  const reps = await db.select().from(profiles).where(eq(profiles.role, "rep")).orderBy(asc(profiles.name));
  const loads = await db
    .select({ rep: profiles.assigned_rep_id, n: count() })
    .from(profiles)
    .where(and(eq(profiles.role, "customer"), sql`${profiles.stage} <> 'completed'`))
    .groupBy(profiles.assigned_rep_id);
  const open = new Map(loads.map((l) => [l.rep, l.n]));
  return reps.map((r) => ({
    id: r.user_id,
    name: r.name,
    email: r.email,
    phone: r.phone ?? "",
    title: r.title ?? "Solar Advisor",
    status: r.active ? "active" : "deactivated",
    online: false,
    joined: r.created_at,
    open: open.get(r.user_id) ?? 0,
  }));
}

export async function getProfile(userId: string) {
  return db.query.profiles.findFirst({ where: eq(profiles.user_id, userId) });
}

/** Everything the customer record pages need. */
export async function getCustomerRecord(userId: string) {
  const profile = await getProfile(userId);
  if (!profile || profile.role !== "customer") return null;
  const [rep, calc, events] = await Promise.all([
    profile.assigned_rep_id ? getProfile(profile.assigned_rep_id) : Promise.resolve(undefined),
    db.query.calculations.findFirst({ where: eq(calculations.customer_id, userId), orderBy: desc(calculations.created_at) }),
    db.select().from(stageEvents).where(eq(stageEvents.customer_id, userId)).orderBy(asc(stageEvents.created_at)),
  ]);
  return { profile, rep, calc, events };
}

// ---------- quotes ----------
export async function getQuotesForCustomer(customerId: string) {
  const qs = await db.select().from(schema.quotes).where(eq(schema.quotes.customer_id, customerId)).orderBy(desc(schema.quotes.created_at));
  if (qs.length === 0) return [];
  const items = await db
    .select()
    .from(schema.quoteItems)
    .where(inArray(schema.quoteItems.quote_id, qs.map((q) => q.id)))
    .orderBy(asc(schema.quoteItems.position));
  return qs.map((q) => ({ ...q, items: items.filter((i) => i.quote_id === q.id) }));
}

export async function getQuoteWithItems(quoteId: string) {
  const q = await db.query.quotes.findFirst({ where: eq(schema.quotes.id, quoteId) });
  if (!q) return null;
  const items = await db.select().from(schema.quoteItems).where(eq(schema.quoteItems.quote_id, quoteId)).orderBy(asc(schema.quoteItems.position));
  const pays = await db.select().from(schema.payments).where(eq(schema.payments.quote_id, quoteId)).orderBy(asc(schema.payments.created_at));
  return { ...q, items, payments: pays };
}

/** The quote that matters now: the newest that isn't replaced/declined. */
export const currentQuote = <T extends { status: string }>(qs: T[]) => qs.find((q) => !["cancelled", "declined"].includes(q.status));

// ---------- calls ----------
export async function getAvailability(repId: string) {
  const rows = await db.select().from(schema.availabilityRules).where(eq(schema.availabilityRules.rep_id, repId)).orderBy(asc(schema.availabilityRules.weekday));
  return rows.map((r) => ({ weekday: r.weekday, start: r.start_time, end: r.end_time }));
}

export type BookingView = { id: string; startsAt: Date; status: "booked" | "cancelled" | "completed"; topic: string; notes: string | null; customerId: string; customerName: string; repId: string; repName: string };

export async function getBookings(opts: { customerId?: string; repId?: string; upcoming?: boolean; status?: "booked" }): Promise<BookingView[]> {
  const rep = sql`rep`;
  const rows = await db.execute<{
    id: string; starts_at: Date; status: BookingView["status"]; topic: string; notes: string | null; customer_id: string; customer_name: string; rep_id: string; rep_name: string;
  }>(sql`
    SELECT b.id, b.starts_at, b.status, b.topic, b.notes, b.customer_id, c.name AS customer_name, b.rep_id, ${rep}.name AS rep_name
    FROM bookings b
    JOIN profiles c ON c.user_id = b.customer_id
    JOIN profiles ${rep} ON ${rep}.user_id = b.rep_id
    WHERE true
      ${opts.customerId ? sql`AND b.customer_id = ${opts.customerId}` : sql``}
      ${opts.repId ? sql`AND b.rep_id = ${opts.repId}` : sql``}
      ${opts.upcoming ? sql`AND b.starts_at > now() - interval '30 minutes'` : sql``}
      ${opts.status ? sql`AND b.status = ${opts.status}` : sql``}
    ORDER BY b.starts_at ${opts.upcoming ? sql`ASC` : sql`DESC`}
    LIMIT 100`);
  return rows.rows.map((r) => ({
    id: r.id,
    startsAt: new Date(r.starts_at),
    status: r.status,
    topic: r.topic,
    notes: r.notes,
    customerId: r.customer_id,
    customerName: r.customer_name,
    repId: r.rep_id,
    repName: r.rep_name,
  }));
}

// ---------- invites ----------
export async function getInviteByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null;
  const hash = createHash("sha256").update(token).digest("hex");
  const invite = await db.query.invites.findFirst({ where: eq(schema.invites.token_hash, hash) });
  if (!invite) return null;
  const inviter = invite.invited_by ? await getProfile(invite.invited_by) : undefined;
  return { ...invite, inviterName: inviter?.name ?? "The team" };
}

export async function hasPendingInvite(email: string) {
  const row = await db.query.invites.findFirst({
    where: and(sql`lower(${schema.invites.email}) = lower(${email})`, sql`${schema.invites.accepted_at} is null`, sql`${schema.invites.revoked_at} is null`, gte(schema.invites.expires_at, new Date())),
  });
  return !!row;
}

export async function listPendingInvites() {
  return db
    .select()
    .from(schema.invites)
    .where(and(sql`${schema.invites.accepted_at} is null`, sql`${schema.invites.revoked_at} is null`, gte(schema.invites.expires_at, new Date())))
    .orderBy(desc(schema.invites.created_at));
}

// ---------- admin ----------
export async function getPaymentTotals() {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [row] = await db
    .select({
      depositsMonth: sql<string>`coalesce(sum(${schema.payments.amount_kobo}) filter (where ${schema.payments.kind} = 'deposit' and ${schema.payments.paid_at} >= ${monthStart}), 0)`,
      allTime: sql<string>`coalesce(sum(${schema.payments.amount_kobo}), 0)`,
    })
    .from(schema.payments)
    .where(eq(schema.payments.status, "success"));
  return { depositsMonth: Number(row?.depositsMonth ?? 0), allTime: Number(row?.allTime ?? 0) };
}

export async function getAdminOverview() {
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [byStage, signups, activity] = await Promise.all([
    db.select({ stage: profiles.stage, n: count() }).from(profiles).where(eq(profiles.role, "customer")).groupBy(profiles.stage),
    db.select({ n: count() }).from(profiles).where(and(eq(profiles.role, "customer"), gte(profiles.created_at, weekAgo))),
    db
      .select({ id: stageEvents.id, to: stageEvents.to_stage, note: stageEvents.note, by: stageEvents.changed_by, at: stageEvents.created_at, customer: profiles.name })
      .from(stageEvents)
      .innerJoin(profiles, eq(profiles.user_id, stageEvents.customer_id))
      .orderBy(desc(stageEvents.created_at))
      .limit(8),
  ]);
  return { byStage: new Map(byStage.map((s) => [s.stage, s.n])), signupsThisWeek: signups[0]?.n ?? 0, activity };
}
