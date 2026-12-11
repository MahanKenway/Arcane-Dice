import type {
  A2AArtifact,
  A2AJsonRpcRequest,
  A2AMessage,
  A2APart,
  A2ATask,
  A2ATaskArtifactUpdateEvent,
  A2ATaskStatusUpdateEvent,
} from '../src/a2a/types';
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
} from '../src/a2a/dndSchema';
import {
  IKOL_CO_DM_RESPONSE_JSON_SCHEMA,
  buildIkolSystemInstruction,
  buildIkolUserPrompt,
  parseIkolModelOutput,
  type IkolCoDmMode,
} from '../src/a2a/ikolPersona';

export interface EdgeAiBinding {
  run: (model: string, input: unknown) => Promise<unknown>;
}

export interface EdgeA2AEnv {
  GEMINI_API_KEY?: string;
  AI?: EdgeAiBinding;
  IKOL_AI?: Fetcher;
  IKOL_AI_SHARED_SECRET?: string;
  ARCANE_AI_SHARED_SECRET?: string;
}

const edgeTaskMemory = new Map<string, A2ATask>();
const edgeContextHistory = new Map<string, A2AMessage[]>();
let edgeCachedSnapshot: DndTableSnapshot | null = null;

function rememberEdgeTask(task: A2ATask) {
  if (edgeTaskMemory.has(task.id)) {
    edgeTaskMemory.delete(task.id);
  } else if (edgeTaskMemory.size >= 80) {
    const oldest = edgeTaskMemory.keys().next().value;
    if (oldest) edgeTaskMemory.delete(oldest);
  }
  edgeTaskMemory.set(task.id, task);
}

function rememberEdgeContextTurn(contextId: string, userMsg: A2AMessage, agentMsg: A2AMessage) {
  const prev = edgeContextHistory.get(contextId) || [];
  if (edgeContextHistory.has(contextId)) {
    edgeContextHistory.delete(contextId);
  } else if (edgeContextHistory.size >= 60) {
    const oldest = edgeContextHistory.keys().next().value;
    if (oldest) edgeContextHistory.delete(oldest);
  }
  edgeContextHistory.set(contextId, [...prev, userMsg, agentMsg].slice(-12));
}

export function setEdgeCachedSnapshot(snapshot: DndTableSnapshot) {
  edgeCachedSnapshot = snapshot;
}

export function getEdgeCachedSnapshot(): DndTableSnapshot | null {
  return edgeCachedSnapshot;
}

function corsHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, A2A-Version, X-A2A-Extensions',
    ...extra,
  };
}

function edgeJson(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(extraHeaders),
    },
  });
}

function extractTextFromParts(parts: A2APart[] = []): string {
  return parts
    .map((p) => ('text' in p && typeof p.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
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
      if (kindName === 'prepare_check') return { type: 'prepare_check', payload: rawPayload as any };
      if (kindName === 'trigger_roll') return { type: 'trigger_roll', payload: rawPayload as any };
      if (kindName === 'update_scene') return { type: 'update_scene', payload: rawPayload as any };
      if (kindName === 'lookup_srd_rule') {
        return { type: 'lookup_srd_rule', payload: { query: String(rawPayload.query || '') } };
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
            diceType: diceMatch[2].toLowerCase() as any,
          }
        : {},
    };
  }
  if (/\b(set\s*dc|dc\s*\d+|prepare\s*check)\b/i.test(text)) {
    const dcMatch = text.match(/dc\s*(\d+)/i);
    const matchedSkill = resolveDndSkill(text);
    return {
      type: 'prepare_check',
      payload: {
        ...(matchedSkill ? { checkLabel: matchedSkill.nameEn } : {}),
        ...(dcMatch ? { dcValue: Math.min(40, Math.max(2, parseInt(dcMatch[1], 10))), dcEnabled: true } : {}),
      },
    };
  }
  return { type: 'get_context' };
}

