"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Attachment, Channel } from "stream-chat";
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CheckCheckIcon,
  CheckIcon,
  CopyIcon,
  FileIcon,
  ImagePlusIcon,
  Loader2Icon,
  MessageCircleIcon,
  MessageSquareOffIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PencilIcon,
  QuoteIcon,
  RotateCwIcon,
  SendIcon,
  SmilePlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDate, formatTime } from "@/lib/format";
import { lagosYmd } from "@/lib/booking/slots";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/shared/ui-bits";
import { StartCallButton } from "@/components/call/start-call-button";
import { useStream } from "@/components/stream/stream-provider";
import {
  acceptFiles,
  capabilitiesOf,
  deleteChatMessage,
  editChatMessage,
  MAX_FILES,
  REACTIONS,
  sendChatMessage,
  toChatMessage,
  uploadAttachments,
  useChannelVersion,
  useCustomerChannel,
  type Capability,
  type ChatLinkPreview,
  type ChatMessage,
  type ChatQuote,
} from "./use-chat";

export type Peer = { id: string; name: string; subtitle: string };

/** One customer's conversation, opened by id. Shows loading and error states around the chat. */
export function CustomerChat({ customerId, peer, onBack, className }: { customerId: string; peer: Peer; onBack?: () => void; className?: string }) {
  const { state, retry } = useCustomerChannel(customerId);
  if (state.status === "ready") return <ChatConversation key={state.channel.cid} channel={state.channel} customerId={customerId} peer={peer} onBack={onBack} className={className} />;
  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <ChatHeader peer={peer} customerId={customerId} onBack={onBack} />
      {state.status === "loading" ? (
        <div className="flex-1 space-y-4 p-5" aria-label="Loading messages">
          <Skeleton className="h-10 w-2/3 rounded-2xl" />
          <Skeleton className="ml-auto h-10 w-1/2 rounded-2xl" />
          <Skeleton className="h-16 w-3/5 rounded-2xl" />
        </div>
      ) : (
        <div className="grid flex-1 place-items-center p-6 text-center">
          <div className="max-w-sm">
            <MessageSquareOffIcon className="mx-auto size-8 text-muted-foreground" />
            <p className="mt-3 font-semibold">{state.status === "off" ? "Chat isn't set up yet" : "Couldn't open this chat"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {state.status === "off" ? "Messaging will be available soon. You can still book a call." : state.error}
            </p>
            {state.status === "error" && (
              <Button variant="outline" size="sm" className="mt-4" onClick={retry}>
                <RotateCwIcon /> Try again
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ChatHeader({ peer, customerId, online, typing, onBack }: { peer: Peer; customerId: string; online?: boolean; typing?: boolean; onBack?: () => void }) {
  return (
    <div className="flex items-center gap-3 border-b px-4 py-3">
      {onBack && (
        <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onBack} aria-label="Back to conversations">
          <ArrowLeftIcon />
        </Button>
      )}
      <UserAvatar name={peer.name} online={online} gold />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{peer.name}</p>
        <p className="truncate text-xs text-muted-foreground">{typing ? <span className="text-gold-text">typing…</span> : online ? `Online · ${peer.subtitle}` : peer.subtitle}</p>
      </div>
      <StartCallButton customerId={customerId} peerName={peer.name} size="sm" className="hidden sm:inline-flex" />
      <StartCallButton customerId={customerId} peerName={peer.name} size="icon-sm" label="" className="sm:hidden" />
    </div>
  );
}

/** Drop photos/videos anywhere on a pane to attach them. */
function useFileDrop(onFiles: (files: File[]) => void, enabled: boolean) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  return {
    over,
    handlers: enabled
      ? {
          onDragEnter: (e: React.DragEvent) => {
            if (!hasFiles(e)) return;
            depth.current++;
            setOver(true);
          },
          onDragLeave: () => {
            depth.current = Math.max(0, depth.current - 1);
            if (depth.current === 0) setOver(false);
          },
          onDragOver: (e: React.DragEvent) => {
            if (hasFiles(e)) e.preventDefault();
          },
          onDrop: (e: React.DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            depth.current = 0;
            setOver(false);
            onFiles(Array.from(e.dataTransfer.files));
          },
        }
      : {},
  };
}

function DropOverlay() {
  return (
    <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-gold/60 bg-background/80 backdrop-blur-sm">
      <p className="flex items-center gap-2 font-medium text-gold-text">
        <ImagePlusIcon className="size-5" /> Drop photos or videos to attach
      </p>
    </div>
  );
}

function ChatConversation({ channel, customerId, peer, onBack, className }: { channel: Channel; customerId: string; peer: Peer; onBack?: () => void; className?: string }) {
  const { userId: meId } = useStream();
  const { version, bump } = useChannelVersion(channel);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [quote, setQuote] = useState<ChatMessage | null>(null);
  const [mainFiles, setMainFiles] = useState<File[]>([]);
  const [threadFiles, setThreadFiles] = useState<File[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  // Everything below is read from the channel's live state; `version` changes on every event.
  const { messages, thread, replies, online, typingMain, typingThread, hasOlder, can, receipt } = useMemo(() => {
    void version;
    const s = channel.state;
    const typing = Object.values(s.typing).filter((e) => e.user?.id && e.user.id !== meId);
    const parent = threadId ? s.messages.find((m) => m.id === threadId) : undefined;
    const list = s.messages.map((m) => toChatMessage(m, meId));
    // "Seen" receipt under your newest message, from the other person's read state.
    const lastOwn = [...list].reverse().find((m) => m.authorId === meId && !m.system && !m.deleted);
    const peerRead = s.read[peer.id]?.last_read;
    return {
      messages: list,
      thread: parent ? toChatMessage(parent, meId) : null,
      replies: threadId ? (s.threads[threadId] ?? []).map((m) => toChatMessage(m, meId)) : [],
      online: Boolean(s.members[peer.id]?.user?.online),
      typingMain: typing.some((e) => !e.parent_id),
      typingThread: Boolean(threadId) && typing.some((e) => e.parent_id === threadId),
      hasOlder: s.messagePagination.hasPrev,
      can: capabilitiesOf(channel),
      receipt: lastOwn && lastOwn.status === "received" ? { id: lastOwn.id, seen: Boolean(peerRead && peerRead.getTime() >= lastOwn.at.getTime()) } : null,
    };
  }, [channel, version, meId, peer.id, threadId]);

  const notify = (msg: string) => toast.error(msg);
  const addFiles = (setter: React.Dispatch<React.SetStateAction<File[]>>) => (picked: File[]) => {
    const ok = acceptFiles(picked, notify);
    setter((fs) => {
      const next = [...fs, ...ok];
      if (next.length > MAX_FILES) toast.error(`You can attach up to ${MAX_FILES} files at a time.`);
      return next.slice(0, MAX_FILES);
    });
  };
  const mainDrop = useFileDrop(addFiles(setMainFiles), can("upload-file") && can("send-message"));
  const threadDrop = useFileDrop(addFiles(setThreadFiles), can("upload-file") && can("send-reply"));

  // Keep the newest message in view when one arrives (not when older ones load at the top).
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [lastId, typingMain]);

  // Mark as read only while the newest messages are actually on screen: not in a background tab,
  // not scrolled up, and not while hidden behind the inbox list on a phone.
  const atBottom = useRef(false);
  const markRead = useCallback(() => {
    if (document.visibilityState === "visible" && atBottom.current && channel.countUnread() > 0) void channel.markRead().catch(() => undefined);
  }, [channel]);
  useEffect(() => {
    const el = bottom.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => {
      atBottom.current = entry.isIntersecting;
      markRead();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", markRead);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", markRead);
    };
  }, [markRead]);
  useEffect(markRead, [lastId, markRead]);

  const openThread = (id: string) => {
    setThreadId(id);
    void channel
      .getReplies(id, { limit: 100 })
      .then(bump)
      .catch(() => toast.error("Couldn't load replies."));
  };

  const toggleReaction = (msg: ChatMessage, type: string) => {
    const mine = msg.reactions.some((r) => r.type === type && r.mine);
    (mine ? channel.deleteReaction(msg.id, type) : channel.sendReaction(msg.id, { type })).catch(() => toast.error("Couldn't update the reaction."));
  };

  const send = (text: string, attachments: Attachment[], opts: { parentId?: string; quotedMessageId?: string } = {}) => {
    if (can("send-typing-events")) void channel.stopTyping(opts.parentId).catch(() => undefined);
    void sendChatMessage(channel, { text, attachments, ...opts }, bump);
  };

  const retry = (id: string) => {
    const raw = [...channel.state.messages, ...Object.values(channel.state.threads).flat()].find((m) => m.id === id);
    if (!raw) return;
    channel.state.removeMessage({ id: raw.id, parent_id: raw.parent_id });
    void sendChatMessage(channel, { text: raw.text ?? "", attachments: raw.attachments ?? [], parentId: raw.parent_id, quotedMessageId: raw.quoted_message_id }, bump);
  };

  const edit = async (id: string, text: string) => {
    try {
      await editChatMessage(channel, id, text);
      return true;
    } catch {
      toast.error("Couldn't save your edit.");
      return false;
    }
  };

  const remove = (id: string) =>
    deleteChatMessage(channel, id).catch(() => {
      toast.error("Couldn't delete the message.");
    });

  const loadOlder = async () => {
    const el = scroller.current;
    const oldest = channel.state.messages[0]?.id;
    if (!el || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    const before = el.scrollHeight - el.scrollTop;
    try {
      await channel.query({ messages: { limit: 50, id_lt: oldest } }, "current");
      flushSync(bump);
      el.scrollTop = el.scrollHeight - before; // stay on the same message
    } catch {
      toast.error("Couldn't load earlier messages.");
    } finally {
      setLoadingOlder(false);
    }
  };

  const rowProps: RowHandlers = { meId, can, receipt, onReact: toggleReaction, onRetry: retry, onEdit: edit, onDelete: remove };

  return (
    <div className={cn("flex h-full min-h-0 overflow-hidden", className)}>
      <section className={cn("relative flex min-w-0 flex-1 flex-col", thread && "hidden xl:flex")} aria-label={`Conversation with ${peer.name}`} {...mainDrop.handlers}>
        {mainDrop.over && <DropOverlay />}
        <ChatHeader peer={peer} customerId={customerId} online={online} typing={typingMain} onBack={onBack} />

        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5">
          {hasOlder && messages.length > 0 && (
            <div className="mb-2 flex justify-center">
              <Button variant="ghost" size="sm" onClick={loadOlder} disabled={loadingOlder}>
                {loadingOlder && <Loader2Icon className="animate-spin" />} Load earlier messages
              </Button>
            </div>
          )}
          {messages.length === 0 ? (
            <div className="grid h-full place-items-center text-center">
              <div>
                <MessageCircleIcon className="mx-auto size-8 text-gold-text" />
                <p className="mt-3 font-semibold">Say hello to {peer.name.split(" ")[0]}</p>
                <p className="mt-1 text-sm text-muted-foreground">Messages, photos and videos you share here stay in this conversation.</p>
              </div>
            </div>
          ) : (
            <MessageList messages={messages} onOpenThread={can("send-reply") ? openThread : undefined} onQuote={can("quote-message") ? setQuote : undefined} {...rowProps} />
          )}
          {typingMain && <TypingDots />}
          <div ref={bottom} />
        </div>

        <Composer
          channel={channel}
          can={can}
          files={mainFiles}
          onFiles={setMainFiles}
          addFiles={addFiles(setMainFiles)}
          quote={quote?.id ? { id: quote.id, authorName: quote.authorName, text: quote.text, hasAttachment: quote.attachments.length > 0, deleted: false } : null}
          onClearQuote={() => setQuote(null)}
          placeholder={`Message ${peer.name.split(" ")[0]}…`}
          onSend={(t, a) => {
            send(t, a, { quotedMessageId: quote?.id });
            setQuote(null);
          }}
        />
      </section>

      {thread && (
        <aside className="relative flex w-full flex-col border-l xl:w-[380px]" aria-label="Thread" {...threadDrop.handlers}>
          {threadDrop.over && <DropOverlay />}
          <div className="flex items-center gap-2 border-b px-4 py-3">
            <MessageCircleIcon className="size-4 text-gold-text" />
            <p className="flex-1 font-semibold">Thread</p>
            <Button variant="ghost" size="icon-sm" onClick={() => setThreadId(null)} aria-label="Close thread">
              <XIcon />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            <MessageList messages={[thread]} hideThreadLink {...rowProps} />
            <div className="my-3 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              {replies.length} {replies.length === 1 ? "reply" : "replies"}
              <span className="h-px flex-1 bg-border" />
            </div>
            <MessageList messages={replies} hideThreadLink {...rowProps} receipt={null} />
            {typingThread && <TypingDots />}
          </div>
          {can("send-reply") && (
            <Composer
              channel={channel}
              can={can}
              parentId={thread.id}
              files={threadFiles}
              onFiles={setThreadFiles}
              addFiles={addFiles(setThreadFiles)}
              placeholder="Reply in thread…"
              onSend={(t, a) => send(t, a, { parentId: thread.id })}
            />
          )}
        </aside>
      )}
    </div>
  );
}

function TypingDots() {
  return (
    <div className="mt-3 flex items-center gap-2 pl-11 text-xs text-muted-foreground" aria-label="Typing">
      <span className="flex gap-1 rounded-full bg-muted px-3 py-2">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </span>
    </div>
  );
}

type RowHandlers = {
  meId: string;
  can: (c: Capability) => boolean;
  /** Your newest message, and whether the other person has read it. */
  receipt: { id: string; seen: boolean } | null;
  onReact: (m: ChatMessage, type: string) => void;
  onRetry: (id: string) => void;
  onEdit: (id: string, text: string) => Promise<boolean>;
  onDelete: (id: string) => void;
  onOpenThread?: (id: string) => void;
  onQuote?: (m: ChatMessage) => void;
  hideThreadLink?: boolean;
};

function MessageList({ messages, ...handlers }: { messages: ChatMessage[] } & RowHandlers) {
  const rows = useMemo(() => {
    const key = (d: Date) => {
      const x = lagosYmd(d);
      return `${x.y}-${x.m}-${x.d}`;
    };
    const todayKey = key(new Date());
    const yKey = key(new Date(Date.now() - 86_400_000));
    return messages.map((m, i) => {
      const prev = messages[i - 1];
      const k = key(m.at);
      const newDay = !prev || key(prev.at) !== k;
      const grouped = !newDay && !!prev && prev.authorId === m.authorId && !prev.system && m.at.getTime() - prev.at.getTime() < 5 * 60_000;
      const label = k === todayKey ? "Today" : k === yKey ? "Yesterday" : formatDate(m.at, { weekday: "long", day: "numeric", month: "short" });
      return { m, newDay, grouped, label };
    });
  }, [messages]);

  return (
    <ol className="space-y-1">
      {rows.map(({ m, newDay, grouped, label }) => (
        <li key={m.id}>
          {newDay && (
            <div className="my-4 flex items-center gap-3 text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase">
              <span className="h-px flex-1 bg-border" /> {label} <span className="h-px flex-1 bg-border" />
            </div>
          )}
          {m.system ? (
            <div className="my-3 flex justify-center">
              <p className="rounded-xl border border-gold/30 bg-gold-soft px-4 py-2 text-sm font-medium">{m.text}</p>
            </div>
          ) : (
            <MessageRow m={m} mine={m.authorId === handlers.meId} grouped={grouped} {...handlers} />
          )}
        </li>
      ))}
    </ol>
  );
}

// Markdown, styled to match the bubbles. Raw HTML is never rendered, and unsafe link
// protocols are dropped by react-markdown's default URL handling.
const MD: Components = {
  p: ({ children }) => <p className="break-words whitespace-pre-wrap [&:not(:first-child)]:mt-2">{children}</p>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium break-all text-gold-text underline underline-offset-2">
      {children}
    </a>
  ),
  ul: ({ children }) => <ul className="my-1 list-disc space-y-0.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-1 list-decimal space-y-0.5 pl-5">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="my-1 border-l-2 border-gold/50 pl-3 text-muted-foreground">{children}</blockquote>,
  code: ({ children }) => <code className="rounded bg-black/10 px-1 py-0.5 font-mono text-[0.85em] dark:bg-white/10">{children}</code>,
  pre: ({ children }) => <pre className="my-2 overflow-x-auto rounded-lg bg-black/85 p-3 font-mono text-xs text-white [&_code]:bg-transparent [&_code]:p-0">{children}</pre>,
  h1: ({ children }) => <p className="font-semibold">{children}</p>,
  h2: ({ children }) => <p className="font-semibold">{children}</p>,
  h3: ({ children }) => <p className="font-semibold">{children}</p>,
  h4: ({ children }) => <p className="font-semibold">{children}</p>,
  hr: () => <hr className="my-2 border-current/20" />,
  // No remote images from message text (tracking pixels); show them as links instead.
  img: ({ src, alt }) =>
    typeof src === "string" ? (
      <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="text-gold-text underline">
        {alt || src}
      </a>
    ) : null,
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="text-xs [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1">{children}</table>
    </div>
  ),
};

function MessageText({ text }: { text: string }) {
  return (
    <div className="space-y-0">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>
        {text}
      </ReactMarkdown>
    </div>
  );
}

function QuoteBox({ q, className }: { q: ChatQuote; className?: string }) {
  return (
    <div className={cn("rounded-lg border-l-2 border-gold bg-black/5 px-2.5 py-1.5 text-xs dark:bg-white/5", className)}>
      <p className="font-semibold text-gold-text">{q.authorName}</p>
      <p className="line-clamp-2 text-muted-foreground">{q.deleted ? "Message deleted" : q.text || (q.hasAttachment ? "📎 Attachment" : "")}</p>
    </div>
  );
}

function LinkCard({ link }: { link: ChatLinkPreview }) {
  return (
    <a href={link.url} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 block overflow-hidden rounded-lg border bg-background/70 text-left transition hover:bg-background">
      {link.image && <img src={link.image} alt="" loading="lazy" className="aspect-[1.91/1] w-full object-cover" />}
      <span className="block px-3 py-2">
        {link.site && <span className="block text-[0.65rem] tracking-wide text-muted-foreground uppercase">{link.site}</span>}
        {link.title && <span className="line-clamp-2 block text-sm font-semibold">{link.title}</span>}
        {link.text && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{link.text}</span>}
      </span>
    </a>
  );
}

function MessageRow({
  m,
  mine,
  grouped,
  can,
  receipt,
  onReact,
  onRetry,
  onEdit,
  onDelete,
  onOpenThread,
  onQuote,
  hideThreadLink,
}: { m: ChatMessage; mine: boolean; grouped: boolean } & RowHandlers) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text);
  const [saving, setSaving] = useState(false);
  const interactive = !m.deleted && m.status === "received";
  const canEdit = mine && interactive && can("update-own-message");
  const canDelete = mine && interactive && can("delete-own-message");

  const save = async () => {
    const text = draft.trim();
    if (!text && m.attachments.length === 0) return;
    if (text === m.text) return setEditing(false);
    setSaving(true);
    if (await onEdit(m.id, text)) setEditing(false);
    setSaving(false);
  };

  return (
    <div className={cn("group flex gap-2.5", mine && "flex-row-reverse", !grouped && "mt-3")}>
      <div className="w-8 shrink-0">{!grouped && !mine && <UserAvatar name={m.authorName} size="default" />}</div>
      <div className={cn("flex max-w-[min(80%,560px)] flex-col", mine && "items-end", editing && "w-full")}>
        {!grouped && (
          <p className={cn("mb-1 text-xs text-muted-foreground", mine && "text-right")}>
            {m.authorName} · {formatTime(m.at)}
          </p>
        )}
        <div className={cn("relative flex items-center gap-1", mine && "flex-row-reverse", editing && "w-full")}>
          <div
            className={cn(
              "min-w-0 rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
              mine ? "rounded-tr-md bg-gold-soft ring-1 ring-gold/25" : "rounded-tl-md bg-muted",
              !m.text && !m.deleted && !m.quoted && !editing && "p-1.5",
              m.status === "sending" && "opacity-60",
              editing && "w-full",
            )}
          >
            {m.deleted ? (
              <p className="text-muted-foreground italic">Message deleted</p>
            ) : (
              <>
                {m.quoted && <QuoteBox q={m.quoted} className="mb-1.5" />}
                {editing ? (
                  <div className="space-y-2">
                    <Textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void save();
                        }
                        if (e.key === "Escape") setEditing(false);
                      }}
                      autoFocus
                      rows={2}
                      maxLength={5000}
                      aria-label="Edit message"
                      className="min-h-16 bg-background"
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={saving}>
                        Cancel
                      </Button>
                      <Button size="sm" className="bg-gold-gradient text-black hover:brightness-110" onClick={() => void save()} disabled={saving}>
                        {saving && <Loader2Icon className="animate-spin" />} Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  m.text && <MessageText text={m.text} />
                )}
                {m.attachments.length > 0 && (
                  <div className={cn("grid gap-1.5", (m.text || m.quoted) && "mt-2", m.attachments.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
                    {m.attachments.map((a, i) =>
                      a.kind === "image" ? (
                        <a key={i} href={a.url} target="_blank" rel="noopener noreferrer" className="block w-44 max-w-full sm:w-52">
                          <img src={a.thumb ?? a.url} alt={a.name} loading="lazy" className="aspect-[4/3] w-full rounded-lg bg-black/10 object-cover" />
                        </a>
                      ) : a.kind === "video" ? (
                        <video key={i} src={a.url} poster={a.thumb} controls preload="metadata" className="aspect-video w-52 max-w-full rounded-lg bg-black sm:w-64" />
                      ) : (
                        <a key={i} href={a.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-xs hover:bg-muted">
                          <FileIcon className="size-4" /> <span className="truncate">{a.name}</span>
                        </a>
                      ),
                    )}
                  </div>
                )}
                {!editing && m.links.map((l) => <LinkCard key={l.url} link={l} />)}
              </>
            )}
          </div>
          {interactive && !editing && (
            <div className="flex shrink-0 items-center opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100 has-[[data-state=open]]:opacity-100">
              {can("send-reaction") && (
                <Popover>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <PopoverTrigger asChild>
                        <Button variant="ghost" size="icon-xs" aria-label="Add reaction">
                          <SmilePlusIcon />
                        </Button>
                      </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent>React</TooltipContent>
                  </Tooltip>
                  <PopoverContent className="w-auto p-1.5" side="top">
                    <div className="flex gap-0.5">
                      {REACTIONS.map((r) => (
                        <button key={r.type} className="rounded-md p-1.5 text-lg transition hover:scale-110 hover:bg-muted" onClick={() => onReact(m, r.type)} aria-label={`React ${r.emoji}`}>
                          {r.emoji}
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              )}
              {onOpenThread && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-xs" aria-label="Reply in thread" onClick={() => onOpenThread(m.id)}>
                      <MessageCircleIcon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Reply in thread</TooltipContent>
                </Tooltip>
              )}
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-xs" aria-label="More actions">
                        <MoreHorizontalIcon />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>More</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align={mine ? "end" : "start"} className="w-44">
                  {onQuote && (
                    <DropdownMenuItem onSelect={() => onQuote(m)}>
                      <QuoteIcon /> Quote reply
                    </DropdownMenuItem>
                  )}
                  {m.text && (
                    <DropdownMenuItem
                      onSelect={() =>
                        void navigator.clipboard.writeText(m.text).then(
                          () => toast("Copied"),
                          () => toast.error("Couldn't copy."),
                        )
                      }
                    >
                      <CopyIcon /> Copy text
                    </DropdownMenuItem>
                  )}
                  {canEdit && (
                    <DropdownMenuItem
                      onSelect={() => {
                        setDraft(m.text);
                        setEditing(true);
                      }}
                    >
                      <PencilIcon /> Edit
                    </DropdownMenuItem>
                  )}
                  {canDelete && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => onDelete(m.id)}>
                        <Trash2Icon /> Delete
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
        {m.status === "failed" && (
          <button onClick={() => onRetry(m.id)} className="mt-1 inline-flex items-center gap-1 text-xs text-destructive hover:underline">
            <AlertCircleIcon className="size-3.5" /> Not sent · Retry
          </button>
        )}
        {(m.edited || receipt?.id === m.id) && !m.deleted && (
          <p className={cn("mt-0.5 flex items-center gap-1 text-[0.65rem] text-muted-foreground", mine && "justify-end")}>
            {m.edited && <span>Edited</span>}
            {m.edited && receipt?.id === m.id && <span>·</span>}
            {receipt?.id === m.id &&
              (receipt.seen ? (
                <span className="inline-flex items-center gap-0.5 text-gold-text">
                  <CheckCheckIcon className="size-3" /> Seen
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5">
                  <CheckIcon className="size-3" /> Sent
                </span>
              ))}
          </p>
        )}
        {m.reactions.length > 0 && (
          <div className={cn("mt-1 flex flex-wrap gap-1", mine && "justify-end")}>
            {m.reactions.map((r) => (
              <button
                key={r.type}
                onClick={() => can("send-reaction") && onReact(m, r.type)}
                aria-pressed={r.mine}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition",
                  r.mine ? "border-gold/50 bg-gold-soft text-gold-text" : "bg-background hover:bg-muted",
                )}
              >
                {r.emoji} <span className="tabular-nums">{r.count}</span>
              </button>
            ))}
          </div>
        )}
        {!hideThreadLink && m.replyCount > 0 && (
          <button onClick={() => onOpenThread?.(m.id)} className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-gold-text hover:underline">
            <MessageCircleIcon className="size-3.5" />
            {m.replyCount} {m.replyCount === 1 ? "reply" : "replies"}
          </button>
        )}
      </div>
    </div>
  );
}

function FileChip({ file, onRemove, disabled }: { file: File; onRemove: () => void; disabled: boolean }) {
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <span className="relative inline-flex max-w-full items-center gap-2 rounded-lg border bg-muted/60 p-1 pr-2 text-xs">
      {preview ? (
        <img src={preview} alt="" className="size-10 rounded-md object-cover" />
      ) : (
        <span className="grid size-10 place-items-center rounded-md bg-black/80 text-white">
          <PaperclipIcon className="size-4" />
        </span>
      )}
      <span className="min-w-0">
        <span className="block max-w-36 truncate">{file.name}</span>
        <span className="text-muted-foreground">{(file.size / 1024 / 1024).toFixed(1)} MB</span>
      </span>
      <button onClick={onRemove} aria-label={`Remove ${file.name}`} disabled={disabled} className="ml-1 rounded p-0.5 hover:bg-background">
        <XIcon className="size-3" />
      </button>
    </span>
  );
}

function Composer({
  channel,
  can,
  parentId,
  files,
  onFiles,
  addFiles,
  quote,
  onClearQuote,
  placeholder,
  onSend,
}: {
  channel: Channel;
  can: (c: Capability) => boolean;
  parentId?: string;
  files: File[];
  onFiles: (files: File[]) => void;
  addFiles: (files: File[]) => void;
  quote?: ChatQuote | null;
  onClearQuote?: () => void;
  placeholder: string;
  onSend: (text: string, attachments: Attachment[]) => void;
}) {
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const canSend = parentId ? can("send-reply") : can("send-message");
  const canUpload = can("upload-file");

  useEffect(() => {
    if (quote) input.current?.focus();
  }, [quote]);

  if (!canSend) {
    return <p className="border-t p-4 text-center text-sm text-muted-foreground">You can&apos;t send messages in this conversation.</p>;
  }

  const submit = async () => {
    if ((!text.trim() && !files.length) || uploading) return;
    let attachments: Attachment[] = [];
    if (files.length) {
      setUploading(true);
      try {
        attachments = await uploadAttachments(channel, files);
      } catch (e) {
        console.error("[chat] upload", e);
        toast.error("Upload failed. Please try again.");
        setUploading(false);
        return;
      }
      setUploading(false);
    }
    onSend(text.trim(), attachments);
    setText("");
    onFiles([]);
  };

  return (
    <div className="border-t p-3">
      {quote && (
        <div className="mb-2 flex items-start gap-2">
          <QuoteBox q={quote} className="flex-1" />
          <Button variant="ghost" size="icon-xs" onClick={onClearQuote} aria-label="Cancel quote">
            <XIcon />
          </Button>
        </div>
      )}
      {files.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {files.map((f, i) => (
            <FileChip key={`${f.name}-${f.size}-${i}`} file={f} disabled={uploading} onRemove={() => onFiles(files.filter((x) => x !== f))} />
          ))}
        </div>
      )}
      <div className="flex items-end gap-2 rounded-xl border bg-background p-1.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
        {canUpload && (
          <>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                addFiles(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <Button variant="ghost" size="icon-sm" aria-label="Attach photo or video" onClick={() => fileInput.current?.click()} disabled={uploading}>
              <PaperclipIcon />
            </Button>
          </>
        )}
        <Textarea
          ref={input}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (can("send-typing-events")) void channel.keystroke(parentId).catch(() => undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
            if (e.key === "Escape" && quote) onClearQuote?.();
          }}
          onPaste={(e) => {
            const pasted = Array.from(e.clipboardData.files);
            if (pasted.length && canUpload) {
              e.preventDefault();
              addFiles(pasted);
            }
          }}
          placeholder={placeholder}
          rows={1}
          maxLength={5000}
          className="max-h-36 min-h-8 flex-1 resize-none border-0 bg-transparent px-1 py-1.5 shadow-none focus-visible:ring-0 dark:bg-transparent"
          aria-label="Message"
        />
        <Button
          size="icon-sm"
          className="bg-gold-gradient text-black hover:brightness-110"
          onClick={() => void submit()}
          aria-label={uploading ? "Uploading" : "Send"}
          disabled={uploading || (!text.trim() && !files.length)}
        >
          {uploading ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
        </Button>
      </div>
      <p className="mt-1.5 px-1 text-[0.65rem] text-muted-foreground">
        {uploading ? "Uploading…" : "Enter to send · Shift + Enter for a new line · **bold**, _italic_, `code` and lists work"}
      </p>
    </div>
  );
}
