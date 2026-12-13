"use client";

import { useCallback, useEffect, useState } from "react";
import type { Attachment, Channel, LocalMessage, MessageResponse } from "stream-chat";
import { openCustomerChat } from "@/lib/server-actions/stream";
import { useStream } from "@/components/stream/stream-provider";

/** Reaction types stored in Stream, and how they're shown. */
export const REACTIONS = [
  { type: "like", emoji: "👍" },
  { type: "love", emoji: "❤️" },
  { type: "haha", emoji: "😂" },
  { type: "fire", emoji: "🔥" },
  { type: "pray", emoji: "🙏" },
  { type: "party", emoji: "🎉" },
] as const;
const EMOJI: Record<string, string> = Object.fromEntries(REACTIONS.map((r) => [r.type, r.emoji]));

export type ChatAttachment = { kind: "image" | "video" | "file"; url: string; thumb?: string; name: string };
export type ChatLinkPreview = { url: string; title?: string; text?: string; image?: string; site?: string };
export type ChatReaction = { type: string; emoji: string; count: number; mine: boolean };
export type ChatQuote = { id: string; authorName: string; text: string; hasAttachment: boolean; deleted: boolean };
export type ChatMessage = {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  at: Date;
  attachments: ChatAttachment[];
  links: ChatLinkPreview[];
  quoted: ChatQuote | null;
  reactions: ChatReaction[];
  replyCount: number;
  status: "sending" | "failed" | "received";
  edited: boolean;
  deleted: boolean;
  system: boolean;
};

/** What the signed-in user may do in a channel, from the server (`own_capabilities`). */
export type Capability =
  | "send-message"
  | "send-reaction"
  | "send-reply"
  | "quote-message"
  | "upload-file"
  | "update-own-message"
  | "delete-own-message"
  | "send-typing-events"
  | "read-events";

export function capabilitiesOf(channel: Channel) {
  const own = channel.data?.own_capabilities;
  // Unknown (not loaded yet): show the controls; the server still enforces every action.
  return (c: Capability) => !own || own.includes(c);
}

export type ChannelState =
  | { status: "loading" }
  | { status: "off" }
  | { status: "error"; error: string }
  | { status: "ready"; channel: Channel };

/**
 * Opens (and watches) one customer's conversation. The server checks access and creates or repairs
 * the channel, so a customer and their advisor always land in the same, correct channel.
 */
export function useCustomerChannel(customerId: string) {
  const { chat, status } = useStream();
  const [state, setState] = useState<ChannelState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (status === "off") return setState({ status: "off" });
    if (status === "error") return setState({ status: "error", error: "Chat couldn't connect. Check your connection and try again." });
    if (!chat) return setState({ status: "loading" });

    let cancelled = false;
    setState({ status: "loading" });
    (async (): Promise<ChannelState> => {
      const res = await openCustomerChat({ customerId });
      // Server-action errors are already safe to show.
      if (!res.ok) return { status: "error", error: res.error };
      const channel = chat.channel("messaging", res.data!.channelId);
      await channel.watch({ presence: true, messages: { limit: 50 } });
      return { status: "ready", channel };
    })()
      .catch((e: unknown): ChannelState => {
        console.error("[chat] open", e);
        return { status: "error", error: "Chat is unavailable right now." };
      })
      .then((next) => {
        if (!cancelled) setState(next);
      });
    return () => {
      cancelled = true;
    };
  }, [chat, status, customerId, attempt]);

  return { state, retry: useCallback(() => setAttempt((a) => a + 1), []) };
}

/** Re-renders on every channel event (messages, reactions, typing, reads) and on presence changes. */
export function useChannelVersion(channel: Channel) {
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    const a = channel.on(bump);
    const b = channel.getClient().on("user.presence.changed", bump);
    return () => {
      a.unsubscribe();
      b.unsubscribe();
    };
  }, [channel, bump]);
  return { version, bump };
}

function toLinkPreview(a: Attachment): ChatLinkPreview | null {
  const url = a.title_link ?? a.og_scrape_url;
  if (!url) return null;
  let site: string | undefined = a.author_name;
  try {
    site ??= new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* keep undefined */
  }
  return { url, title: a.title, text: a.text, image: a.image_url ?? a.thumb_url, site };
}

function toAttachment(a: Attachment): ChatAttachment | null {
  if (a.og_scrape_url) return null; // link previews are handled by toLinkPreview
  if (a.type === "image") {
    const url = a.image_url ?? a.thumb_url ?? a.asset_url;
    return url ? { kind: "image", url, thumb: a.thumb_url, name: a.fallback ?? a.title ?? "Photo" } : null;
  }
  if (a.type === "video") return a.asset_url ? { kind: "video", url: a.asset_url, thumb: a.thumb_url, name: a.title ?? "Video" } : null;
  const url = a.asset_url ?? a.title_link;
  return url ? { kind: "file", url, name: a.title ?? "File" } : null;
}

