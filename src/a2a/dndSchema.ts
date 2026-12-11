import type { DiceType, RollAttestation, RollResult } from '../gameLogic';
import type { A2AAgentCard, A2ADataPart, A2AMessage, A2ATask } from './types';
import type {
  IkolCanvasContextSummary,
  IkolChoiceOption,
  IkolCoDmMode,
  IkolMapHookSuggestion,
} from './ikolPersona';

export type {
  IkolCanvasContextSummary,
  IkolChoiceOption,
  IkolCoDmMode,
  IkolMapHookSuggestion,
};

export const DND_CONTEXT_MIME = 'application/vnd.arcane.dnd-context+json';
export const EQUOL_STORY_REQUEST_MIME = 'application/vnd.equol.dnd-story-request+json';
export const EQUOL_ROLL_RESULT_MIME = 'application/vnd.arcane.roll-result+json';

export const EXT_SHARED_CAMPAIGN_STATE_URI = 'urn:arcane-dice:ext:shared-campaign-state:v1';
export const EXT_ATTESTED_DICE_ROLL_URI = 'urn:arcane-dice:ext:attested-dice-roll:v1';
export const EXT_HITL_CHECK_PROMPT_URI = 'urn:arcane-dice:ext:hitl-check-prompt:v1';

export type DndRollOutcomeTier =
  | 'idle'
  | 'rolling'
  | 'critical_success'
  | 'success'
  | 'failure'
  | 'critical_failure';

export type DndQuestionDomain =
  | 'rules'
  | 'storytelling'
  | 'combat'
  | 'npc_roleplay'
  | 'world_lore'
  | 'encounter_design';

export type DndSceneTone = 'exploration' | 'social' | 'combat' | 'mystery' | 'rest';

export type DndAbilityKey = 'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA';

export interface DndSkillDefinition {
  id: string;
  nameEn: string;
  nameFa: string;
  ability: DndAbilityKey | 'ANY';
  category: 'skill' | 'ability' | 'special';
}

/**
 * Complete D&D 5e SRD 18-Skill + Core Ability deterministic map
 * (Inspired by deterministic RPG rule-engine separation in agentrpg)
 */
export const DND_5E_SKILLS: DndSkillDefinition[] = [
  { id: 'athletics', nameEn: 'Athletics', nameFa: 'ورزشکاری (قدرت)', ability: 'STR', category: 'skill' },
  { id: 'acrobatics', nameEn: 'Acrobatics', nameFa: 'آکروباتیک (چابکی)', ability: 'DEX', category: 'skill' },
  { id: 'sleight_of_hand', nameEn: 'Sleight of Hand', nameFa: 'تردستی', ability: 'DEX', category: 'skill' },
  { id: 'stealth', nameEn: 'Stealth', nameFa: 'مخفی‌کاری', ability: 'DEX', category: 'skill' },
  { id: 'arcana', nameEn: 'Arcana', nameFa: 'جادوشناسی (Arcana)', ability: 'INT', category: 'skill' },
  { id: 'history', nameEn: 'History', nameFa: 'تاریخ', ability: 'INT', category: 'skill' },
  { id: 'investigation', nameEn: 'Investigation', nameFa: 'تحقیق و بررسی', ability: 'INT', category: 'skill' },
  { id: 'nature', nameEn: 'Nature', nameFa: 'طبیعت', ability: 'INT', category: 'skill' },
  { id: 'religion', nameEn: 'Religion', nameFa: 'مذهب', ability: 'INT', category: 'skill' },
  { id: 'animal_handling', nameEn: 'Animal Handling', nameFa: 'مهار حیوانات', ability: 'WIS', category: 'skill' },
  { id: 'insight', nameEn: 'Insight', nameFa: 'بصیرت / نیت‌خوانی', ability: 'WIS', category: 'skill' },
  { id: 'medicine', nameEn: 'Medicine', nameFa: 'پزشکی', ability: 'WIS', category: 'skill' },
  { id: 'perception', nameEn: 'Perception', nameFa: 'ادراک / دیده‌بانی', ability: 'WIS', category: 'skill' },
  { id: 'survival', nameEn: 'Survival', nameFa: 'بقا', ability: 'WIS', category: 'skill' },
  { id: 'deception', nameEn: 'Deception', nameFa: 'فریب', ability: 'CHA', category: 'skill' },
  { id: 'intimidation', nameEn: 'Intimidation', nameFa: 'ارعاب', ability: 'CHA', category: 'skill' },
  { id: 'performance', nameEn: 'Performance', nameFa: 'اجرا و هنر', ability: 'CHA', category: 'skill' },
  { id: 'persuasion', nameEn: 'Persuasion', nameFa: 'متقاعدسازی', ability: 'CHA', category: 'skill' },
  { id: 'strength', nameEn: 'Strength', nameFa: 'قدرت', ability: 'STR', category: 'ability' },
  { id: 'dexterity', nameEn: 'Dexterity', nameFa: 'چابکی', ability: 'DEX', category: 'ability' },
  { id: 'constitution', nameEn: 'Constitution', nameFa: 'بنیه', ability: 'CON', category: 'ability' },
  { id: 'intelligence', nameEn: 'Intelligence', nameFa: 'هوش', ability: 'INT', category: 'ability' },
  { id: 'wisdom', nameEn: 'Wisdom', nameFa: 'خرد', ability: 'WIS', category: 'ability' },
  { id: 'charisma', nameEn: 'Charisma', nameFa: 'جذبه', ability: 'CHA', category: 'ability' },
  { id: 'saving_throw', nameEn: 'Saving Throw', nameFa: 'تاس نجات', ability: 'ANY', category: 'special' },
  { id: 'initiative', nameEn: 'Initiative', nameFa: 'پیشگامی نبرد', ability: 'DEX', category: 'special' },
  { id: 'death_save', nameEn: 'Death Save', nameFa: 'تاس مرگ', ability: 'ANY', category: 'special' },
];

