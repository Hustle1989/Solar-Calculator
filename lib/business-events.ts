import "server-only";
import * as Sentry from "@sentry/nextjs";

/** Business milestones from docs/implementation-plan.md. Add "email_failed" when Resend lands. */
type BusinessEvent = "signup" | "assigned" | "quote_sent" | "deposit_paid" | "booking_created";

/**
 * Records a business milestone in Sentry Logs, searchable by `event.name`. The signed-in user's ID is attached
 * automatically. Pass opaque IDs, counts and amounts only: never names, emails, phones or addresses (NDPA).
 */
export function logBusinessEvent(name: BusinessEvent, message: string, attributes: Record<string, string | number | boolean> = {}) {
  Sentry.logger.info(message, { "event.name": name, ...attributes });
}
