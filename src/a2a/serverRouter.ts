import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import type {
  A2AArtifact,
  A2AJsonRpcRequest,
  A2AJsonRpcResponse,
  A2AMessage,
  A2APart,
  A2ATask,
  A2ATaskArtifactUpdateEvent,
  A2ATaskStatusUpdateEvent,
} from './types';
import {
  DND_CONTEXT_MIME,
  buildArcaneDiceAgentCard,
  createDefaultCampaignState,
  lookupSrdRules,
  mergeCampaignState,
  resolveDndSkill,
  type DndTableSnapshot,
  type InternalAgentAction,
} from './dndSchema';

const MAX_TASKS = 200;

interface TableCommandEvent {
  commandId: string;
  timestamp: string;
  action: InternalAgentAction;
}

const taskStore = new Map<string, A2ATask>();
const sseClients = new Set<Response>();
let latestTableSnapshot: DndTableSnapshot | null = null;

function rememberTask(task: A2ATask) {
  if (taskStore.size >= MAX_TASKS) {
    const oldestKey = taskStore.keys().next().value;
    if (oldestKey) taskStore.delete(oldestKey);
  }
  taskStore.set(task.id, task);
}

function getRequestOrigin(req: Request): string {
  const protoHeader = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const hostHeader = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.get('host');
  const proto = protoHeader || req.protocol || 'http';
  return hostHeader ? `${proto}://${hostHeader}` : 'http://localhost:3000';
}

function broadcastTableCommand(action: InternalAgentAction): TableCommandEvent {
  const evt: TableCommandEvent = {
    commandId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    action,
  };
  const payload = `event: table-command\ndata: ${JSON.stringify(evt)}\n\n`;
  sseClients.forEach((client) => {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  });
  return evt;
}