function executeDeterministicAction(
  action: InternalAgentAction,
  currentSnapshot: DndTableSnapshot | null
): {
  summaryText: string;
  structuredData: Record<string, unknown>;
} {
  switch (action.type) {
    case 'prepare_check':
      return {
        summaryText: 'Prepared check configuration ready for tabletop.',
        structuredData: {
          action: 'prepare_check',
          appliedConfig: action.payload,
          skillMetadata: action.payload.checkLabel ? resolveDndSkill(action.payload.checkLabel) : null,
          tableSnapshot: currentSnapshot,
        },
      };
    case 'trigger_roll':
      return {
        summaryText: 'Dice roll request prepared for Arcane Dice 3D stage.',
        structuredData: {
          action: 'trigger_roll',
          rollParams: action.payload || {},
          tableSnapshot: currentSnapshot,
        },
      };
    case 'update_scene': {
      const base = currentSnapshot?.campaignState || createDefaultCampaignState();
      const updated = mergeCampaignState(base, action.payload);
      if (edgeCachedSnapshot) {
        edgeCachedSnapshot = { ...edgeCachedSnapshot, campaignState: updated, updatedAt: updated.updatedAt };
      }
      return {
        summaryText: `Shared scene state updated: ${updated.location} (${updated.sceneTone}).`,
        structuredData: {
          action: 'update_scene',
          campaignState: updated,
        },
      };
    }
    case 'lookup_srd_rule': {
      const entries = lookupSrdRules(action.payload.query);
      return {
        summaryText: entries.map((e) => `${e.title}: ${e.summaryEn}`).join('\n'),
        structuredData: {
          query: action.payload.query,
          matchedSkill: resolveDndSkill(action.payload.query),
          matches: entries,
        },
      };
    }
    case 'spawn_pin': {
      return {
        summaryText: `Battlemap pin prepared: ${action.payload.title}`,
        structuredData: {
          action: 'spawn_pin',
          spawnedPin: action.payload,
          tableSnapshot: currentSnapshot,
        },
      };
    }
    case 'get_context':
    default:
      return {
        summaryText: currentSnapshot
          ? `Tabletop ready: ${currentSnapshot.checkLabel} (${currentSnapshot.dcEnabled ? `DC ${currentSnapshot.dcValue}` : 'Free Roll'}), active die ${currentSnapshot.activeDice}.`
          : 'Arcane Dice & Arcane Table Actors are online at Cloudflare Edge.',
        structuredData: {
          provider: 'arcane-dice-edge-a2a',
          tableSnapshot: currentSnapshot,
        },
      };
  }
}

