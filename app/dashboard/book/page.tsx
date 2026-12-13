import type { Metadata } from "next";
import { HeadsetIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shared/ui-bits";
import { BookingPicker, type SlotRow } from "@/components/booking/booking-picker";
import { requireViewer } from "@/lib/auth/viewer";
import { getAvailability, getBookings, getProfile } from "@/lib/data";
import { live, loadLive } from "@/lib/realtime";

export const metadata: Metadata = { title: "Book a call" };

export default async function BookPage() {
  const viewer = await requireViewer(["customer"], "/dashboard/book");
  const repId = viewer.profile.assigned_rep_id;
  if (!repId) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader eyebrow="Book a call" title="Video call with your advisor" />
        <EmptyState icon={HeadsetIcon} title="Booking opens once your advisor is assigned" description="We're matching you with a solar advisor now. You'll be able to book a call as soon as they're assigned." />
      </div>
    );
  }
  const [rep, rules, mine, slots] = await Promise.all([
    getProfile(repId),
    getAvailability(repId),
    getBookings({ customerId: viewer.userId, upcoming: true, status: "booked" }),
    loadLive<SlotRow>(live.repSlots(repId)),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Book a call"
        title={`Video call with ${rep?.name.split(" ")[0] ?? "your advisor"}`}
        description="Pick a time that suits you. You'll get reminders before the call, and you can join right from here."
      />
      <BookingPicker
        userId={viewer.userId}
        rep={{ id: repId, name: rep?.name ?? "Your advisor", title: rep?.title ?? "Solar Advisor" }}
        rules={rules}
        myBookings={mine.map((b) => ({ id: b.id, startsAt: b.startsAt, topic: b.topic }))}
        slots={slots}
      />
    </div>
  );
}
