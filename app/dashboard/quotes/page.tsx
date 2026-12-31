import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ReceiptIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shared/ui-bits";
import { requireViewer } from "@/lib/auth/viewer";
import { currentQuote, getQuotesForCustomer } from "@/lib/data";

export const metadata: Metadata = { title: "Your quote" };

/** Opens the customer's current quote, or explains that one is on its way. */
export default async function QuotesIndex() {
  const viewer = await requireViewer(["customer"], "/dashboard/quotes");
  const sent = (await getQuotesForCustomer(viewer.userId)).filter((q) => q.status !== "draft");
  const q = currentQuote(sent);
  if (q) redirect(`/dashboard/quotes/${q.id}`);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Quote" title="Your quote" />
      <EmptyState
        icon={ReceiptIcon}
        title="Your quote is on its way"
        description={viewer.profile.assigned_rep_id ? "Your advisor is preparing it from your calculation. You'll get a notification the moment it's ready." : "Once your advisor is assigned, they'll prepare a detailed quote from your calculation."}
      />
    </div>
  );
}
