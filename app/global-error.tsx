"use client";

// Last-resort error page for errors the root layout can't handle. Reports the error to Sentry.
import * as Sentry from "@sentry/nextjs";
import NextError from "next/error";
import { useEffect } from "react";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body>
        {/* The App Router doesn't expose status codes for errors, so 0 shows a generic message. */}
        <NextError statusCode={0} />
      </body>
    </html>
  );
}
