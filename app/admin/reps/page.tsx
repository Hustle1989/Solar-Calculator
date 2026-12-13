import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/ui-bits";
import { RepsManager } from "@/components/admin/reps-manager";
import { requireViewer } from "@/lib/auth/viewer";
import { listPendingInvites, listReps } from "@/lib/data";

export const metadata: Metadata = { title: "Advisors" };

export default async function AdminRepsPage() {
  await requireViewer(["admin"], "/admin/reps");
  const [reps, invites] = await Promise.all([listReps(), listPendingInvites()]);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Team" title="Solar advisors" description="Invite advisors, see each advisor's workload and deactivate accounts when people leave." />
      <RepsManager
        reps={reps}
        invites={invites.map((i) => ({ id: i.id, email: i.email, name: i.name, role: i.role, expiresAt: i.expires_at, createdAt: i.created_at }))}
      />
    </div>
  );
}
