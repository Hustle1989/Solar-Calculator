"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  CallingState,
  hasAudio,
  hasScreenShare,
  ParticipantsAudio,
  ParticipantView,
  StreamCall,
  StreamVideo,
  useCall as useStreamCall,
  useCallStateHooks,
  useCalls,
  VideoPreview,
  type Call,
  type StreamVideoClient,
  type StreamVideoParticipant,
  type VideoPlaceholderProps,
} from "@stream-io/video-react-sdk";
import {
  LayoutGridIcon,
  Loader2Icon,
  MicIcon,
  MicOffIcon,
  PhoneIcon,
  PhoneOffIcon,
  ScreenShareIcon,
  UserRoundIcon,
  Volume2Icon,
  VideoIcon,
  VideoOffIcon,
  WifiOffIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/format";
import { prepareBookingCall, prepareCall } from "@/lib/server-actions/stream";
import { useStream } from "@/components/stream/stream-provider";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** ring: a call that rang the other person. booking: the room for a booked slot (opens on a lobby). */
type Active = { call: Call; peerName: string; kind: "ring" | "booking" };
type CallCtx = {
  /** Rings the other side of a customer's conversation (their advisor, or the customer). */
  startCall: (args: { customerId: string; peerName: string }) => Promise<void>;
  /** Opens the lobby for a booked call's video room. */
  joinBookingCall: (args: { bookingId: string; peerName: string }) => Promise<void>;
};

/** Sent before a deliberate hang-up, so the other side can tell it from a dropped connection. */
const HANGUP_EVENT = "solar.hangup";
/** How long a ringing call waits for the other person to come back after they drop. */
const RECONNECT_GRACE_MS = 30_000;
const IN_CALL = new Set<CallingState>([CallingState.JOINED, CallingState.RECONNECTING, CallingState.MIGRATING, CallingState.OFFLINE, CallingState.RECONNECTING_FAILED]);

const Ctx = createContext<CallCtx | null>(null);

export const useCall = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCall must be used inside <CallProvider>");
  return c;
};

/** Stream Video for signed-in pages: outgoing ringing calls, booked-call rooms and incoming rings. */
export function CallProvider({ children }: { children: React.ReactNode }) {
  const { video, status } = useStream();
  const [active, setActive] = useState<Active | null>(null);
  const starting = useRef(false);

  // Leaving the signed-in area (or signing out) mid-call must not leave the camera and mic publishing.
  const activeRef = useRef<Active | null>(null);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(
    () => () => {
      const call = activeRef.current?.call;
      if (call && call.state.callingState !== CallingState.LEFT) void call.leave().catch(() => undefined);
    },
    [],
  );

  /** Shared guard + error handling. A failed create or join leaves the call idle, so closing the screen is enough. */
  const begin = useCallback(
    async (open: (client: StreamVideoClient) => Promise<void>) => {
      if (!video) {
        toast.error(status === "off" ? "Video calls aren't set up yet." : "Video is still connecting. Try again in a moment.");
        return;
      }
      if (active || starting.current) {
        toast("You're already in a call.");
        return;
      }
      starting.current = true;
      try {
        await open(video);
      } catch (e) {
        console.error("[call] start", e);
        toast.error("Couldn't start the call. Please try again.");
        setActive(null);
      } finally {
        starting.current = false;
      }
    },
    [video, status, active],
  );

  const startCall = useCallback<CallCtx["startCall"]>(
    ({ customerId, peerName }) =>
      begin(async (client) => {
        const res = await prepareCall({ customerId });
        if (!res.ok) return void toast.error(res.error);
        // A new id per ring: ringing fires once per call id. Every participant, caller included, is a member.
        const call = client.call("default", res.data!.callId);
        setActive({ call, peerName, kind: "ring" });
        await call.getOrCreate({ ring: true, video: true, data: { members: res.data!.memberIds.map((user_id) => ({ user_id })) } });
      }),
    [begin],
  );

  const joinBookingCall = useCallback<CallCtx["joinBookingCall"]>(
    ({ bookingId, peerName }) =>
      begin(async (client) => {
        const res = await prepareBookingCall({ bookingId });
        if (!res.ok) return void toast.error(res.error);
        const call = client.call("default", res.data!.callId);
        await call.get(); // loads settings and permissions for the lobby; the backend created the call
        setActive({ call, peerName, kind: "booking" });
      }),
    [begin],
  );

  const accept = useCallback((call: Call, peerName: string) => {
    setActive({ call, peerName, kind: "ring" });
    call.join().catch((e) => {
      console.error("[call] accept", e);
      toast.error("Couldn't connect the call.");
      setActive(null);
    });
  }, []);

  return (
    <Ctx.Provider value={{ startCall, joinBookingCall }}>
      {children}
      {video && (
        <StreamVideo client={video}>
          <CallLayer active={active} onAccept={accept} onClosed={() => setActive(null)} />
        </StreamVideo>
      )}
    </Ctx.Provider>
  );
}

