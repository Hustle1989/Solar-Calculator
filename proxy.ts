// Redirects signed-out visitors to sign-in and refreshes sessions. This is only the first gate:
// every page, server action and route handler still checks the session and role itself.
import { auth } from "@/lib/auth/server";

export default auth.middleware({
  loginUrl: "/auth/sign-in",
  // /api/auth and the /auth/* sign-in views are public by default.
  // /api/live and /api/stream answer 401 themselves, so signed-out renewals get JSON, not a redirect.
  publicRoutes: ["/", "/privacy", "/invite", "/api/live", "/api/stream", "/api/cron", "/sentry-demo"],
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
