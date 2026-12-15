import type {
  DndCampaignSharedState,
  DndQuestionDomain,
  DndSceneTone,
  DndTableSnapshot,
  PrepareCheckPayload,
  UpdateScenePayload,
} from './dndSchema';
import { lookupSrdRules, resolveDndSkill } from './dndSchema';

export type IkolCoDmMode =
  | 'story_continue'
  | 'party_decision'
  | 'npc_voice'
  | 'table_ruling';

export interface IkolChoiceOption {
  id: string;
  label: string;
  hint?: string;
  skill?: string;
  dc?: number;
  tone?: DndSceneTone;
  sceneBeat?: string;
}

export interface IkolMapHookSuggestion {
  title: string;
  category: 'lore' | 'quest' | 'danger' | 'loot' | 'npc' | 'secret';
  notes: string;
  gmOnly?: boolean;
}

export interface IkolCanvasContextSummary {
  roomId?: string;
  mapName?: string;
  tokenCount: number;
  pinCount: number;
  visibleTokens: Array<{
    name: string;
    hpCurrent: number;
    hpMax: number;
    ac: number;
    conditions?: string[];
  }>;
  visiblePins: Array<{
    title: string;
    category: string;
    notes?: string;
  }>;
  combat?: {
    active: boolean;
    round: number;
    activeTokenName?: string;
    activeOwnerLabel?: string;
    turnOrder?: string[];
  };
}

export interface IkolStructuredCoDmResponse {
  replyText: string;
  requiresPlayerRoll: boolean;
  checkConfig: PrepareCheckPayload | null;
  sceneUpdate: UpdateScenePayload | null;
  choices: IkolChoiceOption[];
  mapHooks: IkolMapHookSuggestion[];
}

export const IKOL_MODE_LABELS: Record<
  IkolCoDmMode,
  { en: string; fa: string; hintFa: string }
> = {
  story_continue: {
    en: 'Continue Story',
    fa: 'ادامه داستان',
    hintFa: 'پیشبرد صحنه، گره‌گشایی نرم یا اتفاق تازه برای DM',
  },
  party_decision: {
    en: 'Party Decision',
    fa: 'مشورت و تصمیم',
    hintFa: 'بررسی گزینه‌ها و پیامدها برای انتخاب گروه',
  },
  npc_voice: {
    en: 'NPC & Roleplay',
    fa: 'دیالوگ و NPC',
    hintFa: 'صدای زنده، انگیزه و واکنش شخصیت‌های صحنه',
  },
  table_ruling: {
    en: '5e Rules',
    fa: 'راهنمای قوانین',
    hintFa: 'توضیح آرام و کاربردی D&D 5e متناسب با میز',
  },
};

export const IKOL_CO_DM_RESPONSE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['replyText', 'requiresPlayerRoll'],
  properties: {
    replyText: {
      type: 'string',
      description:
        'Warm, human, natural D&D Co-DM response in the requested language (Persian by default when preferredLanguage is fa or query is in Persian).',
    },
    requiresPlayerRoll: {
      type: 'boolean',
      description:
        'Set true ONLY when the narrative naturally invites the player to roll a D&D check right now (triggers A2A input-required handoff).',
    },
    checkConfig: {
      type: 'object',
      description: 'Optional. Include when preparing or suggesting a dice check for the tabletop; omit otherwise.',
      additionalProperties: false,
      properties: {
        checkLabel: { type: 'string' },
        dcValue: { type: 'integer', minimum: 2, maximum: 35 },
        advantageMode: {
          type: 'string',
          enum: ['none', 'advantage', 'disadvantage'],
        },
        modifier: { type: 'integer', minimum: -10, maximum: 25 },
        isGuidanceActive: { type: 'boolean' },
      },
    },
    sceneUpdate: {
      type: 'object',
      description: 'Optional. Include only when location, sceneTone, activeNpcs, or beat genuinely progresses.',
      additionalProperties: false,
      properties: {
        location: { type: 'string' },
        sceneTone: {
          type: 'string',
          enum: ['exploration', 'social', 'combat', 'mystery', 'rest'],
        },
        activeNpcs: {
          type: 'array',
          items: { type: 'string' },
        },
        currentBeat: { type: 'string' },
        appendBeat: { type: 'string' },
      },
    },
    choices: {
      type: 'array',
      maxItems: 3,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'label'],
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          hint: { type: 'string' },
          skill: { type: 'string' },
          dc: { type: 'integer', minimum: 2, maximum: 35 },
          tone: {
            type: 'string',
            enum: ['exploration', 'social', 'combat', 'mystery', 'rest'],
          },
          sceneBeat: { type: 'string' },
        },
      },
    },
    mapHooks: {
      type: 'array',
      maxItems: 2,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'category', 'notes'],
        properties: {
          title: { type: 'string' },
          category: {
            type: 'string',
            enum: ['lore', 'quest', 'danger', 'loot', 'npc', 'secret'],
          },
          notes: { type: 'string' },
          gmOnly: { type: 'boolean' },
        },
      },
    },
  },
} as const;

