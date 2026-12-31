"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { assertViewer, AuthError } from "@/lib/auth/viewer";
import { run, UserError, type ActionResult } from "@/lib/action-utils";
import { notifyAdmins } from "@/lib/notify";

const { profiles, notifications, invites } = schema;

// ---------- profile ----------
const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name.").max(80),
  phone: z.string().trim().max(24).regex(/^[0-9 +()-]*$/, "Enter a valid phone number.").optional(),
  city: z.string().trim().max(60).optional(),
  address: z.string().trim().max(160).optional(),
  propertyType: z.enum(["Home", "Office", "Shop", "Warehouse", "School"]).optional(),
  title: z.string().trim().max(60).optional(),
});

export async function updateMyProfile(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const viewer = await assertViewer(["customer", "rep", "admin"]);
    const p = profileSchema.parse(input);
    await db
      .update(profiles)
      .set({
        name: p.name,
        phone: p.phone || null,
        city: p.city || null,
        address: p.address || null,
        ...(viewer.profile.role === "customer" ? { property_type: p.propertyType ?? viewer.profile.property_type } : { title: p.title || viewer.profile.title }),
        updated_at: new Date(),
      })
      .where(eq(profiles.user_id, viewer.userId));
    revalidatePath("/", "layout");
  });
}

// ---------- notifications ----------
export async function markNotificationsRead(input: unknown): Promise<ActionResult> {
  return run(async () => {
    const viewer = await assertViewer(["customer", "rep", "admin"]);
    const { ids } = z.object({ ids: z.array(z.string().uuid()).max(100).optional() }).parse(input ?? {});
    await db
      .update(notifications)
      .set({ read_at: new Date() })
      .where(and(eq(notifications.user_id, viewer.userId), isNull(notifications.read_at), ids ? inArray(notifications.id, ids) : undefined));
  });
}

// ---------- invites ----------
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  name: z.string().trim().max(80).optional(),
  role: z.enum(["rep", "admin"]).default("rep"),
});

/** Creates an invite and returns the one-time link path. Only the token's hash is stored. */
export async function createInvite(input: unknown): Promise<ActionResult<{ path: string; expiresAt: string }>> {
  return run(async () => {
    const viewer = await assertViewer(["admin"]);
    const { email, name, role } = inviteSchema.parse(input);
    const existing = await db.query.profiles.findFirst({ where: sql`lower(${profiles.email}) = ${email}` });
    if (existing && existing.role !== "customer") throw new UserError(`${email} already has a ${existing.role} account.`);
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);
    await db.transaction(async (tx) => {
      // A new invite replaces any earlier pending one for the same email.
      await tx.update(invites).set({ revoked_at: new Date() }).where(and(eq(invites.email, email), isNull(invites.accepted_at), isNull(invites.revoked_at)));
      await tx.insert(invites).values({ email, name: name || null, role, token_hash: hashToken(token), invited_by: viewer.userId, expires_at: expiresAt });
    });
    revalidatePath("/admin/reps");
    return { path: `/invite/${token}`, expiresAt: expiresAt.toISOString() };
  });
}

export async function revokeInvite(input: unknown): Promise<ActionResult> {
  return run(async () => {
    await assertViewer(["admin"]);
    const { inviteId } = z.object({ inviteId: z.string().uuid() }).parse(input);
    await db.update(invites).set({ revoked_at: new Date() }).where(and(eq(invites.id, inviteId), isNull(invites.accepted_at)));
    revalidatePath("/admin/reps");
  });
}

/** The signed-in user accepts an invite sent to their email. */
export async function acceptInvite(input: unknown): Promise<ActionResult<{ home: string }>> {
  return run(async () => {
    const viewer = await assertViewer(["customer", "rep", "admin"]);
    const { token } = z.object({ token: z.string().min(20).max(200) }).parse(input);
    const invite = await db.query.invites.findFirst({ where: eq(invites.token_hash, hashToken(token)) });
    if (!invite || invite.revoked_at) throw new UserError("This invite link isn't valid any more. Ask for a new one.");
    if (invite.accepted_at) throw new UserError("This invite has already been used.");
    if (invite.expires_at.getTime() < Date.now()) throw new UserError("This invite has expired. Ask for a new one.");
    if (invite.email.toLowerCase() !== viewer.email.toLowerCase()) {
      throw new AuthError(403, `This invite is for ${invite.email}. Sign in with that email to accept it.`);
    }
    await db.transaction(async (tx) => {
      const claimed = await tx
        .update(invites)
        .set({ accepted_at: new Date(), accepted_by: viewer.userId })
        .where(and(eq(invites.id, invite.id), isNull(invites.accepted_at), isNull(invites.revoked_at)))
        .returning({ id: invites.id });
      if (claimed.length === 0) throw new UserError("This invite has already been used.");
      await tx
        .update(profiles)
        .set({ role: invite.role, title: invite.role === "rep" ? "Solar Advisor" : "Administrator", name: viewer.profile.name || invite.name || viewer.profile.name, updated_at: new Date() })
        .where(eq(profiles.user_id, viewer.userId));
      await notifyAdmins(tx, { title: "Invite accepted", body: `${viewer.profile.name} joined as ${invite.role === "rep" ? "a solar advisor" : "an admin"}.`, href: "/admin/reps" });
    });
    revalidatePath("/", "layout");
    return { home: invite.role === "rep" ? "/rep" : "/admin" };
  });
}
