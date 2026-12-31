"use client";

import { useState } from "react";
import { CircleAlertIcon, Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";
import { authClient } from "@/lib/auth/client";
import { acceptInvite } from "@/lib/server-actions/account";
import { Button } from "@/components/ui/button";
import { goldButton } from "@/components/shared/styles";

/** Signed-in part of the invite page: accept, or switch account if the email doesn't match. */
export function InviteAccept({ token, inviteEmail, viewerEmail, roleLabel }: { token: string; inviteEmail: string; viewerEmail: string; roleLabel: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = inviteEmail.toLowerCase() === viewerEmail.toLowerCase();

  if (!matches) {
    return (
      <div className="mt-6 space-y-4">
        <p className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
          You&apos;re signed in as {viewerEmail}, but this invite is for {inviteEmail}.
        </p>
        <Button
          variant="outline"
          className="h-11 w-full"
          onClick={async () => {
            await authClient.signOut();
            window.location.reload();
          }}
        >
          Sign out and use {inviteEmail}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-3">
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        className={cn(goldButton, "h-11 w-full")}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const res = await acceptInvite({ token });
          if (!res.ok) {
            setBusy(false);
            setError(res.error);
            return;
          }
          window.location.assign(res.data?.home ?? "/home"); // full load: new role, new navigation
        }}
      >
        {busy && <Loader2Icon className="animate-spin" />} Accept and join as {roleLabel}
      </Button>
      <p className="text-center text-xs text-muted-foreground">Signed in as {viewerEmail}</p>
    </div>
  );
}
