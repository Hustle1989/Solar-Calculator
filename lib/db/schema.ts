// Database schema (Drizzle). Keys are snake_case and match column names, which the Neon Realtime
// Drizzle adapter requires for live queries.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { ApplianceLine } from "@/lib/calc/size-system";

export const roleEnum = pgEnum("role", ["customer", "rep", "admin"]);
export const stageEnum = pgEnum("stage", ["new", "assigned", "quote_sent", "deposit_paid", "site_survey", "installation", "completed"]);
export const equipmentKindEnum = pgEnum("equipment_kind", ["panel", "battery", "inverter"]);

/** One row per Neon Auth user. `user_id` is the Neon Auth user id (neon_auth schema). */
export const profiles = pgTable(
  "profiles",
  {
    user_id: text("user_id").primaryKey(),
    role: roleEnum("role").notNull().default("customer"),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    city: text("city"),
    address: text("address"),
    property_type: text("property_type"),
    title: text("title"),
    stage: stageEnum("stage").notNull().default("new"),
    assigned_rep_id: text("assigned_rep_id").references((): AnyPgColumn => profiles.user_id, { onDelete: "set null" }),
    active: boolean("active").notNull().default(true),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("profiles_role_idx").on(t.role), index("profiles_rep_idx").on(t.assigned_rep_id), index("profiles_email_idx").on(t.email)],
);

/** Single row (id = 1) of admin-editable calculator settings. */
export const settings = pgTable(
  "settings",
  {
    id: integer("id").primaryKey().default(1),
    deposit_percent: integer("deposit_percent").notNull(),
    peak_sun_hours: doublePrecision("peak_sun_hours").notNull(),
    system_efficiency: doublePrecision("system_efficiency").notNull(),
    battery_dod: doublePrecision("battery_dod").notNull(),
    inverter_efficiency: doublePrecision("inverter_efficiency").notNull(),
    inverter_safety_factor: doublePrecision("inverter_safety_factor").notNull(),
    power_factor: doublePrecision("power_factor").notNull(),
    install_percent: doublePrecision("install_percent").notNull(),
    accessories_percent: doublePrecision("accessories_percent").notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("settings_single_row", sql`${t.id} = 1`)],
);

export const appliances = pgTable("appliances", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  watts: integer("watts").notNull(),
  hours: doublePrecision("hours").notNull(),
  category: text("category").notNull(),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
});

