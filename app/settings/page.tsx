import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/ui-bits";
import { PasswordForm, ProfileForm } from "@/components/settings/settings-forms";
import { requireViewer } from "@/lib/auth/viewer";

export default async function SettingsPage() {
  const { profile: p, email } = await requireViewer(["customer", "rep", "admin"], "/settings");
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Account" title="Settings" description="Your details and sign-in." />
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>{p.role === "customer" ? "Your advisor uses these details to plan your installation." : "Shown to customers and your team."}</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm
            initial={{ name: p.name, email, phone: p.phone ?? "", city: p.city ?? "", address: p.address ?? "", propertyType: p.property_type ?? "", title: p.title ?? "", role: p.role }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>Signed in with Google? You don&apos;t have a password here. Use &ldquo;Forgot password&rdquo; on the sign-in page to set one.</CardDescription>
        </CardHeader>
        <CardContent>
          <PasswordForm />
        </CardContent>
      </Card>
    </div>
  );
}