async function generateWithGeminiRest(params: {
  apiKey: string;
  systemInstruction: string;
  userPrompt: string;
}): Promise<{ rawText: string; providerUsed: string }> {
  const attempts: Array<{
    id: string;
    includeThinking: boolean;
    jsonMime: boolean;
    timeoutMs: number;
    delayMs: number;
  }> = [
    { id: 'gemini-4-hydrogen', includeThinking: true, jsonMime: true, timeoutMs: 12000, delayMs: 0 },
    { id: 'gemini-3.5-flash-lite', includeThinking: false, jsonMime: true, timeoutMs: 15000, delayMs: 120 },
    { id: 'gemini-3.5-flash-lite', includeThinking: false, jsonMime: false, timeoutMs: 16000, delayMs: 450 },
  ];

  let lastError = 'Gemini upstream error';

  const jsonContract = `\n\nRespond ONLY with valid JSON containing: replyText (string), requiresPlayerRoll (boolean), checkConfig (object with checkLabel, dcValue, advantageMode or omit), sceneUpdate (object or omit), choices (array of up to 3 objects with id, label, hint, skill, dc, tone, sceneBeat), mapHooks (array of up to 2 objects with title, category, notes, gmOnly).`;

  for (let i = 0; i < attempts.length; i++) {
    const model = attempts[i];
    if (i > 0 && model.delayMs > 0) {
      await new Promise((r) => setTimeout(r, model.delayMs));
    }
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model.id}:generateContent`;
    try {
      const generationConfig: Record<string, unknown> = {};
      if (model.jsonMime) {
        generationConfig.responseMimeType = 'application/json';
      }
      if (model.includeThinking) {
        generationConfig.responseJsonSchema = IKOL_CO_DM_RESPONSE_JSON_SCHEMA;
        generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
          'User-Agent': 'aistudio-build',
        },
        signal: AbortSignal.timeout(model.timeoutMs),
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: model.includeThinking
                  ? params.systemInstruction
                  : params.systemInstruction + jsonContract,
              },
            ],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: params.userPrompt }],
            },
          ],
          generationConfig,
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        lastError = `Gemini upstream error (${res.status}): ${errText.slice(0, 220)}`;
        if (
          res.status === 400 ||
          res.status === 404 ||
          res.status === 408 ||
          res.status === 429 ||
          res.status >= 500
        ) {
          continue;
        }
        throw new Error(lastError);
      }

      const payload = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText = (payload.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || '')
        .join('')
        .trim();
      if (rawText) {
        return { rawText, providerUsed: model.id };
      }
      lastError = 'Gemini returned an empty Co-DM response.';
    } catch (err: any) {
      lastError = err?.message || `Gemini request failed for ${model.id}`;
      // Fail over to the next Gemini attempt on transient network/timeout errors
    }
  }

  throw new Error(lastError);
}

async function generateWithCloudflareWorkersAi(params: {
  ai: EdgeAiBinding;
  systemInstruction: string;
  userPrompt: string;
}): Promise<{ rawText: string; providerUsed: string }> {
  const jsonContractReminder = `\n\nRespond ONLY with valid JSON matching keys: replyText (string), requiresPlayerRoll (boolean), checkConfig (object or null), sceneUpdate (object or null), choices (array of up to 3 objects), mapHooks (array of up to 2 objects). No markdown fences.`;

  const messages = [
    { role: 'system', content: params.systemInstruction + jsonContractReminder },
    { role: 'user', content: params.userPrompt },
  ];

  const models = [
    '@cf/google/gemma-3-12b-it',
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    '@cf/qwen/qwen2.5-72b-instruct',
    '@cf/meta/llama-3.1-8b-instruct-fast',
  ];
  let lastError = 'Workers AI unavailable';

  for (const model of models) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const output = (await Promise.race([
        params.ai.run(model, {
          messages,
          max_tokens: 900,
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Workers AI ${model} timed out`)), 15000);
        }),
      ])) as Record<string, unknown> | string | null;

      let text = '';
      if (typeof output === 'string') {
        text = output;
      } else if (output && typeof output === 'object') {
        const resp = (output as any).response;
        if (typeof resp === 'string') {
          text = resp;
        } else if (resp && typeof resp === 'object') {
          text = JSON.stringify(resp);
        } else if (typeof (output as any)?.choices?.[0]?.message?.content === 'string') {
          text = (output as any).choices[0].message.content;
        }
      }

      if (text && text.trim()) {
        return { rawText: text.trim(), providerUsed: model };
      }
    } catch (err: any) {
      lastError = err?.message || `Workers AI failed for ${model}`;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  throw new Error(lastError);
}

