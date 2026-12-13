"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClockIcon, CheckIcon, VideoIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDay, formatTime } from "@/lib/format";
import { cancelBooking, completeBooking } from "@/lib/server-actions/booking";
import { Button } from "@/components/ui/button";
import { EmptyState, UserAvatar } from "@/components/shared/ui-bits";
import { useCall } from "@/components/call/call-provider";

export type CallItem = { id: string; startsAt: Date; status: "booked" | "cancelled" | "completed"; topic: string; notes: string | null; customerId: string; customerName: string };

/** An advisor's calls: start (preview call screen), open the record, mark done or cancel. */
export function CallsList({ calls, showCustomer = true, emptyText }: { calls: CallItem[]; showCustomer?: boolean; emptyText: string }) {
  const router = useRouter();
  const { joinBookingCall } = useCall();
  if (calls.length === 0) return <EmptyState icon={VideoIcon} title="No calls" description={emptyText} />;

  const act = async (fn: typeof cancelBooking, id: string, ok: string) => {
    const res = await fn({ bookingId: id });
    if (res.ok) {
      toast.success(ok);
      router.refresh();
    } else toast.error(res.error);
  };

  return (
    <ul className="space-y-3">
      {calls.map((b) => {
        const past = b.startsAt.getTime() < Date.now();
        return (
          <li key={b.id} className={cn("rounded-xl border bg-card p-4", b.status !== "booked" && "opacity-60")}>
            <div className="flex items-center gap-3">
              {showCustomer ? <UserAvatar name={b.customerName} /> : <span className="grid size-8 place-items-center rounded-lg bg-gold-soft text-gold-text"><VideoIcon className="size-4" /></span>}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{showCustomer ? b.customerName : b.topic}</p>
                <p className="flex items-center gap-1 text-xs text-muted-foreground" suppressHydrationWarning>
                  <CalendarClockIcon className="size-3" /> {formatDay(b.startsAt)} · {formatTime(b.startsAt)}
                  {b.status !== "booked" && <span className="ml-1 capitalize">· {b.status}</span>}
                </p>
              </div>
            </div>
            {showCustomer && <p className="mt-2 text-sm text-muted-foreground">{b.topic}</p>}
            {b.notes && <p className="mt-1 text-xs text-muted-foreground italic">&ldquo;{b.notes}&rdquo;</p>}
            {b.status === "booked" && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => joinBookingCall({ bookingId: b.id, peerName: b.customerName })}>
                  <VideoIcon /> Start call
                </Button>
                {showCustomer && (
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/rep/customers/${b.customerId}`}>Open record</Link>
                  </Button>
                )}
                {past ? (
                  <Button size="sm" variant="ghost" onClick={() => act(completeBooking, b.id, "Marked as done")}>
                    <CheckIcon /> Done
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => act(cancelBooking, b.id, "Call cancelled. The customer has been notified.")}>
                    <XIcon /> Cancel
                  </Button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
