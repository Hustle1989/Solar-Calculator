import "server-only";
import { StreamClient } from "@stream-io/node-sdk";
import type { Profile } from "@/lib/db/schema";

// Stream Chat + Video share one app, one API key and one user token.
// The secret signs user tokens, so this module is server-only.

export const streamConfigured = () => Boolean(process.env.NEXT_PUBLIC_STREAM_API_KEY && process.env.STREAM_API_SECRET);

let client: StreamClient | undefined;

export function stream(): StreamClient {
  if (client) return client;
  const key = process.env.NEXT_PUBLIC_STREAM_API_KEY;
  const secret = process.env.STREAM_API_SECRET;
  if (!key || !secret) throw new Error("Stream isn't configured: set NEXT_PUBLIC_STREAM_API_KEY and STREAM_API_SECRET in .env.local.");
  client = new StreamClient(key, secret, { timeout: 10_000 });
  return client;
}

type StreamPerson = Pick<Profile, "user_id" | "name" | "role">;

/** Creates or updates Stream users. Admins get Stream's `admin` role; everyone else is a plain `user`. */
export async function upsertStreamUsers(people: StreamPerson[]) {
  await stream().upsertUsers(people.map((p) => ({ id: p.user_id, name: p.name, role: p.role === "admin" ? "admin" : "user" })));
}

export const customerChannelId = (customerId: string) => `customer-${customerId}`;
export const bookingCallId = (bookingId: string) => `booking-${bookingId}`;

/**
 * Makes sure the customer's chat channel exists and its members are exactly the customer and their
 * assigned advisor. Safe to call any number of times. A reassignment swaps the old advisor out, and a
 * channel someone else created under this id is corrected here.
 */
export async function syncCustomerChannel(customer: StreamPerson, rep: StreamPerson) {
  await upsertStreamUsers([customer, rep]);
  const channel = stream().chat.channel("messaging", customerChannelId(customer.user_id));
  const wanted = [customer.user_id, rep.user_id];
  const { members } = await channel.getOrCreate({
    data: { created_by_id: rep.user_id, members: wanted.map((user_id) => ({ user_id })), custom: { name: customer.name } },
  });
  const current = members.map((m) => m.user_id);
  const add = wanted.filter((id) => !current.includes(id));
  const remove = current.filter((id) => !wanted.includes(id));
  if (add.length) await channel.update({ add_members: add.map((user_id) => ({ user_id })) });
  if (remove.length) await channel.update({ remove_members: remove });
  return customerChannelId(customer.user_id);
}

/** The video call for a booked slot: both people are members, so either can join it. */
export async function ensureBookingCall(bookingId: string, startsAt: Date, customer: StreamPerson, rep: StreamPerson) {
  await upsertStreamUsers([customer, rep]);
  const id = bookingCallId(bookingId);
  await stream()
    .video.call("default", id)
    .getOrCreate({ data: { created_by_id: rep.user_id, starts_at: startsAt, members: [{ user_id: customer.user_id }, { user_id: rep.user_id }] } });
  return id;
}
