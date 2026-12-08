/**
 * Pure Web Crypto RTC Authentication helpers compatible with both Node.js 20+ and Cloudflare Workers.
 * - Coturn TURN REST API ephemeral HMAC-SHA1 credentials (--use-auth-secret)
 * - LiveKit Server SDK compatible HS256 Access Token JWT minting
 */

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function toBase64Url(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function generateCoturnIceServer(params: {
  urls: string[];
  authSecret: string;
  peerId?: string;
  ttlSeconds?: number;
}): Promise<RTCIceServer> {
  const ttl = Math.max(60, Math.min(86400, params.ttlSeconds ?? 3600));
  const expiry = Math.floor(Date.now() / 1000) + ttl;
  const cleanPeer = String(params.peerId || 'arcane')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32) || 'arcane';
  const username = `${expiry}:${cleanPeer}`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(params.authSecret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(username));
  const credential = bytesToBase64(new Uint8Array(sigBuf));

  return {
    urls: params.urls,
    username,
    credential,
  };
}

export async function mintLiveKitAccessToken(params: {
  apiKey: string;
  apiSecret: string;
  roomName: string;
  identity: string;
  participantName: string;
  ttlSeconds?: number;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const ttl = Math.max(120, Math.min(21600, params.ttlSeconds ?? 7200));

  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: params.apiKey,
    sub: params.identity,
    name: params.participantName,
    nbf: now - 10,
    exp: now + ttl,
    video: {
      room: params.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    },
  };

  const signingInput = `${toBase64Url(JSON.stringify(header))}.${toBase64Url(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(params.apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput));
  const signature = toBase64Url(new Uint8Array(sigBuf));

  return `${signingInput}.${signature}`;
}

export function parseCsvUrls(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^(stun|stuns|turn|turns):/i.test(u))
    .slice(0, 8);
}
