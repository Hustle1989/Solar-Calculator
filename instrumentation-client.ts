// Browser-side Sentry. Next.js loads this before the app's own client code.
import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "./lib/sentry";

Sentry.init({
  ...sentryOptions,
  integrations: [
    // Session Replay with masking turned off: replays show real text, typed input values and images.
    // Password fields stay hidden. To hide one element (e.g. a phone number), add the `sentry-mask` class to it.
    Sentry.replayIntegration({ maskAllText: false, maskAllInputs: false, blockAllMedia: false }),
  ],
  // Record every session locally. In production, 10% of sessions plus every session that hits an error.
  replaysSessionSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  replaysOnErrorSampleRate: 1.0,
});

// Traces client-side navigations.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
