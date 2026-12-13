import type { Metadata } from "next";
import { RoleShell } from "@/components/app/role-shell";
import { requireViewer } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "Advisor workspace", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer(["rep", "admin"], "/rep");
  return (
    <RoleShell viewer={viewer} role="rep">
      {children}
    </RoleShell>
  );
}
