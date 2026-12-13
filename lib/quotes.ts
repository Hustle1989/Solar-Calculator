// Quote maths and DB → UI mapping. Pure; safe on server and client.
import type { Quote, QuoteStatus } from "@/lib/mock-data";

export type QuoteLine = { description: string; qty: number; unitKobo: number };

export function computeQuoteTotals(items: QuoteLine[], installPercent: number, depositPercent: number) {
  const subtotal = items.reduce((t, i) => t + i.qty * i.unitKobo, 0);
  const installation = Math.round(subtotal * installPercent);
  const total = subtotal + installation;
  const deposit = Math.round((total * depositPercent) / 100);
  return { subtotal, installation, total, deposit, balance: total - deposit };
}

type QuoteRowLike = {
  id: string;
  number: string;
  customer_id: string;
  rep_id: string | null;
  status: QuoteStatus;
  install_percent: number;
  deposit_percent: number;
  note: string | null;
  valid_until: Date;
  created_at: Date;
  sent_at: Date | null;
};
type ItemRowLike = { id: string; description: string; qty: number; unit_kobo: number };

/** Shape used by the quote UI components. */
export function toUiQuote(q: QuoteRowLike, items: ItemRowLike[]): Quote {
  return {
    id: q.id,
    number: q.number,
    customerId: q.customer_id,
    repId: q.rep_id ?? "",
    status: q.status,
    items: items.map((i) => ({ id: i.id, description: i.description, qty: i.qty, unitKobo: i.unit_kobo })),
    installPercent: q.install_percent,
    depositPercent: q.deposit_percent,
    createdAt: q.sent_at ?? q.created_at,
    validUntil: q.valid_until,
    note: q.note ?? "",
  };
}

export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Awaiting customer",
  accepted: "Accepted · deposit due",
  deposit_paid: "Deposit paid",
  declined: "Declined",
  cancelled: "Replaced",
};
