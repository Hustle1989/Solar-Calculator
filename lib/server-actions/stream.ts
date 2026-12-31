"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { assertViewer, AuthError, canAccessCustomer } from "@/lib/auth/viewer";
import { run, UserError, type ActionResult } from "@/lib/action-utils";
import { getProfile } from "@/lib/data";
import { ensureBookingCall, streamConfigured, syncCustomerChannel, upsertStreamUsers } from "@/lib/stream";

const customerSchema = z.object({ customerId: z.string().min(1) });

function requireStream() {
  if (!streamConfigured()) throw new UserError("Chat and video aren't set up yet.");
}

/** The customer and their advisor, if the viewer may talk to them. */
async function loadConversation(input: unknown) {
  const viewer = await assertViewer(["customer", "rep", "admin"]);
  const { customerId } = customerSchema.parse(input);
  const customer = await getProfile(customerId);
  if (!customer || customer.role !== "customer") throw new UserError("Customer not found.");
  if (!canAccessCustomer(viewer, customer)) throw new AuthError(403, "You don't have access to this customer.");
  const rep = customer.assigned_rep_id ? await getProfile(customer.assigned_rep_id) : undefined;
  return { viewer, customer, rep };
}

/** Opens the customer's chat: creates the channel on first use and keeps its members correct. */
export async function openCustomerChat(input: unknown): Promise<ActionResult<{ channelId: string }>> {
  return run(async () => {
    requireStream();
    const { customer, rep } = await loadConversation(input);
    if (!rep) throw new UserError("No advisor is assigned yet.");
    return { channelId: await syncCustomerChannel(customer, rep) };
  });
}

/**
 * Who a "Video call" button rings: a customer rings their advisor; an advisor (or admin) rings the
 * customer. The browser then creates the ringing call with these members.
 */
export async function prepareCall(input: unknown): Promise<ActionResult<{ callId: string; memberIds: string[] }>> {
  return run(async () => {
    requireStream();
    const { viewer, customer, rep } = await loadConversation(input);
    const peer = viewer.profile.role === "customer" ? rep : customer;
    if (!peer) throw new UserError("No advisor is assigned yet.");
    if (peer.user_id === viewer.userId) throw new UserError("You can't call yourself.");
    await upsertStreamUsers([viewer.profile, peer]);
    return { callId: randomUUID(), memberIds: [viewer.userId, peer.user_id] };
  });
}

const bookingSchema = z.object({ bookingId: z.string().uuid() });

/** The video room for a booked call. Only the customer, the advisor and admins can join it. */
export async function prepareBookingCall(input: unknown): Promise<ActionResult<{ callId: string }>> {
  return run(async () => {
    requireStream();
    const viewer = await assertViewer(["customer", "rep", "admin"]);
    const { bookingId } = bookingSchema.parse(input);
    const booking = await db.query.bookings.findFirst({ where: eq(schema.bookings.id, bookingId) });
    if (!booking) throw new UserError("Booking not found.");
    const allowed = viewer.profile.role === "admin" || viewer.userId === booking.customer_id || viewer.userId === booking.rep_id;
    if (!allowed) throw new AuthError(403, "You don't have access to this call.");
    if (booking.status !== "booked") throw new UserError(`This call was ${booking.status}.`);
    const [customer, rep] = await Promise.all([getProfile(booking.customer_id), getProfile(booking.rep_id)]);
    if (!customer || !rep) throw new UserError("Booking not found.");
    if (viewer.profile.role === "admin" && viewer.userId !== rep.user_id) await upsertStreamUsers([viewer.profile]);
    return { callId: await ensureBookingCall(booking.id, booking.starts_at, customer, rep) };
  });
}