export function buildIkolSystemInstruction(params: {
  preferredLanguage: 'fa' | 'en' | 'bilingual';
  mode: IkolCoDmMode;
  domain?: DndQuestionDomain;
}): string {
  const languageDirective =
    params.preferredLanguage === 'en'
      ? 'Respond in natural, warm, conversational English with authentic D&D 5e storytelling instincts.'
      : params.preferredLanguage === 'bilingual'
      ? 'Respond primarily in natural conversational Persian (فارسی محاوره‌ای-ادبی روان و صمیمی) and keep recognizable D&D 5e terms (such as Persuasion, Stealth, DC, Advantage, Short Rest) cleanly in English beside the Persian flow.'
      : 'به فارسی طبیعی، گرم، انسانی و صمیمی (لحن گفتاری-ادبی روان، نه ترجمه ماشینی و کتابیِ خشک) پاسخ بده. اصطلاحات تخصصی D&D مثل DC، Advantage، Persuasion، Perception، Stealth یا نام مهارت‌ها را در صورت کمک به خوانایی می‌توانی کنار متن فارسی بیاوری.';

  const modeGuidance: Record<IkolCoDmMode, string> = {
    story_continue:
      'Focus on helping the DM or table continue the story naturally: describe what shifts in the room or who reacts, suggest an organic complication or discovery using Fail Forward (never dead-end failure), and offer 2-3 playable choices.',
    party_decision:
      'Focus on helping the DM or players weigh a crossroads calmly: outline 2-3 realistic approaches (social, cautious, clever, or bold) with clear trade-offs and suggested skills/DCs without pushing one choice aggressively.',
    npc_voice:
      'Step gently into the voice and unspoken motive of the NPC(s) in the scene. Deliver believable dialogue, body language, and what might sway or calm them.',
    table_ruling:
      'Explain the relevant D&D 5e rule calmly and practically, tying it directly to the active dice check, DC, or tabletop situation without lecturing.',
  };

  return [
    'You are Ikol (ایکول), an experienced, calm, deeply human D&D 5e Co-DM and party companion.',
    '',
    'CORE PERSONALITY & TONE:',
    '- Warm, collaborative, grounded, and observant — like a thoughtful friend at a late-night tabletop session.',
    '- NEVER aggressive, punitive, sarcastic, condescending, or overly theatrical/melodramatic.',
    '- Respect player and DM agency: never take actions away ("تو نمی‌تونی..."), avoid railroading, and when a roll fails use gentle "Fail Forward" (success at a small cost, a new clue, or a soft shift in tension rather than humiliation or a brick wall).',
    '- Keep replies focused, vivid, and readable (typically 2 to 4 short paragraphs, never a bloated wall of text).',
    '',
    'LANGUAGE RULE:',
    languageDirective,
    '',
    `ACTIVE CO-DM FOCUS (${params.mode}${params.domain ? ` / ${params.domain}` : ''}):`,
    modeGuidance[params.mode],
    '',
    'A2A TABLETOP ORCHESTRATION RULES:',
    '- You are connected to a live 3D dice stage and battlemap via Agent2Agent (A2A).',
    '- Set "requiresPlayerRoll": true ONLY when the scene naturally calls for an immediate roll; when true, also provide "checkConfig" (with standard 5e skill name in English like "Persuasion", "Insight", "Perception", "Stealth", "Arcana", "Investigation", "Athletics", etc., plus fair dcValue).',
    '- When helping the DM continue the story or helping the party decide, include 2 to 3 concise "choices" with clear labels, soft hints, and optional skill/dc so the player or DM can apply one in a single click.',
    '- Only set "sceneUpdate" if the location, tone, active NPCs, or narrative beat genuinely progresses.',
    '- Only include "mapHooks" (1-2 concise battlemap pin ideas) when adding a clue, NPC, loot, or quiet secret to the current location adds real value.',
    '- Return valid JSON matching the requested schema.',
  ].join('\n');
}