function CallLayer({ active, onAccept, onClosed }: { active: Active | null; onAccept: (call: Call, peerName: string) => void; onClosed: () => void }) {
  const calls = useCalls();
  const incoming = calls.filter((c) => c.ringing && !c.isCreatedByMe && c !== active?.call);
  return (
    <>
      {incoming.map((c) => (
        <StreamCall call={c} key={c.cid}>
          <IncomingCallCard call={c} onAccept={onAccept} />
        </StreamCall>
      ))}
      {active && (
        <StreamCall call={active.call} key={active.call.cid}>
          <ActiveCall peerName={active.peerName} kind={active.kind} onClosed={onClosed} />
        </StreamCall>
      )}
    </>
  );
}

function IncomingCallCard({ call, onAccept }: { call: Call; onAccept: (call: Call, peerName: string) => void }) {
  const { useCallCallingState, useCallCreatedBy } = useCallStateHooks();
  const callingState = useCallCallingState();
  const peer = useCallCreatedBy()?.name || "Someone";
  if (callingState !== CallingState.RINGING) return null;

  return (
    <div className="dark fixed right-4 bottom-4 z-[60] w-[min(22rem,calc(100vw-2rem))] animate-in fade-in slide-in-from-bottom-4" role="alertdialog" aria-label={`Incoming video call from ${peer}`}>
      <div className="gold-border rounded-2xl p-4 text-foreground shadow-2xl">
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 animate-ring-pulse place-items-center rounded-full bg-gold-gradient font-display font-bold text-black">
            {initials(peer)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs tracking-wide text-gold-text uppercase">Incoming video call</p>
            <p className="truncate font-semibold">{peer}</p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {/* Decline = reject (tells the caller) + leave (cleans up here), which leave({ reject }) does. */}
          <Button variant="destructive" className="h-10" onClick={() => void call.leave({ reject: true, reason: "decline" }).catch(() => undefined)}>
            <PhoneOffIcon /> Decline
          </Button>
          <Button className="h-10 bg-emerald-600 text-white hover:bg-emerald-500" onClick={() => onAccept(call, peer)}>
            <VideoIcon /> Accept
          </Button>
        </div>
      </div>
    </div>
  );
}

function ActiveCall({ peerName, kind, onClosed }: { peerName: string; kind: Active["kind"]; onClosed: () => void }) {
  const call = useStreamCall()!;
  const {
    useCallCallingState,
    useCallMembers,
    useLocalParticipant,
    useRemoteParticipants,
    useMicrophoneState,
    useCameraState,
    useScreenShareState,
    useParticipants,
    useIsAutoplayBlocked,
  } = useCallStateHooks();
  const callingState = useCallCallingState();
  const members = useCallMembers();
  const local = useLocalParticipant();
  const remote = useRemoteParticipants();
  const participants = useParticipants();
  const mic = useMicrophoneState();
  const cam = useCameraState();
  const { screenShare, optimisticIsMute: notSharing } = useScreenShareState();
  const audioBlocked = useIsAutoplayBlocked();

  const [grid, setGrid] = useState(false);
  const [joinedAt, setJoinedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [joining, setJoining] = useState(false);
  const [peerAway, setPeerAway] = useState(false);
  const hadRemote = useRef(false);
  const declined = useRef(false);
  const rang = useRef(false);
  const cancelled = useRef(false);
  const peerHungUp = useRef(false);
  const silent = useRef(false);
  const closed = useRef(false);

  const peer = members.find((m) => m.user_id !== call.currentUserId)?.user.name || peerName;
  const first = peer.split(" ")[0];
  const outgoing = callingState === CallingState.RINGING;
  const inCall = IN_CALL.has(callingState);
  const joined = callingState === CallingState.JOINED;
  const lobby = kind === "booking" && (callingState === CallingState.IDLE || callingState === CallingState.UNKNOWN);
  const micOff = mic.optimisticIsMute;
  const camOff = cam.optimisticIsMute;

  useEffect(() => {
    if (outgoing) rang.current = true;
  }, [outgoing]);

  useEffect(() => {
    if (joined && joinedAt === null) setJoinedAt(Date.now());
  }, [joined, joinedAt]);

  useEffect(() => {
    if (joinedAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [joinedAt]);

  // Lobby: turn the camera and mic on for the preview. This runs only after the person clicked
  // Join on a booked call, so the browser's permission prompt follows their own action. It runs
  // once per call (not on every `lobby` change): later toggles are the person's choice, and join keeps them.
  const startsInLobby = useRef(kind === "booking");
  useEffect(() => {
    if (!startsInLobby.current) return;
    void call.camera.enable().catch(() => undefined);
    void call.microphone.enable().catch(() => undefined);
  }, [call]);

  useEffect(() => {
    const offRejected = call.on("call.rejected", (e) => {
      if (e.user.id !== call.currentUserId) declined.current = true;
    });
    const offCustom = call.on("custom", (e) => {
      if (e.custom?.type === HANGUP_EVENT && e.user.id !== call.currentUserId) {
        peerHungUp.current = true;
        void call.leave().catch(() => undefined);
      }
    });
    return () => {
      offRejected();
      offCustom();
    };
  }, [call]);

  // The other person dropped without hanging up (closed tab, lost network, reload): wait for them.
  // A ringing call gives up after a grace period; a booked call stays open until someone ends it.
  useEffect(() => {
    if (remote.length > 0) {
      hadRemote.current = true;
      setPeerAway(false);
      return;
    }
    if (!hadRemote.current || !joined) return;
    setPeerAway(true);
    if (kind !== "ring") return;
    const t = setTimeout(() => void call.leave().catch(() => undefined), RECONNECT_GRACE_MS);
    return () => clearTimeout(t);
  }, [remote.length, joined, kind, call]);

  const seconds = joinedAt ? Math.max(0, Math.floor((now - joinedAt) / 1000)) : 0;
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  useEffect(() => {
    if (callingState !== CallingState.LEFT || closed.current) return;
    closed.current = true;
    if (silent.current) {
      // closed from the lobby: nothing to report
    } else if (peerHungUp.current) toast(`${first} ended the call${joinedAt ? ` · ${clock}` : ""}`);
    else if (joinedAt) toast(`Call ended · ${clock}`);
    else if (declined.current) toast(`${first} declined the call`);
    else if (cancelled.current) toast("Call cancelled");
    else if (rang.current) toast(`${first} didn't answer`);
    else toast("Call ended");
    onClosed();
  }, [callingState, joinedAt, clock, first, onClosed]);

  const hangUp = async () => {
    if (lobby) {
      silent.current = true;
      await call.leave().catch(() => undefined);
      if (!closed.current) {
        closed.current = true;
        onClosed();
      }
      return;
    }
    if (!inCall) cancelled.current = true;
    else {
      // Tell the other side this was on purpose, without holding the hang-up for long.
      await Promise.race([call.sendCustomEvent({ type: HANGUP_EVENT }).catch(() => undefined), new Promise((r) => setTimeout(r, 800))]);
    }
    // Cancelling a ring = reject (tells the callee) + leave (cleans up here).
    await call.leave(outgoing ? { reject: true, reason: "cancel" } : undefined).catch(() => undefined);
  };

  const join = async () => {
    setJoining(true);
    try {
      await call.join();
    } catch (e) {
      console.error("[call] join", e);
      toast.error("Couldn't join the call. Check your connection and try again.");
    } finally {
      setJoining(false);
    }
  };

  const toggle = (what: "mic" | "cam") =>
    void (what === "mic" ? mic.microphone.toggle() : cam.camera.toggle()).catch(() =>
      toast.error(what === "mic" ? "Couldn't use your microphone." : "Couldn't use your camera.", { description: "Check that your browser is allowed to use it." }),
    );

  const sharer = participants.find(hasScreenShare);
  const main = remote[0];
  const blocked = [cam.isBrowserPermissionBlocked && "camera", mic.isBrowserPermissionBlocked && "microphone"].filter(Boolean) as string[];
  const status = lobby
    ? "Ready to join"
    : outgoing
      ? "Ringing…"
      : callingState === CallingState.JOINING
        ? "Connecting…"
        : callingState === CallingState.RECONNECTING || callingState === CallingState.MIGRATING
          ? "Reconnecting…"
          : callingState === CallingState.OFFLINE
            ? "Offline"
            : callingState === CallingState.RECONNECTING_FAILED
              ? "Connection lost"
              : joined
                ? clock
                : "Connecting…";

  return (
    <Dialog open={callingState !== CallingState.LEFT} onOpenChange={(o) => !o && void hangUp()}>
      <DialogContent
        showCloseButton={false}
        className="dark h-dvh w-screen max-w-none rounded-none bg-black p-0 text-foreground ring-0 sm:h-[min(88vh,760px)] sm:w-[min(92vw,1100px)] sm:max-w-none sm:rounded-2xl sm:ring-1"
      >
        <DialogTitle className="sr-only">Video call with {peer}</DialogTitle>
        <DialogDescription className="sr-only">{status}</DialogDescription>
        <ParticipantsAudio participants={remote} />
        <div className="relative flex h-full flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top,oklch(0.25_0.04_250),black_70%)] sm:rounded-2xl">
          {/* top bar */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 p-4">
            <div>
              <p className="font-semibold">{peer}</p>
              <p className="text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  {joined && <span className="size-1.5 rounded-full bg-emerald-400" />} {status}
                </span>
              </p>
            </div>
            {joined && !notSharing && <span className="rounded-full bg-gold-soft px-3 py-1 text-xs text-gold-text">You are sharing your screen</span>}
          </div>

          {/* notices */}
          <div className="relative z-10 space-y-2 px-4 empty:hidden">
            {(callingState === CallingState.RECONNECTING || callingState === CallingState.MIGRATING) && (
              <Notice icon={<Loader2Icon className="size-4 animate-spin" />}>Your connection dropped. Reconnecting…</Notice>
            )}
            {callingState === CallingState.OFFLINE && <Notice icon={<WifiOffIcon className="size-4" />}>You&apos;re offline. The call reconnects when your internet is back.</Notice>}
            {callingState === CallingState.RECONNECTING_FAILED && (
              <Notice icon={<WifiOffIcon className="size-4" />} action={<Button size="sm" onClick={() => void join()} disabled={joining}>{joining && <Loader2Icon className="animate-spin" />} Rejoin</Button>}>
                We couldn&apos;t reconnect you.
              </Notice>
            )}
            {audioBlocked && (
              <Notice icon={<Volume2Icon className="size-4" />} action={<Button size="sm" onClick={() => void call.resumeAudio().catch(() => undefined)}>Turn on sound</Button>}>
                Your browser paused the sound.
              </Notice>
            )}
            {blocked.length > 0 && (
              <Notice icon={<VideoOffIcon className="size-4" />}>
                Your browser is blocking your {blocked.join(" and ")}. Allow it from the lock icon next to the address bar, then try again.
              </Notice>
            )}
            {inCall && micOff && mic.isSpeakingWhileMuted && <Notice icon={<MicOffIcon className="size-4" />}>You&apos;re muted. Unmute so {first} can hear you.</Notice>}
          </div>

          {/* stage */}
          <div className="relative min-h-0 flex-1 px-4">
            {lobby ? (
              <div className="grid h-full place-items-center">
                <div className="w-full max-w-lg text-center">
                  <div className="relative aspect-video overflow-hidden rounded-2xl bg-gradient-to-br from-stone-800 via-zinc-900 to-black ring-1 ring-white/10 [&_video]:size-full [&_video]:object-cover">
                    <VideoPreview className="size-full" DisabledVideoPreview={CameraOffPreview} NoCameraPreview={NoCameraPreview} StartingCameraPreview={StartingPreview} />
                  </div>
                  <p className="mt-5 font-display text-xl font-bold">Ready to join your call with {first}?</p>
                  <p className="mt-1 text-sm text-muted-foreground">Check your camera and microphone, then join.</p>
                  <Button className="mt-4 h-11 bg-gold-gradient px-8 text-black hover:brightness-110" onClick={() => void join()} disabled={joining}>
                    {joining ? <Loader2Icon className="animate-spin" /> : <VideoIcon />} Join call
                  </Button>
                </div>
              </div>
            ) : !inCall ? (
              <Waiting peer={peer} text={outgoing ? `Calling ${first}…` : "Connecting…"} sub={outgoing ? "They'll get a ring on any device they're signed in on." : undefined} />
            ) : grid ? (
              <div className={cn("grid h-full auto-rows-fr gap-3 pb-2", participants.length + (sharer ? 1 : 0) > 1 && "sm:grid-cols-2")}>
                {sharer && <Tile participant={sharer} trackType="screenShareTrack" label={`${sharer.name || "Someone"}'s screen`} />}
                {participants.map((p) => (
                  <Tile key={p.sessionId} participant={p} label={p.isLocalParticipant ? `${p.name || "You"} (you)` : p.name} />
                ))}
              </div>
            ) : (
              <div className="h-full pb-2">
                {sharer ? (
                  <Tile participant={sharer} trackType="screenShareTrack" label={`${sharer.name || "Someone"}'s screen`} />
                ) : main ? (
                  <Tile participant={main} label={main.name || peer} big />
                ) : peerAway ? (
                  <Waiting
                    peer={peer}
                    text={`${first} dropped off the call`}
                    sub={kind === "ring" ? "Waiting for them to reconnect…" : "Stay here. They can rejoin from their Calls list."}
                  />
                ) : (
                  <Waiting peer={peer} text={`Waiting for ${first} to join…`} sub="Stay on this screen. The call starts when they join." />
                )}
              </div>
            )}
            {inCall && !grid && local && (
              <div className="absolute right-6 bottom-4 aspect-video w-32 shadow-2xl sm:w-48">
                <Tile participant={local} label="You" small />
              </div>
            )}
          </div>

          {/* controls */}
          <div className="relative z-10 flex items-center justify-center gap-2 p-5 sm:gap-3">
            <Ctrl label={micOff ? "Unmute" : "Mute"} active={micOff} onClick={() => toggle("mic")}>
              {micOff ? <MicOffIcon /> : <MicIcon />}
            </Ctrl>
            <Ctrl label={camOff ? "Turn camera on" : "Turn camera off"} active={camOff} onClick={() => toggle("cam")}>
              {camOff ? <VideoOffIcon /> : <VideoIcon />}
            </Ctrl>
            <Ctrl label={notSharing ? "Share screen" : "Stop sharing"} active={!notSharing} onClick={() => void screenShare.toggle().catch(() => undefined)} disabled={!joined}>
              <ScreenShareIcon />
            </Ctrl>
            <Ctrl label={grid ? "Speaker view" : "Grid view"} active={grid} onClick={() => setGrid(!grid)} disabled={!inCall}>
              <LayoutGridIcon />
            </Ctrl>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button onClick={() => void hangUp()} className="h-12 rounded-full bg-red-600 px-6 text-white hover:bg-red-500" aria-label={lobby ? "Close" : "End call"}>
                  <PhoneIcon className="rotate-[135deg]" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{lobby ? "Close" : "End call"}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Notice({ icon, action, children }: { icon: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/10 px-3 py-2 text-sm text-white backdrop-blur" role="status">
      <span className="shrink-0 text-gold-text">{icon}</span>
      <p className="min-w-0 flex-1">{children}</p>
      {action}
    </div>
  );
}

function CameraOffPreview() {
  return (
    <div className="grid size-full place-items-center text-sm text-white/70">
      <span className="flex flex-col items-center gap-2">
        <VideoOffIcon className="size-6" /> Camera is off
      </span>
    </div>
  );
}
function NoCameraPreview() {
  return <div className="grid size-full place-items-center text-sm text-white/70">No camera found. You can still join with audio.</div>;
}
function StartingPreview() {
  return (
    <div className="grid size-full place-items-center text-white/70">
      <Loader2Icon className="size-6 animate-spin" />
    </div>
  );
}

function Waiting({ peer, text, sub }: { peer: string; text: string; sub?: string }) {
  return (
    <div className="grid h-full place-items-center">
      <div className="text-center">
        <span className="mx-auto grid size-28 animate-ring-pulse place-items-center rounded-full bg-gold-gradient font-display text-3xl font-bold text-black">{initials(peer)}</span>
        <p className="mt-6 font-display text-xl font-bold">{text}</p>
        {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

function Tile({
  participant,
  label,
  trackType = "videoTrack",
  big,
  small,
}: {
  participant: StreamVideoParticipant;
  label?: string;
  trackType?: "videoTrack" | "screenShareTrack";
  big?: boolean;
  small?: boolean;
}) {
  const name = label || participant.name || "Guest";
  const screen = trackType === "screenShareTrack";
  return (
    <div
      className={cn(
        "relative h-full min-h-0 overflow-hidden rounded-2xl bg-gradient-to-br from-stone-800 via-zinc-900 to-black ring-1 ring-white/10",
        participant.isSpeaking && !screen && "ring-2 ring-gold/70",
      )}
    >
      <ParticipantView
        participant={participant}
        trackType={trackType}
        muteAudio
        ParticipantViewUI={null}
        VideoPlaceholder={big ? BigPlaceholder : small ? SmallPlaceholder : Placeholder}
        className={cn("size-full [&_video]:size-full", screen ? "[&_video]:object-contain" : "[&_video]:object-cover")}
      />
      <span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-black/50 px-2 py-1 text-xs text-white backdrop-blur">
        {!screen && !hasAudio(participant) && <MicOffIcon className="size-3" />}
        {name}
      </span>
    </div>
  );
}

function placeholder(size: string) {
  return function VideoOff({ participant, ref, style }: VideoPlaceholderProps) {
    return (
      <div ref={ref} style={style} className="grid size-full place-items-center">
        {participant.name ? (
          <span className={cn("grid place-items-center rounded-full bg-white/10 font-display font-bold text-white/90", size)}>{initials(participant.name)}</span>
        ) : (
          <span className="grid size-12 place-items-center rounded-full bg-white/10 text-white/80">
            <UserRoundIcon className="size-6" />
          </span>
        )}
      </div>
    );
  };
}
const BigPlaceholder = placeholder("size-32 text-4xl");
const SmallPlaceholder = placeholder("size-10 text-sm");
const Placeholder = placeholder("size-20 text-2xl");

function Ctrl({
  label,
  active,
  onClick,
  disabled,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
          disabled={disabled}
          className={cn("size-12 rounded-full bg-white/10 text-white hover:bg-white/20 [&_svg]:size-5", active && "bg-white text-black hover:bg-white/90")}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
