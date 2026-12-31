import type { Metadata } from "next";
import { RoleShell } from "@/components/app/role-shell";
import { requireViewer } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "Account settings", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer(["customer", "rep", "admin"], "/settings");
  return (
    <RoleShell viewer={viewer} role={viewer.profile.role}>
      {children}
    </RoleShell>
  );
}
