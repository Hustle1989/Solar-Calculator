"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth/client";
import { updateMyProfile } from "@/lib/server-actions/account";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { goldButton } from "@/components/shared/styles";

const PROPERTY_TYPES = ["Home", "Office", "Shop", "Warehouse", "School"] as const;

export type ProfileValues = { name: string; email: string; phone: string; city: string; address: string; propertyType: string; title: string; role: "customer" | "rep" | "admin" };

export function ProfileForm({ initial }: { initial: ProfileValues }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ProfileValues) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });

  return (
    <form
      method="post"
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await updateMyProfile({
          name: v.name,
          phone: v.phone || undefined,
          city: v.city || undefined,
          address: v.address || undefined,
          propertyType: v.role === "customer" ? v.propertyType || undefined : undefined,
          title: v.role !== "customer" ? v.title || undefined : undefined,
        });
        // Keep the Neon Auth display name in step (it's what emails will use).
        if (res.ok && v.name !== initial.name) await authClient.updateUser({ name: v.name }).catch(() => {});
        setBusy(false);
        if (res.ok) {
          toast.success("Profile saved");
          router.refresh();
        } else toast.error(res.error);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="name" label="Full name">
          <Input id="name" value={v.name} onChange={set("name")} autoComplete="name" required />
        </Field>
        <Field id="email" label="Email" hint="Your sign-in email can't be changed here.">
          <Input id="email" value={v.email} readOnly className="text-muted-foreground" />
        </Field>
        <Field id="phone" label="Phone">
          <Input id="phone" value={v.phone} onChange={set("phone")} autoComplete="tel" placeholder="+234 801 234 5678" />
        </Field>
        {v.role === "customer" ? (
          <Field id="propertyType" label="Property type">
            <Select value={v.propertyType || undefined} onValueChange={(propertyType) => setV({ ...v, propertyType })}>
              <SelectTrigger id="propertyType" className="w-full">
                <SelectValue placeholder="Choose…" />
              </SelectTrigger>
              <SelectContent>
                {PROPERTY_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <Field id="title" label="Job title">
            <Input id="title" value={v.title} onChange={set("title")} placeholder="Solar Advisor" />
          </Field>
        )}
        <Field id="address" label={v.role === "customer" ? "Installation address" : "Address"}>
          <Input id="address" value={v.address} onChange={set("address")} autoComplete="street-address" />
        </Field>
        <Field id="city" label="City">
          <Input id="city" value={v.city} onChange={set("city")} autoComplete="address-level2" />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" className={goldButton} disabled={busy}>
          {busy && <Loader2Icon className="animate-spin" />} Save profile
        </Button>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      method="post"
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (next.length < 8) return setError("Use at least 8 characters for your new password.");
        setBusy(true);
        const { error: err } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
        setBusy(false);
        if (err) return setError(err.code === "INVALID_PASSWORD" ? "Your current password isn't right." : err.message ?? "Couldn't change your password.");
        setCurrent("");
        setNext("");
        toast.success("Password changed", { description: "You've been signed out on your other devices." });
      }}
    >
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="current" label="Current password">
          <Input id="current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </Field>
        <Field id="new" label="New password">
          <Input id="new" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" variant="outline" disabled={busy || !current || !next}>
          {busy && <Loader2Icon className="animate-spin" />} Change password
        </Button>
      </div>
    </form>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
