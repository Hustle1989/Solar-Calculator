"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BanknoteIcon, CalculatorIcon, CheckCircle2Icon, EyeIcon, Loader2Icon, PlusIcon, SendIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDate, kobo, naira } from "@/lib/format";
import { computeQuoteTotals, QUOTE_STATUS_LABEL } from "@/lib/quotes";
import type { Customer, Quote, QuoteStatus, Rep } from "@/lib/mock-data";
import { markBalancePaid, recordDeposit, saveQuote, sendQuote } from "@/lib/server-actions/quotes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { goldButton } from "@/components/shared/styles";
import { QuoteDocument } from "./quote-document";

type Line = { key: string; description: string; qty: number; unitKobo: number };
let n = 0;
const key = () => `l${++n}`;

export type QuotePayments = { depositPaidAt: Date | null; balancePaidAt: Date | null; depositRef?: string | null };

export function QuoteBuilder({
  customer,
  rep,
  quote,
  defaultItems,
  depositPercent,
  defaultInstallPercent,
  payments,
  isAdmin,
  history,
}: {
  customer: Customer;
  rep: Rep;
  /** The current (newest, not replaced) quote, if any. */
  quote: Quote | null;
  /** Lines built on the server from the customer's calculation and live prices. */
  defaultItems: { description: string; qty: number; unitKobo: number }[];
  depositPercent: number;
  defaultInstallPercent: number;
  payments: QuotePayments;
  isAdmin: boolean;
  history: { id: string; number: string; status: QuoteStatus; totalKobo: number; sentAt: Date | null }[];
}) {
  const router = useRouter();
  const status: QuoteStatus = quote?.status ?? "draft";
  const locked = status === "accepted" || status === "deposit_paid";
  const [items, setItems] = useState<Line[]>(() => (quote?.items.length ? quote.items : defaultItems).map((i) => ({ key: key(), description: i.description, qty: i.qty, unitKobo: i.unitKobo })));
  const [installPercent, setInstallPercent] = useState(Math.round((quote?.installPercent ?? defaultInstallPercent) * 100));
  const [note, setNote] = useState(quote?.note ?? "Includes site survey, installation and commissioning.");
  const [busy, setBusy] = useState<null | "save" | "send" | "pay">(null);
  const [preview, setPreview] = useState(false);
  const [depositOpen, setDepositOpen] = useState(false);
  const [reference, setReference] = useState("");

  const effectiveDeposit = quote && locked ? quote.depositPercent : depositPercent;
  const t = computeQuoteTotals(items, installPercent / 100, effectiveDeposit);
  const draft: Quote = {
    id: quote?.id ?? "draft",
    number: quote?.number ?? "New quote",
    customerId: customer.id,
    repId: rep.id,
    status,
    items: items.map((i) => ({ id: i.key, description: i.description, qty: i.qty, unitKobo: i.unitKobo })),
    installPercent: installPercent / 100,
    depositPercent: effectiveDeposit,
    createdAt: quote?.createdAt ?? new Date(),
    validUntil: quote?.validUntil ?? new Date(Date.now() + 14 * 86_400_000),
    note,
  };
  const edit = (k: string, patch: Partial<Line>) => setItems((is) => is.map((i) => (i.key === k ? { ...i, ...patch } : i)));
  const payload = () => ({
    customerId: customer.id,
    quoteId: quote?.id,
    items: items.map(({ description, qty, unitKobo }) => ({ description, qty, unitKobo })),
    installPercent: installPercent / 100,
    note,
  });

  const save = async (andSend: boolean) => {
    setBusy(andSend ? "send" : "save");
    const saved = await saveQuote(payload());
    if (!saved.ok) {
      setBusy(null);
      return toast.error(saved.error);
    }
    if (andSend) {
      const sent = await sendQuote({ quoteId: saved.data!.quoteId });
      setBusy(null);
      if (!sent.ok) return toast.error(sent.error);
      toast.success(status === "sent" ? "Updated quote sent" : "Quote sent", { description: `${customer.name} has been notified and can accept it from their dashboard.` });
    } else {
      setBusy(null);
      toast.success("Draft saved");
    }
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-2xl border bg-card">
          <div className="flex flex-wrap items-center gap-3 border-b p-4">
            <p className="font-semibold">{draft.number}</p>
            <Badge variant="outline" className={cn(status === "sent" && "border-gold/40 bg-gold-soft text-gold-text", locked && "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300")}>
              {quote ? QUOTE_STATUS_LABEL[status] : "Not saved yet"}
            </Badge>
            {!locked && defaultItems.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => {
                  setItems(defaultItems.map((i) => ({ key: key(), ...i })));
                  toast("Rebuilt from the customer's calculation");
                }}
              >
                <CalculatorIcon /> Rebuild from calculation
              </Button>
            )}
          </div>

          <div className="divide-y">
            <div className="hidden grid-cols-[minmax(0,1fr)_80px_140px_120px_36px] gap-3 px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase md:grid">
              <span>Item</span>
              <span>Qty</span>
              <span>Unit price (₦)</span>
              <span className="text-right">Amount</span>
              <span />
            </div>
            {items.map((i) => (
              <div key={i.key} className="grid grid-cols-[1fr_auto] gap-2 p-3 md:grid-cols-[minmax(0,1fr)_80px_140px_120px_36px] md:items-center md:gap-3 md:px-4">
                <Input value={i.description} disabled={locked} onChange={(e) => edit(i.key, { description: e.target.value })} aria-label="Item description" className="col-span-2 md:col-span-1" />
                <Input type="number" min={1} value={i.qty} disabled={locked} onChange={(e) => edit(i.key, { qty: Math.max(1, Math.round(Number(e.target.value))) })} aria-label="Quantity" className="tabular-nums" />
                <Input type="number" min={0} value={i.unitKobo / 100} disabled={locked} onChange={(e) => edit(i.key, { unitKobo: kobo(Math.max(0, Number(e.target.value))) })} aria-label="Unit price in naira" className="tabular-nums" />
                <p className="text-right text-sm font-medium tabular-nums">{naira(i.qty * i.unitKobo)}</p>
                <Button variant="ghost" size="icon-sm" disabled={locked} onClick={() => setItems((is) => is.filter((x) => x.key !== i.key))} aria-label="Remove item">
                  <Trash2Icon className="text-muted-foreground" />
                </Button>
              </div>
            ))}
          </div>
          {!locked && (
            <div className="border-t p-3">
              <Button variant="ghost" size="sm" onClick={() => setItems((is) => [...is, { key: key(), description: "", qty: 1, unitKobo: 0 }])}>
                <PlusIcon /> Add line item
              </Button>
            </div>
          )}
          <div className="space-y-2 border-t p-4">
            <Label htmlFor="quote-note">Note to customer</Label>
            <Textarea id="quote-note" value={note} disabled={locked} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </div>
        </div>

        <aside className="gold-border space-y-4 rounded-2xl p-5 xl:sticky xl:top-24">
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="tabular-nums">{naira(t.subtotal)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Installation</span>
              <span className="flex items-center gap-1">
                <Input type="number" min={0} max={50} value={installPercent} disabled={locked} onChange={(e) => setInstallPercent(Number(e.target.value))} className="h-7 w-16 text-right tabular-nums" aria-label="Installation percent" />%
              </span>
            </div>
            <div className="flex justify-between">
              <span />
              <span className="tabular-nums">{naira(t.installation)}</span>
            </div>
            <div className="flex justify-between border-t pt-2 font-display text-lg font-bold">
              <span>Total</span>
              <span className="tabular-nums">{naira(t.total)}</span>
            </div>
            <div className="flex justify-between rounded-lg bg-gold-soft px-3 py-2 text-gold-text">
              <span>Deposit ({effectiveDeposit}%)</span>
              <span className="font-semibold tabular-nums">{naira(t.deposit)}</span>
            </div>
            <p className="text-xs text-muted-foreground" suppressHydrationWarning>
              {quote?.status === "sent" ? `Valid until ${formatDate(draft.validUntil)}. ` : "Valid for 14 days once sent. "}Deposit % is set by admin.
            </p>
          </div>

          <Button variant="outline" className="w-full" onClick={() => setPreview(true)}>
            <EyeIcon /> Preview as customer
          </Button>

          {!locked ? (
            <>
              <Button className={cn(goldButton, "w-full")} disabled={busy !== null || items.length === 0 || t.total === 0} onClick={() => save(true)}>
                {busy === "send" ? <Loader2Icon className="animate-spin" /> : <SendIcon />} {status === "sent" ? "Send updated quote" : "Send quote"}
              </Button>
              <Button variant="ghost" className="w-full" disabled={busy !== null || items.length === 0} onClick={() => save(false)}>
                {busy === "save" && <Loader2Icon className="animate-spin" />} Save draft
              </Button>
              {status === "sent" && <p className="text-center text-xs text-muted-foreground">Sending an update replaces the quote the customer has now.</p>}
            </>
          ) : (
            <div className="space-y-3 rounded-xl bg-muted/50 p-3 text-sm">
              <PayRow label="Accepted" done />
              <PayRow label={`Deposit ${naira(t.deposit)}`} done={!!payments.depositPaidAt} detail={payments.depositPaidAt ? `Received ${formatDate(payments.depositPaidAt)}${payments.depositRef ? ` · ${payments.depositRef}` : ""}` : "Waiting for payment"} />
              <PayRow label={`Balance ${naira(t.balance)}`} done={!!payments.balancePaidAt} detail={payments.balancePaidAt ? `Received ${formatDate(payments.balancePaidAt)}` : "Due after installation"} />
              {status === "accepted" && isAdmin && (
                <Button className={cn(goldButton, "w-full")} onClick={() => setDepositOpen(true)}>
                  <BanknoteIcon /> Record deposit received
                </Button>
              )}
              {status === "accepted" && !isAdmin && <p className="text-xs text-muted-foreground">An admin records the deposit once it arrives (online payments come with Paystack).</p>}
              {status === "deposit_paid" && !payments.balancePaidAt && (
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy("pay");
                    const res = await markBalancePaid({ quoteId: quote!.id });
                    setBusy(null);
                    if (res.ok) {
                      toast.success("Balance recorded as paid");
                      router.refresh();
                    } else toast.error(res.error);
                  }}
                >
                  <BanknoteIcon /> Mark balance paid
                </Button>
              )}
            </div>
          )}
        </aside>
      </div>

      {history.length > 1 && (
        <div className="rounded-2xl border bg-card">
          <p className="border-b px-4 py-3 text-sm font-semibold">Quote history</p>
          <ul className="divide-y text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="font-medium">{h.number}</span>
                <Badge variant="outline">{QUOTE_STATUS_LABEL[h.status]}</Badge>
                <span className="ml-auto tabular-nums">{naira(h.totalKobo)}</span>
                <span className="w-24 text-right text-xs text-muted-foreground" suppressHydrationWarning>
                  {h.sentAt ? formatDate(h.sentAt, { day: "numeric", month: "short" }) : "Not sent"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Customer preview</DialogTitle>
            <DialogDescription>This is exactly what {customer.name.split(" ")[0]} will see.</DialogDescription>
          </DialogHeader>
          <QuoteDocument quote={draft} customer={customer} rep={rep} />
        </DialogContent>
      </Dialog>

      <Dialog open={depositOpen} onOpenChange={(o) => busy === null && setDepositOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record deposit received</DialogTitle>
            <DialogDescription>
              Confirm the {naira(t.deposit)} deposit arrived (e.g. by bank transfer). The customer moves to &ldquo;Deposit paid&rdquo; and is notified.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="deposit-ref">Transfer or receipt reference</Label>
            <Input id="deposit-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. GTB-TRF-2026-11-14-0042" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDepositOpen(false)}>
              Cancel
            </Button>
            <Button
              className={goldButton}
              disabled={busy !== null || reference.trim().length < 3}
              onClick={async () => {
                setBusy("pay");
                const res = await recordDeposit({ quoteId: quote!.id, reference });
                setBusy(null);
                if (!res.ok) return toast.error(res.error);
                setDepositOpen(false);
                toast.success("Deposit recorded", { description: `${customer.name} has moved to Deposit paid.` });
                router.refresh();
              }}
            >
              {busy === "pay" && <Loader2Icon className="animate-spin" />} Record deposit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PayRow({ label, done, detail }: { label: string; done: boolean; detail?: string }) {
  return (
    <div className="flex items-start gap-2">
      <CheckCircle2Icon className={cn("mt-0.5 size-4 shrink-0", done ? "text-emerald-500" : "text-muted-foreground/40")} />
      <div>
        <p className="font-medium">{label}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
    </div>
  );
}
