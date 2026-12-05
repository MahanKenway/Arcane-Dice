import { DurableObject } from "cloudflare:workers";

interface Env {
  ROOMS: DurableObjectNamespace;
  REALTIME_SFU_APP_ID: string;
  REALTIME_SFU_BEARER_TOKEN: string;
  APP_ORIGINS: string;
  CREATE_ROOM_RATE_LIMITER: RateLimit;
  JOIN_ROOM_RATE_LIMITER: RateLimit;
}

type SessionDescription = { type: "offer" | "answer"; sdp: string };
type Publication = {
  key: string;
  kind: "audio";
  mid: string;
  trackName: string;
  producerSessionId: string;
};
type Subscription = {
  key: string;
  participantId: string;
  kind: "audio";
  mid: string;
};

type Participant = {
  id: string;
  memberToken?: string;
  clientId: string;
  displayName: string;
  tokenHash: string;
  isHost: boolean;
  producerSessionId: string;
  consumerSessionId: string;
  publication?: Publication;
  subscriptions: Subscription[];
  lastSeenAt: number;
};

type RoomState = {
  roomId: string;
  inviteHash: string;
  hostId: string;
  createdAt: number;
  updatedAt: number;
  terminated: boolean;
  participants: Participant[];
};

const MAX_PARTICIPANTS = 10;
const MAX_BODY_BYTES = 1_100_000;
const HEARTBEAT_TIMEOUT_MS = 90_000;
const ROOM_EMPTY_TTL_MS = 5 * 60_000;
const SFU_BASE_URL = "https://rtc.live.cloudflare.com/v1/apps/";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function error(message: string, status = 400, code = "voice_error"): Response {
  return json({ error: { code, message } }, status);
}

function text(value: unknown, max = 80): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function randomToken(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function publicSnapshot(room: RoomState, selfId?: string) {
  return {
    roomId: room.roomId,
    terminated: room.terminated,
    participantCount: room.participants.length,
    maxParticipants: MAX_PARTICIPANTS,
    participants: room.participants.map((participant) => ({
      id: participant.id,
      displayName: participant.displayName,
      isHost: participant.isHost,
      isSelf: participant.id === selfId,
      published: Boolean(participant.publication),
      publication: participant.publication
        ? {
            key: participant.publication.key,
            kind: participant.publication.kind,
          }
        : null,
    })),
  };
}

function validDescription(value: unknown): value is SessionDescription {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.type === "offer" || candidate.type === "answer") &&
    typeof candidate.sdp === "string" &&
    candidate.sdp.length > 0 &&
    candidate.sdp.length <= 900_000
  );
}

function safeRoomId(value: string): boolean {
  return /^[a-z0-9][a-z0-9-]{7,63}$/.test(value);
}

