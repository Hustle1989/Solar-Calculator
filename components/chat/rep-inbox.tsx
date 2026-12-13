"use client";

import { useEffect, useMemo, useState } from "react";
import { MessageSquareIcon, SearchIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import type { Stage } from "@/lib/stages";
import { Input } from "@/components/ui/input";
import { StageBadge } from "@/components/shared/stage";
import { EmptyState, UserAvatar } from "@/components/shared/ui-bits";
import { useStream } from "@/components/stream/stream-provider";
import { CustomerChat } from "./chat-conversation";

export type InboxCustomer = { id: string; name: string; city: string; stage: Stage };

const cidFor = (customerId: string) => `messaging:customer-${customerId}`;
const LIST_EVENTS = new Set(["message.new", "notification.message_new", "notification.mark_read", "message.read", "notification.added_to_channel", "channel.truncated"]);

/** An advisor's conversations: one per assigned customer, with the latest message and unread count. */
export function RepInbox({ customers, initialId }: { customers: InboxCustomer[]; initialId?: string }) {
  const { chat, userId } = useStream();
  const [activeId, setActiveId] = useState<string | null>(initialId ?? customers[0]?.id ?? null);
  const [mobileShowChat, setMobileShowChat] = useState(Boolean(initialId));
  const [q, setQ] = useState("");
  const [version, setVersion] = useState(0);

  // Load (and watch) this advisor's channels so previews and unread counts stay live.
  useEffect(() => {
    if (!chat) return;
    let cancelled = false;
    const bump = () => !cancelled && setVersion((v) => v + 1);
    chat
      .queryChannels({ type: "messaging", members: { $in: [userId] } }, [{ last_message_at: -1 }], { limit: 30, watch: true, state: true, message_limit: 1 })
      .then(bump)
      .catch((e) => console.error("[chat] inbox", e));
    const sub = chat.on((e) => {
      if (LIST_EVENTS.has(e.type)) bump();
    });
    return () => {
      cancelled = true;
      sub.unsubscribe();
    };
  }, [chat, userId]);

  const list = useMemo(() => {
    void version;
    return customers
      .filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()))
      .map((c) => {
        const channel = chat?.activeChannels[cidFor(c.id)];
        const last = channel?.lastMessage();
        return { c, last, unread: channel && c.id !== activeId ? channel.countUnread() : 0 };
      })
      .sort((a, b) => (b.last?.created_at?.getTime() ?? 0) - (a.last?.created_at?.getTime() ?? 0) || a.c.name.localeCompare(b.c.name));
  }, [customers, q, chat, version, activeId]);
  const active = customers.find((c) => c.id === activeId);

  if (customers.length === 0) {
    return (
      <div className="grid h-full place-items-center rounded-2xl border bg-card">
        <EmptyState icon={MessageSquareIcon} title="No conversations yet" description="When a customer is assigned to you, your chat with them appears here." />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 overflow-hidden rounded-2xl border bg-card">
      <aside className={cn("flex w-full shrink-0 flex-col border-r md:w-80", mobileShowChat && "hidden md:flex")} aria-label="Conversations">
        <div className="border-b p-3">
          <div className="relative">
            <SearchIcon className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customers" className="pl-8" aria-label="Search customers" />
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {list.map(({ c, last, unread }) => (
            <li key={c.id}>
              <button
                onClick={() => {
                  setActiveId(c.id);
                  setMobileShowChat(true);
                }}
                aria-current={activeId === c.id ? "true" : undefined}
                className={cn("flex w-full items-start gap-3 border-b px-3 py-3 text-left transition hover:bg-muted/60", activeId === c.id && "bg-gold-soft hover:bg-gold-soft")}
              >
                <UserAvatar name={c.name} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">{c.name}</span>
                    <span className="ml-auto shrink-0 text-[0.7rem] text-muted-foreground" suppressHydrationWarning>
                      {last?.created_at ? timeAgo(last.created_at) : ""}
                    </span>
                  </span>
                  <span className={cn("mt-0.5 block truncate text-xs text-muted-foreground", unread > 0 && "font-medium text-foreground")}>
                    {last ? (last.type === "deleted" ? "Message deleted" : last.text || "📎 Attachment") : "No messages yet"}
                  </span>
                  <span className="mt-1.5 flex items-center gap-2">
                    <StageBadge stage={c.stage} className="h-4.5 text-[0.65rem]" />
                    {unread > 0 && (
                      <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-gold-gradient px-1.5 text-[0.65rem] font-bold text-black" aria-label={`${unread} unread`}>
                        {unread}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <div className={cn("min-w-0 flex-1", !mobileShowChat && "hidden md:block")}>
        {active ? (
          <CustomerChat
            key={active.id}
            customerId={active.id}
            peer={{ id: active.id, name: active.name, subtitle: active.city || "Customer" }}
            onBack={() => setMobileShowChat(false)}
          />
        ) : (
          <div className="grid h-full place-items-center text-sm text-muted-foreground">Select a conversation</div>
        )}
      </div>
    </div>
  );
}
