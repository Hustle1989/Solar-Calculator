import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {};

export default withSentryConfig(nextConfig, {
  org: "bwl-chem",
  project: "solar-calculator",

  // Uploads source maps at build time so production stack traces are readable.
  // Set SENTRY_AUTH_TOKEN where the build runs. Without it, the build still works but skips the upload.
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,

  // Release tracking. The release is named after the git commit SHA (or SENTRY_RELEASE if set) and the same
  // name is baked into the SDK, so events and the release always match. With the auth token set, each build
  // creates the release, links the commits since the last one, and records a production deploy.
  release: {
    setCommits: { auto: true, ignoreMissing: true },
    deploy: { env: "production" },
  },

  // A Sentry hiccup (an outage, or GitHub not linked yet) must never fail a deploy: warn and keep building.
  errorHandler: (err) => console.warn("[sentry] release/source map step failed:", err.message),

  // Only print source map upload logs in CI.
  silent: !process.env.CI,
});