export class VoiceRoom extends DurableObject<Env> {
  private room?: RoomState;
  private readonly ready: Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ready = this.ctx.blockConcurrencyWhile(async () => {
      this.room = await this.ctx.storage.get<RoomState>("room");
    });
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    const task = this.queue.then(
      () => this.dispatch(request),
      () => this.dispatch(request),
    );
    this.queue = task.then(() => undefined, () => undefined);
    try {
      return await task;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The voice room operation failed.";
      const status = cause instanceof VoiceError ? cause.status : 502;
      const code = cause instanceof VoiceError ? cause.code : "voice_upstream_error";
      return error(message, status, code);
    }
  }

  async alarm(): Promise<void> {
    await this.ready;
    const task = this.queue.then(() => this.expireInactive(), () => this.expireInactive());
    this.queue = task.then(() => undefined, () => undefined);
    await task;
  }

  private async dispatch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && path === "/create") return this.create(await this.readBody(request));
    if (request.method === "POST" && path === "/join") return this.join(await this.readBody(request));
    if (request.method === "GET" && path === "/snapshot") return this.snapshot(request);
    if (request.method === "POST" && path === "/publish") return this.publish(request, await this.readBody(request));
    if (request.method === "POST" && path === "/subscribe") return this.subscribe(request, await this.readBody(request));
    if (request.method === "POST" && path === "/renegotiate") return this.renegotiate(request, await this.readBody(request));
    if (request.method === "POST" && path === "/heartbeat") return this.heartbeat(request);
    if (request.method === "POST" && path === "/leave") return this.leave(request);
    return error("This voice-room operation does not exist.", 404, "route_not_found");
  }

  private async readBody(request: Request): Promise<Record<string, unknown>> {
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > MAX_BODY_BYTES) throw new VoiceError("Request body is too large.", 413, "body_too_large");
    let value: unknown;
    try {
      value = await request.json();
    } catch {
      throw new VoiceError("Send a valid JSON request.", 400, "json_invalid");
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new VoiceError("Send a JSON object.", 400, "body_invalid");
    }
    return value as Record<string, unknown>;
  }

  private async create(input: Record<string, unknown>): Promise<Response> {
    if (this.room) throw new VoiceError("This room already exists.", 409, "room_exists");
    const roomId = text(input.roomId, 64);
    const inviteToken = text(input.inviteToken, 256);
    const displayName = text(input.displayName, 32);
    const clientId = text(input.clientId, 80);
    if (!safeRoomId(roomId) || inviteToken.length < 32 || !displayName || !clientId) {
      throw new VoiceError("A display name and a secure invitation token are required.", 400, "create_input_invalid");
    }

    const participant = await this.createParticipant(displayName, clientId, true);
    const now = Date.now();
    this.room = {
      roomId,
      inviteHash: await sha256(inviteToken),
      hostId: participant.id,
      createdAt: now,
      updatedAt: now,
      terminated: false,
      participants: [participant],
    };
    await this.save();
    return json({
      roomId: this.room.roomId,
      memberToken: participant.memberToken,
      participantId: participant.id,
      isHost: true,
      snapshot: publicSnapshot(this.room, participant.id),
    }, 201);
  }

  private async join(input: Record<string, unknown>): Promise<Response> {
    const room = this.requireRoom();
    if (room.terminated) throw new VoiceError("This room has been closed by its host.", 410, "room_terminated");
    const inviteToken = text(input.inviteToken, 256);
    const displayName = text(input.displayName, 32);
    const clientId = text(input.clientId, 80);
    if (!inviteToken || !displayName || !clientId) {
      throw new VoiceError("Room invitation, display name, and client ID are required.", 400, "join_input_invalid");
    }
    if (await sha256(inviteToken) !== room.inviteHash) {
      throw new VoiceError("This invitation link is invalid or has expired.", 403, "invite_invalid");
    }

    let participant = room.participants.find((item) => item.clientId === clientId);
    if (!participant && room.participants.length >= MAX_PARTICIPANTS) {
      throw new VoiceError("This room is full. The maximum is 10 participants.", 409, "room_full");
    }

    if (participant) {
      await this.closeParticipantMedia(participant);
      const replacement = await this.createParticipant(displayName, clientId, participant.isHost, participant.id);
      room.participants = room.participants.map((item) => item.id === participant!.id ? replacement : item);
      participant = replacement;
    } else {
      participant = await this.createParticipant(displayName, clientId, false);
      room.participants.push(participant);
    }

    room.updatedAt = Date.now();
    await this.save();
    return json({
      roomId: room.roomId,
      memberToken: participant.memberToken,
      participantId: participant.id,
      isHost: participant.isHost,
      snapshot: publicSnapshot(room, participant.id),
    }, 201);
  }

  private async snapshot(request: Request): Promise<Response> {
    const { room, participant } = await this.authorize(request);
    participant.lastSeenAt = Date.now();
    room.updatedAt = participant.lastSeenAt;
    await this.save();
    return json(publicSnapshot(room, participant.id));
  }

  private async heartbeat(request: Request): Promise<Response> {
    return this.snapshot(request);
  }

  private async publish(request: Request, input: Record<string, unknown>): Promise<Response> {
    const { room, participant } = await this.authorize(request);
    if (participant.publication) {
      throw new VoiceError("This participant has already published audio. Rejoin to reset the connection.", 409, "already_published");
    }
    const sessionDescription = input.sessionDescription;
    const mid = text(input.mid, 32);
    if (!validDescription(sessionDescription) || sessionDescription.type !== "offer" || !mid) {
      throw new VoiceError("A valid microphone SDP offer is required.", 400, "publish_input_invalid");
    }
    const trackName = "audio-" + participant.id;
    const response = await this.sfuRequest(
      "/sessions/" + encodeURIComponent(participant.producerSessionId) + "/tracks/new",
      "POST",
      {
        sessionDescription,
        tracks: [{ location: "local", mid, trackName }],
      },
    );
    this.assertTrackResults(response, "publish");
    const answer = response.sessionDescription as SessionDescription | undefined;
    if (response.requiresImmediateRenegotiation === true || !answer || answer.type !== "answer") {
      throw new VoiceError("The media server returned an unexpected audio negotiation response.", 502, "publish_negotiation_invalid");
    }
    const resultTracks = Array.isArray(response.tracks) ? response.tracks as Array<Record<string, unknown>> : [];
    const matching = resultTracks.find((track) => track.trackName === trackName);
    const allocatedMid = text(matching?.mid, 32) || mid;
    participant.publication = {
      key: participant.id + ":audio",
      kind: "audio",
      mid: allocatedMid,
      trackName,
      producerSessionId: participant.producerSessionId,
    };
    participant.lastSeenAt = Date.now();
    room.updatedAt = participant.lastSeenAt;
    await this.save();
    return json({ sessionDescription: answer, published: true });
  }

  private async subscribe(request: Request, input: Record<string, unknown>): Promise<Response> {
    const { room, participant } = await this.authorize(request);
    const rawKeys = input.trackKeys;
    if (!Array.isArray(rawKeys) || rawKeys.length > MAX_PARTICIPANTS - 1) {
      throw new VoiceError("The subscription list is invalid.", 400, "subscribe_input_invalid");
    }
    const desiredKeys = new Set(rawKeys.filter((key): key is string => typeof key === "string"));
    const available = room.participants
      .filter((item) => item.id !== participant.id && item.publication && desiredKeys.has(item.publication.key))
      .map((item) => item.publication!);

    const currentKeys = new Set(participant.subscriptions.map((item) => item.key));
    const additions = available.filter((track) => !currentKeys.has(track.key));
    if (additions.length === 0) {
      participant.lastSeenAt = Date.now();
      await this.save();
      return json({
        subscriptions: participant.subscriptions,
        requiresImmediateRenegotiation: false,
      });
    }

    const response = await this.sfuRequest(
      "/sessions/" + encodeURIComponent(participant.consumerSessionId) + "/tracks/new",
      "POST",
      {
        tracks: additions.map((track) => ({
          location: "remote",
          sessionId: track.producerSessionId,
          trackName: track.trackName,
        })),
      },
    );
    this.assertTrackResults(response, "subscribe");
    const resultTracks = Array.isArray(response.tracks) ? response.tracks as Array<Record<string, unknown>> : [];
    for (const track of additions) {
      const result = resultTracks.find((item) => item.trackName === track.trackName);
      const mid = text(result?.mid, 32);
      if (!mid) throw new VoiceError("The media server did not return a receiving track identifier.", 502, "subscribe_track_missing");
      participant.subscriptions.push({
        key: track.key,
        participantId: track.key.slice(0, track.key.lastIndexOf(":")),
        kind: "audio",
        mid,
      });
    }

    participant.lastSeenAt = Date.now();
    room.updatedAt = participant.lastSeenAt;
    await this.save();
    return json({
      subscriptions: participant.subscriptions,
      requiresImmediateRenegotiation: response.requiresImmediateRenegotiation === true,
      sessionDescription: response.sessionDescription,
    });
  }

  private async renegotiate(request: Request, input: Record<string, unknown>): Promise<Response> {
    const { room, participant } = await this.authorize(request);
    const sessionDescription = input.sessionDescription;
    if (!validDescription(sessionDescription) || sessionDescription.type !== "answer") {
      throw new VoiceError("A valid receiving-session SDP answer is required.", 400, "answer_invalid");
    }
    await this.sfuRequest(
      "/sessions/" + encodeURIComponent(participant.consumerSessionId) + "/renegotiate",
      "PUT",
      { sessionDescription },
    );
    participant.lastSeenAt = Date.now();
    room.updatedAt = participant.lastSeenAt;
    await this.save();
    return json({ ok: true });
  }

  private async leave(request: Request): Promise<Response> {
    const { room, participant } = await this.authorize(request);
    await this.closeParticipantMedia(participant);
    room.participants = room.participants.filter((item) => item.id !== participant.id);
    room.updatedAt = Date.now();
    await this.save();
    if (room.participants.length === 0) {
      await this.ctx.storage.setAlarm(Date.now() + ROOM_EMPTY_TTL_MS);
    }
    return json(publicSnapshot(room));
  }

  private async authorize(request: Request): Promise<{ room: RoomState; participant: Participant }> {
    const room = this.requireRoom();
    if (room.terminated) throw new VoiceError("This room has been closed.", 410, "room_terminated");
    const token = request.headers.get("x-voice-member-token") ?? "";
    if (token.length < 32) throw new VoiceError("Room membership is required.", 401, "member_token_required");
    const hash = await sha256(token);
    const participant = room.participants.find((item) => item.tokenHash === hash);
    if (!participant) throw new VoiceError("Your room membership has expired. Reopen the invitation link.", 401, "member_token_invalid");
    return { room, participant };
  }

  private async createParticipant(displayName: string, clientId: string, isHost: boolean, existingId?: string): Promise<Participant & { memberToken: string }> {
    const producerSessionId = await this.createSfuSession();
    const consumerSessionId = await this.createSfuSession();
    const memberToken = randomToken(32);
    return {
      id: existingId ?? crypto.randomUUID(),
      clientId,
      displayName,
      tokenHash: await sha256(memberToken),
      memberToken,
      isHost,
      producerSessionId,
      consumerSessionId,
      subscriptions: [],
      lastSeenAt: Date.now(),
    };
  }

  private requireRoom(): RoomState {
    if (!this.room) throw new VoiceError("This room does not exist or has expired.", 404, "room_not_found");
    return this.room;
  }

  private async save(): Promise<void> {
    if (!this.room) return;
    // The raw membership capability is returned once and is never persisted.
    const persisted = {
      ...this.room,
      participants: this.room.participants.map(({ memberToken: _memberToken, ...participant }) => participant),
    };
    await this.ctx.storage.put("room", persisted);
    this.room = persisted as RoomState;
    await this.ctx.storage.setAlarm(Date.now() + 30_000);
  }

  private async closeParticipantMedia(participant: Participant): Promise<void> {
    const producerMids = participant.publication ? [participant.publication.mid] : [];
    const consumerMids = participant.subscriptions.map((item) => item.mid);
    await Promise.all([
      this.closeTracks(participant.producerSessionId, producerMids),
      this.closeTracks(participant.consumerSessionId, consumerMids),
    ]);
  }

  private async closeTracks(sessionId: string, mids: string[]): Promise<void> {
    if (!mids.length) return;
    try {
      const response = await this.sfuRequest(
        "/sessions/" + encodeURIComponent(sessionId) + "/tracks/close",
        "PUT",
        { force: true, tracks: Array.from(new Set(mids)).map((mid) => ({ mid })) },
      );
      if (response.requiresImmediateRenegotiation === true) {
        throw new VoiceError("Media cleanup requires a fresh connection.", 503, "cleanup_reconnect_required");
      }
    } catch (cause) {
      if (cause instanceof VoiceError && (cause.status === 404 || cause.status === 410)) return;
      throw cause;
    }
  }

  private async createSfuSession(): Promise<string> {
    const response = await this.sfuRequest("/sessions/new", "POST");
    if (typeof response.sessionId !== "string" || !response.sessionId) {
      throw new VoiceError("The media server did not return a session ID.", 502, "sfu_session_invalid");
    }
    return response.sessionId;
  }

  private async sfuRequest(path: string, method: "POST" | "PUT", body?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const appId = this.env.REALTIME_SFU_APP_ID?.trim();
    const token = this.env.REALTIME_SFU_BEARER_TOKEN?.trim();
    if (!appId || !token) {
      throw new VoiceError("Cloudflare Realtime SFU is not configured on the Worker yet.", 503, "sfu_not_configured");
    }
    let response: Response;
    try {
      response = await fetch(SFU_BASE_URL + encodeURIComponent(appId) + path, {
        method,
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new VoiceError("Cloudflare Realtime SFU could not be reached. Please retry.", 503, "sfu_unreachable");
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new VoiceError("Cloudflare Realtime SFU returned an unreadable response.", 502, "sfu_response_invalid");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new VoiceError("Cloudflare Realtime SFU returned an invalid response.", 502, "sfu_response_invalid");
    }
    const result = payload as Record<string, unknown>;
    if (!response.ok || result.errorCode || result.errorDescription) {
      const retryable = response.status === 429 || response.status >= 500;
      throw new VoiceError(
        retryable ? "Cloudflare Realtime is temporarily unavailable." : "Cloudflare Realtime rejected the operation.",
        response.status >= 400 && response.status <= 599 ? response.status : 502,
        "sfu_request_failed",
      );
    }
    return result;
  }

  private assertTrackResults(response: Record<string, unknown>, operation: string): void {
    if (!Array.isArray(response.tracks)) return;
    for (const item of response.tracks) {
      if (!item || typeof item !== "object") continue;
      const track = item as Record<string, unknown>;
      if (track.errorCode || track.errorDescription) {
        throw new VoiceError("Cloudflare Realtime could not complete the " + operation + " track operation.", 502, "sfu_track_failed");
      }
    }
  }

  private async expireInactive(): Promise<void> {
    if (!this.room) return;
    const now = Date.now();
    const stale = this.room.participants.filter((participant) => now - participant.lastSeenAt > HEARTBEAT_TIMEOUT_MS);
    for (const participant of stale) {
      try {
        await this.closeParticipantMedia(participant);
      } catch {
        // A later alarm retries cleanup; retain membership until media can be closed.
        await this.ctx.storage.setAlarm(Date.now() + 5_000);
        return;
      }
      this.room.participants = this.room.participants.filter((item) => item.id !== participant.id);
    }
    if (this.room.participants.length === 0) {
      await this.ctx.storage.deleteAll();
      this.room = undefined;
      return;
    }
    await this.save();
  }
}

class VoiceError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = "VoiceError";
  }
}