export function toChatMessage(m: LocalMessage, meId: string): ChatMessage {
  const own = new Set((m.own_reactions ?? []).map((r) => r.type));
  const reactions = Object.entries(m.reaction_groups ?? {})
    .filter(([, g]) => g.count > 0)
    .sort(([, a], [, b]) => String(a.first_reaction_at).localeCompare(String(b.first_reaction_at)))
    .map(([type, g]) => ({ type, emoji: EMOJI[type] ?? type, count: g.count, mine: own.has(type) }));
  const q = m.quoted_message;
  const all = m.attachments ?? [];
  return {
    id: m.id,
    authorId: m.user?.id ?? "",
    authorName: m.user?.id === meId ? "You" : m.user?.name || "Unknown",
    text: m.text ?? "",
    at: m.created_at,
    attachments: all.map(toAttachment).filter((a): a is ChatAttachment => a !== null),
    links: all.filter((a) => a.og_scrape_url).map(toLinkPreview).filter((a): a is ChatLinkPreview => a !== null).slice(0, 1),
    quoted: q
      ? {
          id: q.id,
          authorName: q.user?.id === meId ? "You" : q.user?.name || "Unknown",
          text: q.text ?? "",
          hasAttachment: (q.attachments?.length ?? 0) > 0,
          deleted: q.type === "deleted" || Boolean(q.deleted_at),
        }
      : null,
    reactions,
    replyCount: m.reply_count ?? 0,
    status: m.status === "sending" ? "sending" : m.status === "failed" ? "failed" : "received",
    edited: Boolean(m.message_text_updated_at),
    deleted: m.type === "deleted" || Boolean(m.deleted_at),
    system: m.type === "system",
  };
}

/**
 * Sends a message, showing it straight away. The local copy is replaced by the server's (same id),
 * or marked failed if sending fails.
 */
export async function sendChatMessage(
  channel: Channel,
  input: { text: string; attachments: Attachment[]; parentId?: string; quotedMessageId?: string },
  onLocalChange: () => void,
) {
  const client = channel.getClient();
  const id = `${client.userID}-${crypto.randomUUID()}`;
  const quoted = input.quotedMessageId ? channel.state.messages.find((m) => m.id === input.quotedMessageId) : undefined;
  const preview = {
    id,
    text: input.text,
    attachments: input.attachments,
    parent_id: input.parentId,
    quoted_message_id: input.quotedMessageId,
    quoted_message: quoted,
    type: "regular",
    status: "sending",
    user: client.user,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    reaction_groups: null,
    own_reactions: [],
  } as unknown as MessageResponse;
  channel.state.addMessageSorted(preview, true);
  onLocalChange();
  try {
    const res = await channel.sendMessage({
      id,
      text: input.text,
      attachments: input.attachments,
      parent_id: input.parentId,
      quoted_message_id: input.quotedMessageId,
    });
    channel.state.addMessageSorted({ ...res.message, status: "received" }, true);
  } catch (e) {
    console.error("[chat] send", e);
    channel.state.addMessageSorted({ ...preview, status: "failed" }, true);
  }
  onLocalChange();
}

/** Edits the text of one of your own messages. Other fields (attachments, quote) stay as they are. */
export async function editChatMessage(channel: Channel, id: string, text: string) {
  await channel.getClient().partialUpdateMessage(id, { set: { text } });
}

/** Soft-deletes one of your own messages: it stays in the list as "Message deleted". */
export async function deleteChatMessage(channel: Channel, id: string) {
  await channel.getClient().deleteMessage(id);
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const MAX_FILES = 10;

/** Keeps photos and videos within the size limits; reports the rest. */
export function acceptFiles(picked: File[], onReject: (message: string) => void): File[] {
  const ok: File[] = [];
  for (const f of picked) {
    const image = f.type.startsWith("image/");
    const video = f.type.startsWith("video/");
    if (!image && !video) onReject(`${f.name}: only photos and videos can be shared.`);
    else if (image && f.size > MAX_IMAGE_BYTES) onReject(`${f.name} is over 10 MB.`);
    else if (video && f.size > MAX_VIDEO_BYTES) onReject(`${f.name} is over 100 MB.`);
    else ok.push(f);
  }
  return ok;
}

/** Uploads photos and videos to the channel (Stream's CDN until media moves to ImageKit). */
export async function uploadAttachments(channel: Channel, files: File[]): Promise<Attachment[]> {
  const out: Attachment[] = [];
  for (const file of files) {
    if (file.type.startsWith("image/")) {
      const { file: url, thumb_url } = await channel.sendImage(file, file.name, file.type);
      out.push({ type: "image", image_url: url, thumb_url, fallback: file.name });
    } else {
      const { file: url, thumb_url } = await channel.sendFile(file, file.name, file.type);
      out.push({ type: "video", asset_url: url, thumb_url, title: file.name, mime_type: file.type, file_size: file.size });
    }
  }
  return out;
}
