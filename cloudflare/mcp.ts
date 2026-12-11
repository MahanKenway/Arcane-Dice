import type {
  DndTableSnapshot,
  InternalAgentAction,
  PrepareCheckPayload,
  UpdateScenePayload,
} from '../src/a2a/dndSchema';
import { arcaneCommandKernel } from '../src/agent/commandKernel';
import { setEdgeCachedSnapshot } from './ikolEdge';

interface McpEnv {
  MCP_SHARED_SECRET?: string;
  MCP_ENVIRONMENT?: string;
}

interface McpSession {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  nextEventId: number;
  events: McpEvent[];
}

interface McpEvent {
  id: string;
  payload: Record<string, unknown>;
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const sessions = new Map<string, McpSession>();
const MAX_SESSIONS = 200;
const PROTOCOL_VERSION = '2025-03-26';

const tools = [
  {
    name: 'arcane.get_table_context',
    description: 'Read the current Arcane Dice tabletop snapshot and campaign context.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'arcane.lookup_rule',
    description: 'Look up a deterministic D&D rule or skill reference from Arcane Dice.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', minLength: 1, maxLength: 240 } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'arcane.prepare_check',
    description: 'Prepare a skill or ability check on the tabletop without rolling it.',
    inputSchema: {
      type: 'object',
      properties: {
        checkLabel: { type: 'string', maxLength: 80 },
        dcValue: { type: 'number', minimum: 2, maximum: 40 },
        dcEnabled: { type: 'boolean' },
        diceType: { type: 'string', pattern: '^d(2|3|4|6|8|10|12|20|100)$' },
        modifier: { type: 'number', minimum: -50, maximum: 50 },
        advantageMode: { type: 'string', enum: ['advantage', 'disadvantage', 'none'] },
        isGuidanceActive: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'arcane.request_roll',
    description: 'Request a real player roll on the 3D tabletop. Never returns a fabricated roll result.',
    inputSchema: {
      type: 'object',
      properties: {
        diceType: { type: 'string', pattern: '^d(2|3|4|6|8|10|12|20|100)$' },
        count: { type: 'integer', minimum: 1, maximum: 20 },
        pool: { type: 'object', additionalProperties: { type: 'integer', minimum: 0, maximum: 20 } },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'arcane.update_scene',
    description: 'Update the shared campaign scene state with optimistic version checking.',
    inputSchema: {
      type: 'object',
      properties: {
        campaignTitle: { type: 'string', maxLength: 120 },
        location: { type: 'string', maxLength: 160 },
        sceneTone: { type: 'string', enum: ['exploration', 'social', 'combat', 'mystery', 'rest'] },
        activeNpcs: { type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: 12 },
        currentBeat: { type: 'string', maxLength: 300 },
        appendBeat: { type: 'string', maxLength: 220 },
        expectedStateVersion: { type: 'string', maxLength: 80 },
      },
      additionalProperties: false,
    },
  },
];

function headers(extra: Record<string, string> = {}): Headers {
  return new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Last-Event-ID',
    ...extra,
  });
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: headers(extra) });
}