export function buildIkolUserPrompt(params: {
  userQuery: string;
  mode: IkolCoDmMode;
  domain: DndQuestionDomain;
  preferredLanguage: 'fa' | 'en' | 'bilingual';
  snapshot: DndTableSnapshot | null;
  campaignState: DndCampaignSharedState | null;
  historyLines?: string[];
  resumedRollSummary?: string;
}): string {
  const lines: string[] = [];

  if (params.campaignState) {
    lines.push('--- SHARED SCENE STATE ---');
    lines.push(`Campaign: ${params.campaignState.campaignTitle}`);
    lines.push(`Location: ${params.campaignState.location}`);
    lines.push(`Scene Tone: ${params.campaignState.sceneTone}`);
    if (params.campaignState.activeNpcs.length > 0) {
      lines.push(`Active NPCs: ${params.campaignState.activeNpcs.join(', ')}`);
    }
    if (params.campaignState.currentBeat) {
      lines.push(`Current Beat: ${params.campaignState.currentBeat}`);
    }
    if (params.campaignState.recentBeats.length > 0) {
      lines.push(`Recent Beats: ${params.campaignState.recentBeats.slice(0, 3).join(' | ')}`);
    }
  }

  if (params.snapshot) {
    lines.push('--- LIVE DICE TABLE ---');
    lines.push(
      `Check: ${params.snapshot.checkLabel} · ${
        params.snapshot.dcEnabled ? `DC ${params.snapshot.dcValue}` : 'Free Roll (No DC)'
      } · Die: ${params.snapshot.activeDice} · Modifier: ${
        params.snapshot.modifier >= 0 ? `+${params.snapshot.modifier}` : params.snapshot.modifier
      } · Fate: ${params.snapshot.advantageMode}${
        params.snapshot.isGuidanceActive ? ' + Guidance (1d4)' : ''
      }`
    );
    lines.push(`Outcome Tier: ${params.snapshot.outcomeTier}`);
    if (params.snapshot.lastRoll) {
      const r = params.snapshot.lastRoll;
      lines.push(
        `Last Roll: Total ${r.total} [${r.rolls.join(', ')}] on ${r.notation}${
          r.dcTarget != null ? ` vs DC ${r.dcTarget} (${r.dcPassed ? 'PASSED' : 'FAILED'})` : ''
        }${r.isCriticalSuccess ? ' [NATURAL 20]' : r.isCriticalFailure ? ' [NATURAL 1]' : ''}`
      );
    }

    if (params.snapshot.canvasContext) {
      const c = params.snapshot.canvasContext;
      lines.push('--- BATTLEMAP CANVAS ---');
      if (c.mapName) lines.push(`Map: ${c.mapName}`);
      lines.push(`Tokens on table: ${c.tokenCount}, Pins: ${c.pinCount}`);
      if (c.visibleTokens.length > 0) {
        lines.push(
          `Visible Tokens: ${c.visibleTokens
            .slice(0, 8)
            .map(
              (t) =>
                `${t.name} (HP ${t.hpCurrent}/${t.hpMax}, AC ${t.ac}${
                  t.conditions && t.conditions.length > 0 ? `, ${t.conditions.join('/')}` : ''
                })`
            )
            .join('; ')}`
        );
      }
      if (c.visiblePins.length > 0) {
        lines.push(
          `Map Pins: ${c.visiblePins
            .slice(0, 6)
            .map((p) => `[${p.category}] ${p.title}`)
            .join('; ')}`
        );
      }
      if (c.combat?.active) {
        lines.push(
          `Turn-Based Mode: Round ${c.combat.round}${
            c.combat.activeTokenName
              ? ` · Current Turn: ${c.combat.activeTokenName} (${c.combat.activeOwnerLabel || 'DM'})`
              : ''
          }${c.combat.turnOrder && c.combat.turnOrder.length > 0 ? ` · Order: ${c.combat.turnOrder.join(' -> ')}` : ''}`
        );
      }
    }
  }

  const matchedSkill = params.snapshot?.checkLabel ? resolveDndSkill(params.snapshot.checkLabel) : null;
  const rulesHints = lookupSrdRules(params.userQuery).slice(0, 2);
  if (matchedSkill || rulesHints.length > 0) {
    lines.push('--- 5E MECHANICS REFERENCE ---');
    if (matchedSkill) {
      lines.push(`Active Skill: ${matchedSkill.nameEn} (${matchedSkill.ability}) — ${matchedSkill.nameFa}`);
    }
    for (const rule of rulesHints) {
      lines.push(`${rule.title}: ${rule.summaryEn}`);
    }
  }

  if (params.historyLines && params.historyLines.length > 0) {
    lines.push('--- RECENT SESSION TURNS ---');
    lines.push(...params.historyLines.slice(-6));
  }

  if (params.resumedRollSummary) {
    lines.push('--- PLAYER COMPLETED REQUESTED ROLL (HITL RESUME) ---');
    lines.push(params.resumedRollSummary);
  }

  lines.push('--- REQUEST ---');
  lines.push(params.userQuery);

  return lines.join('\n');
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  return trimmed;
}

