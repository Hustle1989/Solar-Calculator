// Server-side (Node.js runtime) Sentry. Loaded from instrumentation.ts.
import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "./lib/sentry";

Sentry.init(sentryOptions);
