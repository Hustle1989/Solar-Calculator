// Renews sealed live queries for the browser (they expire after ~60 seconds).
// The user comes from the session cookie, never from the request. A page sends the user id it was
// rendered for; a different session is treated as signed out, so an old tab can't keep another user's data live.
import { getViewer } from "@/lib/auth/viewer";
import { live, sealLive, type LiveName } from "@/lib/realtime";

export async function POST(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const name = (await params).name as LiveName;
  const viewer = await getViewer();
  const body = (await request.json().catch(() => ({}))) as { userId?: unknown };

  if (!viewer || !viewer.profile.active || body.userId !== viewer.userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const noStore = { headers: { "Cache-Control": "no-store" } };
  switch (name) {
    case "customer-status":
      return Response.json(await sealLive(live.customerStatus(viewer.userId)), noStore);
    case "admin-queue":
      if (viewer.profile.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });
      return Response.json(await sealLive(live.adminQueue()), noStore);
    case "notifications":
      return Response.json(await sealLive(live.notifications(viewer.userId)), noStore);
    case "rep-slots": {
      // Customers see their own advisor's booked times; advisors see their own.
      const repId = viewer.profile.role === "customer" ? viewer.profile.assigned_rep_id : viewer.userId;
      if (!repId) return Response.json({ error: "No advisor assigned" }, { status: 403 });
      return Response.json(await sealLive(live.repSlots(repId)), noStore);
    }
    default:
      return Response.json({ error: "Unknown live query" }, { status: 404 });
  }
}
