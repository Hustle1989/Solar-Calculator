import type { Metadata } from "next";
import { HeadsetIcon } from "lucide-react";
import { requireViewer } from "@/lib/auth/viewer";
import { getProfile } from "@/lib/data";
import { CustomerChat } from "@/components/chat/chat-conversation";
import { EmptyState } from "@/components/shared/ui-bits";

export const metadata: Metadata = { title: "Messages" };

export default async function CustomerChatPage() {
  const viewer = await requireViewer(["customer"], "/dashboard/chat");
  const rep = viewer.profile.assigned_rep_id ? await getProfile(viewer.profile.assigned_rep_id) : undefined;

  return (
    <div className="-m-4 flex h-[calc(100dvh-4rem)] flex-col sm:-m-6 lg:-m-8">
      <div className="min-h-0 flex-1 bg-card">
        {rep ? (
          <CustomerChat customerId={viewer.userId} peer={{ id: rep.user_id, name: rep.name, subtitle: rep.title ?? "Solar Advisor" }} />
        ) : (
          <div className="grid h-full place-items-center p-6">
            <EmptyState
              icon={HeadsetIcon}
              title="Your advisor is on the way"
              description="As soon as we assign your solar advisor, you can chat and video call them right here."
            />
          </div>
        )}
      </div>
    </div>
  );
}