export const equipment = pgTable("equipment", {
  id: text("id").primaryKey(),
  kind: equipmentKindEnum("kind").notNull(),
  name: text("name").notNull(),
  /** panel: watts, battery: kWh, inverter: kVA */
  spec: doublePrecision("spec").notNull(),
  price_kobo: bigint("price_kobo", { mode: "number" }).notNull(),
  is_default: boolean("is_default").notNull().default(false),
  active: boolean("active").notNull().default(true),
  updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Summary stored with each saved calculation (recomputed on the server, never trusted from the client). */
export type CalcSummary = {
  inverterKva: number | null;
  panels: number;
  panelWatts: number | null;
  batteryUnits: number;
  batteryKwh: number | null;
  dailyEnergyWh: number;
  peakLoadW: number;
  totalKobo: number;
  depositKobo: number;
  customQuote: boolean;
};

export const calculations = pgTable(
  "calculations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customer_id: text("customer_id")
      .notNull()
      .references(() => profiles.user_id, { onDelete: "cascade" }),
    backup_hours: doublePrecision("backup_hours").notNull(),
    lines: jsonb("lines").$type<ApplianceLine[]>().notNull(),
    result: jsonb("result").$type<CalcSummary>().notNull(),
    /** Prices used for this calculation, so later price changes don't rewrite history. */
    price_snapshot: jsonb("price_snapshot").$type<Record<string, number>>().notNull(),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("calculations_customer_idx").on(t.customer_id, t.created_at)],
);

/** Append-only history of stage changes. */
export const stageEvents = pgTable(
  "stage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customer_id: text("customer_id")
      .notNull()
      .references(() => profiles.user_id, { onDelete: "cascade" }),
    from_stage: stageEnum("from_stage"),
    to_stage: stageEnum("to_stage").notNull(),
    changed_by: text("changed_by"),
    note: text("note"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("stage_events_customer_idx").on(t.customer_id, t.created_at)],
);

// ---------- quotes & payments ----------
export const quoteStatusEnum = pgEnum("quote_status", ["draft", "sent", "accepted", "deposit_paid", "declined", "cancelled"]);
export const paymentKindEnum = pgEnum("payment_kind", ["deposit", "balance"]);
export const paymentMethodEnum = pgEnum("payment_method", ["paystack", "manual"]);
export const paymentStatusEnum = pgEnum("payment_status", ["pending", "success", "failed"]);

export const quoteNumberSeq = pgSequence("quote_number_seq", { startWith: 1001 });

export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number")
      .notNull()
      .unique()
      .default(sql`'Q-' || nextval('quote_number_seq')`),
    customer_id: text("customer_id")
      .notNull()
      .references(() => profiles.user_id, { onDelete: "cascade" }),
    rep_id: text("rep_id").references(() => profiles.user_id, { onDelete: "set null" }),
    status: quoteStatusEnum("status").notNull().default("draft"),
    install_percent: doublePrecision("install_percent").notNull(),
    /** Snapshot of the admin deposit % when the quote was sent. */
    deposit_percent: integer("deposit_percent").notNull(),
    note: text("note"),
    subtotal_kobo: bigint("subtotal_kobo", { mode: "number" }).notNull().default(0),
    total_kobo: bigint("total_kobo", { mode: "number" }).notNull().default(0),
    deposit_kobo: bigint("deposit_kobo", { mode: "number" }).notNull().default(0),
    valid_until: timestamp("valid_until", { withTimezone: true }).notNull(),
    sent_at: timestamp("sent_at", { withTimezone: true }),
    accepted_at: timestamp("accepted_at", { withTimezone: true }),
    deposit_paid_at: timestamp("deposit_paid_at", { withTimezone: true }),
    balance_paid_at: timestamp("balance_paid_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("quotes_customer_idx").on(t.customer_id, t.created_at)],
);

export const quoteItems = pgTable(
  "quote_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quote_id: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    description: text("description").notNull(),
    qty: integer("qty").notNull(),
    unit_kobo: bigint("unit_kobo", { mode: "number" }).notNull(),
  },
  (t) => [index("quote_items_quote_idx").on(t.quote_id, t.position)],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quote_id: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    kind: paymentKindEnum("kind").notNull(),
    method: paymentMethodEnum("method").notNull(),
    /** Paystack reference, or the bank/transfer reference for manual payments. Unique, so a payment is recorded once. */
    reference: text("reference").notNull().unique(),
    amount_kobo: bigint("amount_kobo", { mode: "number" }).notNull(),
    status: paymentStatusEnum("status").notNull().default("pending"),
    recorded_by: text("recorded_by"),
    paid_at: timestamp("paid_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("payments_quote_idx").on(t.quote_id)],
);

// ---------- calls ----------
export const bookingStatusEnum = pgEnum("booking_status", ["booked", "cancelled", "completed"]);

/** One time range per weekday per advisor (Lagos time, "HH:mm"). */
export const availabilityRules = pgTable(
  "availability_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    rep_id: text("rep_id")
      .notNull()
      .references(() => profiles.user_id, { onDelete: "cascade" }),
    weekday: integer("weekday").notNull(),
    start_time: text("start_time").notNull(),
    end_time: text("end_time").notNull(),
  },
  (t) => [uniqueIndex("availability_rep_day_uq").on(t.rep_id, t.weekday), check("availability_weekday", sql`${t.weekday} between 0 and 6`)],
);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customer_id: text("customer_id")
      .notNull()
      .references(() => profiles.user_id, { onDelete: "cascade" }),
    rep_id: text("rep_id")
      .notNull()
      .references(() => profiles.user_id, { onDelete: "cascade" }),
    starts_at: timestamp("starts_at", { withTimezone: true }).notNull(),
    ends_at: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: bookingStatusEnum("status").notNull().default("booked"),
    topic: text("topic").notNull(),
    notes: text("notes"),
    cancelled_by: text("cancelled_by"),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // The database itself refuses a double-booking, even if two people click at the same moment.
    uniqueIndex("bookings_rep_slot_uq").on(t.rep_id, t.starts_at).where(sql`${t.status} = 'booked'`),
    index("bookings_customer_idx").on(t.customer_id, t.starts_at),
  ],
);

/** Claimed before a reminder is sent, so a re-run of the cron never sends twice. */
export const remindersSent = pgTable(
  "reminders_sent",
  {
    booking_id: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    sent_at: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.booking_id, t.kind] })],
);

// ---------- notifications & invites ----------
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    user_id: text("user_id")
      .notNull()
      .references(() => profiles.user_id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    href: text("href").notNull(),
    read_at: timestamp("read_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.user_id, t.created_at)],
);

export const inviteRoleEnum = pgEnum("invite_role", ["rep", "admin"]);

export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name"),
    role: inviteRoleEnum("role").notNull().default("rep"),
    /** SHA-256 of the token; the token itself is only ever in the link. */
    token_hash: text("token_hash").notNull().unique(),
    invited_by: text("invited_by").references(() => profiles.user_id, { onDelete: "set null" }),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    accepted_at: timestamp("accepted_at", { withTimezone: true }),
    accepted_by: text("accepted_by"),
    revoked_at: timestamp("revoked_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invites_email_idx").on(t.email)],
);

export type Profile = typeof profiles.$inferSelect;
export type Role = Profile["role"];
export type QuoteRow = typeof quotes.$inferSelect;
export type QuoteItemRow = typeof quoteItems.$inferSelect;
export type BookingRow = typeof bookings.$inferSelect;
