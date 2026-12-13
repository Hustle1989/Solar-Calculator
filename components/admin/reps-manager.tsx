"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon, Loader2Icon, MoreHorizontalIcon, UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";
import type { Rep } from "@/lib/mock-data";
import { setAccountActive } from "@/lib/actions";
import { createInvite, revokeInvite } from "@/lib/server-actions/account";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UserAvatar, SectionTitle } from "@/components/shared/ui-bits";
import { goldButton } from "@/components/shared/styles";

type RepRow = Rep & { open?: number };
export type InviteRow = { id: string; email: string; name: string | null; role: "rep" | "admin"; expiresAt: Date; createdAt: Date };

const STATUS: Record<Rep["status"], string> = {
  active: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  invited: "border-gold/40 bg-gold-soft text-gold-text",
  deactivated: "text-muted-foreground",
};

export function RepsManager({ reps, invites }: { reps: RepRow[]; invites: InviteRow[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"rep" | "admin">("rep");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const valid = /^\S+@\S+\.\S+$/.test(email);

  const setActive = async (r: RepRow, active: boolean) => {
    const res = await setAccountActive({ userId: r.id, active });
    if (!res.ok) return toast.error(res.error);
    toast(active ? `${r.name} reactivated` : `${r.name} deactivated`, active ? undefined : { description: "Reassign their open customers from the Customers page." });
    router.refresh();
  };

  const reset = () => {
    setOpen(false);
    setEmail("");
    setName("");
    setRole("rep");
    setLink(null);
    setCopied(false);
  };

  return (
    <>
      <div className="flex justify-end">
        <Button className={goldButton} onClick={() => setOpen(true)}>
          <UserPlusIcon /> Invite advisor
        </Button>
      </div>

      <div className="rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Advisor</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden md:table-cell">Open customers</TableHead>
              <TableHead className="hidden md:table-cell">Joined</TableHead>
              <TableHead className="w-12 pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {reps.map((r) => (
              <TableRow key={r.id} className={cn(r.status === "deactivated" && "opacity-60")}>
                <TableCell className="pl-4">
                  <div className="flex items-center gap-3">
                    <UserAvatar name={r.name} />
                    <div>
                      <p className="font-medium">{r.name}</p>
                      <p className="text-xs text-muted-foreground">{r.email}</p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className={cn("capitalize", STATUS[r.status])}>
                    {r.status}
                  </Badge>
                </TableCell>
                <TableCell className="hidden tabular-nums md:table-cell">{r.open ?? 0}</TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">{formatDate(r.joined)}</TableCell>
                <TableCell className="pr-4">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${r.name}`}>
                        <MoreHorizontalIcon />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {r.status !== "deactivated" ? (
                        <DropdownMenuItem variant="destructive" onSelect={() => setActive(r, false)}>
                          Deactivate
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => setActive(r, true)}>Reactivate</DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {invites.length > 0 && (
        <section>
          <SectionTitle>Pending invites</SectionTitle>
          <ul className="divide-y rounded-2xl border bg-card">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{i.name || i.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {i.email} · {i.role === "rep" ? "Solar advisor" : "Admin"} · expires {formatDate(i.expiresAt, { day: "numeric", month: "short" })}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    const res = await revokeInvite({ inviteId: i.id });
                    if (res.ok) {
                      toast("Invite revoked");
                      router.refresh();
                    } else toast.error(res.error);
                  }}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : reset())}>
        <DialogContent className="sm:max-w-md">
          {link ? (
            <>
              <DialogHeader>
                <DialogTitle>Invite link ready</DialogTitle>
                <DialogDescription>
                  Send this link to {email}. It works once, only for that email, and expires in 7 days. (Invite emails arrive with Resend in Phase 2.)
                </DialogDescription>
              </DialogHeader>
              <div className="flex gap-2">
                <Input readOnly value={link} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
                <Button
                  variant="outline"
                  onClick={async () => {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                  }}
                >
                  {copied ? <CheckIcon /> : <CopyIcon />} {copied ? "Copied" : "Copy"}
                </Button>
              </div>
              <DialogFooter>
                <Button className={goldButton} onClick={reset}>
                  Done
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Invite a team member</DialogTitle>
                <DialogDescription>They&apos;ll create an account (or sign in) with this email, then join your team.</DialogDescription>
              </DialogHeader>
              <form
                method="post"
                className="space-y-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  const res = await createInvite({ email, name: name || undefined, role });
                  setBusy(false);
                  if (!res.ok) return toast.error(res.error);
                  setLink(`${window.location.origin}${res.data!.path}`);
                  router.refresh();
                }}
              >
                <div className="space-y-2">
                  <Label htmlFor="invite-name">Full name (optional)</Label>
                  <Input id="invite-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Amaka Obi" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="invite-email">Email</Label>
                  <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="amaka@yourcompany.com" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="invite-role">Role</Label>
                  <Select value={role} onValueChange={(v) => setRole(v as "rep" | "admin")}>
                    <SelectTrigger id="invite-role" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="rep">Solar advisor</SelectItem>
                      <SelectItem value="admin">Admin</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={reset}>
                    Cancel
                  </Button>
                  <Button type="submit" className={goldButton} disabled={!valid || busy}>
                    {busy && <Loader2Icon className="animate-spin" />} Create invite link
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
