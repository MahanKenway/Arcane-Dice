import { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  Copy,
  Link2,
  LoaderCircle,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Users,
  Volume2,
  X,
} from "lucide-react";

type Publication = {
  key: string;
  kind: "audio";
  trackName: string;
  producerSessionId: string;
};

type Participant = {
  id: string;
  displayName: string;
  isHost: boolean;
  isSelf: boolean;
  published: boolean;
  publication: Publication | null;
};

type RoomSnapshot = {
  roomId: string;
  terminated: boolean;
  participantCount: number;
  maxParticipants: number;
  participants: Participant[];
};

type JoinResult = {
  roomId: string;
  memberToken: string;
  participantId: string;
  producerSessionId: string;
  consumerSessionId: string;
  isHost: boolean;
  snapshot: RoomSnapshot;
};

type Subscription = {
  key: string;
  participantId: string;
  kind: "audio";
  mid: string;
};

type SubscribeResult = {
  subscriptions: Subscription[];
  requiresImmediateRenegotiation: boolean;
  sessionDescription?: RTCSessionDescriptionInit;
};

type ActiveSession = JoinResult & {
  inviteToken: string;
  localStream: MediaStream;
  producer: RTCPeerConnection;
  consumer: RTCPeerConnection;
  trackOwners: Map<string, string>;
};

type VoiceChatProps = {
  onClose: () => void;
};

const API_BASE = (import.meta.env.VITE_VOICE_API_URL ?? "").trim().replace(/\/+$/, "");
const CLIENT_ID_KEY = "arcane_voice_client_id";

function createSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function getClientId(): string {
  let id = sessionStorage.getItem(CLIENT_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

function inviteFromUrl(value: string): { roomId: string; inviteToken: string } | null {
  try {
    const parsed = new URL(value, window.location.origin);
    const roomId = parsed.searchParams.get("voiceRoom") ?? "";
    const inviteToken = parsed.searchParams.get("invite") ?? "";
    if (!/^[a-z0-9][a-z0-9-]{7,63}$/.test(roomId) || inviteToken.length < 32) return null;
    return { roomId, inviteToken };
  } catch {
    return null;
  }
}

function inviteUrl(roomId: string, inviteToken: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set("voiceRoom", roomId);
  url.searchParams.set("invite", inviteToken);
  return url.toString();
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    memberToken?: string;
  } = {},
): Promise<T> {
  if (!API_BASE) {
    throw new Error("VITE_VOICE_API_URL تنظیم نشده است. آدرس Worker را در Environment Variables قرار بده.");
  }

  const headers = new Headers();
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.memberToken) headers.set("x-voice-member-token", options.memberToken);

  const response = await fetch(API_BASE + path, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: { message?: string } }).error?.message
        : undefined;
    throw new Error(message || "درخواست Voice با خطای " + response.status + " مواجه شد.");
  }
  return payload as T;
}

function createPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({
    bundlePolicy: "max-bundle",
    iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
  });
}

function waitForIceGatheringComplete(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => {
      peer.removeEventListener("icegatheringstatechange", check);
      resolve();
    }, 2500);
    const check = () => {
      if (peer.iceGatheringState === "complete") {
        window.clearTimeout(timeout);
        peer.removeEventListener("icegatheringstatechange", check);
        resolve();
      }
    };
    peer.addEventListener("icegatheringstatechange", check);
  });
}

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.srcObject = stream;
      void audioRef.current.play().catch(() => undefined);
    }
  }, [stream]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}

