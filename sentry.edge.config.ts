// Edge runtime Sentry. Loaded from instrumentation.ts if anything runs on the edge runtime.
import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "./lib/sentry";

Sentry.init(sentryOptions);