export function resolveDndSkill(label: string): DndSkillDefinition | null {
  const clean = label.trim().toLowerCase();
  if (!clean) return null;
  return (
    DND_5E_SKILLS.find(
      (s) =>
        s.nameEn.toLowerCase() === clean ||
        s.id === clean.replace(/\s+/g, '_') ||
        s.nameFa.toLowerCase() === clean ||
        clean.includes(s.nameEn.toLowerCase())
    ) || null
  );
}

/**
 * Single Shared Campaign / Scene State inspired by LangGraph's shared story state
 * (ITMO-Agentic-AI/ai-dungeon-master & rdondeti/A2A-StoryLab)
 */
export interface DndCampaignSharedState {
  campaignTitle: string;
  location: string;
  sceneTone: DndSceneTone;
  activeNpcs: string[];
  currentBeat: string;
  recentBeats: string[];
  updatedAt: string;
}

export function createDefaultCampaignState(): DndCampaignSharedState {
  return {
    campaignTitle: 'Baldur’s Gate Chronicles',
    location: 'Lower City Tavern — Back Room',
    sceneTone: 'social',
    activeNpcs: ['Shadowheart', 'Mysterious Broker'],
    currentBeat: 'Negotiating safe passage into the ruined temple vaults.',
    recentBeats: [],
    updatedAt: new Date().toISOString(),
  };
}

export interface DndTableSnapshot {
  updatedAt: string;
  checkLabel: string;
  skillMetadata: DndSkillDefinition | null;
  dcEnabled: boolean;
  dcValue: number;
  activeDice: DiceType;
  isMultiMode: boolean;
  selectedPool: Record<string, number>;
  modifier: number;
  advantageMode: 'advantage' | 'disadvantage' | 'none';
  isGuidanceActive: boolean;
  isRolling: boolean;
  outcomeTier: DndRollOutcomeTier;
  lastRoll: RollResult | null;
  recentHistory: RollResult[];
  atmosphere: {
    backdropTint: string;
    diceMaterial: string;
  };
  campaignState?: DndCampaignSharedState;
  canvasContext?: IkolCanvasContextSummary;
}

export interface DndStoryContextPayload {
  schema: 'arcane-dice.dnd-story-context.v1';
  domain: DndQuestionDomain;
  preferredLanguage: 'fa' | 'en' | 'bilingual';
  userQuery: string;
  tableSnapshot: DndTableSnapshot | null;
  campaignState: DndCampaignSharedState | null;
  rollAttestation: RollAttestation | null;
  skillMetadata: DndSkillDefinition | null;
  rulesHints: string[];
  storytellingGuidance: {
    toneSuggestion: string;
    outcomeBeat: string;
    dcBracket: string;
  };
}

export type PrepareCheckPayload = {
  checkLabel?: string;
  dcValue?: number;
  dcEnabled?: boolean;
  diceType?: DiceType;
  modifier?: number;
  advantageMode?: 'advantage' | 'disadvantage' | 'none';
  isGuidanceActive?: boolean;
};

export type UpdateScenePayload = Partial<Omit<DndCampaignSharedState, 'updatedAt'>> & {
  appendBeat?: string;
};

export type InternalAgentAction =
  | {
      type: 'get_context';
    }
  | {
      type: 'prepare_check';
      payload: PrepareCheckPayload;
    }
  | {
      type: 'trigger_roll';
      payload?: {
        diceType?: DiceType;
        count?: number;
        pool?: Record<string, number>;
      };
    }
  | {
      type: 'update_scene';
      payload: UpdateScenePayload;
    }
  | {
      type: 'lookup_srd_rule';
      payload: {
        query: string;
      };
    }
  | {
      type: 'spawn_pin';
      payload: IkolMapHookSuggestion;
    };

export interface PausedEquolTask {
  taskId: string;
  contextId: string;
  promptText: string;
  requestedCheck: PrepareCheckPayload | null;
  createdAt: string;
}

export interface EquolTaskDirectives {
  requiresPlayerRoll: boolean;
  autoTriggerRoll: boolean;
  checkConfig: PrepareCheckPayload | null;
  sceneUpdate: UpdateScenePayload | null;
  choices: IkolChoiceOption[];
  mapHooks: IkolMapHookSuggestion[];
  mode?: IkolCoDmMode;
  providerUsed?: string;
  promptText: string;
}

export interface DndSrdRuleEntry {
  id: string;
  title: string;
  category: 'ability_checks' | 'combat' | 'conditions' | 'spellcasting' | 'exploration' | 'storytelling';
  keywords: string[];
  summaryEn: string;
  summaryFa: string;
  mechanics: Record<string, unknown>;
}

/**
 * Deterministic SRD 5e reference handled locally by the Internal Agent
 * so Equol (ایکول) receives verified mechanics alongside live tabletop state.
 */