export default function VoiceChat({ onClose }: VoiceChatProps) {
  const [displayName, setDisplayName] = useState("Adventurer");
  const [inviteInput, setInviteInput] = useState("");
  const [invite, setInvite] = useState("");
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Map<string, MediaStream>>(new Map());
  const [muted, setMuted] = useState(false);
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState("یک اتاق صوتی بساز یا با لینک دعوت وارد اتاق دوستانت شو.");
  const [statusTone, setStatusTone] = useState<"neutral" | "success" | "error">("neutral");
  const [copied, setCopied] = useState(false);
  const [connectionState, setConnectionState] = useState("new");

  const activeRef = useRef<ActiveSession | null>(null);
  const pollLock = useRef(false);

  useEffect(() => {
    const current = new URL(window.location.href);
    if (current.searchParams.has("voiceRoom") && current.searchParams.has("invite")) {
      setInviteInput(current.toString());
    }
  }, []);

  const setNotice = useCallback((message: string, tone: "neutral" | "success" | "error" = "neutral") => {
    setStatus(message);
    setStatusTone(tone);
  }, []);

  const cleanupLocal = useCallback((active: ActiveSession) => {
    active.producer.close();
    active.consumer.close();
    active.localStream.getTracks().forEach((track) => track.stop());
    activeRef.current = null;
    setSession(null);
    setRoom(null);
    setRemoteStreams(new Map());
    setMuted(false);
    setConnectionState("closed");
  }, []);

  const leaveRoom = useCallback(async () => {
    const active = activeRef.current;
    if (!active) return;
    setWorking(true);
    try {
      await apiRequest("/api/voice/rooms/" + encodeURIComponent(active.roomId) + "/leave", {
        method: "POST",
        memberToken: active.memberToken,
      });
    } catch (error) {
      console.warn("Voice room leave failed:", error);
    } finally {
      cleanupLocal(active);
      setInvite("");
      setInviteInput("");
      const url = new URL(window.location.href);
      url.searchParams.delete("voiceRoom");
      url.searchParams.delete("invite");
      window.history.replaceState({}, "", url.toString());
      setNotice("از اتاق خارج شدی.", "success");
      setWorking(false);
    }
  }, [cleanupLocal, setNotice]);

  useEffect(() => {
    return () => {
      const active = activeRef.current;
      if (!active) return;
      void apiRequest("/api/voice/rooms/" + encodeURIComponent(active.roomId) + "/leave", {
        method: "POST",
        memberToken: active.memberToken,
      }).catch(() => undefined);
      active.producer.close();
      active.consumer.close();
      active.localStream.getTracks().forEach((track) => track.stop());
      activeRef.current = null;
    };
  }, []);

  const applySnapshot = useCallback((active: ActiveSession, snapshot: RoomSnapshot) => {
    if (activeRef.current !== active) return;
    setRoom(snapshot);
    const activeIds = new Set(snapshot.participants.map((participant) => participant.id));
    for (const [mid, key] of active.trackOwners.entries()) {
      const participantId = key.slice(0, key.lastIndexOf(":"));
      if (!activeIds.has(participantId)) active.trackOwners.delete(mid);
    }
    setRemoteStreams((previous) => {
      const next = new Map(previous);
      for (const participantId of next.keys()) {
        if (!activeIds.has(participantId)) next.delete(participantId);
      }
      return next;
    });
    if (snapshot.terminated) {
      setNotice("این اتاق توسط سازنده بسته شده است.", "error");
    }
  }, [setNotice]);

  const syncSubscriptions = useCallback(async (active: ActiveSession, snapshot: RoomSnapshot) => {
    if (activeRef.current !== active || snapshot.terminated) return;
    const trackKeys = snapshot.participants
      .filter((participant) => participant.id !== active.participantId && participant.publication)
      .map((participant) => participant.publication!.key)
      .sort();

    const currentKeys = new Set(Array.from(active.trackOwners.values()));
    const missing = trackKeys.filter((key) => !currentKeys.has(key));
    if (missing.length === 0) return;

    const response = await apiRequest<SubscribeResult>(
      "/api/voice/rooms/" + encodeURIComponent(active.roomId) + "/subscribe",
      {
        method: "POST",
        memberToken: active.memberToken,
        body: { trackKeys },
      },
    );

    for (const subscription of response.subscriptions) {
      active.trackOwners.set(subscription.mid, subscription.key);
    }

    if (response.requiresImmediateRenegotiation) {
      if (!response.sessionDescription) {
        throw new Error("پاسخ مذاکره صوتی از سرور ناقص بود.");
      }
      await active.consumer.setRemoteDescription(response.sessionDescription);
      const answer = await active.consumer.createAnswer();
      await active.consumer.setLocalDescription(answer);
      await waitForIceGatheringComplete(active.consumer);
      const finalAnswer = active.consumer.localDescription;
      if (!finalAnswer?.sdp) throw new Error("ساخت پاسخ WebRTC ناموفق بود.");

      await apiRequest("/api/voice/rooms/" + encodeURIComponent(active.roomId) + "/renegotiate", {
        method: "POST",
        memberToken: active.memberToken,
        body: {
          sessionDescription: {
            type: "answer",
            sdp: finalAnswer.sdp,
          },
        },
      });
    }
  }, []);

  const startSession = useCallback(async (
    mode: "create" | "join",
    roomId?: string,
    inviteToken?: string,
  ) => {
    if (working) return;
    const cleanName = displayName.trim().slice(0, 32);
    if (!cleanName) {
      setNotice("اول یک نام نمایشی وارد کن.", "error");
      return;
    }

    if (!API_BASE) {
      setNotice("VITE_VOICE_API_URL تنظیم نشده است. ابتدا آدرس Worker را پیکربندی کن.", "error");
      return;
    }
    setWorking(true);
    setNotice("در حال آماده‌سازی میکروفون...");
    let localStream: MediaStream | null = null;
    let provisional: ActiveSession | null = null;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("مرورگر به میکروفون دسترسی امن ندارد. سایت باید روی HTTPS اجرا شود.");
      }
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      const clientId = getClientId();
      const generatedInvite = mode === "create" ? createSecret() : inviteToken!;
      const endpoint = mode === "create"
        ? "/api/voice/rooms"
        : "/api/voice/rooms/" + encodeURIComponent(roomId!) + "/join";

      const result = await apiRequest<JoinResult>(endpoint, {
        method: "POST",
        body: {
          inviteToken: generatedInvite,
          displayName: cleanName,
          clientId,
        },
      });

      const producer = createPeerConnection();
      const consumer = createPeerConnection();
      provisional = {
        ...result,
        inviteToken: generatedInvite,
        localStream,
        producer,
        consumer,
        trackOwners: new Map(),
      };
      activeRef.current = provisional;
      setSession(provisional);
      setRoom(result.snapshot);
      setInvite(inviteUrl(result.roomId, generatedInvite));
      setConnectionState("connecting");

      producer.addEventListener("connectionstatechange", () => {
        if (activeRef.current !== provisional) return;
        setConnectionState(producer.connectionState);
      });
      consumer.addEventListener("connectionstatechange", () => {
        if (activeRef.current !== provisional) return;
        setConnectionState((current) =>
          consumer.connectionState === "failed" || producer.connectionState === "failed"
            ? "failed"
            : consumer.connectionState === "connected" || producer.connectionState === "connected"
              ? "connected"
              : current,
        );
      });
      consumer.addEventListener("track", (event) => {
        if (activeRef.current !== provisional) return;
        const mid = event.transceiver.mid;
        if (!mid) return;
        const ownerKey = provisional!.trackOwners.get(mid);
        if (!ownerKey) return;
        const participantId = ownerKey.slice(0, ownerKey.lastIndexOf(":"));
        setRemoteStreams((previous) => {
          const next = new Map(previous);
          const stream = next.get(participantId) ?? new MediaStream();
          if (!stream.getTracks().some((track) => track.id === event.track.id)) {
            stream.addTrack(event.track);
          }
          next.set(participantId, stream);
          return next;
        });
      });

      const microphone = localStream.getAudioTracks()[0];
      if (!microphone) throw new Error("هیچ ورودی میکروفونی پیدا نشد.");
      const transceiver = producer.addTransceiver(microphone, { direction: "sendonly" });
      const offer = await producer.createOffer();
      await producer.setLocalDescription(offer);
      await waitForIceGatheringComplete(producer);
      const localOffer = producer.localDescription;
      if (!localOffer?.sdp || !transceiver.mid) {
        throw new Error("ساخت درخواست اتصال صوتی ناموفق بود.");
      }

      const published = await apiRequest<{ sessionDescription: RTCSessionDescriptionInit }>(
        "/api/voice/rooms/" + encodeURIComponent(result.roomId) + "/publish",
        {
          method: "POST",
          memberToken: result.memberToken,
          body: {
            mid: transceiver.mid,
            sessionDescription: {
              type: "offer",
              sdp: localOffer.sdp,
            },
          },
        },
      );
      await producer.setRemoteDescription(published.sessionDescription);

      const snapshot = await apiRequest<RoomSnapshot>(
        "/api/voice/rooms/" + encodeURIComponent(result.roomId) + "/snapshot",
        { memberToken: result.memberToken },
      );
      applySnapshot(provisional, snapshot);
      await syncSubscriptions(provisional, snapshot);
      setNotice("به Voice Room متصل شدی.", "success");
    } catch (error) {
      if (provisional) {
        try {
          await apiRequest("/api/voice/rooms/" + encodeURIComponent(provisional.roomId) + "/leave", {
            method: "POST",
            memberToken: provisional.memberToken,
          });
        } catch {
          // The server-side inactivity cleanup will reclaim this membership.
        }
        cleanupLocal(provisional);
      } else {
        localStream?.getTracks().forEach((track) => track.stop());
      }
      const message = error instanceof Error ? error.message : "اتصال صوتی ناموفق بود.";
      setNotice(message, "error");
    } finally {
      setWorking(false);
    }
  }, [applySnapshot, cleanupLocal, displayName, setNotice, syncSubscriptions, working]);

  useEffect(() => {
    if (!session) return;
    let disposed = false;

    const poll = async () => {
      if (disposed || pollLock.current || activeRef.current !== session) return;
      pollLock.current = true;
      try {
        const snapshot = await apiRequest<RoomSnapshot>(
          "/api/voice/rooms/" + encodeURIComponent(session.roomId) + "/heartbeat",
          {
            method: "POST",
            memberToken: session.memberToken,
          },
        );
        if (disposed || activeRef.current !== session) return;
        applySnapshot(session, snapshot);
        await syncSubscriptions(session, snapshot);
      } catch (error) {
        if (!disposed && activeRef.current === session) {
          const message = error instanceof Error ? error.message : "اتصال با اتاق قطع شد.";
          setNotice(message, "error");
        }
      } finally {
        pollLock.current = false;
      }
    };

    const timer = window.setInterval(() => void poll(), 5000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [applySnapshot, session, setNotice, syncSubscriptions]);

  const toggleMute = () => {
    if (!session) return;
    const nextMuted = !muted;
    session.localStream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  };

  const joinFromInvite = () => {
    const parsed = inviteFromUrl(inviteInput.trim());
    if (!parsed) {
      setNotice("لینک دعوت معتبر نیست. لینک کامل Voice Room را وارد کن.", "error");
      return;
    }
    void startSession("join", parsed.roomId, parsed.inviteToken);
  };

  const copyInvite = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setNotice("کپی خودکار ممکن نشد. لینک دعوت را انتخاب و دستی کپی کن.", "error");
    }
  };

  const self = room?.participants.find((participant) => participant.id === session?.participantId);
  const statusColor = statusTone === "error"
    ? "text-rose-300"
    : statusTone === "success"
      ? "text-emerald-300"
      : "text-slate-400";

  return (
    <div onClick={(event) => event.stopPropagation()} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-3 backdrop-blur-md sm:p-6">
      <div className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-violet-400/20 bg-[#090711]/95 shadow-[0_24px_100px_rgba(0,0,0,.7)]">
        <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-violet-400/25 bg-violet-500/10 p-2.5 text-violet-300">
              <AudioLines className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-serif text-lg font-bold tracking-wide text-slate-100">Arcane Voice</h2>
              <p className="text-[11px] tracking-wider text-slate-500">PRIVATE TABLETOP VOICE ROOM</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 transition hover:bg-white/5 hover:text-white"
            aria-label="Close voice panel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {!session ? (
            <>
              <div className="rounded-xl border border-violet-400/15 bg-gradient-to-br from-violet-500/10 to-transparent p-4">
                <div className="mb-2 flex items-center gap-2 text-violet-200">
                  <Radio className="h-4 w-4" />
                  <span className="text-sm font-semibold">ارتباط صوتی گروهی</span>
                </div>
                <p className="text-sm leading-7 text-slate-400">
                  هر اتاق تا ۱۰ نفر ظرفیت دارد. صدا به‌صورت مستقیم از مرورگر به زیرساخت Cloudflare Realtime منتقل می‌شود؛ ویدئو فعال نیست.
                </p>
              </div>

              <label className="block space-y-2">
                <span className="text-xs font-medium text-slate-400">نام نمایشی</span>
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  maxLength={32}
                  placeholder="مثلاً Mahan"
                  className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-violet-400/50"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  disabled={working}
                  onClick={() => void startSession("create")}
                  className="flex min-h-28 flex-col items-start justify-between rounded-xl border border-violet-400/30 bg-violet-500/10 p-4 text-left transition hover:border-violet-300/60 hover:bg-violet-500/15 disabled:cursor-wait disabled:opacity-50"
                >
                  <span className="rounded-lg bg-violet-400/10 p-2 text-violet-200">
                    <Radio className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-slate-100">ساخت Voice Room</span>
                    <span className="mt-1 block text-xs text-slate-500">ساخت اتاق جدید و دریافت لینک دعوت</span>
                  </span>
                </button>

                <div className="flex min-h-28 flex-col justify-between rounded-xl border border-white/10 bg-white/[0.025] p-4">
                  <span className="w-fit rounded-lg bg-white/5 p-2 text-slate-300">
                    <Link2 className="h-5 w-5" />
                  </span>
                  <div>
                    <span className="block text-sm font-semibold text-slate-100">ورود با لینک دعوت</span>
                    <span className="mt-1 block text-xs text-slate-500">لینک اتاقی که برایت فرستاده‌اند</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <input
                  value={inviteInput}
                  onChange={(event) => setInviteInput(event.target.value)}
                  placeholder="https://…?voiceRoom=…&invite=…"
                  className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-xs text-slate-200 outline-none transition placeholder:text-slate-600 focus:border-violet-400/50"
                />
                <button
                  disabled={working || !inviteInput.trim()}
                  onClick={joinFromInvite}
                  className="w-full rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3 text-sm font-semibold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ورود به اتاق
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-4">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                    Voice Room فعال
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {(room?.participantCount ?? 1)} از 10 نفر · {connectionState === "connected" ? "متصل" : "در حال برقراری اتصال"}
                  </p>
                </div>
                <span className="rounded-lg border border-white/10 bg-black/20 px-3 py-1.5 font-mono text-[11px] text-slate-400">
                  {session.roomId}
                </span>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Users className="h-4 w-4 text-violet-300" />
                    افراد حاضر
                  </h3>
                  <span className="text-xs text-slate-500">{room?.participants.length ?? 1}/10</span>
                </div>
                <div className="space-y-2">
                  {(room?.participants ?? []).map((participant) => (
                    <div key={participant.id} className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-violet-300/20 bg-violet-500/10 text-sm font-semibold text-violet-200">
                          {participant.displayName.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-200">
                            {participant.displayName}{participant.isSelf ? " (شما)" : ""}
                          </p>
                          <p className="text-[11px] text-slate-500">{participant.isHost ? "Room Host" : "Participant"}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        {remoteStreams.has(participant.id) || participant.isSelf ? (
                          <span className="flex items-center gap-1 text-emerald-300"><AudioLines className="h-3.5 w-3.5" /> Audio</span>
                        ) : (
                          <span className="text-slate-600">Connecting</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {invite && (
                <div className="space-y-2 rounded-xl border border-violet-400/15 bg-violet-500/[0.05] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-violet-200">لینک دعوت خصوصی</span>
                    <button
                      onClick={() => void copyInvite()}
                      className="flex items-center gap-1.5 rounded-lg border border-violet-300/20 bg-violet-400/10 px-3 py-1.5 text-xs text-violet-100 transition hover:bg-violet-400/20"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? "کپی شد" : "کپی لینک"}
                    </button>
                  </div>
                  <p className="break-all font-mono text-[10px] leading-5 text-slate-500">{invite}</p>
                  <p className="text-[10px] leading-5 text-amber-200/70">هر کسی لینک دعوت را داشته باشد می‌تواند وارد اتاق شود؛ آن را فقط با دوستانت به اشتراک بگذار.</p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 border-t border-white/10 pt-5">
                <button
                  onClick={toggleMute}
                  className={"flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-semibold transition " + (muted ? "border-rose-400/30 bg-rose-500/10 text-rose-200" : "border-violet-400/25 bg-violet-500/10 text-violet-100 hover:bg-violet-500/20")}
                >
                  {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  {muted ? "روشن‌کردن میکروفون" : "قطع میکروفون"}
                </button>
                <button
                  onClick={() => void leaveRoom()}
                  disabled={working}
                  className="flex items-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-5 py-3 text-sm font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                >
                  <PhoneOff className="h-4 w-4" />
                  خروج از اتاق
                </button>
              </div>

              {self && (
                <p className="text-center text-[11px] text-slate-600">
                  میکروفون {muted ? "خاموش" : "روشن"} · اتصال {connectionState}
                </p>
              )}
              {Array.from(remoteStreams.entries()).map(([participantId, stream]) => (
                <RemoteAudio key={participantId} stream={stream} />
              ))}
            </>
          )}

          {working && (
            <div className="flex items-center justify-center gap-2 text-xs text-violet-200">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              در حال انجام عملیات...
            </div>
          )}

          <p className={"text-center text-xs leading-6 " + statusColor}>{status}</p>
        </div>

        <div className="flex items-center justify-center gap-2 border-t border-white/[0.06] px-4 py-3 text-[10px] text-slate-600">
          <Volume2 className="h-3.5 w-3.5" />
          برای جلوگیری از اکو، هنگام استفاده از چند میکروفون از هدفون استفاده کن.
        </div>
      </div>
    </div>
  );
}