function extractTextFromParts(parts: A2APart[] = []): string {
  return parts
    .map((p) => ('text' in p && typeof p.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
}

function extractActionFromMessage(message: A2AMessage): InternalAgentAction {
  for (const part of message.parts || []) {
    if ('data' in part && part.data && typeof part.data === 'object') {
      const dataObj = part.data as Record<string, unknown>;
      const kindName =
        typeof dataObj.type === 'string'
          ? dataObj.type
          : typeof dataObj.action === 'string'
          ? dataObj.action
          : '';
      const rawPayload =
        dataObj.payload && typeof dataObj.payload === 'object'
          ? (dataObj.payload as Record<string, unknown>)
          : dataObj.params && typeof dataObj.params === 'object'
          ? (dataObj.params as Record<string, unknown>)
          : {};

      if (kindName === 'get_context') return { type: 'get_context' };
      if (kindName === 'prepare_check') {
        return { type: 'prepare_check', payload: rawPayload as any };
      }
      if (kindName === 'trigger_roll') {
        return { type: 'trigger_roll', payload: rawPayload as any };
      }
      if (kindName === 'update_scene') {
        return { type: 'update_scene', payload: rawPayload as any };
      }
      if (kindName === 'lookup_srd_rule') {
        return {
          type: 'lookup_srd_rule',
          payload: { query: String(rawPayload.query || '') },
        };
      }
    }
  }

  const text = extractTextFromParts(message.parts).toLowerCase();

  if (/\b(roll|پرتاب)\b/i.test(text)) {
    const diceMatch = text.match(/(\d+)?\s*(d(?:4|6|8|10|12|20|100))/i);
    return {
      type: 'trigger_roll',
      payload: diceMatch
        ? {
            count: diceMatch[1] ? Math.min(20, Math.max(1, parseInt(diceMatch[1], 10))) : 1,
            diceType: diceMatch[2].toLowerCase(),
          }
        : {},
    };
  }

  if (/\b(set\s*dc|dc\s*\d+|prepare\s*check|تنظیم)\b/i.test(text)) {
    const dcMatch = text.match(/dc\s*(\d+)/i);
    const adv = /\badvantage\b/i.test(text)
      ? 'advantage'
      : /\bdisadvantage\b/i.test(text)
      ? 'disadvantage'
      : undefined;
    const guidance = /\bguidance\b/i.test(text) ? true : undefined;
    const matchedSkill = resolveDndSkill(text);
    return {
      type: 'prepare_check',
      payload: {
        ...(matchedSkill ? { checkLabel: matchedSkill.nameEn } : {}),
        ...(dcMatch ? { dcValue: Math.min(40, Math.max(2, parseInt(dcMatch[1], 10))), dcEnabled: true } : {}),
        ...(adv ? { advantageMode: adv } : {}),
        ...(guidance !== undefined ? { isGuidanceActive: guidance } : {}),
      },
    };
  }

  if (/\b(rule|srd|condition|prone|stunned|poisoned|advantage|guidance|cover|rest|exhaustion|قانون|قوانین)\b/i.test(text)) {
    return {
      type: 'lookup_srd_rule',
      payload: { query: extractTextFromParts(message.parts) },
    };
  }

  return { type: 'get_context' };
}

function executeInternalAgentAction(action: InternalAgentAction): {
  summaryText: string;
  structuredData: Record<string, unknown>;
} {
  switch (action.type) {
    case 'prepare_check': {
      const dispatched = broadcastTableCommand(action);
      const resolvedSkill = action.payload.checkLabel
        ? resolveDndSkill(action.payload.checkLabel)
        : null;
      return {
        summaryText: 'Prepared check configuration dispatched to Arcane Dice tabletop.',
        structuredData: {
          status: 'dispatched',
          commandId: dispatched.commandId,
          appliedConfig: action.payload,
          skillMetadata: resolvedSkill,
          activeBrowsers: sseClients.size,
          tableSnapshot: latestTableSnapshot,
        },
      };
    }
    case 'trigger_roll': {
      const dispatched = broadcastTableCommand(action);
      return {
        summaryText: 'Dice roll trigger dispatched to Arcane Dice 3D physics stage.',
        structuredData: {
          status: 'roll_dispatched',
          commandId: dispatched.commandId,
          rollParams: action.payload || {},
          activeBrowsers: sseClients.size,
          previousSnapshot: latestTableSnapshot,
        },
      };
    }
    case 'update_scene': {
      const currentScene = latestTableSnapshot?.campaignState || createDefaultCampaignState();
      const updatedScene = mergeCampaignState(currentScene, action.payload);
      if (latestTableSnapshot) {
        latestTableSnapshot = {
          ...latestTableSnapshot,
          campaignState: updatedScene,
          updatedAt: updatedScene.updatedAt,
        };
      }
      const dispatched = broadcastTableCommand(action);
      return {
        summaryText: `Shared scene state updated: ${updatedScene.location} (${updatedScene.sceneTone}).`,
        structuredData: {
          status: 'scene_updated',
          commandId: dispatched.commandId,
          campaignState: updatedScene,
          activeBrowsers: sseClients.size,
        },
      };
    }
    case 'lookup_srd_rule': {
      const entries = lookupSrdRules(action.payload.query);
      const matchedSkill = resolveDndSkill(action.payload.query);
      return {
        summaryText: entries.map((e) => `${e.title}: ${e.summaryEn}`).join('\n'),
        structuredData: {
          query: action.payload.query,
          matchedSkill,
          matches: entries,
          tableSnapshot: latestTableSnapshot,
        },
      };
    }
    case 'get_context':
    default: {
      return {
        summaryText: latestTableSnapshot
          ? `Tabletop ready: ${latestTableSnapshot.checkLabel} (${latestTableSnapshot.dcEnabled ? `DC ${latestTableSnapshot.dcValue}` : 'Free Roll'}), active die ${latestTableSnapshot.activeDice}.`
          : 'No active browser tabletop has published a snapshot yet; returning empty context.',
        structuredData: {
          tableSnapshot: latestTableSnapshot,
          activeBrowsers: sseClients.size,
        },
      };
    }
  }
}

function buildCompletedTask(message: A2AMessage): A2ATask {
  const taskId = message.taskId || crypto.randomUUID();
  const contextId = message.contextId || crypto.randomUUID();
  const existing = taskStore.get(taskId);
  const action = extractActionFromMessage(message);
  const { summaryText, structuredData } = executeInternalAgentAction(action);

  const responseMessage: A2AMessage = {
    messageId: crypto.randomUUID(),
    contextId,
    taskId,
    role: 'agent',
    parts: [
      { kind: 'text', text: summaryText, mediaType: 'text/plain' },
      { kind: 'data', data: structuredData, mediaType: DND_CONTEXT_MIME },
    ],
  };

  const artifact: A2AArtifact = {
    artifactId: `artifact_${crypto.randomUUID()}`,
    name: `internal_agent_${action.type}`,
    description: 'Structured response from Arcane Dice Internal Table Agent',
    parts: responseMessage.parts,
    index: 0,
    lastChunk: true,
  };

  const task: A2ATask = {
    id: taskId,
    contextId,
    status: {
      state: 'completed',
      message: responseMessage,
      timestamp: new Date().toISOString(),
    },
    artifacts: [artifact],
    history: [...(existing?.history || []), message, responseMessage],
    metadata: {
      handledBy: 'arcane-dice-internal-agent',
      actionType: action.type,
    },
  };

  rememberTask(task);
  return task;
}

function validateHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function buildEquolAuthHeaders(authToken?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (authToken && authToken.trim()) {
    headers.Authorization = authToken.trim().startsWith('Bearer ')
      ? authToken.trim()
      : `Bearer ${authToken.trim()}`;
  }
  return headers;
}

export function createA2ARouter(): Router {
  const router = Router();

  // Standard A2A Discovery Endpoints (v1.0 & v0.3 compatible)
  const serveAgentCard = (req: Request, res: Response) => {
    const origin = getRequestOrigin(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildArcaneDiceAgentCard(origin));
  };

  router.get('/.well-known/agent-card.json', serveAgentCard);
  router.get('/.well-known/agent.json', serveAgentCard);

  // Live SSE command channel for the in-browser Internal Agent
  router.get('/api/a2a/table-events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestamp: new Date().toISOString() })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keep-alive\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // Browser syncs current tabletop + campaign state so external A2A agents (Equol) read live context
  router.post('/api/a2a/table-state', (req, res) => {
    const body = req.body as { snapshot?: DndTableSnapshot };
    if (!body || !body.snapshot || typeof body.snapshot !== 'object') {
      res.status(400).json({ error: 'Invalid tabletop snapshot payload' });
      return;
    }
    latestTableSnapshot = body.snapshot;
    res.json({ ok: true, updatedAt: latestTableSnapshot.updatedAt });
  });

  router.get('/api/a2a/table-state', (_req, res) => {
    res.json({ snapshot: latestTableSnapshot, activeBrowsers: sseClients.size });
  });

  // Standard A2A JSON-RPC 2.0 Server Endpoint
  router.post('/a2a', (req, res) => {
    const rpc = req.body as A2AJsonRpcRequest<any>;
    const rpcId = rpc?.id ?? null;

    if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
      const invalidReq: A2AJsonRpcResponse = {
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 Request' },
      };
      res.status(400).json(invalidReq);
      return;
    }

    if (rpc.method === 'message/send' || rpc.method === 'tasks/send') {
      const message = rpc.params?.message as A2AMessage | undefined;
      if (!message || !Array.isArray(message.parts)) {
        res.status(400).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32602, message: 'Missing params.message with parts array' },
        });
        return;
      }
      const task = buildCompletedTask(message);
      res.json({ jsonrpc: '2.0', id: rpcId, result: task } satisfies A2AJsonRpcResponse<A2ATask>);
      return;
    }

    if (rpc.method === 'message/stream' || rpc.method === 'tasks/sendSubscribe') {
      const message = rpc.params?.message as A2AMessage | undefined;
      if (!message || !Array.isArray(message.parts)) {
        res.status(400).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32602, message: 'Missing params.message with parts array' },
        });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const completedTask = buildCompletedTask(message);
      const workingEvent: A2ATaskStatusUpdateEvent = {
        kind: 'status-update',
        taskId: completedTask.id,
        contextId: completedTask.contextId,
        status: { state: 'working', timestamp: new Date().toISOString() },
        final: false,
      };
      res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: workingEvent })}\n\n`);

      if (completedTask.artifacts?.[0]) {
        const artifactEvent: A2ATaskArtifactUpdateEvent = {
          kind: 'artifact-update',
          taskId: completedTask.id,
          contextId: completedTask.contextId,
          artifact: completedTask.artifacts[0],
          append: false,
          lastChunk: true,
        };
        res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: artifactEvent })}\n\n`);
      }

      const finalEvent: A2ATaskStatusUpdateEvent = {
        kind: 'status-update',
        taskId: completedTask.id,
        contextId: completedTask.contextId,
        status: completedTask.status,
        final: true,
      };
      res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: finalEvent })}\n\n`);
      res.end();
      return;
    }

    if (rpc.method === 'tasks/get') {
      const taskId = rpc.params?.id || rpc.params?.taskId;
      if (!taskId || typeof taskId !== 'string') {
        res.status(400).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32602, message: 'Missing params.taskId or params.id' },
        });
        return;
      }
      const task = taskStore.get(taskId);
      if (!task) {
        res.status(404).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32001, message: `Task not found: ${taskId}` },
        });
        return;
      }
      res.json({ jsonrpc: '2.0', id: rpcId, result: task });
      return;
    }

    if (rpc.method === 'tasks/list') {
      const contextId = typeof rpc.params?.contextId === 'string' ? rpc.params.contextId : null;
      const tasks = Array.from(taskStore.values()).filter((t) =>
        contextId ? t.contextId === contextId : true
      );
      res.json({ jsonrpc: '2.0', id: rpcId, result: { tasks } });
      return;
    }

    if (rpc.method === 'tasks/cancel') {
      const taskId = rpc.params?.id || rpc.params?.taskId;
      const task = typeof taskId === 'string' ? taskStore.get(taskId) : undefined;
      if (!task) {
        res.status(404).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32001, message: `Task not found: ${String(taskId || '')}` },
        });
        return;
      }
      const canceledTask: A2ATask = {
        ...task,
        status: { state: 'canceled', timestamp: new Date().toISOString() },
      };
      rememberTask(canceledTask);
      res.json({ jsonrpc: '2.0', id: rpcId, result: canceledTask });
      return;
    }

    if (rpc.method === 'agent/authenticatedExtendedCard') {
      const origin = getRequestOrigin(req);
      res.json({ jsonrpc: '2.0', id: rpcId, result: buildArcaneDiceAgentCard(origin) });
      return;
    }

    res.status(404).json({
      jsonrpc: '2.0',
      id: rpcId,
      error: { code: -32601, message: `Method not found: ${rpc.method}` },
    });
  });

  // Outbound A2A Client Proxy for connecting to the user's Equol AI agent (CORS-safe)
  router.post('/api/a2a/equol/discover', async (req, res) => {
    const { baseUrl, authToken } = req.body as { baseUrl?: string; authToken?: string };
    const parsed = baseUrl ? validateHttpUrl(baseUrl) : null;
    if (!parsed) {
      res.status(400).json({ error: 'Valid http(s) baseUrl is required to discover Equol Agent Card.' });
      return;
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...buildEquolAuthHeaders(authToken),
    };

    const cleanBase = parsed.toString().replace(/\/$/, '');
    const candidates = cleanBase.endsWith('.json')
      ? [cleanBase]
      : [`${cleanBase}/.well-known/agent-card.json`, `${cleanBase}/.well-known/agent.json`];

    let lastError = 'No reachable A2A Agent Card endpoint found.';
    for (const url of candidates) {
      try {
        const upstream = await fetch(url, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(10000),
        });
        if (!upstream.ok) {
          lastError = `${url} responded with HTTP ${upstream.status}`;
          continue;
        }
        const card = await upstream.json();
        res.json({ card, discoveredAt: url });
        return;
      } catch (err: any) {
        lastError = err?.message || `Failed to reach ${url}`;
      }
    }

    res.status(502).json({ error: lastError });
  });

  router.post('/api/a2a/equol/send', async (req, res) => {
    const { endpointUrl, authToken, payload } = req.body as {
      endpointUrl?: string;
      authToken?: string;
      payload?: A2AJsonRpcRequest;
    };
    const parsed = endpointUrl ? validateHttpUrl(endpointUrl) : null;
    if (!parsed || !payload) {
      res.status(400).json({ error: 'Valid endpointUrl and JSON-RPC payload are required.' });
      return;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...buildEquolAuthHeaders(authToken),
    };

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25000),
      });
      const text = await upstream.text();
      try {
        const json = JSON.parse(text);
        res.status(upstream.status).json(json);
      } catch {
        res.status(upstream.status).json({ raw: text });
      }
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to contact Equol A2A endpoint.' });
    }
  });

  // Real-time SSE Proxy for A2A message/stream & tasks/sendSubscribe
  router.post('/api/a2a/equol/stream', async (req, res) => {
    const { endpointUrl, authToken, payload } = req.body as {
      endpointUrl?: string;
      authToken?: string;
      payload?: A2AJsonRpcRequest;
    };
    const parsed = endpointUrl ? validateHttpUrl(endpointUrl) : null;
    if (!parsed || !payload) {
      res.status(400).json({ error: 'Valid endpointUrl and JSON-RPC payload are required.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000);
    res.on('close', () => {
      if (!res.writableEnded) {
        clearTimeout(timeout);
        controller.abort();
      }
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
      ...buildEquolAuthHeaders(authToken),
    };

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const contentType = upstream.headers.get('content-type') || '';

      if (!upstream.ok) {
        const errBody = await upstream.text().catch(() => '');
        clearTimeout(timeout);
        res.status(upstream.status).json({
          error: errBody || `Equol streaming endpoint returned HTTP ${upstream.status}`,
        });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      // Fallback if upstream responded with standard application/json instead of text/event-stream
      if (!contentType.includes('text/event-stream')) {
        const rawText = await upstream.text();
        clearTimeout(timeout);
        try {
          const parsedJson = JSON.parse(rawText);
          res.write(`data: ${JSON.stringify(parsedJson)}\n\n`);
        } catch {
          res.write(`data: ${JSON.stringify({ raw: rawText })}\n\n`);
        }
        res.end();
        return;
      }

      if (!upstream.body) {
        clearTimeout(timeout);
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (chunk && !res.writableEnded) {
          res.write(chunk);
        }
      }
      const trailing = decoder.decode();
      if (trailing && !res.writableEnded) {
        res.write(trailing);
      }
      clearTimeout(timeout);
      if (!res.writableEnded) {
        res.end();
      }
    } catch (err: any) {
      clearTimeout(timeout);
      if (err?.name === 'AbortError') {
        if (!res.writableEnded) res.end();
        return;
      }
      if (!res.headersSent) {
        res.status(502).json({ error: err?.message || 'Failed to stream from Equol A2A endpoint.' });
      } else if (!res.writableEnded) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: err?.message || 'Stream interrupted' })}\n\n`);
        res.end();
      }
    }
  });

  router.post('/api/a2a/equol/tasks/get', async (req, res) => {
    const { endpointUrl, authToken, taskId } = req.body as {
      endpointUrl?: string;
      authToken?: string;
      taskId?: string;
    };
    const parsed = endpointUrl ? validateHttpUrl(endpointUrl) : null;
    if (!parsed || !taskId) {
      res.status(400).json({ error: 'Valid endpointUrl and taskId are required.' });
      return;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...buildEquolAuthHeaders(authToken),
    };

    const rpcBody: A2AJsonRpcRequest = {
      jsonrpc: '2.0',
      id: crypto.randomUUID(),
      method: 'tasks/get',
      params: { taskId, id: taskId },
    };

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify(rpcBody),
        signal: AbortSignal.timeout(15000),
      });
      const json = await upstream.json();
      res.status(upstream.status).json(json);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to poll task on Equol endpoint.' });
    }
  });

  return router;
}