export const DND_SRD_QUICK_REFERENCE: DndSrdRuleEntry[] = [
  {
    id: 'dc-tiers',
    title: 'Difficulty Class (DC) Tiers',
    category: 'ability_checks',
    keywords: ['dc', 'difficulty', 'class', 'check', 'سختی', 'درجه', 'تاس', 'چک'],
    summaryEn: 'Typical 5e Difficulty Classes range from Very Easy (5) to Nearly Impossible (30).',
    summaryFa: 'درجه سختی استاندارد در D&D 5e از خیلی آسان (۵) تا تقریباً غیرممکن (۳۰) دسته‌بندی می‌شود.',
    mechanics: {
      veryEasy: 5,
      easy: 10,
      medium: 15,
      hard: 20,
      veryHard: 25,
      nearlyImpossible: 30,
    },
  },
  {
    id: 'advantage-disadvantage',
    title: 'Advantage & Disadvantage',
    category: 'ability_checks',
    keywords: ['advantage', 'disadvantage', 'fate', 'برتری', 'ضعف', 'ادونتیج', 'دیس‌ادونتیج'],
    summaryEn:
      'Roll two d20s and take the higher (Advantage) or lower (Disadvantage). Multiple sources never stack, and opposing sources cancel out.',
    summaryFa:
      'دو تاس d20 پرتاب می‌شود؛ در برتری عدد بزرگ‌تر و در ضعف عدد کوچک‌تر حساب می‌شود. چند منبع با هم جمع نمی‌شوند و برتری و ضعف هم‌زمان یکدیگر را خنثی می‌کنند.',
    mechanics: {
      diceCount: 2,
      stacks: false,
      cancelsOpposite: true,
      expectedShiftApprox: '+/- 3.325 on average (~+5 near DC 11)',
    },
  },
  {
    id: 'critical-20-1',
    title: 'Natural 20 & Natural 1',
    category: 'combat',
    keywords: ['crit', 'critical', 'nat 20', 'nat 1', 'death save', 'کریت', 'بحرانی', '۲۰', '۱'],
    summaryEn:
      'On Attack Rolls and Death Saves, Nat 20 is critical (double damage dice / regain 1 HP) and Nat 1 is auto-miss / two death save failures. BG3-style checks treat Nat 20/1 as Dramatic Triumph/Failure.',
    summaryFa:
      'در حمله و تاس مرگ، ۲۰ طبیعی ضربه بحرانی (یا برگشت ۱ جان در تاس مرگ) و ۱ طبیعی خطای قطعی است. در سبک بالدرز گیت ۳ روی Ability Check نیز موفقیت/شکست دراماتیک محسوب می‌شود.',
    mechanics: {
      nat20Attack: 'auto_hit_double_damage_dice',
      nat1Attack: 'auto_miss',
      nat20DeathSave: 'regain_1_hp',
      nat1DeathSave: 'two_failures',
    },
  },
  {
    id: 'action-economy',
    title: 'Combat Action Economy',
    category: 'combat',
    keywords: ['action', 'bonus action', 'reaction', 'movement', 'combat', 'اکشن', 'نبرد', 'واکنش', 'حرکت'],
    summaryEn:
      'Each turn provides Movement (up to Speed), 1 Action (Attack, Cast, Dash, Disengage, Dodge, Help, Hide), 1 Bonus Action (if an ability grants one), and 1 Reaction per round.',
    summaryFa:
      'در هر نوبت مبارزه: حرکت، ۱ Action اصلی (حمله، طلسم، Dash، Dodge، Hide)، حداکثر ۱ Bonus Action (در صورت داشتن قابلیت) و ۱ Reaction در کل راند دارید.',
    mechanics: {
      perTurn: ['movement', 'action', 'bonusActionOptional', 'freeObjectInteraction'],
      perRound: ['reaction'],
    },
  },
  {
    id: 'cover-visibility',
    title: 'Cover, Light & Stealth',
    category: 'combat',
    keywords: ['cover', 'stealth', 'light', 'darkness', 'obscured', 'پناه', 'مخفی', 'تاریکی', 'نور'],
    summaryEn:
      'Half Cover gives +2 AC & DEX saves; Three-Quarters Cover gives +5 AC & DEX saves; Total Cover prevents direct targeting. Lightly obscured imposes Disadvantage on Perception.',
    summaryFa:
      'پناه نیمه (+۲ به AC و سیو DEX)، پناه سه‌چهارم (+۵ به AC و سیو DEX) و پناه کامل مانع هدف‌گیری مستقیم است. دید کم روی Perception ضعف می‌گذارد.',
    mechanics: {
      halfCoverBonus: 2,
      threeQuartersCoverBonus: 5,
      totalCover: 'cannot_target_directly',
    },
  },
  {
    id: 'guidance-concentration',
    title: 'Guidance & Concentration',
    category: 'spellcasting',
    keywords: ['guidance', '1d4', 'concentration', 'spell', 'هدایت', 'دعا', 'تمرکز', 'طلسم'],
    summaryEn:
      'Guidance adds +1d4 to one ability check (1 min, Concentration). Taking damage forces a CON save (DC 10 or half damage, whichever is higher) to maintain Concentration.',
    summaryFa:
      'طلسم Guidance یک 1d4 به چک مهارت اضافه می‌کند و نیازمند تمرکز است. هنگام دریافت آسیب برای حفظ تمرکز باید تاس نجات CON (حداقل DC 10 یا نصف آسیب) بیندازید.',
    mechanics: {
      bonusDice: '1d4',
      concentrationSaveDcFormula: 'max(10, floor(damage / 2))',
    },
  },
  {
    id: 'conditions-core',
    title: 'Common Combat Conditions',
    category: 'conditions',
    keywords: ['condition', 'prone', 'stunned', 'blinded', 'poisoned', 'grappled', 'وضعیت', 'حالت', 'سمی'],
    summaryEn:
      'Prone grants melee advantage within 5ft & ranged disadvantage; Poisoned gives disadvantage on attacks/checks; Stunned incapacitates and auto-fails STR/DEX saves.',
    summaryFa:
      'Prone به حملات نزدیک برتری و به دوربرد ضعف می‌دهد؛ Poisoned روی حمله و چک‌ها ضعف می‌گذارد؛ Stunned شخصیت را ناتوان کرده و سیوهای STR/DEX را خودکار رد می‌کند.',
    mechanics: {
      prone: { meleeWithin5ft: 'advantage', ranged: 'disadvantage' },
      poisoned: { attacks: 'disadvantage', abilityChecks: 'disadvantage' },
      stunned: { incapacitated: true, strDexSaves: 'auto_fail' },
    },
  },
  {
    id: 'resting-exhaustion',
    title: 'Short Rest, Long Rest & Exhaustion',
    category: 'exploration',
    keywords: ['rest', 'short rest', 'long rest', 'exhaustion', 'استراحت', 'خستگی', 'کمپ'],
    summaryEn:
      'Short Rest (~1 hr) lets you spend Hit Dice for HP. Long Rest (~8 hrs) restores full HP, up to half max Hit Dice, and lowers Exhaustion by 1 level.',
    summaryFa:
      'استراحت کوتاه (۱ ساعت) اجازه خرج Hit Dice برای بازیابی جان می‌دهد؛ استراحت بلند (۸ ساعت) جان را کامل پر کرده، تا نصف Hit Diceها و یک سطح خستگی را برمی‌گرداند.',
    mechanics: {
      shortRestHours: 1,
      longRestHours: 8,
      exhaustionReductionOnLongRest: 1,
    },
  },
  {
    id: 'storytelling-pacing',
    title: 'Narrative Pacing & Failing Forward',
    category: 'storytelling',
    keywords: ['story', 'narrative', 'fail forward', 'dm', 'داستان', 'روایت', 'داستان‌سرایی', 'سناریو'],
    summaryEn:
      'Use "Yes, and" for Nat 20/high margins, "Yes, but" for narrow passes, and "No, and/Fail Forward" on failed checks so the plot always advances with tension.',
    summaryFa:
      'برای موفقیت‌های بالا از «بله و...»، برای موفقیت لب‌مرز از «بله اما...» و برای شکست‌ها از تکنیک Fail Forward استفاده کن تا داستان هرگز متوقف نشود و تنش بالا برود.',
    mechanics: {
      critSuccess: 'triumph_plus_boon',
      narrowPass: 'success_at_cost',
      narrowFail: 'fail_forward_complication',
      critFailure: 'dramatic_twist',
    },
  },
];