async function runEdgeIkolCoDmTurn(
  message: A2AMessage,
  env: EdgeA2AEnv,
  latestSnapshot: DndTableSnapshot | null
): Promise<A2ATask> {
  const taskId = message.taskId || crypto.randomUUID();
  const contextId = message.contextId || crypto.randomUUID();
  const existing = edgeTaskMemory.get(taskId);
  const queryText = extractTextFromParts(message.parts) || 'ادامه صحنه فعلی را پیشنهاد بده.';

  let incomingSnapshot: DndTableSnapshot | null = latestSnapshot;
  let resumedRollSummary: string | undefined;

  for (const part of message.parts || []) {
    if ('data' in part && part.data && typeof part.data === 'object') {
      const dataObj = part.data as Record<string, unknown>;
      if (dataObj.schema === 'arcane-dice.dnd-story-context.v1') {
        const ctxPayload = dataObj as unknown as DndStoryContextPayload;
        if (ctxPayload.tableSnapshot) {
          incomingSnapshot = ctxPayload.tableSnapshot;
          edgeCachedSnapshot = ctxPayload.tableSnapshot;
        }
      } else if (dataObj.schema === 'arcane-dice.hitl-roll-resume.v1') {
        if (dataObj.tableSnapshot && typeof dataObj.tableSnapshot === 'object') {
          incomingSnapshot = dataObj.tableSnapshot as DndTableSnapshot;
          edgeCachedSnapshot = incomingSnapshot;
        }
        resumedRollSummary = queryText;
      }
    }
  }

  const meta = (message.metadata || {}) as Record<string, unknown>;
  const mode = inferIkolMode(message, queryText);
  const preferredLanguage = detectPreferredLanguage(message, queryText);
  const domain =
    typeof meta.domain === 'string'
      ? (meta.domain as DndQuestionDomain)
      : mode === 'npc_voice'
      ? 'npc_roleplay'
      : mode === 'table_ruling'
      ? 'rules'
      : 'storytelling';

  const storedHistory = existing?.history?.length
    ? existing.history
    : edgeContextHistory.get(contextId) || [];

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

  let modelResult: { rawText: string; providerUsed: string } | null = null;
  const providerErrors: string[] = [];

  if (env.GEMINI_API_KEY?.trim()) {
    try {
      modelResult = await generateWithGeminiRest({
        apiKey: env.GEMINI_API_KEY.trim(),
        systemInstruction,
        userPrompt,
      });
    } catch (geminiErr: any) {
      providerErrors.push(geminiErr?.message || 'Gemini upstream error');
    }
  }

  if (!modelResult && env.AI) {
    try {
      modelResult = await generateWithCloudflareWorkersAi({
        ai: env.AI,
        systemInstruction,
        userPrompt,
      });
    } catch (aiErr: any) {
      providerErrors.push(aiErr?.message || 'Workers AI error');
    }
  }

  if (!modelResult && env.IKOL_AI) {
    const sharedSecret =
      env.IKOL_AI_SHARED_SECRET?.trim() || env.ARCANE_AI_SHARED_SECRET?.trim();
    if (sharedSecret) {
      try {
        const bridgeResponse = await env.IKOL_AI.fetch(
          new Request('https://ikol.internal/internal/arcane/generate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sharedSecret}`,
              'X-Arcane-Secret': sharedSecret,
            },
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify({
              systemInstruction,
              userPrompt,
              prompt: userPrompt,
              userQuery: queryText,
              mode,
              domain,
              preferredLanguage,
              responseJsonSchema: IKOL_CO_DM_RESPONSE_JSON_SCHEMA,
            }),
          })
        );
        const bridgeBody = (await bridgeResponse.json().catch(() => ({}))) as {
          text?: string;
          rawText?: string;
          replyText?: string;
          provider?: string;
          providerUsed?: string;
          error?: string;
          data?: { text?: string; rawText?: string; replyText?: string; providerUsed?: string };
          result?: { text?: string; rawText?: string; replyText?: string; providerUsed?: string };
        };
        const candidateObj =
          typeof bridgeBody.replyText === 'string' && bridgeBody.replyText.trim()
            ? bridgeBody
            : bridgeBody.data && typeof bridgeBody.data.replyText === 'string' && bridgeBody.data.replyText.trim()
            ? bridgeBody.data
            : bridgeBody.result && typeof bridgeBody.result.replyText === 'string' && bridgeBody.result.replyText.trim()
            ? bridgeBody.result
            : null;
        const extractedText = candidateObj
          ? JSON.stringify(candidateObj)
          : bridgeBody.rawText ||
            bridgeBody.text ||
            bridgeBody.data?.rawText ||
            bridgeBody.data?.text ||
            bridgeBody.result?.rawText ||
            bridgeBody.result?.text ||
            '';
        if (!bridgeResponse.ok || !extractedText.trim()) {
          providerErrors.push(
            bridgeBody.error || `Ikol provider bridge returned HTTP ${bridgeResponse.status}`
          );
        } else {
          modelResult = {
            rawText: extractedText.trim(),
            providerUsed: `ikol:${
              bridgeBody.providerUsed ||
              bridgeBody.provider ||
              bridgeBody.data?.providerUsed ||
              bridgeBody.result?.providerUsed ||
              'fallback'
            }`,
          };
        }
      } catch (bridgeErr: any) {
        providerErrors.push(bridgeErr?.message || 'IKOL_AI service binding request failed');
      }
    }

    // Secondary IKOL_AI A2A RPC failover (works even if shared secret is unset or /internal/arcane/generate failed)
    if (!modelResult) {
      try {
        const a2aBridgeRes = await env.IKOL_AI.fetch(
          new Request('https://ikol.internal/a2a', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'A2A-Version': '1.0',
            },
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: taskId,
              method: 'message/send',
              params: {
                message: {
                  ...message,
                  taskId,
                  contextId,
                  metadata: {
                    ...(message.metadata || {}),
                    targetAgent: 'ikol',
                    coDmMode: mode,
                    preferredLanguage,
                    domain,
                    bypassArcaneForward: true,
                  },
                },
                configuration: {
                  acceptedOutputModes: ['text/plain', 'application/json'],
                  blocking: true,
                },
              },
            }),
          })
        );
        const a2aBody = (await a2aBridgeRes.json().catch(() => ({}))) as {
          error?: { message?: string };
          result?: A2ATask;
        };
        const resultParts: A2APart[] = [
          ...(a2aBody.result?.status?.message?.parts || []),
          ...(a2aBody.result?.artifacts?.flatMap((a) => a.parts || []) || []),
        ];
        const a2aText = extractTextFromParts(resultParts);
        if (a2aBridgeRes.ok && !a2aBody.error && a2aText.trim()) {
          modelResult = {
            rawText: a2aText.trim(),
            providerUsed: 'ikol:a2a-service-binding',
          };
        } else {
          providerErrors.push(
            a2aBody.error?.message || `IKOL_AI /a2a returned HTTP ${a2aBridgeRes.status}`
          );
        }
      } catch (a2aErr: any) {
        providerErrors.push(a2aErr?.message || 'IKOL_AI /a2a binding failed');
      }
    }
  }

  if (!modelResult) {
    throw new Error(
      providerErrors.length > 0
        ? providerErrors.join(' | ')
        : 'No AI provider is configured on Cloudflare Worker (bind Workers AI "[ai]", set GEMINI_API_KEY, or bind IKOL_AI with shared secret).'
    );
  }

  const structured = parseIkolModelOutput(modelResult.rawText);

  if (structured.sceneUpdate && edgeCachedSnapshot) {
    const baseScene = edgeCachedSnapshot.campaignState || createDefaultCampaignState();
    const updated = mergeCampaignState(baseScene, structured.sceneUpdate);
    edgeCachedSnapshot = { ...edgeCachedSnapshot, campaignState: updated, updatedAt: updated.updatedAt };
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
        providerUsed: modelResult.providerUsed,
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

  const combinedHistory = [...storedHistory, message, responseMessage].slice(-16);
  const task: A2ATask = {
    id: taskId,
    contextId,
    status: {
      state: structured.requiresPlayerRoll ? 'input-required' : 'completed',
      message: responseMessage,
      timestamp: new Date().toISOString(),
    },
    artifacts: [artifact],
    history: combinedHistory,
    metadata: {
      handledBy: 'ikol-codm-edge',
      mode,
      providerUsed: modelResult.providerUsed,
    },
  };

  rememberEdgeTask(task);
  rememberEdgeContextTurn(contextId, message, responseMessage);
  return task;
}

function validateHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed;
  } catch {
    return null;
  }
}

function buildAuthHeaders(authToken?: string): Record<string, string> {
  if (authToken && authToken.trim()) {
    return {
      Authorization: authToken.trim().startsWith('Bearer ')
        ? authToken.trim()
        : `Bearer ${authToken.trim()}`,
    };
  }
  return {};
}

export async function handleEdgeA2ARequest(
  request: Request,
  env: EdgeA2AEnv,
  latestSnapshot: DndTableSnapshot | null
): Promise<Response> {
  const url = new URL(request.url);
  const rpc = (await request.json().catch(() => null)) as A2AJsonRpcRequest<any> | null;
  const rpcId = rpc?.id ?? null;

  if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
    return edgeJson(
      { jsonrpc: '2.0', id: rpcId, error: { code: -32600, message: 'Invalid JSON-RPC 2.0 Request' } },
      400
    );
  }

  if (
    rpc.method === 'message/send' ||
    rpc.method === 'tasks/send' ||
    rpc.method === 'SendMessage'
  ) {
    const message = rpc.params?.message as A2AMessage | undefined;
    if (!message || !Array.isArray(message.parts)) {
      return edgeJson(
        { jsonrpc: '2.0', id: rpcId, error: { code: -32602, message: 'Missing params.message with parts array' } },
        400
      );
    }
    try {
      let task: A2ATask;
      if (isConversationalCoDmMessage(message)) {
        task = await runEdgeIkolCoDmTurn(message, env, latestSnapshot);
      } else {
        const taskId = message.taskId || crypto.randomUUID();
        const contextId = message.contextId || crypto.randomUUID();
        const action = extractActionFromMessage(message);
        const { summaryText, structuredData } = executeDeterministicAction(action, latestSnapshot);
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
        task = {
          id: taskId,
          contextId,
          status: { state: 'completed', message: responseMessage, timestamp: new Date().toISOString() },
          artifacts: [
            {
              artifactId: `artifact_${taskId}`,
              name: `internal_agent_${action.type}`,
              parts: responseMessage.parts,
              index: 0,
              lastChunk: true,
            },
          ],
        };
        rememberEdgeTask(task);
      }
      return edgeJson({ jsonrpc: '2.0', id: rpcId, result: task });
    } catch (err: any) {
      return edgeJson(
        { jsonrpc: '2.0', id: rpcId, error: { code: -32000, message: err?.message || 'Ikol Edge failed' } },
        500
      );
    }
  }

  if (
    rpc.method === 'message/stream' ||
    rpc.method === 'tasks/sendSubscribe' ||
    rpc.method === 'SendStreamingMessage'
  ) {
    const message = rpc.params?.message as A2AMessage | undefined;
    if (!message || !Array.isArray(message.parts)) {
      return edgeJson(
        { jsonrpc: '2.0', id: rpcId, error: { code: -32602, message: 'Missing params.message with parts array' } },
        400
      );
    }

    const encoder = new TextEncoder();
    const prelimTaskId = message.taskId || crypto.randomUUID();
    const prelimContextId = message.contextId || crypto.randomUUID();

    const stream = new ReadableStream({
      async start(controller) {
        let closed = false;
        const sendEvt = (payload: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
          } catch {
            closed = true;
          }
        };

        const workingEvent: A2ATaskStatusUpdateEvent = {
          kind: 'status-update',
          taskId: prelimTaskId,
          contextId: prelimContextId,
          status: { state: 'working', timestamp: new Date().toISOString() },
          final: false,
        };
        sendEvt({ jsonrpc: '2.0', id: rpcId, result: workingEvent });

        try {
          let completedTask: A2ATask;
          if (isConversationalCoDmMessage(message)) {
            completedTask = await runEdgeIkolCoDmTurn(
              { ...message, taskId: prelimTaskId, contextId: prelimContextId },
              env,
              latestSnapshot
            );
          } else {
            const action = extractActionFromMessage(message);
            const { summaryText, structuredData } = executeDeterministicAction(action, latestSnapshot);
            const responseMessage: A2AMessage = {
              messageId: crypto.randomUUID(),
              contextId: prelimContextId,
              taskId: prelimTaskId,
              role: 'agent',
              parts: [
                { kind: 'text', text: summaryText, mediaType: 'text/plain' },
                { kind: 'data', data: structuredData, mediaType: DND_CONTEXT_MIME },
              ],
            };
            completedTask = {
              id: prelimTaskId,
              contextId: prelimContextId,
              status: { state: 'completed', message: responseMessage, timestamp: new Date().toISOString() },
              artifacts: [
                {
                  artifactId: `artifact_${prelimTaskId}`,
                  name: `internal_agent_${action.type}`,
                  parts: responseMessage.parts,
                  index: 0,
                  lastChunk: true,
                },
              ],
            };
            rememberEdgeTask(completedTask);
          }

          if (completedTask.artifacts?.[0]) {
            const artifactEvent: A2ATaskArtifactUpdateEvent = {
              kind: 'artifact-update',
              taskId: completedTask.id,
              contextId: completedTask.contextId,
              artifact: completedTask.artifacts[0],
              append: false,
              lastChunk: true,
            };
            sendEvt({ jsonrpc: '2.0', id: rpcId, result: artifactEvent });
          }

          const finalEvent: A2ATaskStatusUpdateEvent = {
            kind: 'status-update',
            taskId: completedTask.id,
            contextId: completedTask.contextId,
            status: completedTask.status,
            final: true,
          };
          sendEvt({ jsonrpc: '2.0', id: rpcId, result: finalEvent });
        } catch (err: any) {
          sendEvt({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32000, message: err?.message || 'Ikol Edge stream failed' },
          });
        } finally {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // Stream already closed by peer
            }
          }
        }
      },
      cancel() {
        // Peer disconnected cleanly
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        ...corsHeaders(),
      },
    });
  }

  if (rpc.method === 'tasks/get') {
    const taskId = rpc.params?.id || rpc.params?.taskId;
    if (!taskId || typeof taskId !== 'string') {
      return edgeJson(
        { jsonrpc: '2.0', id: rpcId, error: { code: -32602, message: 'Missing params.taskId' } },
        400
      );
    }
    const task = edgeTaskMemory.get(taskId);
    if (!task) {
      return edgeJson(
        { jsonrpc: '2.0', id: rpcId, error: { code: -32001, message: `Task not found: ${taskId}` } },
        404
      );
    }
    return edgeJson({ jsonrpc: '2.0', id: rpcId, result: task });
  }

  if (rpc.method === 'tasks/list') {
    const contextId = typeof rpc.params?.contextId === 'string' ? rpc.params.contextId : null;
    const tasks = Array.from(edgeTaskMemory.values()).filter((t) =>
      contextId ? t.contextId === contextId : true
    );
    return edgeJson({ jsonrpc: '2.0', id: rpcId, result: { tasks } });
  }

  if (rpc.method === 'tasks/cancel') {
    const taskId = rpc.params?.id || rpc.params?.taskId;
    const task = typeof taskId === 'string' ? edgeTaskMemory.get(taskId) : undefined;
    if (!task) {
      return edgeJson(
        { jsonrpc: '2.0', id: rpcId, error: { code: -32001, message: `Task not found: ${String(taskId || '')}` } },
        404
      );
    }
    const canceled: A2ATask = {
      ...task,
      status: { state: 'canceled', timestamp: new Date().toISOString() },
    };
    rememberEdgeTask(canceled);
    return edgeJson({ jsonrpc: '2.0', id: rpcId, result: canceled });
  }

  if (rpc.method === 'agent/authenticatedExtendedCard') {
    return edgeJson({ jsonrpc: '2.0', id: rpcId, result: buildArcaneDiceAgentCard(url.origin) });
  }

  return edgeJson(
    { jsonrpc: '2.0', id: rpcId, error: { code: -32601, message: `Method not found: ${rpc.method}` } },
    404
  );
}

