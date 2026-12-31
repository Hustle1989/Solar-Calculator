"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { StreamChat, type Event } from "stream-chat";
import { StreamVideoClient } from "@stream-io/video-react-sdk";

const API_KEY = process.env.NEXT_PUBLIC_STREAM_API_KEY;

/** off: no API key configured. error: couldn't connect (the rest of the app keeps working). */
export type StreamStatus = "off" | "connecting" | "ready" | "error";

type StreamContext = {
  userId: string;
  status: StreamStatus;
  /** Connected chat client, or null until connected. */
  chat: StreamChat | null;
  /** Video client (connects itself), or null when Stream is off. */
  video: StreamVideoClient | null;
  /** Unread messages across all of this user's conversations. */
  unread: number;
};

const Ctx = createContext<StreamContext | null>(null);

export function useStream() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useStream must be used inside <StreamProvider>");
  return c;
}

/** Chat and video ask for a token at the same moment on page load, so they share one request. */
function tokenProvider(userId: string) {
  let inFlight: Promise<string> | null = null;
  let startedAt = 0;
  return () => {
    if (inFlight && Date.now() - startedAt < 10_000) return inFlight;
    startedAt = Date.now();
    const request = fetch("/api/stream/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    }).then(async (r) => {
      const body = (await r.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!r.ok || !body.token) throw new Error(body.error ?? `Token request failed (${r.status})`);
      return body.token;
    });
    inFlight = request;
    request.catch(() => {
      if (inFlight === request) inFlight = null;
    });
    return request;
  };
}

/** Connects the signed-in user to Stream Chat and Stream Video for every signed-in page. */
export function StreamProvider({ user, children }: { user: { id: string; name: string }; children: React.ReactNode }) {
  const [chat, setChat] = useState<StreamChat | null>(null);
  const [video, setVideo] = useState<StreamVideoClient | null>(null);
  const [status, setStatus] = useState<StreamStatus>(API_KEY ? "connecting" : "off");
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!API_KEY) return;
    let cancelled = false;
    const getToken = tokenProvider(user.id);
    const streamUser = { id: user.id, name: user.name };

    const videoClient = new StreamVideoClient({ apiKey: API_KEY, user: streamUser, tokenProvider: getToken, options: { rejectCallWhenBusy: true } });
    setVideo(videoClient);

    const chatClient = new StreamChat(API_KEY, { timeout: 10_000 });
    const sub = chatClient.on((e: Event) => {
      if (typeof e.total_unread_count === "number") setUnread(e.total_unread_count);
    });
    const connecting = chatClient.connectUser(streamUser, getToken);
    connecting
      .then((res) => {
        if (cancelled) return;
        setChat(chatClient);
        setStatus("ready");
        setUnread(res?.me?.total_unread_count ?? 0);
      })
      .catch((e) => {
        if (cancelled) return;
        console.error("[stream] chat connect", e);
        setStatus("error");
      });

    return () => {
      cancelled = true;
      sub.unsubscribe();
      setChat(null);
      setVideo(null);
      setStatus("connecting");
      void connecting.catch(() => undefined).finally(() => chatClient.disconnectUser());
      void videoClient.disconnectUser().catch(() => undefined);
    };
  }, [user.id, user.name]);

  const value = useMemo(() => ({ userId: user.id, status, chat, video, unread }), [user.id, status, chat, video, unread]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