export function evaluateDcBracket(dc: number): string {
  if (dc <= 5) return 'Very Easy (DC <= 5)';
  if (dc <= 10) return 'Easy (DC 6-10)';
  if (dc <= 15) return 'Medium (DC 11-15)';
  if (dc <= 20) return 'Hard (DC 16-20)';
  if (dc <= 25) return 'Very Hard (DC 21-25)';
  return 'Nearly Impossible (DC 26+)';
}

export function deriveOutcomeTier(
  isRolling: boolean,
  roll: RollResult | null
): DndRollOutcomeTier {
  if (isRolling) return 'rolling';
  if (!roll) return 'idle';
  if (roll.isCriticalSuccess) return 'critical_success';
  if (roll.isCriticalFailure) return 'critical_failure';
  if (roll.dcPassed === true) return 'success';
  if (roll.dcPassed === false) return 'failure';
  return 'idle';
}

export function lookupSrdRules(query: string): DndSrdRuleEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return DND_SRD_QUICK_REFERENCE;
  const matched = DND_SRD_QUICK_REFERENCE.filter(
    (entry) =>
      entry.title.toLowerCase().includes(q) ||
      entry.summaryEn.toLowerCase().includes(q) ||
      entry.summaryFa.includes(q) ||
      entry.keywords.some((kw) => q.includes(kw.toLowerCase()) || kw.toLowerCase().includes(q))
  );
  return matched.length > 0 ? matched : DND_SRD_QUICK_REFERENCE.slice(0, 4);
}

export function mergeCampaignState(
  current: DndCampaignSharedState,
  patch: UpdateScenePayload
): DndCampaignSharedState {
  const nextBeats = [...(patch.recentBeats ?? current.recentBeats)];
  if (patch.appendBeat && patch.appendBeat.trim()) {
    nextBeats.unshift(patch.appendBeat.trim());
  }
  const activeNpcs = Array.isArray(patch.activeNpcs)
    ? patch.activeNpcs.map((n) => n.trim()).filter(Boolean)
    : current.activeNpcs;

  return {
    campaignTitle: patch.campaignTitle !== undefined ? patch.campaignTitle : current.campaignTitle,
    location: patch.location !== undefined ? patch.location : current.location,
    sceneTone: patch.sceneTone !== undefined ? patch.sceneTone : current.sceneTone,
    activeNpcs,
    currentBeat: patch.currentBeat !== undefined ? patch.currentBeat : current.currentBeat,
    recentBeats: nextBeats.slice(0, 6),
    updatedAt: new Date().toISOString(),
  };
}