export async function handleEdgeEquolProxy(
  pathname: string,
  request: Request
): Promise<Response | null> {
  if (pathname === '/api/a2a/equol/discover' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      baseUrl?: string;
      authToken?: string;
    };
    const parsed = body.baseUrl ? validateHttpUrl(body.baseUrl) : null;
    if (!parsed) {
      return edgeJson({ error: 'Valid http(s) baseUrl is required to discover Agent Card.' }, 400);
    }

    const cleanBase = parsed.toString().replace(/\/$/, '');
    const candidates = cleanBase.endsWith('.json')
      ? [cleanBase]
      : [`${cleanBase}/.well-known/agent-card.json`, `${cleanBase}/.well-known/agent.json`];
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...buildAuthHeaders(body.authToken),
    };

    let lastError = 'No reachable A2A Agent Card endpoint found.';
    for (const target of candidates) {
      try {
        const upstream = await fetch(target, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(10000),
        });
        if (!upstream.ok) {
          lastError = `${target} responded with HTTP ${upstream.status}`;
          continue;
        }
        const card = await upstream.json();
        return edgeJson({ card, discoveredAt: target });
      } catch (err: any) {
        lastError = err?.message || `Failed to reach ${target}`;
      }
    }
    return edgeJson({ error: lastError }, 502);
  }

  if (pathname === '/api/a2a/equol/send' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      endpointUrl?: string;
      authToken?: string;
      payload?: unknown;
    };
    const parsed = body.endpointUrl ? validateHttpUrl(body.endpointUrl) : null;
    if (!parsed || !body.payload) {
      return edgeJson({ error: 'Valid endpointUrl and JSON-RPC payload are required.' }, 400);
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'A2A-Version': '1.0',
          ...buildAuthHeaders(body.authToken),
        },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify(body.payload),
      });
      const text = await upstream.text();
      try {
        return edgeJson(JSON.parse(text), upstream.status);
      } catch {
        return edgeJson({ raw: text }, upstream.status);
      }
    } catch (err: any) {
      return edgeJson({ error: err?.message || 'Failed to contact external A2A endpoint.' }, 502);
    }
  }

  if (pathname === '/api/a2a/equol/stream' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      endpointUrl?: string;
      authToken?: string;
      payload?: unknown;
    };
    const parsed = body.endpointUrl ? validateHttpUrl(body.endpointUrl) : null;
    if (!parsed || !body.payload) {
      return edgeJson({ error: 'Valid endpointUrl and JSON-RPC payload are required.' }, 400);
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
          'A2A-Version': '1.0',
          ...buildAuthHeaders(body.authToken),
        },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify(body.payload),
      });

      if (!upstream.ok) {
        const errBody = await upstream.text().catch(() => '');
        return edgeJson(
          { error: errBody || `Streaming endpoint returned HTTP ${upstream.status}` },
          upstream.status
        );
      }

      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.includes('text/event-stream')) {
        const rawText = await upstream.text();
        let sseData = rawText;
        try {
          sseData = JSON.stringify(JSON.parse(rawText));
        } catch {
          sseData = JSON.stringify({ raw: rawText });
        }
        return new Response(`data: ${sseData}\n\n`, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            ...corsHeaders(),
          },
        });
      }

      return new Response(upstream.body, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          ...corsHeaders(),
        },
      });
    } catch (err: any) {
      return edgeJson({ error: err?.message || 'Failed to stream from external A2A endpoint.' }, 502);
    }
  }

  if (pathname === '/api/a2a/equol/tasks/get' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      endpointUrl?: string;
      authToken?: string;
      taskId?: string;
    };
    const parsed = body.endpointUrl ? validateHttpUrl(body.endpointUrl) : null;
    if (!parsed || !body.taskId) {
      return edgeJson({ error: 'Valid endpointUrl and taskId are required.' }, 400);
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'A2A-Version': '1.0',
          ...buildAuthHeaders(body.authToken),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: crypto.randomUUID(),
          method: 'tasks/get',
          params: { taskId: body.taskId, id: body.taskId },
        }),
      });
      const json = await upstream.json();
      return edgeJson(json, upstream.status);
    } catch (err: any) {
      return edgeJson({ error: err?.message || 'Failed to poll external A2A task.' }, 502);
    }
  }

  return null;
}
