import type { Metadata } from "next";
import { PageHeader, SectionTitle } from "@/components/shared/ui-bits";
import { AvailabilityEditor } from "@/components/rep/availability-editor";
import { CallsList } from "@/components/rep/calls-list";
import { requireViewer } from "@/lib/auth/viewer";
import { getAvailability, getBookings } from "@/lib/data";

export const metadata: Metadata = { title: "Availability" };

export default async function AvailabilityPage() {
  const viewer = await requireViewer(["rep", "admin"], "/rep/availability");
  const [rules, calls] = await Promise.all([getAvailability(viewer.userId), getBookings({ repId: viewer.userId, upcoming: true, status: "booked" })]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Availability" title="When can customers book you?" description="Customers can book 30-minute video calls inside these hours, at least 2 hours ahead and up to 14 days out." />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <AvailabilityEditor key={JSON.stringify(rules)} initial={rules} />
        <section>
          <SectionTitle>Booked calls</SectionTitle>
          <CallsList calls={calls} emptyText="Calls your customers book will appear here." />
        </section>
      </div>
    </div>
  );
}
