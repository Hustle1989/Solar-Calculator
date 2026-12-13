"use client";

import { useRouter } from "next/navigation";
import { BellIcon } from "lucide-react";
import type { SealedLiveQuery } from "@neon/realtime/client";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import { markNotificationsRead } from "@/lib/server-actions/account";
import { useLive } from "@/components/realtime/realtime-root";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type NotificationRow = { id: string; title: string; body: string; href: string; read_at: Date | string | null; created_at: Date | string };
export type BellData = { userId: string; sealedQuery: SealedLiveQuery<NotificationRow>; initialData: NotificationRow[] };

/** Live notification bell: new notifications appear instantly; opening the menu marks them read. */
export function NotificationBell({ userId, sealedQuery, initialData }: BellData) {
  const router = useRouter();
  const { rows } = useLive("notifications", userId, sealedQuery, initialData);
  const unread = rows.filter((n) => !n.read_at).length;

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open && unread > 0) void markNotificationsRead({});
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${unread} unread`}>
          <BellIcon />
          {unread > 0 && (
            <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-gold-gradient px-1 text-[0.6rem] font-bold text-black ring-2 ring-background tabular-nums">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70vh] w-80 overflow-y-auto">
        <DropdownMenuLabel className="flex items-center justify-between">
          Notifications {unread > 0 && <Badge className="bg-gold-soft text-gold-text">{unread} new</Badge>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {rows.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>}
        {rows.map((n) => (
          <DropdownMenuItem key={n.id} onSelect={() => router.push(n.href)} className="items-start gap-3 py-2.5">
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-gold")} />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{n.title}</span>
              <span className="block text-xs text-muted-foreground">{n.body}</span>
              <span className="mt-1 block text-[0.7rem] text-muted-foreground" suppressHydrationWarning>
                {timeAgo(new Date(n.created_at))}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
