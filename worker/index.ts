interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  ARCANE_ROOMS: any;
}

type RoomState = {
  roomId: string;
  title: string;
  participants: number;
  updatedAt: string;
  campaign?: Record<string, unknown>;
};

const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { 'content-type': 'application/json; charset=utf-8', ...(init.headers || {}) },
  });

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, a2a-version', 'access-control-allow-methods': 'GET, POST, OPTIONS' };

function agentCard(origin: string) {
  const base = origin.replace(/\/$/, '');
  return {
    name: 'Arcane Dice Table Agent',
    description: 'A live D&D tabletop agent for Arcane Dice: read campaign state, configure checks, request physics rolls and coordinate shared Canvas rooms.',
    version: '1.2.0',
    supportedInterfaces: [{ url: `${base}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
    provider: { organization: 'Arcane Dice', url: base },
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
    defaultInputModes: ['text/plain', 'application/json'],
    defaultOutputModes: ['text/plain', 'application/json'],
    skills: [
      { id: 'dnd-table-context', name: 'Read live D&D table context', description: 'Read the active check, campaign scene and latest roll.', tags: ['dnd', 'dice', 'context'] },
      { id: 'dnd-table-roll', name: 'Trigger a tabletop roll', description: 'Request a roll in the active Arcane Dice room.', tags: ['dice', 'roll', 'physics'] },
      { id: 'canvas-room', name: 'Coordinate a Canvas room', description: 'Read and update shared room presence and campaign metadata.', tags: ['canvas', 'realtime', 'room'] },
    ],
  };
}

function textFromMessage(message: any): string {
  return (message?.parts || []).map((part: any) => typeof part?.text === 'string' ? part.text : '').filter(Boolean).join('\n').trim();
}

export class ArcaneRoom {
  state: any;
  sockets = new Map<string, any>();
  room: RoomState;

  constructor(state: any) {
    this.state = state;
    this.room = { roomId: state.id.toString(), title: 'Arcane Canvas Room', participants: 0, updatedAt: new Date().toISOString() };
  }

  async fetch(request: Request) {
    const url = new URL(request.url);
    const requestedRoom = url.searchParams.get('_room');
    if (requestedRoom) this.room.roomId = requestedRoom;
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const Pair = (globalThis as any).WebSocketPair;
      if (!Pair) return new Response('WebSocket unavailable', { status: 501 });
      const pair = new Pair();
      const client = pair[0];
      const server = pair[1];
      const clientId = crypto.randomUUID();
      server.accept();
      this.sockets.set(clientId, server);
      this.room.participants = this.sockets.size;
      server.send(JSON.stringify({ type: 'room-state', room: this.room, clientId }));
      this.broadcast({ type: 'peer-joined', peerId: clientId }, server);
      server.addEventListener('message', (event: MessageEvent) => {
        try {
          const message = JSON.parse(String(event.data));
          if (message.type === 'room-update' && message.room) {
            this.room = { ...this.room, ...message.room, participants: this.sockets.size, updatedAt: new Date().toISOString() };
            this.broadcast({ type: 'room-state', room: this.room });
          } else if (message.type === 'signal') {
            const target = this.sockets.get(message.target);
            if (target) target.send(JSON.stringify({ type: 'signal', sender: clientId, signal: message.signal }));
          } else if (message.type === 'chat') {
            this.broadcast({ type: 'chat', id: crypto.randomUUID(), text: String(message.text || '').slice(0, 1000), at: new Date().toISOString() });
          }
        } catch { /* Ignore malformed peer messages. */ }
      });
      server.addEventListener('close', () => { this.sockets.delete(clientId); this.room.participants = this.sockets.size; this.broadcast({ type: 'peer-left', peerId: clientId }); this.broadcast({ type: 'room-state', room: this.room }); });
      return new Response(null, { status: 101, webSocket: client } as any);
    }
    if (request.method === 'GET') return json(this.room, { headers: cors });
    if (request.method === 'POST') {
      const patch = await request.json().catch(() => ({}));
      this.room = { ...this.room, ...(patch as any), participants: this.sockets.size, updatedAt: new Date().toISOString() };
      this.broadcast({ type: 'room-state', room: this.room });
      return json(this.room, { headers: cors });
    }
    return new Response('Method Not Allowed', { status: 405, headers: cors });
  }

  broadcast(payload: unknown, except?: any) {
    const data = JSON.stringify(payload);
    for (const socket of this.sockets.values()) {
      if (socket !== except) { try { socket.send(data); } catch { this.sockets.delete(socket); } }
    }
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: any) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (url.pathname === '/.well-known/agent-card.json' || url.pathname === '/.well-known/agent.json') {
      return json(agentCard(url.origin), { headers: { ...cors, 'cache-control': 'public, max-age=300' } });
    }
    if (url.pathname === '/a2a' && request.method === 'POST') {
      const rpc: any = await request.json().catch(() => null);
      if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return json({ jsonrpc: '2.0', id: rpc?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } }, { status: 400, headers: cors });
      if (rpc.method !== 'message/send' && rpc.method !== 'tasks/send' && rpc.method !== 'SendMessage') return json({ jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32601, message: `Method not found: ${rpc.method}` } }, { status: 404, headers: cors });
      const message = rpc.params?.message || { parts: [{ kind: 'text', text: '' }] };
      const text = textFromMessage(message);
      const taskId = message.taskId || crypto.randomUUID();
      const contextId = message.contextId || crypto.randomUUID();
      const action = /\b(roll|пرتاب|تاس)\b/i.test(text) ? 'roll-requested' : 'context-ready';
      const responseText = action === 'roll-requested' ? 'A roll request is ready for the active Arcane Canvas room.' : 'Arcane Dice is online. The Canvas room and tabletop context are ready.';
      return json({ jsonrpc: '2.0', id: rpc.id ?? null, result: { id: taskId, contextId, status: { state: 'completed', timestamp: new Date().toISOString() }, artifacts: [{ artifactId: `artifact_${taskId}`, parts: [{ kind: 'text', text: responseText }, { kind: 'data', data: { action, query: text, provider: 'arcane-dice-worker' } }] }] } }, { headers: cors });
    }
    const roomMatch = url.pathname.match(/^\/api\/canvas\/rooms\/([A-Za-z0-9_-]+)$/);
    if (roomMatch) {
      const id = env.ARCANE_ROOMS.idFromName(roomMatch[1]);
      const roomUrl = new URL(request.url);
      roomUrl.searchParams.set('_room', roomMatch[1]);
      return env.ARCANE_ROOMS.get(id).fetch(new Request(roomUrl, request));
    }
    return env.ASSETS.fetch(request);
  },
};
