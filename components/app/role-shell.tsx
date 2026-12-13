import { AppShell } from "@/components/app/app-shell";
import type { NotificationRow } from "@/components/app/notification-bell";
import type { Viewer } from "@/lib/auth/viewer";
import { live, loadLive } from "@/lib/realtime";
import type { Role } from "@/lib/db/schema";

/** Server wrapper: real user details plus the live notification bell for any role's area. */
export async function RoleShell({ viewer, role, children }: { viewer: Viewer; role: Role; children: React.ReactNode }) {
  const p = viewer.profile;
  const bell = await loadLive<NotificationRow>(live.notifications(viewer.userId));
  const subtitle =
    role === "customer"
      ? [p.property_type, p.city].filter(Boolean).join(" · ") || "Customer"
      : p.title ?? (p.role === "admin" ? "Administrator" : "Solar Advisor");
  return (
    <AppShell
      role={role}
      user={{ id: viewer.userId, name: p.name, email: p.email, subtitle }}
      bell={{ userId: viewer.userId, sealedQuery: bell.sealedQuery, initialData: bell.initialData }}
    >
      {children}
    </AppShell>
  );
}