function rpcResult(id: JsonRpcRequest['id'], result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function rpcError(id: JsonRpcRequest['id'], code: number, message: string, data?: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

function isProduction(env: McpEnv): boolean {
  return env.MCP_ENVIRONMENT?.trim().toLowerCase() === 'production';
}

function authConfigured(env: McpEnv): boolean {
  return Boolean(env.MCP_SHARED_SECRET?.trim());
}

function authOk(request: Request, env: McpEnv): boolean {
  const expected = env.MCP_SHARED_SECRET?.trim();
  if (!expected) return !isProduction(env);
  const supplied = request.headers.get('Authorization') || '';
  return supplied === `Bearer ${expected}`;
}

function createSession(): McpSession {
  if (sessions.size >= MAX_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (oldest) sessions.delete(oldest);
  }
  const now = new Date().toISOString();
  const session = { id: crypto.randomUUID(), createdAt: now, lastSeenAt: now, nextEventId: 1, events: [] };
  sessions.set(session.id, session);
  return session;
}

function recordEvent(session: McpSession, payload: Record<string, unknown>): McpEvent {
  const event: McpEvent = { id: `${session.id}:${session.nextEventId++}`, payload };
  session.events.push(event);
  if (session.events.length > 100) session.events.shift();
  return event;
}

function eventsAfter(session: McpSession, lastEventId: string | null): McpEvent[] {
  if (!lastEventId) return session.events;
  const cursor = lastEventId.startsWith(`${session.id}:`)
    ? Number(lastEventId.slice(session.id.length + 1))
    : Number(lastEventId);
  if (!Number.isFinite(cursor)) return session.events;
  return session.events.filter((event) => Number(event.id.split(':').pop()) > cursor);
}

function sseResponse(events: McpEvent[], sessionId: string): Response {
  const body = events.length > 0
    ? events.map((event) => `id: ${event.id}\nevent: message\ndata: ${JSON.stringify(event.payload)}\n\n`).join('')
    : ': keep-alive\n\n';
  return new Response(body, {
    status: 200,
    headers: headers({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Mcp-Session-Id': sessionId,
    }),
  });
}

function requireSession(request: Request): McpSession | null {
  const id = request.headers.get('Mcp-Session-Id');
  if (!id) return null;
  const session = sessions.get(id);
  if (session) session.lastSeenAt = new Date().toISOString();
  return session || null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function toAction(name: string, args: Record<string, unknown>): InternalAgentAction | null {
  if (name === 'arcane.get_table_context') return { type: 'get_context' };
  if (name === 'arcane.lookup_rule') {
    return { type: 'lookup_srd_rule', payload: { query: String(args.query || '').trim() } };
  }
  if (name === 'arcane.prepare_check') {
    const payload: PrepareCheckPayload = {};
    if (typeof args.checkLabel === 'string') payload.checkLabel = args.checkLabel.slice(0, 80);
    if (typeof args.dcValue === 'number') payload.dcValue = Math.min(40, Math.max(2, Math.round(args.dcValue)));
    if (typeof args.dcEnabled === 'boolean') payload.dcEnabled = args.dcEnabled;
    if (typeof args.diceType === 'string') payload.diceType = args.diceType;
    if (typeof args.modifier === 'number') payload.modifier = Math.min(50, Math.max(-50, Math.round(args.modifier)));
    if (args.advantageMode === 'advantage' || args.advantageMode === 'disadvantage' || args.advantageMode === 'none') {
      payload.advantageMode = args.advantageMode;
    }
    if (typeof args.isGuidanceActive === 'boolean') payload.isGuidanceActive = args.isGuidanceActive;
    return { type: 'prepare_check', payload };
  }
  if (name === 'arcane.request_roll') {
    return {
      type: 'trigger_roll',
      payload: {
        diceType: typeof args.diceType === 'string' ? args.diceType : undefined,
        count: typeof args.count === 'number' ? Math.min(20, Math.max(1, Math.floor(args.count))) : undefined,
        pool: asRecord(args.pool) as Record<string, number> | undefined,
      },
    };
  }
  if (name === 'arcane.update_scene') {
    const payload: UpdateScenePayload = {};
    for (const key of ['campaignTitle', 'location', 'sceneTone', 'currentBeat', 'appendBeat']) {
      if (typeof args[key] === 'string') (payload as Record<string, unknown>)[key] = String(args[key]).slice(0, 300);
    }
    if (Array.isArray(args.activeNpcs)) payload.activeNpcs = args.activeNpcs.filter((n): n is string => typeof n === 'string').slice(0, 12);
    return { type: 'update_scene', payload };
  }
  return null;
}

async function handleRpc(request: JsonRpcRequest, snapshot: DndTableSnapshot | null, session: McpSession): Promise<Record<string, unknown> | null> {
  if (request.method === 'notifications/initialized' || request.method === 'notifications/cancelled') return null;
  if (request.method === 'ping') return rpcResult(request.id, {});
  if (request.method === 'tools/list') return rpcResult(request.id, { tools });
  if (request.method === 'resources/list') return rpcResult(request.id, { resources: [] });
  if (request.method === 'prompts/list') return rpcResult(request.id, { prompts: [] });
  if (request.method !== 'tools/call') return rpcError(request.id, -32601, `Method not found: ${request.method}`);

  const params = asRecord(request.params);
  const name = typeof params.name === 'string' ? params.name : '';
  const action = toAction(name, asRecord(params.arguments));
  if (!action) return rpcError(request.id, -32602, `Unknown or invalid tool: ${name}`);

  const args = asRecord(params.arguments);
  const expectedStateVersion = typeof args.expectedStateVersion === 'string' ? args.expectedStateVersion : undefined;
  const execution = arcaneCommandKernel.execute(action, snapshot, {
    source: 'mcp',
    scope: 'agent',
    actorId: session.id,
    requestId: typeof request.id === 'string' ? request.id : undefined,
    expectedStateVersion,
  });

  if (!execution.ok) {
    return rpcResult(request.id, {
      isError: true,
      content: [{ type: 'text', text: execution.message }],
      structuredContent: execution,
    });
  }

  if (action.type === 'update_scene' && execution.stateChanged && snapshot) {
    const state = execution.structuredData.campaignState;
    if (state && typeof state === 'object') {
      setEdgeCachedSnapshot({
        ...snapshot,
        campaignState: state as DndTableSnapshot['campaignState'],
        updatedAt: String((state as { updatedAt?: string }).updatedAt || snapshot.updatedAt),
      });
    }
  }

  return rpcResult(request.id, {
    isError: false,
    content: [{ type: 'text', text: execution.summaryText }],
    structuredContent: execution,
  });
}

export async function handleMcpRequest(
  request: Request,
  env: McpEnv,
  snapshot: DndTableSnapshot | null
): Promise<Response> {
  if (isProduction(env) && !authConfigured(env)) {
    return json({ error: 'MCP_SHARED_SECRET is required when MCP_ENVIRONMENT=production' }, 503);
  }
  if (!authOk(request, env)) return json({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers() });

  if (request.method === 'GET') {
    const session = requireSession(request);
    if (!session) return json({ error: 'Unknown or missing Mcp-Session-Id' }, 404);
    return sseResponse(eventsAfter(session, request.headers.get('Last-Event-ID')), session.id);
  }

  if (request.method === 'DELETE') {
    const session = requireSession(request);
    if (!session) return json({ error: 'Unknown or missing Mcp-Session-Id' }, 404);
    sessions.delete(session.id);
    return new Response(null, { status: 204, headers: headers() });
  }

  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST, DELETE, OPTIONS' });

  let body: JsonRpcRequest | JsonRpcRequest[];
  try {
    body = await request.json() as JsonRpcRequest | JsonRpcRequest[];
  } catch {
    return json(rpcError(null, -32700, 'Parse error'), 400);
  }

  const requests = Array.isArray(body) ? body : [body];
  if (requests.length === 0) return json(rpcError(null, -32600, 'Empty JSON-RPC batch'), 400);
  const invalid = requests.find((item) => !item || item.jsonrpc !== '2.0' || typeof item.method !== 'string');
  if (invalid) return json(rpcError(null, -32600, 'Invalid JSON-RPC request'), 400);

  if (requests.some((item) => item.method === 'initialize')) {
    if (requests.length !== 1) return json(rpcError(null, -32600, 'initialize cannot be mixed with a batch'), 400);
    const session = createSession();
    const response = rpcResult(requests[0].id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false }, resources: { subscribe: false }, prompts: { listChanged: false } },
        serverInfo: { name: 'arcane-dice', version: '1.0.0' },
        instructions: 'Use request_roll only to request a real player roll. Never infer or fabricate dice results.',
      });
    recordEvent(session, response);
    return json(response, 200, { 'Mcp-Session-Id': session.id });
  }

  const session = requireSession(request);
  if (!session) return json(rpcError(null, -32000, 'Missing or invalid Mcp-Session-Id'), 400);

  const responses: Record<string, unknown>[] = [];
  for (const item of requests) {
    const response = await handleRpc(item, snapshot, session);
    if (response) {
      recordEvent(session, response);
      responses.push(response);
    }
  }
  if (responses.length === 0) return new Response(null, { status: 202, headers: headers({ 'Mcp-Session-Id': session.id }) });

  const acceptsSse = (request.headers.get('Accept') || '').includes('text/event-stream');
  if (acceptsSse) return sseResponse(responses.map((payload) => ({ id: `${session.id}:${session.events.find((event) => event.payload === payload)?.id.split(':').pop() || session.nextEventId}`, payload })), session.id);
  return json(Array.isArray(body) ? responses : responses[0], 200, { 'Mcp-Session-Id': session.id });
}
