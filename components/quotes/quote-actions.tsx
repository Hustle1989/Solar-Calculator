"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BanknoteIcon, CheckCircle2Icon, CreditCardIcon, DownloadIcon, Loader2Icon, MessageSquareIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDate, naira } from "@/lib/format";
import type { QuoteStatus } from "@/lib/mock-data";
import { acceptQuote } from "@/lib/server-actions/quotes";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { goldButton } from "@/components/shared/styles";

export type QuoteActionsProps = {
  quoteId: string;
  number: string;
  status: QuoteStatus;
  depositKobo: number;
  balanceKobo: number;
  validUntil: Date;
  depositPaidAt: Date | null;
  balancePaidAt: Date | null;
  repName: string;
};

/** What the customer can do with their quote at each step. Online card payment arrives with Paystack. */
export function QuoteActions(p: QuoteActionsProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const expired = p.validUntil.getTime() < Date.now();

  return (
    <div className="space-y-4">
      {p.status === "sent" && (
        <div className="gold-border rounded-2xl p-5">
          <p className="text-sm text-muted-foreground">Deposit to book installation</p>
          <p className="font-display text-3xl font-extrabold text-gold-gradient">{naira(p.depositKobo)}</p>
          {expired ? (
            <p className="mt-3 text-sm text-destructive">This quote expired on {formatDate(p.validUntil)}. Ask {p.repName} for an updated one.</p>
          ) : (
            <Button className={cn(goldButton, "mt-4 h-11 w-full text-base")} onClick={() => setOpen(true)}>
              Accept quote
            </Button>
          )}
          <p className="mt-3 text-center text-xs text-muted-foreground" suppressHydrationWarning>
            Valid until {formatDate(p.validUntil)}
          </p>
        </div>
      )}

      {p.status === "accepted" && (
        <div className="gold-border space-y-4 rounded-2xl p-5">
          <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2Icon className="size-5" /> Quote accepted
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Deposit due now</p>
            <p className="font-display text-3xl font-extrabold text-gold-gradient">{naira(p.depositKobo)}</p>
          </div>
          <Button className={cn(goldButton, "h-11 w-full")} disabled title="Online payments arrive with Paystack">
            <CreditCardIcon /> Pay online (coming soon)
          </Button>
          <div className="flex gap-2 rounded-xl bg-muted/60 p-3 text-sm">
            <BanknoteIcon className="mt-0.5 size-4 shrink-0 text-gold-text" />
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Pay by bank transfer.</span> {p.repName} will send you our account details. This page updates the moment your
              deposit is confirmed.
            </p>
          </div>
        </div>
      )}

      {p.status === "deposit_paid" && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
          <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2Icon className="size-5" /> Deposit paid
          </div>
          <p className="mt-1 text-sm text-muted-foreground" suppressHydrationWarning>
            {naira(p.depositKobo)} received{p.depositPaidAt ? ` on ${formatDate(p.depositPaidAt)}` : ""}.{" "}
            {p.balancePaidAt ? `Balance of ${naira(p.balanceKobo)} paid on ${formatDate(p.balancePaidAt)}. Thank you!` : `Balance of ${naira(p.balanceKobo)} is due after installation.`}
          </p>
        </div>
      )}

      {(p.status === "cancelled" || p.status === "declined") && (
        <div className="rounded-2xl border bg-muted/40 p-5 text-sm text-muted-foreground">
          This quote was replaced by a newer one.{" "}
          <Link href="/dashboard/quotes" className="font-medium text-gold-text hover:underline">
            See your current quote
          </Link>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button asChild variant="outline">
          <Link href="/dashboard/chat">
            <MessageSquareIcon /> Ask a question
          </Link>
        </Button>
        <Button variant="outline" onClick={() => window.print()}>
          <DownloadIcon /> Print / PDF
        </Button>
      </div>

      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Accept quote {p.number}</DialogTitle>
            <DialogDescription>Accepting locks the quote. A {naira(p.depositKobo)} deposit then books your installation.</DialogDescription>
          </DialogHeader>
          <div className="flex items-start gap-2.5">
            <Checkbox id="agree" checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" />
            <Label htmlFor="agree" className="text-sm leading-snug font-normal text-muted-foreground">
              I accept this quote and the installation terms. The deposit is refundable if the site survey shows the system can&apos;t be installed.
            </Label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              className={goldButton}
              disabled={!agreed || busy}
              onClick={async () => {
                setBusy(true);
                const res = await acceptQuote({ quoteId: p.quoteId });
                setBusy(false);
                if (!res.ok) return toast.error(res.error);
                setOpen(false);
                toast.success("Quote accepted", { description: `${p.repName} has been notified.` });
                router.refresh();
              }}
            >
              {busy && <Loader2Icon className="animate-spin" />} Accept quote
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