export function buildStoryContextPayload(
  userQuery: string,
  domain: DndQuestionDomain,
  preferredLanguage: 'fa' | 'en' | 'bilingual',
  snapshot: DndTableSnapshot | null,
  includeHistory: boolean
): DndStoryContextPayload {
  const safeSnapshot: DndTableSnapshot | null = snapshot
    ? {
        ...snapshot,
        recentHistory: includeHistory ? snapshot.recentHistory.slice(0, 6) : [],
      }
    : null;

  const outcome = snapshot?.outcomeTier ?? 'idle';
  const toneByOutcome: Record<DndRollOutcomeTier, string> = {
    idle: 'Atmospheric anticipation before the dice settle',
    rolling: 'Suspended tension while fate tumbles across the table',
    critical_success: 'Mythic triumph — reward creativity and grant a memorable narrative flourish',
    success: 'Competent victory — move the scene forward with clear momentum',
    failure: 'Fail forward — introduce a complication, cost, or looming threat without stalling the plot',
    critical_failure: 'Dramatic disaster — trigger an unforgettable twist or comedic/grim setback',
  };

  const matchedRules = lookupSrdRules(userQuery);
  const skillMetadata = snapshot?.checkLabel ? resolveDndSkill(snapshot.checkLabel) : null;

  return {
    schema: 'arcane-dice.dnd-story-context.v1',
    domain,
    preferredLanguage,
    userQuery,
    tableSnapshot: safeSnapshot,
    campaignState: snapshot?.campaignState || null,
    rollAttestation: snapshot?.lastRoll?.attestation || null,
    skillMetadata,
    rulesHints: matchedRules.map((r) => `${r.title}: ${r.summaryEn}`),
    storytellingGuidance: {
      toneSuggestion: toneByOutcome[outcome],
      outcomeBeat: outcome,
      dcBracket: snapshot?.dcEnabled ? evaluateDcBracket(snapshot.dcValue) : 'Free Roll (No DC)',
    },
  };
}

export function createEquolA2AMessage(params: {
  userQuery: string;
  domain: DndQuestionDomain;
  mode?: IkolCoDmMode;
  preferredLanguage: 'fa' | 'en' | 'bilingual';
  snapshot: DndTableSnapshot | null;
  includeTableContext: boolean;
  includeRecentHistory: boolean;
  recentTurns?: Array<{ sender: 'player' | 'ikol'; text: string }>;
  contextId?: string;
  taskId?: string;
}): A2AMessage {
  const messageId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  const parts: A2AMessage['parts'] = [
    {
      kind: 'text',
      text: params.userQuery,
      mediaType: 'text/plain',
    },
  ];

  if (params.includeTableContext) {
    const contextPayload = buildStoryContextPayload(
      params.userQuery,
      params.domain,
      params.preferredLanguage,
      params.snapshot,
      params.includeRecentHistory
    );
    const dataPart: A2ADataPart<DndStoryContextPayload> = {
      kind: 'data',
      mediaType: EQUOL_STORY_REQUEST_MIME,
      data: contextPayload,
    };
    parts.push(dataPart);
  }

  const sanitizedRecentTurns =
    params.includeRecentHistory && Array.isArray(params.recentTurns)
      ? params.recentTurns
          .filter(
            (t) =>
              t &&
              (t.sender === 'player' || t.sender === 'ikol') &&
              typeof t.text === 'string' &&
              t.text.trim().length > 0
          )
          .slice(-6)
          .map((t) => ({
            sender: t.sender,
            text: t.text.trim().slice(0, 280),
          }))
      : undefined;

  return {
    messageId,
    contextId: params.contextId,
    taskId: params.taskId,
    role: 'user',
    parts,
    metadata: {
      sourceAgent: 'arcane-dice-internal-agent',
      targetAgent: 'equol',
      domain: params.domain,
      ...(params.mode ? { coDmMode: params.mode } : {}),
      preferredLanguage: params.preferredLanguage,
      ...(sanitizedRecentTurns && sanitizedRecentTurns.length > 0
        ? { recentTurns: sanitizedRecentTurns }
        : {}),
      extensions: [EXT_SHARED_CAMPAIGN_STATE_URI, EXT_ATTESTED_DICE_ROLL_URI, EXT_HITL_CHECK_PROMPT_URI],
    },
  };
}

export function createEquolRollResumeMessage(params: {
  taskId: string;
  contextId: string;
  roll: RollResult;
  snapshot: DndTableSnapshot;
  preferredLanguage: 'fa' | 'en' | 'bilingual';
}): A2AMessage {
  const messageId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  const checkName = params.roll.checkLabel || params.snapshot.checkLabel;
  const dcStr =
    params.roll.dcTarget != null
      ? ` vs DC ${params.roll.dcTarget} (${params.roll.dcPassed ? 'PASS' : 'FAIL'})`
      : '';
  const critStr = params.roll.isCriticalSuccess
    ? ' [NATURAL 20]'
    : params.roll.isCriticalFailure
    ? ' [NATURAL 1]'
    : '';
  const textSummary = `Tabletop roll completed for ${checkName}: Total ${params.roll.total} (dice [${params.roll.rolls.join(', ')}]${params.roll.guidanceValue ? ` + Guidance ${params.roll.guidanceValue}` : ''}${params.roll.modifier ? ` ${params.roll.modifier >= 0 ? '+' : ''}${params.roll.modifier}` : ''})${dcStr}${critStr}. Continue the story.`;

  return {
    messageId,
    taskId: params.taskId,
    contextId: params.contextId,
    role: 'user',
    parts: [
      { kind: 'text', text: textSummary, mediaType: 'text/plain' },
      {
        kind: 'data',
        mediaType: EQUOL_ROLL_RESULT_MIME,
        data: {
          schema: 'arcane-dice.hitl-roll-resume.v1',
          roll: params.roll,
          attestation: params.roll.attestation || null,
          tableSnapshot: params.snapshot,
          campaignState: params.snapshot.campaignState || null,
        },
      },
    ],
    metadata: {
      sourceAgent: 'arcane-dice-internal-agent',
      targetAgent: 'equol',
      preferredLanguage: params.preferredLanguage,
      resumedFromInputRequired: true,
    },
  };
}

