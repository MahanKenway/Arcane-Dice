import type { RollAttestation, RollResult } from '../gameLogic';
import type {
  A2AAgentCard,
  A2AArtifact,
  A2AJsonRpcRequest,
  A2AJsonRpcResponse,
  A2AMessage,
  A2APart,
  A2ATask,
  A2ATaskArtifactUpdateEvent,
  A2ATaskState,
  A2ATaskStatusUpdateEvent,
  EquolConnectionConfig,
} from './types';
import {
  DND_CONTEXT_MIME,
  EQUOL_ROLL_RESULT_MIME,
  buildArcaneDiceAgentCard,
  createDefaultCampaignState,
  createEquolA2AMessage,
  createEquolRollResumeMessage,
  lookupSrdRules,
  parseEquolTaskDirectives,
  resolveDndSkill,
  type DndCampaignSharedState,
  type DndQuestionDomain,
  type DndTableSnapshot,
  type EquolTaskDirectives,
  type IkolCoDmMode,
  type IkolMapHookSuggestion,
  type InternalAgentAction,
  type UpdateScenePayload,
} from './dndSchema';

export interface InternalAgentBridgeHandlers {
  getSnapshot: () => DndTableSnapshot;
  getCampaignState: () => DndCampaignSharedState;
  onPrepareCheck: (payload: Extract<InternalAgentAction, { type: 'prepare_check' }>['payload']) => void;
  onTriggerRoll: (payload?: Extract<InternalAgentAction, { type: 'trigger_roll' }>['payload']) => void;
  onUpdateScene: (payload: UpdateScenePayload) => void;
  onSpawnPin?: (hook: IkolMapHookSuggestion) => void;
}

export interface EquolDispatchResult {
  requestEnvelope: A2AJsonRpcRequest;
  response: A2AJsonRpcResponse<A2ATask> | Record<string, unknown>;
  extractedText: string;
  extractedData: Array<Record<string, unknown>>;
  task?: A2ATask;
  directives: EquolTaskDirectives;
}

export interface EquolStreamProgress {
  taskId?: string;
  contextId?: string;
  state: A2ATaskState;
  partialText: string;
  extractedData: Array<Record<string, unknown>>;
}

const EQUOL_CONFIG_STORAGE_KEY = 'arcane_dice_equol_a2a_config';
const CAMPAIGN_STATE_STORAGE_KEY = 'arcane_dice_campaign_shared_state';

export function loadEquolConfig(): EquolConnectionConfig {
  try {
    const raw = localStorage.getItem(EQUOL_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const inferredMode =
          parsed.mode === 'external'
            ? 'external'
            : parsed.mode === 'builtin'
            ? 'builtin'
            : parsed.baseUrl && String(parsed.baseUrl).trim()
            ? 'external'
            : 'builtin';
        return {
          mode: inferredMode,
          agentName:
            typeof parsed.agentName === 'string' && parsed.agentName.trim()
              ? parsed.agentName
              : 'Ikol Co-DM (ایکول)',
          baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : '',
          rpcEndpoint: typeof parsed.rpcEndpoint === 'string' ? parsed.rpcEndpoint : '',
          authToken: typeof parsed.authToken === 'string' ? parsed.authToken : '',
          preferredLanguage:
            parsed.preferredLanguage === 'fa' || parsed.preferredLanguage === 'bilingual'
              ? parsed.preferredLanguage
              : 'en',
          includeTableContext: parsed.includeTableContext !== false,
          includeRecentHistory: parsed.includeRecentHistory !== false,
          useStreaming: parsed.useStreaming !== false,
        };
      }
    }
  } catch {
    // Ignore storage error
  }

  return {
    mode: 'builtin',
    agentName: 'Ikol Co-DM (ایکول)',
    baseUrl: '',
    rpcEndpoint: '',
    authToken: '',
    preferredLanguage: 'en',
    includeTableContext: true,
    includeRecentHistory: true,
    useStreaming: true,
  };
}

