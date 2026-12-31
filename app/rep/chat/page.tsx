import type { Metadata } from "next";
import { canAccessCustomer, requireViewer } from "@/lib/auth/viewer";
import { getProfile, listCustomers } from "@/lib/data";
import { RepInbox, type InboxCustomer } from "@/components/chat/rep-inbox";

export const metadata: Metadata = { title: "Messages" };

export default async function RepChatPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const viewer = await requireViewer(["rep", "admin"], "/rep/chat");
  const { c } = await searchParams;
  const mine = await listCustomers({ repId: viewer.userId });
  const customers: InboxCustomer[] = mine.map((x) => ({ id: x.id, name: x.name, city: x.city, stage: x.stage }));

  // "Message" on a customer record opens that conversation, including (for admins) one that isn't theirs.
  let initialId: string | undefined;
  if (c) {
    const found = customers.find((x) => x.id === c);
    if (found) initialId = found.id;
    else {
      const p = await getProfile(c);
      if (p && p.role === "customer" && p.assigned_rep_id && canAccessCustomer(viewer, p)) {
        customers.unshift({ id: p.user_id, name: p.name, city: p.city ?? "", stage: p.stage });
        initialId = p.user_id;
      }
    }
  }

  return (
    <div className="h-[calc(100dvh-4rem-2rem)] sm:h-[calc(100dvh-4rem-3rem)] lg:h-[calc(100dvh-4rem-4rem)]">
      <RepInbox customers={customers} initialId={initialId} />
    </div>
  );
}