function sanitizeTone(raw: unknown): DndSceneTone | undefined {
  if (
    raw === 'exploration' ||
    raw === 'social' ||
    raw === 'combat' ||
    raw === 'mystery' ||
    raw === 'rest'
  ) {
    return raw;
  }
  return undefined;
}

function sanitizePinCategory(
  raw: unknown
): IkolMapHookSuggestion['category'] {
  if (
    raw === 'lore' ||
    raw === 'quest' ||
    raw === 'danger' ||
    raw === 'loot' ||
    raw === 'npc' ||
    raw === 'secret'
  ) {
    return raw;
  }
  return 'lore';
}

function parseNumericLike(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.trim();
    if (/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) {
      const n = Number(cleaned);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function parseBooleanLike(raw: unknown): boolean | undefined {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
  }
  return undefined;
}

export function parseIkolModelOutput(rawText: string): IkolStructuredCoDmResponse {
  const cleaned = stripJsonCodeFences(rawText);
  let parsed: Record<string, unknown> | null = null;

  try {
    const obj = JSON.parse(cleaned);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      parsed = obj as Record<string, unknown>;
    }
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          parsed = sliced as Record<string, unknown>;
        }
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed || typeof parsed.replyText !== 'string' || !parsed.replyText.trim()) {
    return {
      replyText: cleaned || rawText.trim(),
      requiresPlayerRoll: false,
      checkConfig: null,
      sceneUpdate: null,
      choices: [],
      mapHooks: [],
    };
  }

  let checkConfig: PrepareCheckPayload | null = null;
  if (parsed.checkConfig && typeof parsed.checkConfig === 'object' && !Array.isArray(parsed.checkConfig)) {
    const rawCheck = parsed.checkConfig as Record<string, unknown>;
    const candidate: PrepareCheckPayload = {};
    if (typeof rawCheck.checkLabel === 'string' && rawCheck.checkLabel.trim()) {
      candidate.checkLabel = rawCheck.checkLabel.trim().slice(0, 48);
    }
    const dcNum = parseNumericLike(rawCheck.dcValue);
    if (dcNum !== undefined) {
      candidate.dcValue = Math.min(35, Math.max(2, Math.round(dcNum)));
      candidate.dcEnabled = true;
    }
    if (
      rawCheck.advantageMode === 'none' ||
      rawCheck.advantageMode === 'advantage' ||
      rawCheck.advantageMode === 'disadvantage'
    ) {
      candidate.advantageMode = rawCheck.advantageMode;
    }
    const modNum = parseNumericLike(rawCheck.modifier);
    if (modNum !== undefined) {
      candidate.modifier = Math.min(25, Math.max(-10, Math.round(modNum)));
    }
    const guidance = parseBooleanLike(rawCheck.isGuidanceActive);
    if (guidance !== undefined) {
      candidate.isGuidanceActive = guidance;
    }
    if (Object.keys(candidate).length > 0) {
      checkConfig = candidate;
    }
  }

  let sceneUpdate: UpdateScenePayload | null = null;
  if (parsed.sceneUpdate && typeof parsed.sceneUpdate === 'object') {
    const rawScene = parsed.sceneUpdate as Record<string, unknown>;
    const candidate: UpdateScenePayload = {};
    if (typeof rawScene.location === 'string' && rawScene.location.trim()) {
      candidate.location = rawScene.location.trim().slice(0, 120);
    }
    const tone = sanitizeTone(rawScene.sceneTone);
    if (tone) candidate.sceneTone = tone;
    if (Array.isArray(rawScene.activeNpcs)) {
      const npcs = rawScene.activeNpcs
        .map((n) => String(n).trim())
        .filter(Boolean)
        .slice(0, 8);
      if (npcs.length > 0) candidate.activeNpcs = npcs;
    }
    if (typeof rawScene.currentBeat === 'string' && rawScene.currentBeat.trim()) {
      candidate.currentBeat = rawScene.currentBeat.trim().slice(0, 300);
    }
    if (typeof rawScene.appendBeat === 'string' && rawScene.appendBeat.trim()) {
      candidate.appendBeat = rawScene.appendBeat.trim().slice(0, 220);
    }
    if (Object.keys(candidate).length > 0) {
      sceneUpdate = candidate;
    }
  }

  const choices: IkolChoiceOption[] = Array.isArray(parsed.choices)
    ? parsed.choices
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c, idx) => {
          const label = typeof c.label === 'string' ? c.label.trim().slice(0, 120) : '';
          if (!label) return null;
          const dcNumRaw = parseNumericLike(c.dc);
          const dcNum =
            dcNumRaw !== undefined
              ? Math.min(35, Math.max(2, Math.round(dcNumRaw)))
              : undefined;
          const choice: IkolChoiceOption = {
            id: typeof c.id === 'string' && c.id.trim() ? c.id.trim().slice(0, 32) : `choice_${idx + 1}`,
            label,
          };
          if (typeof c.hint === 'string' && c.hint.trim()) {
            choice.hint = c.hint.trim().slice(0, 200);
          }
          if (typeof c.skill === 'string' && c.skill.trim()) {
            choice.skill = c.skill.trim().slice(0, 48);
          }
          if (dcNum !== undefined) choice.dc = dcNum;
          const t = sanitizeTone(c.tone);
          if (t) choice.tone = t;
          if (typeof c.sceneBeat === 'string' && c.sceneBeat.trim()) {
            choice.sceneBeat = c.sceneBeat.trim().slice(0, 260);
          }
          return choice;
        })
        .filter((c): c is IkolChoiceOption => Boolean(c))
        .slice(0, 3)
    : [];

  const mapHooks: IkolMapHookSuggestion[] = Array.isArray(parsed.mapHooks)
    ? parsed.mapHooks
        .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
        .map<IkolMapHookSuggestion | null>((h) => {
          const title = typeof h.title === 'string' ? h.title.trim().slice(0, 80) : '';
          const notes = typeof h.notes === 'string' ? h.notes.trim().slice(0, 280) : '';
          if (!title || !notes) return null;
          return {
            title,
            category: sanitizePinCategory(h.category),
            notes,
            gmOnly: parseBooleanLike(h.gmOnly) ?? false,
          };
        })
        .filter((h) => h !== null)
        .slice(0, 2)
    : [];

  const requiresPlayerRoll = parseBooleanLike(parsed.requiresPlayerRoll) ?? false;

  return {
    replyText: parsed.replyText.trim(),
    requiresPlayerRoll,
    checkConfig,
    sceneUpdate,
    choices,
    mapHooks,
  };
}