function cors(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers);
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.append("vary", "Origin");
  }
  headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  headers.set("access-control-allow-headers", "content-type, x-voice-member-token");
  headers.set("access-control-max-age", "86400");
  return new Response(response.body, { status: response.status, headers });
}

function originAllowed(origin: string, env: Env): boolean {
  const allowed = (env.APP_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return allowed.includes(origin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    if (!origin || !originAllowed(origin, env)) {
      return error("This website is not allowed to use the Arcane Dice voice service.", 403, "origin_not_allowed");
    }

    if (request.method === "OPTIONS") {
      return cors(new Response(null, { status: 204 }), origin);
    }

    if (request.method !== "GET" && request.method !== "POST") {
      return cors(error("Method not allowed.", 405, "method_not_allowed"), origin);
    }

    const url = new URL(request.url);
    try {
      const clientIp = (request.headers.get("CF-Connecting-IP") ?? "local").slice(0, 64);
      if (request.method === "POST" && url.pathname === "/api/voice/rooms") {
        const limit = await env.CREATE_ROOM_RATE_LIMITER.limit({ key: clientIp });
        if (!limit.success) {
          return cors(error("Room creation is limited. Please try again in one minute.", 429, "room_create_rate_limited"), origin);
        }
        const declaredLength = Number(request.headers.get("content-length") ?? 0);
        if (declaredLength > MAX_BODY_BYTES) {
          return cors(error("Request body is too large.", 413, "body_too_large"), origin);
        }
        const body = await request.clone().json() as Record<string, unknown>;
        const roomId = "arcane-" + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
        const namespaceId = env.ROOMS.idFromName(roomId);
        const stub = env.ROOMS.get(namespaceId);
        const roomRequest = new Request("https://voice-room.internal/create", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...body, roomId }),
        });
        const result = await stub.fetch(roomRequest);
        const payload = await result.json() as Record<string, unknown>;
        return cors(json({ ...payload, roomId }, result.status), origin);
      }

      const match = /^\/api\/voice\/rooms\/([a-z0-9-]{8,64})\/(join|snapshot|publish|subscribe|renegotiate|heartbeat|leave)$/.exec(url.pathname);
      if (!match) return cors(error("The voice API route does not exist.", 404, "route_not_found"), origin);
      const roomId = match[1];
      const action = match[2];
      if (request.method === "POST" && action === "join") {
        const limit = await env.JOIN_ROOM_RATE_LIMITER.limit({ key: clientIp });
        if (!limit.success) {
          return cors(error("Too many room join attempts. Please try again in one minute.", 429, "room_join_rate_limited"), origin);
        }
      }
      if (!safeRoomId(roomId)) return cors(error("The room ID is invalid.", 400, "room_id_invalid"), origin);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId));
      const target = new URL("https://voice-room.internal/" + action);
      const headers = new Headers(request.headers);
      headers.delete("origin");
      headers.delete("host");
      const proxied = new Request(target, {
        method: request.method,
        headers,
        body: request.method === "GET" ? undefined : request.body,
      });
      const response = await stub.fetch(proxied);
      return cors(response, origin);
    } catch (cause) {
      return cors(error("The voice service could not complete the request.", 500, "voice_internal_error"), origin);
    }
  },
};