export function saveEquolConfig(config: EquolConnectionConfig) {
  try {
    localStorage.setItem(EQUOL_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCampaignState(): DndCampaignSharedState {
  try {
    const raw = localStorage.getItem(CAMPAIGN_STATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const def = createDefaultCampaignState();
        return {
          campaignTitle: typeof parsed.campaignTitle === 'string' ? parsed.campaignTitle : def.campaignTitle,
          location: typeof parsed.location === 'string' ? parsed.location : def.location,
          sceneTone:
            parsed.sceneTone === 'exploration' ||
            parsed.sceneTone === 'social' ||
            parsed.sceneTone === 'combat' ||
            parsed.sceneTone === 'mystery' ||
            parsed.sceneTone === 'rest'
              ? parsed.sceneTone
              : def.sceneTone,
          activeNpcs: Array.isArray(parsed.activeNpcs) ? parsed.activeNpcs.map(String) : def.activeNpcs,
          currentBeat: typeof parsed.currentBeat === 'string' ? parsed.currentBeat : def.currentBeat,
          recentBeats: Array.isArray(parsed.recentBeats) ? parsed.recentBeats.map(String).slice(0, 6) : [],
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : def.updatedAt,
        };
      }
    }
  } catch {
    // Ignore storage error
  }
  return createDefaultCampaignState();
}

export function saveCampaignState(state: DndCampaignSharedState) {
  try {
    localStorage.setItem(CAMPAIGN_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota error
  }
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes a tamper-evident roll provenance digest (inspired by study-flamingo/agentic-dnd)
 * so Equol can verify whether rolls came from the 3D physics stage vs math fallback.
 */
export async function computeRollAttestation(
  roll: Pick<RollResult, 'id' | 'timestamp' | 'notation' | 'rolls' | 'modifier' | 'guidanceValue' | 'total'>,
  source: '3d-physics' | 'math-fallback'
): Promise<RollAttestation> {
  const isoTimestamp = new Date(roll.timestamp).toISOString();
  const canonical = JSON.stringify({
    rollId: roll.id,
    timestamp: isoTimestamp,
    source,
    notation: roll.notation,
    rolls: roll.rolls,
    modifier: roll.modifier,
    guidanceValue: roll.guidanceValue ?? null,
    total: roll.total,
  });

  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const encoded = new TextEncoder().encode(canonical);
      const buf = await window.crypto.subtle.digest('SHA-256', encoded);
      const hex = Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return {
        rollId: roll.id,
        timestamp: isoTimestamp,
        source,
        notation: roll.notation,
        rolls: roll.rolls,
        modifier: roll.modifier,
        guidanceValue: roll.guidanceValue,
        total: roll.total,
        algorithm: 'SHA-256',
        digest: hex,
      };
    } catch {
      // Fallback if Web Crypto fails
    }
  }

  return {
    rollId: roll.id,
    timestamp: isoTimestamp,
    source,
    notation: roll.notation,
    rolls: roll.rolls,
    modifier: roll.modifier,
    guidanceValue: roll.guidanceValue,
    total: roll.total,
    algorithm: 'FNV-1a-fallback',
    digest: fnv1aHex(canonical),
  };
}

export function extractPartsSummary(parts: A2APart[] = []): {
  text: string;
  data: Array<Record<string, unknown>>;
} {
  const texts: string[] = [];
  const data: Array<Record<string, unknown>> = [];

  for (const part of parts) {
    if ('text' in part && typeof part.text === 'string' && part.text.trim()) {
      texts.push(part.text.trim());
    }
    if ('data' in part && part.data && typeof part.data === 'object') {
      data.push(part.data as Record<string, unknown>);
    }
  }

  return {
    text: texts.join('\n\n'),
    data,
  };
}

export function extractResponseFromA2ATask(payload: unknown): {
  task?: A2ATask;
  extractedText: string;
  extractedData: Array<Record<string, unknown>>;
} {
  if (!payload || typeof payload !== 'object') {
    return { extractedText: '', extractedData: [] };
  }

  const rpc = payload as A2AJsonRpcResponse<A2ATask>;
  const task = rpc.result && typeof rpc.result === 'object' ? rpc.result : undefined;
  if (!task) {
    return { extractedText: '', extractedData: [] };
  }

  const allParts: A2APart[] = [];
  if (task.status?.message?.parts) {
    allParts.push(...task.status.message.parts);
  }
  if (Array.isArray(task.artifacts)) {
    for (const art of task.artifacts) {
      if (Array.isArray(art.parts)) {
        allParts.push(...art.parts);
      }
    }
  }

  const summary = extractPartsSummary(allParts);
  return {
    task,
    extractedText: summary.text,
    extractedData: summary.data,
  };
}

export function isBuiltinIkolMode(config: EquolConnectionConfig): boolean {
  if (config.mode === 'builtin') return true;
  if (config.mode === 'external') return false;
  return !config.baseUrl.trim() && !config.rpcEndpoint?.trim();
}

export function resolveEquolEndpointUrl(config: EquolConnectionConfig): string {
  if (isBuiltinIkolMode(config)) {
    return typeof window !== 'undefined' ? `${window.location.origin}/a2a` : '/a2a';
  }
  return (
    config.rpcEndpoint?.trim() ||
    (config.baseUrl.trim() ? `${config.baseUrl.trim().replace(/\/$/, '')}/a2a` : '')
  );
}

export async function discoverEquolAgentCard(
  baseUrl: string,
  authToken?: string
): Promise<{ card: A2AAgentCard; discoveredAt: string; preferredRpcUrl: string }> {
  const res = await fetch('/api/a2a/equol/discover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseUrl, authToken }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Discovery failed (${res.status})`);
  }

  const card = data.card as A2AAgentCard;
  const preferredRpcUrl =
    card.supportedInterfaces?.[0]?.url ||
    card.url ||
    `${baseUrl.replace(/\/$/, '')}/a2a`;

  return {
    card,
    discoveredAt: data.discoveredAt,
    preferredRpcUrl,
  };
}

function makeRpcId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `rpc_${Date.now()}`;
}

function createTimeoutSignal(
  userSignal?: AbortSignal,
  timeoutMs = 55000
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onUserAbort = () => {
    controller.abort((userSignal as any)?.reason);
  };
  if (userSignal) {
    if (userSignal.aborted) {
      controller.abort((userSignal as any).reason);
    } else {
      userSignal.addEventListener('abort', onUserAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (userSignal) userSignal.removeEventListener('abort', onUserAbort);
    },
  };
}

async function dispatchA2AMessageBlocking(params: {
  config: EquolConnectionConfig;
  message: A2AMessage;
  signal?: AbortSignal;
}): Promise<EquolDispatchResult> {
  const builtin = isBuiltinIkolMode(params.config);
  const endpointUrl = resolveEquolEndpointUrl(params.config);
  if (!endpointUrl) {
    throw new Error('Ikol endpoint URL is not configured.');
  }

  const requestEnvelope: A2AJsonRpcRequest = {
    jsonrpc: '2.0',
    id: makeRpcId(),
    method: 'message/send',
    params: {
      message: params.message,
      configuration: {
        acceptedOutputModes: ['text/plain', 'application/json', DND_CONTEXT_MIME, EQUOL_ROLL_RESULT_MIME],
        blocking: true,
      },
    },
  };

  const { signal, cleanup } = createTimeoutSignal(params.signal, 55000);
  try {
    const res = builtin
      ? await fetch('/a2a', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'A2A-Version': '1.0',
          },
          body: JSON.stringify(requestEnvelope),
          signal,
        })
      : await fetch('/api/a2a/equol/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpointUrl,
            authToken: params.config.authToken,
            payload: requestEnvelope,
          }),
          signal,
        });

    const response = await res.json();
    if (!res.ok) {
      throw new Error(response?.error?.message || response?.error || `Ikol request failed (${res.status})`);
    }
    if (response?.error) {
      throw new Error(response.error.message || 'Ikol returned a JSON-RPC error.');
    }

    const extracted = extractResponseFromA2ATask(response);
    const directives = parseEquolTaskDirectives(
      extracted.task,
      extracted.extractedText,
      extracted.extractedData
    );
    return {
      requestEnvelope,
      response,
      ...extracted,
      directives,
    };
  } finally {
    cleanup();
  }
}

