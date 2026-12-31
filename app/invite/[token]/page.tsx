import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlertIcon, HeadsetIcon, ShieldIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";
import { InviteAccept } from "@/components/auth/invite-accept";
import { goldButton } from "@/components/shared/styles";
import { getViewer, ROLE_HOME } from "@/lib/auth/viewer";
import { getInviteByToken } from "@/lib/data";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Accept invite", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invite, viewer] = await Promise.all([getInviteByToken(token), getViewer()]);
  const back = `/invite/${token}`;

  let problem: { title: string; body: string } | null = null;
  if (!invite || invite.revoked_at) problem = { title: "This invite isn't valid", body: "The link may have been replaced or revoked. Ask for a new invite." };
  else if (invite.accepted_at) problem = { title: "This invite has been used", body: "It's already been accepted. Sign in to continue." };
  else if (invite.expires_at.getTime() < Date.now()) problem = { title: "This invite has expired", body: "Invite links last 7 days. Ask for a new one." };

  const roleLabel = invite?.role === "admin" ? "an admin" : "a solar advisor";
  const RoleIcon = invite?.role === "admin" ? ShieldIcon : HeadsetIcon;

  return (
    <div className="dark min-h-dvh bg-night text-foreground">
      <div className="p-4 sm:p-6">
        <Logo />
      </div>
      <div className="mx-auto max-w-md px-4 pt-6 pb-16">
        <div className="gold-border rounded-2xl p-6 sm:p-8">
          {problem || !invite ? (
            <div className="text-center">
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-destructive/15 text-destructive">
                <CircleAlertIcon className="size-6" />
              </span>
              <h1 className="mt-5 font-display text-2xl font-extrabold">{problem?.title}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{problem?.body}</p>
              <Button asChild variant="outline" className="mt-6">
                <Link href={viewer ? ROLE_HOME[viewer.profile.role] : "/auth/sign-in"}>{viewer ? "Go to my account" : "Sign in"}</Link>
              </Button>
            </div>
          ) : (
            <>
              <span className="grid size-14 place-items-center rounded-full border-2 border-gold/70 text-gold-text">
                <RoleIcon className="size-6" />
              </span>
              <p className="mt-5 text-xs tracking-[0.25em] text-gold-text uppercase">You&apos;re invited</p>
              <h1 className="mt-1 font-display text-2xl font-extrabold">Join the team as {roleLabel}</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {invite.inviterName} invited <span className="text-foreground">{invite.email}</span>. This link expires {formatDate(invite.expires_at)}.
              </p>

              {!viewer ? (
                <div className="mt-6 space-y-2">
                  <Button asChild className={`${goldButton} h-11 w-full`}>
                    <Link href={`/auth/sign-up?email=${encodeURIComponent(invite.email)}&redirectTo=${encodeURIComponent(back)}`}>Create my account</Link>
                  </Button>
                  <Button asChild variant="outline" className="h-11 w-full">
                    <Link href={`/auth/sign-in?redirectTo=${encodeURIComponent(back)}`}>I already have an account</Link>
                  </Button>
                  <p className="pt-2 text-center text-xs text-muted-foreground">Use {invite.email}. The invite only works for that address.</p>
                </div>
              ) : (
                <InviteAccept token={token} inviteEmail={invite.email} viewerEmail={viewer.email} roleLabel={roleLabel} />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
