// Sentry options shared by the browser, Node.js and edge SDKs.
// Without NEXT_PUBLIC_SENTRY_DSN the SDK stays off, so the app still runs without Sentry.
export const sentryOptions = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,

  // Every trace locally, 20% in production (the rate in docs/implementation-plan.md).
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.2,

  // No customer PII in Sentry (NDPA): skip IP addresses, cookies, request/response bodies,
  // database query values and local variables. We set the user ourselves, by ID only.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpBodies: [],
    databaseQueryData: false,
    stackFrameVariables: false,
  },
};