async function dispatchA2AMessageStream(params: {
  config: EquolConnectionConfig;
  message: A2AMessage;
  onProgress?: (progress: EquolStreamProgress) => void;
  signal?: AbortSignal;
}): Promise<EquolDispatchResult> {
  const builtin = isBuiltinIkolMode(params.config);
  const endpointUrl = resolveEquolEndpointUrl(params.config);
  if (!endpointUrl) {
    throw new Error('Ikol endpoint URL is not configured.');
  }

  const requestEnvelope: A2AJsonRpcRequest = {
    jsonrpc: '2.0',
    id: makeRpcId(),
    method: 'message/stream',
    params: {
      message: params.message,
      configuration: {
        acceptedOutputModes: ['text/plain', 'application/json', DND_CONTEXT_MIME, EQUOL_ROLL_RESULT_MIME],
        blocking: false,
      },
    },
  };

  const { signal, cleanup } = createTimeoutSignal(params.signal, 65000);
  try {
    const res = builtin
      ? await fetch('/a2a', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/json',
            'A2A-Version': '1.0',
          },
          body: JSON.stringify(requestEnvelope),
          signal,
        })
      : await fetch('/api/a2a/equol/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpointUrl,
            authToken: params.config.authToken,
            payload: requestEnvelope,
          }),
          signal,
        });

    if (!res.ok) {
      const errPayload = await res.json().catch(() => ({}));
      throw new Error(
        errPayload?.error?.message || errPayload?.error || `Ikol stream failed (${res.status})`
      );
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
      const jsonBody = await res.json();
      if (jsonBody?.error) {
        throw new Error(jsonBody.error.message || 'Ikol returned a JSON-RPC error.');
      }
      const extracted = extractResponseFromA2ATask(jsonBody);
      const directives = parseEquolTaskDirectives(
        extracted.task,
        extracted.extractedText,
        extracted.extractedData
      );
      return {
        requestEnvelope,
        response: jsonBody,
        ...extracted,
        directives,
      };
    }

    if (!res.body) {
      throw new Error('Streaming response body is empty.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const textChunks: string[] = [];
    const dataChunks: Array<Record<string, unknown>> = [];
    const artifactsById = new Map<string, A2AArtifact>();
    const rawEvents: unknown[] = [];

    let latestTaskId = params.message.taskId || '';
    let latestContextId = params.message.contextId || '';
    let latestState: A2ATaskState = 'working';
    let latestStatusMessage: A2AMessage | undefined;
    let fullTaskSnapshot: A2ATask | undefined;

    const processEventJson = (jsonPayload: any) => {
      rawEvents.push(jsonPayload);
      if (jsonPayload?.error) {
        throw new Error(jsonPayload.error.message || 'Ikol stream returned JSON-RPC error.');
      }

      const result = jsonPayload?.result ?? jsonPayload;
      if (!result || typeof result !== 'object') return;

      // Case 1: Full Task object returned inside SSE or JSON fallback
      if ('status' in result && 'id' in result && typeof (result as A2ATask).id === 'string') {
        const taskObj = result as A2ATask;
        fullTaskSnapshot = taskObj;
        latestTaskId = taskObj.id;
        latestContextId = taskObj.contextId || latestContextId;
        latestState = taskObj.status?.state || latestState;
        if (taskObj.status?.message) {
          latestStatusMessage = taskObj.status.message;
          const sum = extractPartsSummary(taskObj.status.message.parts);
          if (sum.text) textChunks.push(sum.text);
          if (sum.data.length) dataChunks.push(...sum.data);
        }
        if (Array.isArray(taskObj.artifacts)) {
          for (const art of taskObj.artifacts) {
            artifactsById.set(art.artifactId, art);
            const sum = extractPartsSummary(art.parts);
            if (sum.text) textChunks.push(sum.text);
            if (sum.data.length) dataChunks.push(...sum.data);
          }
        }
        return;
      }

      // Case 2: A2A TaskStatusUpdateEvent
      if (
        (result as A2ATaskStatusUpdateEvent).kind === 'status-update' ||
        ('status' in result && 'taskId' in result)
      ) {
        const statusEvt = result as A2ATaskStatusUpdateEvent;
        latestTaskId = statusEvt.taskId || latestTaskId;
        latestContextId = statusEvt.contextId || latestContextId;
        latestState = statusEvt.status?.state || latestState;
        if (statusEvt.status?.message) {
          latestStatusMessage = statusEvt.status.message;
          const sum = extractPartsSummary(statusEvt.status.message.parts);
          if (sum.text) textChunks.push(sum.text);
          if (sum.data.length) dataChunks.push(...sum.data);
        }
        return;
      }

      // Case 3: A2A TaskArtifactUpdateEvent
      if (
        (result as A2ATaskArtifactUpdateEvent).kind === 'artifact-update' ||
        ('artifact' in result && 'taskId' in result)
      ) {
        const artEvt = result as A2ATaskArtifactUpdateEvent;
        latestTaskId = artEvt.taskId || latestTaskId;
        latestContextId = artEvt.contextId || latestContextId;
        const art = artEvt.artifact;
        if (art) {
          const existing = artifactsById.get(art.artifactId);
          if (existing && artEvt.append) {
            artifactsById.set(art.artifactId, {
              ...existing,
              parts: [...existing.parts, ...(art.parts || [])],
              lastChunk: artEvt.lastChunk ?? art.lastChunk,
            });
          } else {
            artifactsById.set(art.artifactId, art);
          }
          const sum = extractPartsSummary(art.parts);
          if (sum.text) textChunks.push(sum.text);
          if (sum.data.length) dataChunks.push(...sum.data);
        }
      }
    };

    const flushSseBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      const dataLines = lines
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart());
      if (dataLines.length === 0) return;
      const rawData = dataLines.join('\n').trim();
      if (!rawData || rawData === '[DONE]') return;

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawData);
      } catch {
        return;
      }
      processEventJson(parsed);

      const dedupedPartial = Array.from(new Set(textChunks)).join('\n\n').trim();
      params.onProgress?.({
        taskId: latestTaskId || undefined,
        contextId: latestContextId || undefined,
        state: latestState,
        partialText: dedupedPartial,
        extractedData: [...dataChunks],
      });
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        flushSseBlock(block);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      flushSseBlock(buffer.trim());
    }

    const finalTask: A2ATask | undefined =
      fullTaskSnapshot ||
      (latestTaskId
        ? {
            id: latestTaskId,
            contextId: latestContextId || makeRpcId(),
            status: {
              state: latestState,
              message: latestStatusMessage,
              timestamp: new Date().toISOString(),
            },
            artifacts: Array.from(artifactsById.values()),
          }
        : undefined);

    const extractedText = Array.from(new Set(textChunks)).join('\n\n').trim();
    if (!extractedText && dataChunks.length === 0) {
      throw new Error('Ikol streaming response returned no content.');
    }
    const directives = parseEquolTaskDirectives(finalTask, extractedText, dataChunks);

    return {
      requestEnvelope,
      response: { streamEvents: rawEvents, assembledTask: finalTask },
      extractedText,
      extractedData: dataChunks,
      task: finalTask,
      directives,
    };
  } finally {
    cleanup();
  }
}

