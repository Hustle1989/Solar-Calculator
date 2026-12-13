// Issues a Stream user token (chat + video) for the signed-in user. The user comes from the session
// cookie, never from the request. A page sends the user id it was rendered for; a different session
// is treated as signed out, so an old tab can't act as another user.
import { getViewer } from "@/lib/auth/viewer";
import { stream, streamConfigured, upsertStreamUsers } from "@/lib/stream";

const TOKEN_TTL_SECONDS = 60 * 60;

export async function POST(request: Request) {
  const viewer = await getViewer();
  const body = (await request.json().catch(() => ({}))) as { userId?: unknown };

  if (!viewer || !viewer.profile.active || body.userId !== viewer.userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!streamConfigured()) return Response.json({ error: "Chat and video aren't set up yet." }, { status: 503 });

  try {
    // Keeps the name and role (admin or user) in Stream in step with our profile.
    await upsertStreamUsers([viewer.profile]);
    const token = stream().generateUserToken({ user_id: viewer.userId, validity_in_seconds: TOKEN_TTL_SECONDS });
    return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[stream] token", e);
    return Response.json({ error: "Chat is unavailable right now." }, { status: 502 });
  }
}
