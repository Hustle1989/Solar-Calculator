import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DemoButton } from "./demo-button";

export const metadata: Metadata = { title: "Sentry demo" };

// DEMO ONLY (development): triggers a real bug so you can see it in Sentry and try Seer.
// Delete the app/sentry-demo folder and its proxy.ts entry when you're done.
export default function SentryDemoPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <h1 className="font-display text-2xl font-bold">Sentry demo</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        This button has a real bug. Clicking it fails on the server, and Sentry records the error with a replay of
        this session.
      </p>
      <div className="mt-8">
        <DemoButton />
      </div>
    </div>
  );
}