/**
 * Inspects an Equol A2A Task response (structured DataParts + text hints)
 * to extract HITL `input-required` roll prompts and scene updates.
 */
export function parseEquolTaskDirectives(
  task: A2ATask | undefined,
  extractedText: string,
  extractedData: Array<Record<string, unknown>>
): EquolTaskDirectives {
  let checkConfig: PrepareCheckPayload | null = null;
  let sceneUpdate: UpdateScenePayload | null = null;
  let autoTriggerRoll = false;
  let explicitRollPrompt = false;
  const choices: IkolChoiceOption[] = [];
  const mapHooks: IkolMapHookSuggestion[] = [];
  let mode: IkolCoDmMode | undefined;
  let providerUsed: string | undefined;

  for (const dataObj of extractedData) {
    const actionName =
      typeof dataObj.action === 'string'
        ? dataObj.action
        : typeof dataObj.type === 'string'
        ? dataObj.type
        : '';

    if (
      dataObj.mode === 'story_continue' ||
      dataObj.mode === 'party_decision' ||
      dataObj.mode === 'npc_voice' ||
      dataObj.mode === 'table_ruling'
    ) {
      mode = dataObj.mode;
    }
    if (typeof dataObj.providerUsed === 'string' && dataObj.providerUsed.trim()) {
      providerUsed = dataObj.providerUsed.trim();
    }

    const nestedCheck =
      dataObj.checkConfig && typeof dataObj.checkConfig === 'object'
        ? (dataObj.checkConfig as Record<string, unknown>)
        : null;
    const nestedScene =
      dataObj.sceneUpdate && typeof dataObj.sceneUpdate === 'object'
        ? (dataObj.sceneUpdate as Record<string, unknown>)
        : null;

    const rawParams =
      (dataObj.payload && typeof dataObj.payload === 'object'
        ? (dataObj.payload as Record<string, unknown>)
        : dataObj.params && typeof dataObj.params === 'object'
        ? (dataObj.params as Record<string, unknown>)
        : nestedCheck || dataObj) || {};

    const coerceFiniteNum = (v: unknown): number | undefined => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string' && /^[+-]?\d+(?:\.\d+)?$/.test(v.trim())) {
        const parsed = Number(v.trim());
        if (Number.isFinite(parsed)) return parsed;
      }
      return undefined;
    };

    const rawDcCandidate = coerceFiniteNum(rawParams.dcValue) ?? coerceFiniteNum(rawParams.dc);

    if (
      nestedCheck ||
      actionName === 'prepare_check' ||
      actionName === 'request_roll' ||
      actionName === 'request_check' ||
      rawDcCandidate !== undefined ||
      typeof rawParams.checkLabel === 'string' ||
      typeof rawParams.skill === 'string'
    ) {
      const checkSrc = nestedCheck || rawParams;
      if (dataObj.requiresPlayerRoll !== false && actionName !== 'suggest_choices') {
        explicitRollPrompt = true;
      } else if (dataObj.requiresPlayerRoll === true) {
        explicitRollPrompt = true;
      }
      const skillText =
        typeof checkSrc.checkLabel === 'string'
          ? checkSrc.checkLabel
          : typeof checkSrc.skill === 'string'
          ? checkSrc.skill
          : undefined;
      const dcNum = coerceFiniteNum(checkSrc.dcValue) ?? coerceFiniteNum(checkSrc.dc);
      const modNum = coerceFiniteNum(checkSrc.modifier);

      checkConfig = {
        ...(checkConfig || {}),
        ...(skillText ? { checkLabel: skillText } : {}),
        ...(dcNum !== undefined
          ? { dcValue: Math.min(40, Math.max(2, Math.round(dcNum))), dcEnabled: true }
          : {}),
        ...(typeof checkSrc.diceType === 'string'
          ? { diceType: checkSrc.diceType as DiceType }
          : {}),
        ...(modNum !== undefined ? { modifier: Math.min(25, Math.max(-10, Math.round(modNum))) } : {}),
        ...(checkSrc.advantageMode === 'advantage' ||
        checkSrc.advantageMode === 'disadvantage' ||
        checkSrc.advantageMode === 'none'
          ? { advantageMode: checkSrc.advantageMode }
          : {}),
        ...(typeof checkSrc.isGuidanceActive === 'boolean'
          ? { isGuidanceActive: checkSrc.isGuidanceActive }
          : {}),
      };
    }

    if (actionName === 'trigger_roll' || rawParams.autoTrigger === true) {
      autoTriggerRoll = true;
    }

    const sceneSrc = nestedScene || rawParams;
    if (
      nestedScene ||
      actionName === 'update_scene' ||
      typeof sceneSrc.location === 'string' ||
      typeof sceneSrc.currentBeat === 'string' ||
      typeof sceneSrc.campaignTitle === 'string'
    ) {
      sceneUpdate = {
        ...(sceneUpdate || {}),
        ...(typeof sceneSrc.campaignTitle === 'string'
          ? { campaignTitle: sceneSrc.campaignTitle }
          : {}),
        ...(typeof sceneSrc.location === 'string' ? { location: sceneSrc.location } : {}),
        ...(typeof sceneSrc.currentBeat === 'string' ? { currentBeat: sceneSrc.currentBeat } : {}),
        ...(typeof sceneSrc.appendBeat === 'string' ? { appendBeat: sceneSrc.appendBeat } : {}),
        ...(Array.isArray(sceneSrc.activeNpcs)
          ? { activeNpcs: sceneSrc.activeNpcs.map(String) }
          : {}),
        ...(sceneSrc.sceneTone === 'exploration' ||
        sceneSrc.sceneTone === 'social' ||
        sceneSrc.sceneTone === 'combat' ||
        sceneSrc.sceneTone === 'mystery' ||
        sceneSrc.sceneTone === 'rest'
          ? { sceneTone: sceneSrc.sceneTone }
          : {}),
      };
    }

    const rawChoices = Array.isArray(dataObj.choices)
      ? dataObj.choices
      : Array.isArray(rawParams.choices)
      ? rawParams.choices
      : [];
    for (const item of rawChoices) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Record<string, unknown>;
      const label = typeof c.label === 'string' ? c.label.trim() : '';
      if (!label) continue;
      const choiceDc = coerceFiniteNum(c.dc);
      choices.push({
        id:
          typeof c.id === 'string' && c.id.trim()
            ? c.id.trim()
            : `choice_${choices.length + 1}`,
        label,
        ...(typeof c.hint === 'string' && c.hint.trim() ? { hint: c.hint.trim() } : {}),
        ...(typeof c.skill === 'string' && c.skill.trim() ? { skill: c.skill.trim() } : {}),
        ...(choiceDc !== undefined
          ? { dc: Math.min(35, Math.max(2, Math.round(choiceDc))) }
          : {}),
        ...(c.tone === 'exploration' ||
        c.tone === 'social' ||
        c.tone === 'combat' ||
        c.tone === 'mystery' ||
        c.tone === 'rest'
          ? { tone: c.tone }
          : {}),
        ...(typeof c.sceneBeat === 'string' && c.sceneBeat.trim()
          ? { sceneBeat: c.sceneBeat.trim() }
          : {}),
      });
    }

    const rawHooks = Array.isArray(dataObj.mapHooks)
      ? dataObj.mapHooks
      : Array.isArray(rawParams.mapHooks)
      ? rawParams.mapHooks
      : actionName === 'spawn_pin' && typeof rawParams.title === 'string' && typeof rawParams.notes === 'string'
      ? [rawParams]
      : [];
    for (const item of rawHooks) {
      if (!item || typeof item !== 'object') continue;
      const h = item as Record<string, unknown>;
      const title = typeof h.title === 'string' ? h.title.trim() : '';
      const notes = typeof h.notes === 'string' ? h.notes.trim() : '';
      if (!title || !notes) continue;
      const category =
        h.category === 'lore' ||
        h.category === 'quest' ||
        h.category === 'danger' ||
        h.category === 'loot' ||
        h.category === 'npc' ||
        h.category === 'secret'
          ? h.category
          : 'lore';
      mapHooks.push({
        title,
        category,
        notes,
        gmOnly: typeof h.gmOnly === 'boolean' ? h.gmOnly : false,
      });
    }
  }

  const isInputRequired = task?.status?.state === 'input-required';

  // Fallback text extraction when Equol returns input-required with plain natural text
  if ((isInputRequired || explicitRollPrompt) && !checkConfig && extractedText) {
    const dcMatch = extractedText.match(/\bDC\s*(\d{1,2})\b/i);
    const matchedSkill = DND_5E_SKILLS.find((s) =>
      new RegExp(`\\b${s.nameEn}\\b`, 'i').test(extractedText)
    );
    const advMode = /\badvantage\b/i.test(extractedText)
      ? 'advantage'
      : /\bdisadvantage\b/i.test(extractedText)
      ? 'disadvantage'
      : undefined;
    if (dcMatch || matchedSkill || advMode) {
      checkConfig = {
        ...(matchedSkill ? { checkLabel: matchedSkill.nameEn } : {}),
        ...(dcMatch ? { dcValue: Math.min(40, Math.max(2, parseInt(dcMatch[1], 10))), dcEnabled: true } : {}),
        ...(advMode ? { advantageMode: advMode } : {}),
        diceType: 'd20',
      };
    }
  }

  const requiresPlayerRoll =
    isInputRequired || (task?.status?.state !== 'completed' && explicitRollPrompt);
  const promptText =
    extractedText ||
    (checkConfig?.checkLabel
      ? `Roll ${checkConfig.checkLabel}${checkConfig.dcValue ? ` (DC ${checkConfig.dcValue})` : ''}`
      : 'Ikol awaits your dice roll.');

  return {
    requiresPlayerRoll,
    autoTriggerRoll,
    checkConfig,
    sceneUpdate,
    choices: choices.slice(0, 3),
    mapHooks: mapHooks.slice(0, 2),
    mode,
    providerUsed,
    promptText,
  };
}

