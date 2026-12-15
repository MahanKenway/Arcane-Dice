import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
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
  EQUOL_ROLL_RESULT_MIME,
  EQUOL_STORY_REQUEST_MIME,
  buildArcaneDiceAgentCard,
  createDefaultCampaignState,
  lookupSrdRules,
  mergeCampaignState,
  resolveDndSkill,
  type DndQuestionDomain,
  type DndStoryContextPayload,
  type DndTableSnapshot,
  type InternalAgentAction,
} from './dndSchema';
import {
  IKOL_CO_DM_RESPONSE_JSON_SCHEMA,
  buildIkolSystemInstruction,
  buildIkolUserPrompt,
  parseIkolModelOutput,
  type IkolCoDmMode,
} from './ikolPersona';

const MAX_TASKS = 200;
const MAX_CONTEXTS = 80;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface TableCommandEvent {
  commandId: string;
  timestamp: string;
  action: InternalAgentAction;
}

const taskStore = new Map<string, A2ATask>();
const contextHistoryStore = new Map<string, A2AMessage[]>();
const sseClientsByRoom = new Map<string, Set<Response>>();
const tableSnapshotsByRoom = new Map<string, DndTableSnapshot>();
let primaryModelCooldownUntil = 0;

function sanitizeA2ARoomId(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  return cleaned || 'default';
}

function getRoomSseCount(roomId: string): number {
  return sseClientsByRoom.get(roomId)?.size || 0;
}

function getRoomSnapshot(roomId?: string | null): DndTableSnapshot | null {
  if (!roomId) return null;
  return tableSnapshotsByRoom.get(roomId) || null;
}

function setRoomSnapshot(roomId: string, snapshot: DndTableSnapshot) {
  if (!roomId) return;
  if (tableSnapshotsByRoom.has(roomId)) {
    tableSnapshotsByRoom.delete(roomId);
  } else if (tableSnapshotsByRoom.size >= 80) {
    const oldestKey = tableSnapshotsByRoom.keys().next().value;
    if (oldestKey) tableSnapshotsByRoom.delete(oldestKey);
  }
  tableSnapshotsByRoom.set(roomId, snapshot);
}

function rememberTask(task: A2ATask) {
  if (taskStore.has(task.id)) {
    taskStore.delete(task.id);
  } else if (taskStore.size >= MAX_TASKS) {
    const oldestKey = taskStore.keys().next().value;
    if (oldestKey) taskStore.delete(oldestKey);
  }
  taskStore.set(task.id, task);
}

function rememberContextTurn(contextId: string, userMsg: A2AMessage, agentMsg: A2AMessage) {
  const prev = contextHistoryStore.get(contextId) || [];
  if (contextHistoryStore.has(contextId)) {
    contextHistoryStore.delete(contextId);
  } else if (contextHistoryStore.size >= MAX_CONTEXTS) {
    const oldestKey = contextHistoryStore.keys().next().value;
    if (oldestKey) contextHistoryStore.delete(oldestKey);
  }
  contextHistoryStore.set(contextId, [...prev, userMsg, agentMsg].slice(-12));
}

function getRequestOrigin(req: Request): string {
  const protoHeader = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const hostHeader = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.get('host');
  const proto = protoHeader || req.protocol || 'http';
  return hostHeader ? `${proto}://${hostHeader}` : 'http://localhost:3000';
}

