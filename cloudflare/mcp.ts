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
}

interface McpSession {
  id: string;
  createdAt: string;
  lastSeenAt: string;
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
    'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id',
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

function authOk(request: Request, env: McpEnv): boolean {
  const expected = env.MCP_SHARED_SECRET?.trim();
  if (!expected) return true;
  const supplied = request.headers.get('Authorization') || '';
  return supplied === `Bearer ${expected}`;
}

function createSession(): McpSession {
  if (sessions.size >= MAX_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (oldest) sessions.delete(oldest);
  }
  const now = new Date().toISOString();
  const session = { id: crypto.randomUUID(), createdAt: now, lastSeenAt: now };
  sessions.set(session.id, session);
  return session;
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
  if (!authOk(request, env)) return json({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers() });

  if (request.method === 'GET') {
    return new Response(null, { status: 405, headers: headers({ Allow: 'POST, DELETE, OPTIONS' }) });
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

  if (Array.isArray(body)) {
    return json({ error: 'Batch JSON-RPC requests are not supported yet' }, 400);
  }
  if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
    return json(rpcError(null, -32600, 'Invalid JSON-RPC request'), 400);
  }

  if (body.method === 'initialize') {
    const session = createSession();
    return json(
      rpcResult(body.id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false }, resources: { subscribe: false }, prompts: { listChanged: false } },
        serverInfo: { name: 'arcane-dice', version: '1.0.0' },
        instructions: 'Use request_roll only to request a real player roll. Never infer or fabricate dice results.',
      }),
      200,
      { 'Mcp-Session-Id': session.id },
    );
  }

  const session = requireSession(request);
  if (!session) return json(rpcError(body.id, -32000, 'Missing or invalid Mcp-Session-Id'), 400);
  const response = await handleRpc(body, snapshot, session);
  if (!response) return new Response(null, { status: 202, headers: headers({ 'Mcp-Session-Id': session.id }) });
  return json(response, 200, { 'Mcp-Session-Id': session.id });
}