export function buildArcaneDiceAgentCard(origin: string): A2AAgentCard {
  const normalizedOrigin = origin.replace(/\/$/, '');
  const rpcUrl = `${normalizedOrigin}/a2a`;

  return {
    name: 'Ikol Co-DM & Arcane Dice Table Agent',
    description:
      'Collaborative Persian/English D&D 5e Co-DM, party decision companion, attested 3D dice orchestrator, shared campaign scene keeper, and battlemap hook designer operating natively over Agent2Agent (A2A v1.0 & v0.3).',
    version: '1.3.0',
    protocolVersion: '1.0',
    url: rpcUrl,
    supportedInterfaces: [
      {
        url: rpcUrl,
        protocolBinding: 'JSONRPC',
        protocolVersion: '1.0',
      },
    ],
    provider: {
      organization: 'Arcane Dice',
      url: normalizedOrigin,
    },
    capabilities: {
      streaming: true,
      pushNotifications: false,
      stateTransitionHistory: true,
      extendedAgentCard: false,
      extensions: [
        {
          uri: EXT_SHARED_CAMPAIGN_STATE_URI,
          description: 'Synchronizes D&D campaign title, location, scene tone, active NPCs, and narrative beats.',
          required: false,
        },
        {
          uri: EXT_ATTESTED_DICE_ROLL_URI,
          description: 'Attaches SHA-256 provenance digests and physics/fallback source flags to every tabletop roll.',
          required: false,
        },
        {
          uri: EXT_HITL_CHECK_PROMPT_URI,
          description: 'Supports A2A input-required multi-turn pauses while a human player rolls 3D dice on the tabletop.',
          required: false,
        },
      ],
    },
    defaultInputModes: ['text/plain', 'application/json', DND_CONTEXT_MIME],
    defaultOutputModes: ['text/plain', 'application/json', DND_CONTEXT_MIME, EQUOL_ROLL_RESULT_MIME],
    skills: [
      {
        id: 'ikol-story-copilot',
        name: 'Ikol Co-DM & Persian Story Continuation',
        description:
          'Helps Dungeon Masters continue the scene organically with warm, human Persian or English narration, Fail Forward outcomes, NPC reactions, and battlemap pins.',
        tags: ['ikol', 'equol', 'dnd', 'persian', 'storytelling', 'co-dm', 'a2a'],
        examples: [
          'کمک کن صحنه بعد از شکست تاس متقاعدسازی با یک اتفاق جالب ادامه پیدا کنه',
          'ادامه داستان در میخانه شهر پایین چی می‌تونه باشه؟',
        ],
      },
      {
        id: 'ikol-party-council',
        name: 'Party Decision Advisor & Action Branches',
        description:
          'Weighs tactical, social, and stealth options calmly for the party and outputs one-click A2A decision branches that arm checks and Difficulty Classes.',
        tags: ['ikol', 'decision', 'choices', 'party', 'dnd', 'strategy'],
        examples: [
          'گروه سر دوراهی مونده؛ چه انتخاب‌هایی جلومون هست؟',
          'به جای درگیری مستقیم چه راه‌های خلاقانه‌ای برای رد شدن داریم؟',
        ],
      },
      {
        id: 'dnd-table-context',
        name: 'Read Live D&D Table & Canvas Context',
        description:
          'Returns live dice check state, Difficulty Class, active battlemap tokens/pins, attested roll provenance, and shared scene state.',
        tags: ['dnd', '5e', 'tabletop', 'context', 'dice', 'equol'],
        examples: [
          'What is the current Difficulty Class, scene state, and last attested roll?',
        ],
      },
      {
        id: 'dnd-check-setup',
        name: 'Prepare Skill Check & Difficulty Class',
        description:
          'Configures the BG3-style skill check title, Difficulty Class, dice type, Advantage/Disadvantage, modifier, or Guidance buff on the user table.',
        tags: ['dnd', 'check', 'dc', 'advantage', 'disadvantage', 'dm-tools'],
        examples: [
          'Set a DC 18 Persuasion check with Advantage.',
        ],
      },
      {
        id: 'dnd-table-roll',
        name: 'Trigger Attested 3D Tabletop Roll',
        description:
          'Dispatches a roll request to the active browser 3D physics stage (single die or multi-dice pool) and seals the outcome with SHA-256 roll attestation.',
        tags: ['dice', 'roll', 'physics', 'attestation', 'd20', 'pool'],
        examples: ['Roll 1d20 for Perception', 'Roll 2d6 + 1d4'],
      },
      {
        id: 'dnd-scene-sync',
        name: 'Sync Shared Campaign & Scene State',
        description:
          'Reads or updates the shared campaign scene (location, tone, active NPCs, current narrative beat) kept in lockstep between the player table and Ikol.',
        tags: ['dnd', 'storytelling', 'scene', 'npc', 'shared-state'],
        examples: [
          'Update scene location to Moonrise Towers and add Ketheric to active NPCs.',
        ],
      },
      {
        id: 'dnd-srd-rules',
        name: 'SRD 5e Deterministic Rules & 18-Skill Engine',
        description:
          'Provides deterministic 5e mechanics data (all 18 Skills->Ability mappings, DC tiers, Advantage/Disadvantage, Action Economy, Cover, Resting, Conditions).',
        tags: ['dnd', 'rules', 'srd', 'mechanics', 'skills', 'reference'],
        examples: ['Look up DC tiers and Cover bonuses'],
      },
    ],
  };
}