function broadcastTableCommand(roomId: string | null, action: InternalAgentAction): TableCommandEvent {
  const evt: TableCommandEvent = {
    commandId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    action,
  };
  if (!roomId) return evt;
  const clients = sseClientsByRoom.get(roomId);
  if (!clients || clients.size === 0) return evt;
  const payload = `event: table-command\ndata: ${JSON.stringify(evt)}\n\n`;
  clients.forEach((client) => {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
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
      if (kindName === 'spawn_pin') {
        const rawCat = String(rawPayload.category || 'lore');
        const category =
          rawCat === 'lore' ||
          rawCat === 'quest' ||
          rawCat === 'danger' ||
          rawCat === 'loot' ||
          rawCat === 'npc' ||
          rawCat === 'secret'
            ? rawCat
            : 'lore';
        return {
          type: 'spawn_pin',
          payload: {
            title: String(rawPayload.title || 'Story Hook').slice(0, 80),
            category,
            notes: String(rawPayload.notes || '').slice(0, 280),
            gmOnly: Boolean(rawPayload.gmOnly),
          },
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

function executeInternalAgentAction(
  action: InternalAgentAction,
  roomId: string | null
): {
  summaryText: string;
  structuredData: Record<string, unknown>;
} {
  const roomSnap = getRoomSnapshot(roomId);
  const activeCount = roomId ? getRoomSseCount(roomId) : 0;
  switch (action.type) {
    case 'prepare_check': {
      const dispatched = broadcastTableCommand(roomId, action);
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
          activeBrowsers: activeCount,
          tableSnapshot: roomSnap,
        },
      };
    }
    case 'trigger_roll': {
      const dispatched = broadcastTableCommand(roomId, action);
      return {
        summaryText: 'Dice roll trigger dispatched to Arcane Dice 3D physics stage.',
        structuredData: {
          status: 'roll_dispatched',
          commandId: dispatched.commandId,
          rollParams: action.payload || {},
          activeBrowsers: activeCount,
          previousSnapshot: roomSnap,
        },
      };
    }
    case 'update_scene': {
      const currentScene = roomSnap?.campaignState || createDefaultCampaignState();
      const updatedScene = mergeCampaignState(currentScene, action.payload);
      if (roomId && roomSnap) {
        setRoomSnapshot(roomId, {
          ...roomSnap,
          campaignState: updatedScene,
          updatedAt: updatedScene.updatedAt,
        });
      }
      const dispatched = broadcastTableCommand(roomId, action);
      return {
        summaryText: `Shared scene state updated: ${updatedScene.location} (${updatedScene.sceneTone}).`,
        structuredData: {
          status: 'scene_updated',
          commandId: dispatched.commandId,
          campaignState: updatedScene,
          activeBrowsers: activeCount,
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
          tableSnapshot: roomSnap,
        },
      };
    }
    case 'spawn_pin': {
      const dispatched = broadcastTableCommand(roomId, action);
      return {
        summaryText: `Battlemap pin dispatched: ${action.payload.title}`,
        structuredData: {
          status: 'pin_dispatched',
          commandId: dispatched.commandId,
          spawnedPin: action.payload,
          activeBrowsers: activeCount,
        },
      };
    }
    case 'get_context':
    default: {
      return {
        summaryText: roomSnap
          ? `Tabletop ready: ${roomSnap.checkLabel} (${roomSnap.dcEnabled ? `DC ${roomSnap.dcValue}` : 'Free Roll'}), active die ${roomSnap.activeDice}.`
          : 'No active browser tabletop has published a snapshot yet; returning empty context.',
        structuredData: {
          tableSnapshot: roomSnap,
          activeBrowsers: activeCount,
        },
      };
    }
  }
}

function isExplicitMachineCommand(message: A2AMessage): boolean {
  for (const part of message.parts || []) {
    if ('data' in part && part.data && typeof part.data === 'object') {
      const dataObj = part.data as Record<string, unknown>;
      const kindName =
        typeof dataObj.type === 'string'
          ? dataObj.type
          : typeof dataObj.action === 'string'
          ? dataObj.action
          : '';
      if (
        kindName === 'get_context' ||
        kindName === 'prepare_check' ||
        kindName === 'trigger_roll' ||
        kindName === 'update_scene' ||
        kindName === 'lookup_srd_rule' ||
        kindName === 'spawn_pin'
      ) {
        return true;
      }
    }
  }
  return false;
}

function isConversationalCoDmMessage(message: A2AMessage): boolean {
  if (isExplicitMachineCommand(message)) return false;

  const meta = (message.metadata || {}) as Record<string, unknown>;
  if (
    meta.targetAgent === 'equol' ||
    meta.targetAgent === 'ikol' ||
    meta.resumedFromInputRequired === true ||
    typeof meta.coDmMode === 'string'
  ) {
    return true;
  }

  for (const part of message.parts || []) {
    if (
      part &&
      typeof part === 'object' &&
      'mediaType' in part &&
      (part.mediaType === EQUOL_STORY_REQUEST_MIME || part.mediaType === EQUOL_ROLL_RESULT_MIME)
    ) {
      return true;
    }
  }

  const text = extractTextFromParts(message.parts).trim();
  if (!text) return false;
  // Explicit short imperative machine phrasing stays deterministic unless story context is attached
  if (/^(roll|set\s*dc|prepare\s*check)\b/i.test(text) && text.length < 48) {
    return false;
  }
  return true;
}

function inferIkolMode(message: A2AMessage, queryText: string): IkolCoDmMode {
  const metaMode = (message.metadata as Record<string, unknown> | undefined)?.coDmMode;
  if (
    metaMode === 'story_continue' ||
    metaMode === 'party_decision' ||
    metaMode === 'npc_voice' ||
    metaMode === 'table_ruling'
  ) {
    return metaMode;
  }
  const q = queryText.toLowerCase();
  if (/(تصمیم|گزینه|انتخاب|مشورت|چیکار کنیم|چکار کنیم|decision|option|choose|choice)/.test(q)) {
    return 'party_decision';
  }
  if (/(npc|دیالوگ|شخصیت|صحبت|حرف بزن|واکنش|dialog|roleplay)/.test(q)) {
    return 'npc_voice';
  }
  if (/(قانون|قوانین|مکانیک|rule|srd|mechanic|condition|cover|action economy)/.test(q)) {
    return 'table_ruling';
  }
  return 'story_continue';
}

function detectPreferredLanguage(
  message: A2AMessage,
  queryText: string
): 'fa' | 'en' | 'bilingual' {
  const metaLang = (message.metadata as Record<string, unknown> | undefined)?.preferredLanguage;
  if (metaLang === 'fa' || metaLang === 'en' || metaLang === 'bilingual') {
    return metaLang;
  }
  return /[\u0600-\u06FF]/.test(queryText) ? 'fa' : 'bilingual';
}

async function runIkolCoDmTurn(
  message: A2AMessage,
  explicitRoomId?: string | null
): Promise<A2ATask> {
  const taskId = message.taskId || crypto.randomUUID();
  const contextId = message.contextId || crypto.randomUUID();
  const existing = taskStore.get(taskId);
  const queryText = extractTextFromParts(message.parts) || 'ادامه صحنه فعلی را پیشنهاد بده.';

  let roomId = explicitRoomId ? sanitizeA2ARoomId(explicitRoomId) : null;
  let incomingSnapshot: DndTableSnapshot | null = roomId ? getRoomSnapshot(roomId) : null;
  let resumedRollSummary: string | undefined;

  for (const part of message.parts || []) {
    if ('data' in part && part.data && typeof part.data === 'object') {
      const dataObj = part.data as Record<string, unknown>;
      if (dataObj.schema === 'arcane-dice.dnd-story-context.v1') {
        const ctxPayload = dataObj as unknown as DndStoryContextPayload;
        if (ctxPayload.tableSnapshot) {
          incomingSnapshot = ctxPayload.tableSnapshot;
          if (!roomId && incomingSnapshot.canvasContext?.roomId) {
            roomId = sanitizeA2ARoomId(incomingSnapshot.canvasContext.roomId);
          }
          if (roomId) setRoomSnapshot(roomId, incomingSnapshot);
        }
      } else if (dataObj.schema === 'arcane-dice.hitl-roll-resume.v1') {
        if (dataObj.tableSnapshot && typeof dataObj.tableSnapshot === 'object') {
          incomingSnapshot = dataObj.tableSnapshot as DndTableSnapshot;
          if (!roomId && incomingSnapshot.canvasContext?.roomId) {
            roomId = sanitizeA2ARoomId(incomingSnapshot.canvasContext.roomId);
          }
          if (roomId) setRoomSnapshot(roomId, incomingSnapshot);
        }
        resumedRollSummary = queryText;
      }
    }
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const meta = (message.metadata || {}) as Record<string, unknown>;
  const mode = inferIkolMode(message, queryText);
  const preferredLanguage = detectPreferredLanguage(message, queryText);
  const domain =
    typeof meta.domain === 'string'
      ? (meta.domain as DndQuestionDomain)
      : mode === 'party_decision'
      ? 'storytelling'
      : mode === 'npc_voice'
      ? 'npc_roleplay'
      : mode === 'table_ruling'
      ? 'rules'
      : 'storytelling';

  const storedHistory = existing?.history?.length
    ? existing.history
    : contextHistoryStore.get(contextId) || [];

  let historyLines = storedHistory
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Table' : 'Ikol'}: ${extractTextFromParts(m.parts).slice(0, 260)}`)
    .filter(Boolean);

  if (historyLines.length === 0 && Array.isArray(meta.recentTurns)) {
    historyLines = meta.recentTurns
      .filter((t): t is { sender?: string; text?: string } => Boolean(t && typeof t === 'object'))
      .slice(-6)
      .map((t) => {
        const text = typeof t.text === 'string' ? t.text.trim().slice(0, 260) : '';
        if (!text) return '';
        return `${t.sender === 'ikol' ? 'Ikol' : 'Table'}: ${text}`;
      })
      .filter(Boolean);
  }

  const systemInstruction = buildIkolSystemInstruction({
    preferredLanguage,
    mode,
    domain,
  });

  const userPrompt = buildIkolUserPrompt({
    userQuery: queryText,
    mode,
    domain,
    preferredLanguage,
    snapshot: incomingSnapshot,
    campaignState: incomingSnapshot?.campaignState || createDefaultCampaignState(),
    historyLines,
    resumedRollSummary,
  });

  const jsonContract = `\n\nRespond ONLY with valid JSON containing: replyText (string), requiresPlayerRoll (boolean), checkConfig (object with checkLabel, dcValue, advantageMode or omit), sceneUpdate (object or omit), choices (array of up to 3 objects with id, label, hint, skill, dc, tone, sceneBeat), mapHooks (array of up to 2 objects with title, category, notes, gmOnly).`;

  const callGeminiWithTimeout = async (
    model: string,
    contents: string,
    config: Record<string, unknown>,
    timeoutMs: number
  ) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        ai.models.generateContent({
          model,
          contents,
          config: config as any,
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Gemini ${model} timed out after ${timeoutMs}ms`)),
            timeoutMs
          );
        }),
      ]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  };

  const attempts: Array<{
    model: string;
    timeoutMs: number;
    delayMs: number;
    config: Record<string, unknown>;
  }> = [
    ...(Date.now() >= primaryModelCooldownUntil
      ? [
          {
            model: 'gemini-4-hydrogen',
            timeoutMs: 12000,
            delayMs: 0,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseJsonSchema: IKOL_CO_DM_RESPONSE_JSON_SCHEMA,
            },
          },
        ]
      : []),
    {
      model: 'gemini-3.5-flash-lite',
      timeoutMs: 16000,
      delayMs: Date.now() >= primaryModelCooldownUntil ? 150 : 0,
      config: {
        systemInstruction: systemInstruction + jsonContract,
        responseMimeType: 'application/json',
      },
    },
    {
      model: 'gemini-3.5-flash-lite',
      timeoutMs: 18000,
      delayMs: 650,
      config: {
        systemInstruction: systemInstruction + jsonContract,
        responseMimeType: 'application/json',
      },
    },
    {
      model: 'gemini-3.5-flash-lite',
      timeoutMs: 20000,
      delayMs: 1200,
      config: {
        systemInstruction: systemInstruction + jsonContract,
      },
    },
  ];

  let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
  let modelUsed = 'gemini-4-hydrogen';
  const attemptErrors: string[] = [];

  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    if (i > 0 && attempt.delayMs > 0) {
      const jitter = Math.floor(Math.random() * 200);
      await new Promise((resolve) => setTimeout(resolve, attempt.delayMs + jitter));
    }
    try {
      const candidate = await callGeminiWithTimeout(
        attempt.model,
        userPrompt,
        attempt.config,
        attempt.timeoutMs
      );
      if (candidate?.text && candidate.text.trim()) {
        response = candidate;
        modelUsed = attempt.model;
        break;
      }
      attemptErrors.push(`${attempt.model}#${i + 1}: empty response`);
    } catch (err: any) {
      const errText = String(err?.message || err || 'unknown error');
      attemptErrors.push(`${attempt.model}#${i + 1}: ${errText.slice(0, 180)}`);
      if (
        attempt.model === 'gemini-4-hydrogen' &&
        (/\b(429|404)\b|quota|exceeded/i.test(errText))
      ) {
        primaryModelCooldownUntil = Date.now() + 180_000;
      }
      const isRetryable =
        /\b(500|502|503|504|429|408|400|404)\b|unavailable|high demand|quota|resource exhausted|schema|timeout|timed out|fetch|network/i.test(
          errText
        );
      if (!isRetryable) throw err;
    }
  }

  if (!response) {
    throw new Error(`Gemini Co-DM unavailable (${attemptErrors.join(' | ')})`);
  }

  const structured = parseIkolModelOutput(response.text || '');

  if (structured.sceneUpdate) {
    const baseScene = incomingSnapshot?.campaignState || createDefaultCampaignState();
    const updatedScene = mergeCampaignState(baseScene, structured.sceneUpdate);
    if (roomId && incomingSnapshot) {
      setRoomSnapshot(roomId, {
        ...incomingSnapshot,
        campaignState: updatedScene,
        updatedAt: updatedScene.updatedAt,
      });
    }
    broadcastTableCommand(roomId, { type: 'update_scene', payload: structured.sceneUpdate });
  }

  if (structured.checkConfig) {
    broadcastTableCommand(roomId, { type: 'prepare_check', payload: structured.checkConfig });
  }

  const responseParts: A2APart[] = [
    { kind: 'text', text: structured.replyText, mediaType: 'text/plain' },
    {
      kind: 'data',
      mediaType: DND_CONTEXT_MIME,
      data: {
        action: structured.requiresPlayerRoll ? 'prepare_check' : 'suggest_choices',
        mode,
        requiresPlayerRoll: structured.requiresPlayerRoll,
        checkConfig: structured.checkConfig,
        sceneUpdate: structured.sceneUpdate,
        choices: structured.choices,
        mapHooks: structured.mapHooks,
        providerUsed: modelUsed,
      },
    },
  ];

  const responseMessage: A2AMessage = {
    messageId: crypto.randomUUID(),
    contextId,
    taskId,
    role: 'agent',
    parts: responseParts,
  };

  const artifact: A2AArtifact = {
    artifactId: `artifact_${crypto.randomUUID()}`,
    name: `ikol_${mode}`,
    description: 'Co-DM narration, player choices, and A2A tabletop directives from Ikol',
    parts: responseParts,
    index: 0,
    lastChunk: true,
  };

  const nextState = structured.requiresPlayerRoll ? 'input-required' : 'completed';
  const combinedHistory = [...storedHistory, message, responseMessage].slice(-16);
  const task: A2ATask = {
    id: taskId,
    contextId,
    status: {
      state: nextState,
      message: responseMessage,
      timestamp: new Date().toISOString(),
    },
    artifacts: [artifact],
    history: combinedHistory,
    metadata: {
      handledBy: 'ikol-codm-gemini',
      mode,
      providerUsed: modelUsed,
    },
  };

  rememberTask(task);
  rememberContextTurn(contextId, message, responseMessage);
  return task;
}

function buildCompletedTask(message: A2AMessage, roomId: string | null): A2ATask {
  const taskId = message.taskId || crypto.randomUUID();
  const contextId = message.contextId || crypto.randomUUID();
  const existing = taskStore.get(taskId);
  const action = extractActionFromMessage(message);
  const { summaryText, structuredData } = executeInternalAgentAction(action, roomId);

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

  // Live SSE command channel scoped per tabletop roomId
  router.get('/api/a2a/table-events', (req, res) => {
    const roomId = sanitizeA2ARoomId(req.query.room);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, roomId, timestamp: new Date().toISOString() })}\n\n`);
    let clients = sseClientsByRoom.get(roomId);
    if (!clients) {
      clients = new Set<Response>();
      sseClientsByRoom.set(roomId, clients);
    }
    clients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keep-alive\n\n');
      } catch {
        clearInterval(heartbeat);
        clients?.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      clients?.delete(res);
      if (clients && clients.size === 0) {
        sseClientsByRoom.delete(roomId);
      }
    });
  });

  // Browser syncs current tabletop + campaign state scoped per roomId
  router.post('/api/a2a/table-state', (req, res) => {
    const body = req.body as { roomId?: string; snapshot?: DndTableSnapshot };
    if (!body || !body.snapshot || typeof body.snapshot !== 'object') {
      res.status(400).json({ error: 'Invalid tabletop snapshot payload' });
      return;
    }
    const roomId = sanitizeA2ARoomId(
      req.query.room || body.roomId || body.snapshot.canvasContext?.roomId
    );
    setRoomSnapshot(roomId, body.snapshot);
    res.json({ ok: true, roomId, updatedAt: body.snapshot.updatedAt });
  });

  router.get('/api/a2a/table-state', (req, res) => {
    const requestedRoom = typeof req.query.room === 'string' ? sanitizeA2ARoomId(req.query.room) : null;
    res.json({
      snapshot: requestedRoom ? getRoomSnapshot(requestedRoom) : null,
      activeBrowsers: requestedRoom ? getRoomSseCount(requestedRoom) : 0,
    });
  });

  // Standard A2A JSON-RPC 2.0 Server Endpoint (supports v0.3 + v1.0 + PlayChive SendMessage)
  router.post('/a2a', async (req, res) => {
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

    if (
      rpc.method === 'message/send' ||
      rpc.method === 'tasks/send' ||
      rpc.method === 'SendMessage'
    ) {
      const message = rpc.params?.message as A2AMessage | undefined;
      if (!message || !Array.isArray(message.parts)) {
        res.status(400).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32602, message: 'Missing params.message with parts array' },
        });
        return;
      }

      const requestedRoom = typeof req.query.room === 'string' ? sanitizeA2ARoomId(req.query.room) : null;
      try {
        const task = isConversationalCoDmMessage(message)
          ? await runIkolCoDmTurn(message, requestedRoom)
          : buildCompletedTask(message, requestedRoom);
        res.json({ jsonrpc: '2.0', id: rpcId, result: task } satisfies A2AJsonRpcResponse<A2ATask>);
      } catch (err: any) {
        res.status(500).json({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32000, message: err?.message || 'Ikol Co-DM orchestration failed' },
        });
      }
      return;
    }

    if (
      rpc.method === 'message/stream' ||
      rpc.method === 'tasks/sendSubscribe' ||
      rpc.method === 'SendStreamingMessage'
    ) {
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

      let clientClosed = false;
      res.on('close', () => {
        clientClosed = true;
      });
      const safeWrite = (payload: string) => {
        if (clientClosed || res.writableEnded) return;
        try {
          res.write(payload);
        } catch {
          clientClosed = true;
        }
      };

      const prelimTaskId = message.taskId || crypto.randomUUID();
      const prelimContextId = message.contextId || crypto.randomUUID();

      const workingEvent: A2ATaskStatusUpdateEvent = {
        kind: 'status-update',
        taskId: prelimTaskId,
        contextId: prelimContextId,
        status: { state: 'working', timestamp: new Date().toISOString() },
        final: false,
      };
      safeWrite(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: workingEvent })}\n\n`);

      const requestedRoom = typeof req.query.room === 'string' ? sanitizeA2ARoomId(req.query.room) : null;
      try {
        const completedTask = isConversationalCoDmMessage(message)
          ? await runIkolCoDmTurn(
              { ...message, taskId: prelimTaskId, contextId: prelimContextId },
              requestedRoom
            )
          : buildCompletedTask(
              { ...message, taskId: prelimTaskId, contextId: prelimContextId },
              requestedRoom
            );

        if (completedTask.artifacts?.[0]) {
          const artifactEvent: A2ATaskArtifactUpdateEvent = {
            kind: 'artifact-update',
            taskId: completedTask.id,
            contextId: completedTask.contextId,
            artifact: completedTask.artifacts[0],
            append: false,
            lastChunk: true,
          };
          safeWrite(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: artifactEvent })}\n\n`);
        }

        const finalEvent: A2ATaskStatusUpdateEvent = {
          kind: 'status-update',
          taskId: completedTask.id,
          contextId: completedTask.contextId,
          status: completedTask.status,
          final: true,
        };
        safeWrite(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: finalEvent })}\n\n`);
        if (!res.writableEnded) res.end();
      } catch (err: any) {
        const errPayload = {
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32000, message: err?.message || 'Ikol Co-DM stream failed' },
        };
        safeWrite(`data: ${JSON.stringify(errPayload)}\n\n`);
        if (!res.writableEnded) res.end();
      }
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