function isUserManualAbort(err: unknown, userSignal?: AbortSignal): boolean {
  if (userSignal?.aborted) return true;
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
    return true;
  }
  return false;
}

async function dispatchWithResilientFailover(params: {
  config: EquolConnectionConfig;
  message: A2AMessage;
  onProgress?: (progress: EquolStreamProgress) => void;
  signal?: AbortSignal;
}): Promise<EquolDispatchResult> {
  let lastError: unknown;

  if (params.config.useStreaming) {
    try {
      return await dispatchA2AMessageStream({
        config: params.config,
        message: params.message,
        onProgress: params.onProgress,
        signal: params.signal,
      });
    } catch (streamErr) {
      if (isUserManualAbort(streamErr, params.signal)) {
        throw streamErr;
      }
      lastError = streamErr;
    }
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    if (params.signal?.aborted) {
      throw new DOMException('Request aborted', 'AbortError');
    }
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
    try {
      return await dispatchA2AMessageBlocking({
        config: params.config,
        message: params.message,
        signal: params.signal,
      });
    } catch (blockErr) {
      if (isUserManualAbort(blockErr, params.signal)) {
        throw blockErr;
      }
      lastError = blockErr;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Ikol request failed');
}

export async function sendQueryToEquol(params: {
  config: EquolConnectionConfig;
  userQuery: string;
  domain: DndQuestionDomain;
  mode?: IkolCoDmMode;
  snapshot: DndTableSnapshot | null;
  recentTurns?: Array<{ sender: 'player' | 'ikol'; text: string }>;
  contextId?: string;
  taskId?: string;
  onProgress?: (progress: EquolStreamProgress) => void;
  signal?: AbortSignal;
}): Promise<EquolDispatchResult> {
  const message = createEquolA2AMessage({
    userQuery: params.userQuery,
    domain: params.domain,
    mode: params.mode,
    preferredLanguage: params.config.preferredLanguage || 'en',
    snapshot: params.snapshot,
    includeTableContext: params.config.includeTableContext,
    includeRecentHistory: params.config.includeRecentHistory,
    recentTurns: params.recentTurns,
    contextId: params.contextId,
    taskId: params.taskId,
  });

  return dispatchWithResilientFailover({
    config: params.config,
    message,
    onProgress: params.onProgress,
    signal: params.signal,
  });
}

export async function resumeEquolTaskWithRoll(params: {
  config: EquolConnectionConfig;
  taskId: string;
  contextId: string;
  roll: RollResult;
  snapshot: DndTableSnapshot;
  onProgress?: (progress: EquolStreamProgress) => void;
  signal?: AbortSignal;
}): Promise<EquolDispatchResult> {
  const message = createEquolRollResumeMessage({
    taskId: params.taskId,
    contextId: params.contextId,
    roll: params.roll,
    snapshot: params.snapshot,
    preferredLanguage: params.config.preferredLanguage || 'en',
  });

  return dispatchWithResilientFailover({
    config: params.config,
    message,
    onProgress: params.onProgress,
    signal: params.signal,
  });
}

/**
 * In-Browser Internal Agent ("ایجنت درونی"):
 * Connects the React 3D Dice Tabletop directly to:
 *  1) Express A2A JSON-RPC Server (/api/a2a/table-state & /api/a2a/table-events SSE)
 *  2) window.__ARCANE_INTERNAL_AGENT__ programmatic API
 *  3) CustomEvent ('arcane:a2a:request' -> 'arcane:a2a:response')
 *  4) window.postMessage + BroadcastChannel('arcane-dice-a2a')
 */
function resolveDefaultClientRoomId(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('room');
    if (fromUrl && /^[a-zA-Z0-9_-]{1,48}$/.test(fromUrl)) return fromUrl;
    const personal = localStorage.getItem('arcane_table_personal_room_v1');
    if (personal && personal !== 'arcane-hall' && /^[a-zA-Z0-9_-]{1,48}$/.test(personal)) {
      return personal;
    }
  } catch {
    // Ignore storage / URL read error
  }
  return 'default';
}

export class ArcaneTableInternalAgent {
  private handlers: InternalAgentBridgeHandlers;
  private eventSource: EventSource | null = null;
  private channel: BroadcastChannel | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private boundCustomEvent: ((e: Event) => void) | null = null;
  private boundMessageEvent: ((e: MessageEvent) => void) | null = null;
  private roomId: string = resolveDefaultClientRoomId();

  constructor(handlers: InternalAgentBridgeHandlers) {
    this.handlers = handlers;
  }

  public updateHandlers(handlers: InternalAgentBridgeHandlers) {
    this.handlers = handlers;
  }

  public setRoomId(nextRoomId?: string | null) {
    const clean =
      typeof nextRoomId === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(nextRoomId.trim())
        ? nextRoomId.trim()
        : resolveDefaultClientRoomId();
    if (clean === this.roomId) return;
    this.roomId = clean;
    if (typeof window !== 'undefined' && this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
      this.connectSse();
    }
  }

  private connectSse() {
    if (typeof window === 'undefined') return;
    const isStaticGhPages = window.location.hostname.endsWith('github.io');
    if (isStaticGhPages || typeof EventSource === 'undefined') return;
    try {
      this.eventSource = new EventSource(
        `/api/a2a/table-events?room=${encodeURIComponent(this.roomId)}`
      );
      this.eventSource.addEventListener('edge-ready', () => {
        this.eventSource?.close();
        this.eventSource = null;
      });
      this.eventSource.addEventListener('table-command', (evt: MessageEvent) => {
        try {
          const parsed = JSON.parse(evt.data);
          if (parsed?.action) {
            this.executeLocalAction(parsed.action as InternalAgentAction);
          }
        } catch {
          // Ignore malformed event data
        }
      });
    } catch {
      this.eventSource = null;
    }
  }

  public getAgentCard(): A2AAgentCard {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    return buildArcaneDiceAgentCard(origin);
  }

  public executeLocalAction(action: InternalAgentAction): Record<string, unknown> {
    switch (action.type) {
      case 'get_context':
        return {
          ok: true,
          snapshot: this.handlers.getSnapshot(),
          campaignState: this.handlers.getCampaignState(),
        };
      case 'prepare_check':
        this.handlers.onPrepareCheck(action.payload);
        return {
          ok: true,
          applied: action.payload,
          skillMetadata: action.payload.checkLabel
            ? resolveDndSkill(action.payload.checkLabel)
            : null,
        };
      case 'trigger_roll':
        this.handlers.onTriggerRoll(action.payload);
        return {
          ok: true,
          dispatched: action.payload || {},
        };
      case 'update_scene':
        this.handlers.onUpdateScene(action.payload);
        return {
          ok: true,
          campaignState: this.handlers.getCampaignState(),
        };
      case 'lookup_srd_rule':
        return {
          ok: true,
          skill: resolveDndSkill(action.payload.query),
          matches: lookupSrdRules(action.payload.query),
        };
      case 'spawn_pin':
        this.handlers.onSpawnPin?.(action.payload);
        return {
          ok: true,
          spawnedPin: action.payload,
        };
    }
  }

  public pushSnapshot(snapshot: DndTableSnapshot) {
    if (typeof window !== 'undefined' && window.location.hostname.endsWith('github.io')) {
      return;
    }
    if (snapshot.canvasContext?.roomId) {
      this.setRoomId(snapshot.canvasContext.roomId);
    }
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      const activeRoom = snapshot.canvasContext?.roomId || this.roomId || resolveDefaultClientRoomId();
      fetch(`/api/a2a/table-state?room=${encodeURIComponent(activeRoom)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: activeRoom, snapshot }),
      }).catch(() => {
        // Offline / static hosting fallback: keep local in-browser channels active
      });
    }, 120);
  }

  public mount() {
    if (typeof window === 'undefined') return;

    // 1. Expose global in-page Internal Agent handle for Equol extensions/scripts
    (window as any).__ARCANE_INTERNAL_AGENT__ = {
      protocol: 'A2A/1.0',
      getAgentCard: () => this.getAgentCard(),
      getSnapshot: () => this.handlers.getSnapshot(),
      getCampaignState: () => this.handlers.getCampaignState(),
      setCampaignState: (patch: UpdateScenePayload) => this.handlers.onUpdateScene(patch),
      executeAction: (action: InternalAgentAction) => this.executeLocalAction(action),
    };

    // 2. Subscribe to room-scoped server SSE bridge so remote Equol A2A requests control only this room
    this.connectSse();

    // 3. Same-origin BroadcastChannel bridge (for multi-tab Equol integration)
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel('arcane-dice-a2a');
        this.channel.onmessage = (evt: MessageEvent) => {
          const msg = evt.data;
          if (!msg || msg.target !== 'arcane-internal-agent' || !msg.action) return;
          const result = this.executeLocalAction(msg.action as InternalAgentAction);
          this.channel?.postMessage({
            source: 'arcane-internal-agent',
            correlationId: msg.correlationId,
            result,
          });
        };
      } catch {
        this.channel = null;
      }
    }

    // 4. DOM CustomEvent bridge
    this.boundCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail?.action) return;
      const result = this.executeLocalAction(detail.action as InternalAgentAction);
      window.dispatchEvent(
        new CustomEvent('arcane:a2a:response', {
          detail: { correlationId: detail.correlationId, result },
        })
      );
    };
    window.addEventListener('arcane:a2a:request', this.boundCustomEvent);

    // 5. Parent/Iframe postMessage bridge (same-origin or explicit A2A envelope)
    this.boundMessageEvent = (e: MessageEvent) => {
      const data = e.data;
      if (!data || data.channel !== 'arcane-a2a-bridge' || !data.action) return;
      const result = this.executeLocalAction(data.action as InternalAgentAction);
      e.source?.postMessage(
        {
          channel: 'arcane-a2a-bridge',
          correlationId: data.correlationId,
          result,
        },
        { targetOrigin: e.origin === 'null' ? '*' : e.origin }
      );
    };
    window.addEventListener('message', this.boundMessageEvent);
  }

  public unmount() {
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
    if (typeof window !== 'undefined') {
      if (this.boundCustomEvent) {
        window.removeEventListener('arcane:a2a:request', this.boundCustomEvent);
      }
      if (this.boundMessageEvent) {
        window.removeEventListener('message', this.boundMessageEvent);
      }
      if ((window as any).__ARCANE_INTERNAL_AGENT__) {
        delete (window as any).__ARCANE_INTERNAL_AGENT__;
      }
    }
  }
}
