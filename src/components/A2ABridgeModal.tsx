import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  X,
  Send,
  Copy,
  Check,
  Feather,
  BookOpen,
  AlertCircle,
  RotateCcw,
  RefreshCw,
  Dices,
  MapPin,
  Square,
  ChevronLeft,
  SlidersHorizontal,
} from 'lucide-react';
import type { A2AAgentCard, A2ATaskState, EquolConnectionConfig } from '../a2a/types';
import {
  DND_5E_SKILLS,
  lookupSrdRules,
  type DndCampaignSharedState,
  type DndQuestionDomain,
  type DndSceneTone,
  type DndTableSnapshot,
  type EquolTaskDirectives,
  type IkolChoiceOption,
  type IkolCoDmMode,
  type IkolMapHookSuggestion,
  type InternalAgentAction,
  type PausedEquolTask,
  type UpdateScenePayload,
} from '../a2a/dndSchema';
import { IKOL_MODE_LABELS } from '../a2a/ikolPersona';
import {
  loadEquolConfig,
  resumeEquolTaskWithRoll,
  saveEquolConfig,
  sendQueryToEquol,
  type EquolDispatchResult,
} from '../a2a/internalAgent';
import { cn } from '../utils';

interface A2ABridgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSwitchToDiceMode?: () => void;
  tableSnapshot: DndTableSnapshot;
  campaignState: DndCampaignSharedState;
  onUpdateCampaignState: (patch: UpdateScenePayload) => void;
  pausedEquolTask: PausedEquolTask | null;
  onSetPausedEquolTask: (task: PausedEquolTask | null) => void;
  agentCard?: A2AAgentCard;
  onExecuteInternalAction: (action: InternalAgentAction) => Record<string, unknown>;
  pendingPrompt?: { id: string; query: string; mode: IkolCoDmMode } | null;
  onConsumePendingPrompt?: () => void;
}

interface ThreadEntry {
  id: string;
  sender: 'player' | 'ikol';
  text: string;
  promptQuery?: string;
  mode?: IkolCoDmMode;
  taskState?: A2ATaskState;
  directives?: EquolTaskDirectives;
  timestamp: string;
}

const CODM_MODES: IkolCoDmMode[] = [
  'story_continue',
  'party_decision',
  'npc_voice',
  'table_ruling',
];

const QUICK_PROMPTS: Array<{
  label: string;
  query: string;
  mode: IkolCoDmMode;
}> = [
  {
    label: 'ادامه صحنه فعلی',
    query:
      'با توجه به موقعیت فعلی صحنه و آخرین تاس میز، کمک کن داستان به‌شکل طبیعی، گرم و جذاب ادامه پیدا کنه.',
    mode: 'story_continue',
  },
  {
    label: 'گزینه‌های تصمیم گروه',
    query:
      'گروه الان سر یک دوراهی هست. چند انتخاب منطقی و متنوع (اجتماعی، مخفی‌کاری یا خلاقانه) با پیامدهای احتمالی پیشنهاد بده تا تصمیم بگیریم.',
    mode: 'party_decision',
  },
  {
    label: 'دیالوگ و واکنش NPC',
    query:
      'شخصیت‌های حاضر در این صحنه الان چه حسی دارن و با چه لحنی به گروه واکنش نشون میدن؟ یک دیالوگ کوتاه و طبیعی بگو.',
    mode: 'npc_voice',
  },
  {
    label: 'پیشنهاد تاس بعدی',
    query:
      'با توجه به شرایط الان میز، چه چک یا تاسی الان طبیعی‌تره و درجه سختی مناسبش چقدره؟',
    mode: 'table_ruling',
  },
];

const SCENE_TONES: { id: DndSceneTone; label: string }[] = [
  { id: 'exploration', label: 'اکتشاف' },
  { id: 'social', label: 'گفتگو و تعامل' },
  { id: 'combat', label: 'نبرد' },
  { id: 'mystery', label: 'معما و رمز' },
  { id: 'rest', label: 'کمپ و استراحت' },
];

function formatUserFacingError(rawError: unknown): string {
  const msg = typeof rawError === 'string'
    ? rawError
    : rawError instanceof Error
    ? rawError.message
    : '';
  const lower = msg.toLowerCase();

  if (lower.includes('503') || lower.includes('high demand') || lower.includes('unavailable')) {
    return 'پاسخ‌گویی هوشمند الان کمی شلوغ است؛ چند لحظه بعد دوباره امتحان کن یا از راهنمای ۵e همین پنجره کمک بگیر.';
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    return 'ترافیک درخواست‌ها موقتاً بالاست؛ چند ثانیه صبر کن و دوباره بپرس.';
  }
  if (lower.includes('timed out') || lower.includes('timeout')) {
    return 'پاسخ کمی طول کشید و قطع شد؛ دوباره بپرس تا سریع‌تر برگردد.';
  }
  if (lower.includes('secret') || lower.includes('no ai provider') || lower.includes('gemini_api_key')) {
    return 'اتصال هوش مصنوعی این سرور موقتاً در دسترس نیست؛ بخش صحنه و قوانین ۵e همچنان آماده است.';
  }
  return msg.trim() && !msg.trim().startsWith('{')
    ? msg
    : 'در حال حاضر امکان دریافت پاسخ نبود. دوباره تلاش کن.';
}

export default function A2ABridgeModal({
  isOpen,
  onClose,
  onSwitchToDiceMode,
  tableSnapshot,
  campaignState,
  onUpdateCampaignState,
  pausedEquolTask,
  onSetPausedEquolTask,
  onExecuteInternalAction,
  pendingPrompt,
  onConsumePendingPrompt,
}: A2ABridgeModalProps) {
  const [activeTab, setActiveTab] = useState<'companion' | 'scene'>('companion');
  const [config, setConfig] = useState<EquolConnectionConfig>(() => ({
    ...loadEquolConfig(),
    mode: 'builtin',
  }));

  const [coDmMode, setCoDmMode] = useState<IkolCoDmMode>('story_continue');
  const [queryText, setQueryText] = useState('');
  const [contextId, setContextId] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `ctx_${Date.now()}`
  );
  const [thread, setThread] = useState<ThreadEntry[]>([]);
  const [streamingPreview, setStreamingPreview] = useState<string>('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [appliedChoiceId, setAppliedChoiceId] = useState<string | null>(null);
  const [pinnedHookTitles, setPinnedHookTitles] = useState<Record<string, boolean>>({});

  const [npcInput, setNpcInput] = useState(() => campaignState.activeNpcs.join(', '));
  const [srdQuery, setSrdQuery] = useState('persuasion');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [lastAttempt, setLastAttempt] = useState<{
    query: string;
    mode: IkolCoDmMode;
  } | null>(null);

  const shouldReduceMotion = useReducedMotion();
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const entrySeqRef = useRef(0);
  const sendPromptRef = useRef<
    (customQuery?: string, overrideMode?: IkolCoDmMode) => Promise<void>
  >(async () => {});
  const pendingPromptRef = useRef(pendingPrompt);
  pendingPromptRef.current = pendingPrompt;
  const consumedPromptIdRef = useRef<string | null>(null);

  const makeEntryId = (prefix: string) => {
    entrySeqRef.current += 1;
    return `${prefix}_${Date.now()}_${entrySeqRef.current}`;
  };

  useEffect(() => {
    saveEquolConfig({ ...config, mode: 'builtin' });
  }, [config]);

  useEffect(() => {
    setNpcInput(campaignState.activeNpcs.join(', '));
  }, [campaignState.activeNpcs]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (isOpen && threadEndRef.current) {
      threadEndRef.current.scrollIntoView({
        behavior: shouldReduceMotion ? 'auto' : 'smooth',
        block: 'end',
      });
    }
  }, [isOpen, thread.length, streamingPreview, shouldReduceMotion]);

  const mapModeToDomain = (mode: IkolCoDmMode): DndQuestionDomain => {
    switch (mode) {
      case 'npc_voice':
        return 'npc_roleplay';
      case 'table_ruling':
        return 'rules';
      case 'party_decision':
      case 'story_continue':
      default:
        return 'storytelling';
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const applyIkolDirectives = (res: EquolDispatchResult) => {
    const { directives, task } = res;
    if (directives.sceneUpdate) {
      onExecuteInternalAction({
        type: 'update_scene',
        payload: directives.sceneUpdate,
      });
    }
    if (directives.checkConfig) {
      onExecuteInternalAction({
        type: 'prepare_check',
        payload: directives.checkConfig,
      });
    }
    if (directives.requiresPlayerRoll && task?.id) {
      onSetPausedEquolTask({
        taskId: task.id,
        contextId: task.contextId || contextId,
        promptText: directives.promptText,
        requestedCheck: directives.checkConfig,
        createdAt: new Date().toISOString(),
      });
      if (directives.autoTriggerRoll) {
        onSwitchToDiceMode?.();
        onClose();
        setTimeout(() => {
          onExecuteInternalAction({ type: 'trigger_roll' });
        }, 120);
      }
    } else if (task?.status?.state === 'completed') {
      onSetPausedEquolTask(null);
    }
  };

  const sendPrompt = async (
    customQuery?: string,
    overrideMode?: IkolCoDmMode,
    options?: { skipAppendPlayer?: boolean }
  ) => {
    const cleanQuery = (customQuery ?? queryText).trim();
    if (!cleanQuery || isSending) return;

    const activeMode = overrideMode || coDmMode;
    if (overrideMode) setCoDmMode(overrideMode);
    if (!customQuery) setQueryText('');

    setLastAttempt({ query: cleanQuery, mode: activeMode });
    setIsSending(true);
    setSendError(null);
    setStreamingPreview('');

    const controller = new AbortController();
    abortRef.current = controller;

    const recentTurnsSnapshot = thread.slice(-6).map((t) => ({
      sender: t.sender,
      text: t.text,
    }));

    if (!options?.skipAppendPlayer) {
      setThread((prev) => [
        ...prev,
        {
          id: makeEntryId('p'),
          sender: 'player',
          text: cleanQuery,
          mode: activeMode,
          timestamp: new Date().toISOString(),
        },
      ]);
    }

    try {
      const res = await sendQueryToEquol({
        config: { ...config, mode: 'builtin' },
        userQuery: cleanQuery,
        domain: mapModeToDomain(activeMode),
        mode: activeMode,
        snapshot: tableSnapshot,
        recentTurns: recentTurnsSnapshot,
        contextId,
        signal: controller.signal,
        onProgress: (prog) => {
          if (prog.partialText) setStreamingPreview(prog.partialText);
        },
      });
      if (res.task?.contextId) {
        setContextId(res.task.contextId);
      }
      applyIkolDirectives(res);

      setThread((prev) => [
        ...prev,
        {
          id: makeEntryId('i'),
          sender: 'ikol',
          text: res.extractedText || 'پاسخ دریافت شد.',
          promptQuery: cleanQuery,
          mode: res.directives.mode || activeMode,
          taskState: res.task?.status?.state,
          directives: res.directives,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setSendError(formatUserFacingError(err));
      }
    } finally {
      abortRef.current = null;
      setStreamingPreview('');
      setIsSending(false);
    }
  };
  sendPromptRef.current = sendPrompt;

  const pendingPromptId = pendingPrompt?.id || null;
  useEffect(() => {
    if (!isOpen || !pendingPromptId || isSending) return;
    if (consumedPromptIdRef.current === pendingPromptId) return;
    const target = pendingPromptRef.current;
    if (!target || target.id !== pendingPromptId) return;
    consumedPromptIdRef.current = pendingPromptId;
    onConsumePendingPrompt?.();
    void sendPromptRef.current(target.query, target.mode);
  }, [isOpen, pendingPromptId, isSending, onConsumePendingPrompt]);

  const handleResumeWithLastRoll = async () => {
    if (!pausedEquolTask || !tableSnapshot.lastRoll || isSending) return;
    setIsSending(true);
    setSendError(null);
    setStreamingPreview('');

    const controller = new AbortController();
    abortRef.current = controller;

    const rollSummary = `نتیجه تاس ${tableSnapshot.lastRoll.checkLabel || tableSnapshot.checkLabel}: ${tableSnapshot.lastRoll.total} (${tableSnapshot.lastRoll.notation})`;
    setThread((prev) => [
      ...prev,
      {
        id: makeEntryId('p_roll'),
        sender: 'player',
        text: rollSummary,
        timestamp: new Date().toISOString(),
      },
    ]);

    try {
      const res = await resumeEquolTaskWithRoll({
        config: { ...config, mode: 'builtin' },
        taskId: pausedEquolTask.taskId,
        contextId: pausedEquolTask.contextId,
        roll: tableSnapshot.lastRoll,
        snapshot: tableSnapshot,
        signal: controller.signal,
        onProgress: (prog) => {
          if (prog.partialText) setStreamingPreview(prog.partialText);
        },
      });
      applyIkolDirectives(res);
      setThread((prev) => [
        ...prev,
        {
          id: makeEntryId('i_roll'),
          sender: 'ikol',
          text: res.extractedText || 'داستان با نتیجه تاس ادامه پیدا کرد.',
          taskState: res.task?.status?.state,
          directives: res.directives,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setSendError(formatUserFacingError(err));
      }
    } finally {
      abortRef.current = null;
      setStreamingPreview('');
      setIsSending(false);
    }
  };

  const handleApplyChoice = (choice: IkolChoiceOption, andRoll: boolean) => {
    setAppliedChoiceId(choice.id);
    if (choice.skill || choice.dc) {
      onExecuteInternalAction({
        type: 'prepare_check',
        payload: {
          ...(choice.skill ? { checkLabel: choice.skill } : {}),
          ...(choice.dc ? { dcValue: choice.dc, dcEnabled: true } : {}),
          diceType: 'd20',
        },
      });
    }
    if (choice.sceneBeat || choice.tone) {
      onExecuteInternalAction({
        type: 'update_scene',
        payload: {
          ...(choice.sceneBeat
            ? { currentBeat: choice.sceneBeat, appendBeat: choice.label }
            : { appendBeat: choice.label }),
          ...(choice.tone ? { sceneTone: choice.tone } : {}),
        },
      });
    }
    if (andRoll) {
      onSwitchToDiceMode?.();
      onClose();
      setTimeout(() => {
        onExecuteInternalAction({ type: 'trigger_roll', payload: { diceType: 'd20', count: 1 } });
      }, 120);
    }
  };

  const handleSpawnMapHook = (hook: IkolMapHookSuggestion) => {
    onExecuteInternalAction({ type: 'spawn_pin', payload: hook });
    setPinnedHookTitles((prev) => ({ ...prev, [hook.title]: true }));
  };

  const handleResetThread = () => {
    abortRef.current?.abort();
    const nextCtx =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ctx_${Date.now()}`;
    setContextId(nextCtx);
    setThread([]);
    setStreamingPreview('');
    setPinnedHookTitles({});
    setSendError(null);
    setLastAttempt(null);
    setAppliedChoiceId(null);
    onSetPausedEquolTask(null);
  };

  const hasFreshRollForPausedTask = Boolean(
    pausedEquolTask &&
      tableSnapshot.lastRoll &&
      tableSnapshot.lastRoll.timestamp >= new Date(pausedEquolTask.createdAt).getTime()
  );

  const srdMatches = lookupSrdRules(srdQuery);
  const cleanSrdQ = srdQuery.trim().toLowerCase();
  const matchedSkills = DND_5E_SKILLS.filter(
    (s) =>
      !cleanSrdQ ||
      s.nameEn.toLowerCase().includes(cleanSrdQ) ||
      s.nameFa.includes(srdQuery.trim()) ||
      s.ability.toLowerCase() === cleanSrdQ
  ).slice(0, 8);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ikol-companion-title"
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-6 bg-[#05050a]/75 backdrop-blur-xl"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={shouldReduceMotion ? { duration: 0 } : undefined}
            className="absolute inset-0 cursor-pointer"
            onClick={onClose}
          />

          <motion.div
            initial={shouldReduceMotion ? { opacity: 0 } : { scale: 0.97, y: 14, opacity: 0 }}
            animate={shouldReduceMotion ? { opacity: 1 } : { scale: 1, y: 0, opacity: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { scale: 0.97, y: 14, opacity: 0 }}
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : { type: 'spring', damping: 30, stiffness: 340 }
            }
            className="relative w-full max-w-5xl h-[min(860px,92vh)] flex flex-col bg-[#0d0b14]/92 backdrop-blur-2xl border border-white/14 ring-1 ring-inset ring-white/[0.05] rounded-[26px] overflow-hidden shadow-[0_32px_110px_rgba(0,0,0,.78)] z-10"
          >
            {/* Header */}
            <header className="px-5 sm:px-7 py-4 border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Feather className="w-5 h-5 text-[#dfc088] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2.5">
                    <h2
                      id="ikol-companion-title"
                      className="text-xl sm:text-[22px] font-serif font-semibold text-[#f6f1e8] leading-none truncate"
                    >
                      Ikol
                    </h2>
                    <span className="text-xs text-slate-400 truncate">
                      هم‌سفر داستان و راهنمای D&amp;D
                    </span>
                  </div>
                  <p dir="auto" className="text-[11px] text-slate-400/90 mt-1 tabular-nums truncate">
                    {campaignState.location} · {tableSnapshot.checkLabel}
                    {tableSnapshot.dcEnabled ? ` (DC ${tableSnapshot.dcValue})` : ''}
                    {tableSnapshot.canvasContext?.tokenCount
                      ? ` · ${tableSnapshot.canvasContext.tokenCount} توکن روی نقشه`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleResetThread}
                  className="p-2 rounded-full border border-white/10 text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#dfc088]/60"
                  title="شروع گفتگوی تازه"
                  aria-label="شروع گفتگوی تازه"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-full border border-white/10 text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#dfc088]/60"
                  aria-label="بستن ایکول"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Segmented Tabs & Language Switcher */}
            <div className="px-5 sm:px-7 border-b border-white/8 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-5 overflow-x-auto hide-scrollbar">
                {(
                  [
                    { id: 'companion', label: 'هم‌سفر و داستان' },
                    { id: 'scene', label: 'صحنه و قوانین 5e' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'py-3 text-xs sm:text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0',
                      activeTab === tab.id
                        ? 'border-[#dfc088] text-[#f5e3be]'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 text-[11px] text-slate-400 shrink-0">
                {(['fa', 'bilingual', 'en'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, preferredLanguage: lang }))}
                    className={cn(
                      'px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap',
                      config.preferredLanguage === lang
                        ? 'bg-white/10 text-[#f5e3be]'
                        : 'hover:text-slate-200'
                    )}
                  >
                    {lang === 'fa' ? 'فارسی' : lang === 'bilingual' ? 'دوزبانه' : 'EN'}
                  </button>
                ))}
              </div>
            </div>

            {/* Tab 1: Ask Ikol */}
            {activeTab === 'companion' && (
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Co-DM Focus Bar */}
                <div
                  dir="rtl"
                  className="px-5 sm:px-7 py-2.5 border-b border-white/6 flex flex-wrap items-center justify-between gap-2 bg-white/[0.015] shrink-0"
                >
                  <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar">
                    {CODM_MODES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCoDmMode(m)}
                        title={IKOL_MODE_LABELS[m].hintFa}
                        className={cn(
                          'px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0',
                          coDmMode === m
                            ? 'bg-[#dfc088]/16 text-[#f5e3be] border border-[#dfc088]/40'
                            : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-white/[0.04]'
                        )}
                      >
                        {IKOL_MODE_LABELS[m].fa}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab('scene')}
                    className="text-[11px] text-slate-400 hover:text-[#f5e3be] flex items-center gap-1.5 transition-colors cursor-pointer truncate max-w-xs"
                  >
                    <SlidersHorizontal className="w-3 h-3 shrink-0" />
                    <span className="truncate">{campaignState.location}</span>
                    <ChevronLeft className="w-3 h-3 shrink-0" />
                  </button>
                </div>

                {/* Conversation Thread */}
                <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-5 space-y-5 hide-scrollbar">
                  {thread.length === 0 && !streamingPreview ? (
                    <div className="h-full flex flex-col justify-center max-w-2xl mx-auto py-6 space-y-6">
                      <div dir="rtl" className="space-y-2.5 text-right">
                        <h3 className="font-serif text-2xl sm:text-[28px] font-bold text-[#f6f1e8] leading-[1.45]">
                          بگو سر میز چه خبره تا با هم ادامه‌ش بدیم.
                        </h3>
                        <p className="text-sm text-slate-400 leading-[1.8]">
                          می‌تونی برای ادامه صحنه نظر بخوای، سر دوراهی‌های گروه مشورت بگیری، دیالوگ NPC بسازی یا از ایکول بخوای چک و درجه سختی بعدی میز رو تنظیم کنه.
                        </p>
                      </div>

                      <div dir="rtl" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {QUICK_PROMPTS.map((item) => (
                          <button
                            key={item.label}
                            type="button"
                            onClick={() => sendPrompt(item.query, item.mode)}
                            disabled={isSending}
                            className="group text-right p-4 rounded-2xl border border-white/10 bg-white/[0.025] hover:bg-white/[0.06] hover:border-[#dfc088]/35 transition-all cursor-pointer disabled:opacity-50"
                          >
                            <p className="text-sm font-medium text-[#f5e3be] group-hover:text-white">
                              {item.label}
                            </p>
                            <p className="text-xs text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">
                              {item.query}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="max-w-3xl mx-auto space-y-5">
                      {thread.map((entry) => {
                        if (entry.sender === 'player') {
                          return (
                            <div key={entry.id} className="flex justify-end">
                              <div
                                dir="auto"
                                className="max-w-[85%] rounded-2xl rounded-tr-sm bg-white/[0.065] border border-white/10 px-4 py-3 text-sm text-slate-100 leading-relaxed whitespace-pre-wrap"
                              >
                                {entry.text}
                              </div>
                            </div>
                          );
                        }

                        const d = entry.directives;
                        return (
                          <article
                            key={entry.id}
                            className="space-y-3 pt-4 border-t border-white/8 first:border-t-0 first:pt-0"
                          >
                            <div
                              dir="rtl"
                              className="flex items-center justify-between gap-2 text-[11px] text-slate-400"
                            >
                              <span className="font-medium text-[#dfc088]">
                                ایکول · {entry.mode ? IKOL_MODE_LABELS[entry.mode].fa : 'هم‌سفر داستان'}
                              </span>
                              <span className="font-mono tabular-nums" dir="ltr">
                                {new Date(entry.timestamp).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>

                            <div
                              dir="auto"
                              className="text-sm sm:text-[15px] text-[#f3eee5] leading-[1.9] whitespace-pre-wrap"
                            >
                              {entry.text}
                            </div>

                            {/* Actionable Choices */}
                            {d && d.choices.length > 0 && (
                              <div dir="auto" className="pt-1 space-y-2">
                                <p className="text-[11px] text-slate-400">
                                  گزینه‌های پیشنهادی برای ادامه (با کلیک روی میز آماده می‌شود):
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  {d.choices.map((choice) => {
                                    const isApplied = appliedChoiceId === choice.id;
                                    return (
                                      <div
                                        key={choice.id}
                                        className={cn(
                                          'rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition-colors',
                                          isApplied
                                            ? 'border-[#dfc088]/60 bg-[#dfc088]/10'
                                            : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                                        )}
                                      >
                                        <div className="space-y-1">
                                          <p className="text-xs font-semibold text-[#f5e3be] leading-snug">
                                            {choice.label}
                                          </p>
                                          {choice.hint && (
                                            <p className="text-[11px] text-slate-400 leading-relaxed">
                                              {choice.hint}
                                            </p>
                                          )}
                                          {(choice.skill || choice.dc) && (
                                            <p className="text-[10px] font-mono text-[#dfc088]/90 pt-0.5 tabular-nums">
                                              {choice.skill || 'Ability Check'}
                                              {choice.dc ? ` · DC ${choice.dc}` : ''}
                                            </p>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-1.5 pt-1">
                                          <button
                                            type="button"
                                            onClick={() => handleApplyChoice(choice, false)}
                                            className="flex-1 py-1.5 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[11px] text-slate-100 cursor-pointer transition-colors whitespace-nowrap"
                                          >
                                            {isApplied ? 'اعمال شد' : 'انتخاب'}
                                          </button>
                                          {(choice.skill || choice.dc) && (
                                            <button
                                              type="button"
                                              onClick={() => handleApplyChoice(choice, true)}
                                              className="py-1.5 px-2.5 rounded-lg bg-[#dfc088]/20 hover:bg-[#dfc088]/35 text-[11px] text-[#f6e2b7] cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap"
                                              title="ست کردن چک و پرتاب تاس"
                                            >
                                              <Dices className="w-3 h-3" />
                                              <span>تاس</span>
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Suggested Check Bar */}
                            {d?.checkConfig && (
                              <div
                                dir="auto"
                                className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs border-t border-white/8"
                              >
                                <span className="text-slate-300">
                                  چک پیشنهادی:{' '}
                                  <strong className="text-[#f5e3be] font-medium">
                                    {d.checkConfig.checkLabel || tableSnapshot.checkLabel}
                                  </strong>
                                  {d.checkConfig.dcValue ? ` · DC ${d.checkConfig.dcValue}` : ''}
                                  {d.checkConfig.advantageMode === 'advantage'
                                    ? ' · مزیت (Advantage)'
                                    : d.checkConfig.advantageMode === 'disadvantage'
                                    ? ' · نقص (Disadvantage)'
                                    : ''}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onExecuteInternalAction({
                                      type: 'prepare_check',
                                      payload: d.checkConfig!,
                                    });
                                    onSwitchToDiceMode?.();
                                    onClose();
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-[#dfc088]/20 hover:bg-[#dfc088]/32 text-[#f6e2b7] font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                                >
                                  <Dices className="w-3.5 h-3.5" />
                                  <span>برو روی میز سه‌بعدی</span>
                                </button>
                              </div>
                            )}

                            {/* Suggested Map Pins for Canvas */}
                            {d && d.mapHooks.length > 0 && (
                              <div dir="auto" className="flex flex-wrap gap-2 pt-1">
                                {d.mapHooks.map((hook) => {
                                  const pinned = pinnedHookTitles[hook.title];
                                  return (
                                    <button
                                      key={hook.title}
                                      type="button"
                                      disabled={pinned}
                                      onClick={() => handleSpawnMapHook(hook)}
                                      className={cn(
                                        'px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer',
                                        pinned
                                          ? 'border-emerald-400/30 text-emerald-200 bg-emerald-400/10'
                                          : 'border-white/12 bg-white/[0.03] hover:border-[#dfc088]/45 text-slate-200'
                                      )}
                                      title={hook.notes}
                                    >
                                      <MapPin className="w-3 h-3 text-[#dfc088]" />
                                      <span>{pinned ? `پین شد: ${hook.title}` : `پین نقشه: ${hook.title}`}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {/* Turn Utility Actions */}
                            <div dir="rtl" className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-400">
                              <button
                                type="button"
                                onClick={() => copyText(entry.id, entry.text)}
                                className="px-2.5 py-1.5 rounded-lg border border-white/10 hover:border-white/25 hover:text-slate-100 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                {copiedKey === entry.id ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedKey === entry.id ? 'کپی شد' : 'کپی پاسخ'}</span>
                              </button>

                              {entry.promptQuery && (
                                <button
                                  type="button"
                                  disabled={isSending}
                                  onClick={() => void sendPrompt(entry.promptQuery, entry.mode)}
                                  className="px-2.5 py-1.5 rounded-lg border border-white/10 hover:border-white/25 hover:text-slate-100 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>تلاش دوباره</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isSending}
                                onClick={() =>
                                  void sendPrompt(
                                    'با توجه به همین صحنه، قدم بعدی داستان چطور می‌تونه به‌شکل طبیعی ادامه پیدا کنه؟',
                                    'story_continue'
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-[#dfc088]/25 hover:border-[#dfc088]/55 text-[#f5e3be] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
                              >
                                <Feather className="w-3 h-3 text-[#dfc088]" />
                                <span>ادامه داستان</span>
                              </button>
                            </div>
                          </article>
                        );
                      })}

                      {streamingPreview && (
                        <article className="space-y-2 pt-4 border-t border-white/10">
                          <span className="text-[11px] font-medium text-[#dfc088]">
                            ایکول · در حال نوشتن...
                          </span>
                          <p
                            dir="auto"
                            className="text-sm text-[#f3eee5] leading-[1.9] whitespace-pre-wrap"
                          >
                            {streamingPreview}
                          </p>
                        </article>
                      )}
                      <div ref={threadEndRef} />
                    </div>
                  )}
                </div>

                {/* Roll Prompt & Composer */}
                <div className="px-5 sm:px-7 py-4 border-t border-white/10 bg-[#0b0913]/85 space-y-3 shrink-0">
                  {pausedEquolTask && (
                    <div
                      dir="rtl"
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[#dfc088]/40 bg-[#dfc088]/10 text-xs max-w-3xl mx-auto"
                    >
                      <span dir="auto" className="text-[#f5e3be] flex-1 min-w-[200px]">
                        منتظر نتیجه تاس روی میز
                        {pausedEquolTask.requestedCheck?.checkLabel
                          ? ` (${pausedEquolTask.requestedCheck.checkLabel}${
                              pausedEquolTask.requestedCheck.dcValue
                                ? ` DC ${pausedEquolTask.requestedCheck.dcValue}`
                                : ''
                            })`
                          : ''}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {hasFreshRollForPausedTask ? (
                          <button
                            type="button"
                            onClick={handleResumeWithLastRoll}
                            disabled={isSending}
                            className="px-3 py-1.5 rounded-lg bg-[#e5cb94] hover:bg-[#f2dfb7] text-[#120e1b] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>ادامه با تاس ({tableSnapshot.lastRoll?.total})</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onSwitchToDiceMode?.();
                              onClose();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 text-[#f6e2b7] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Dices className="w-3.5 h-3.5" />
                            <span>پرتاب روی میز سه‌بعدی</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSetPausedEquolTask(null)}
                          className="text-slate-400 hover:text-white px-1.5 py-1 cursor-pointer"
                        >
                          بستن
                        </button>
                      </div>
                    </div>
                  )}

                  {sendError && (
                    <div
                      dir="rtl"
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200 max-w-3xl mx-auto"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span dir="auto" className="break-words">{sendError}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {lastAttempt && (
                          <button
                            type="button"
                            disabled={isSending}
                            onClick={() =>
                              void sendPrompt(lastAttempt.query, lastAttempt.mode, {
                                skipAppendPlayer: true,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-100 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>تلاش دوباره</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab('scene')}
                          className="px-2.5 py-1 rounded-lg border border-white/15 hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>قوانین ۵e</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-end gap-2.5 max-w-3xl mx-auto">
                    <textarea
                      dir="auto"
                      rows={2}
                      value={queryText}
                      onChange={(e) => setQueryText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void sendPrompt();
                        }
                      }}
                      placeholder="از ایکول بپرس: مثلاً ادامه داستان چی بشه؟ یا بین دو راه کدوم منطقی‌تره؟ (Enter برای ارسال)"
                      className="flex-1 px-4 py-3 rounded-2xl bg-white/[0.045] border border-white/14 focus:border-[#dfc088]/70 text-sm text-slate-100 placeholder:text-slate-500 outline-none resize-none leading-relaxed"
                    />
                    {isSending ? (
                      <button
                        type="button"
                        onClick={() => abortRef.current?.abort()}
                        className="h-11 px-4 rounded-2xl border border-rose-400/45 bg-rose-500/15 text-rose-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>توقف</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void sendPrompt()}
                        disabled={!queryText.trim()}
                        className="h-11 px-5 rounded-2xl bg-[#dfc088] hover:bg-[#ebd19f] text-[#110d1a] text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 shrink-0 whitespace-nowrap"
                      >
                        <Send className="w-4 h-4" />
                        <span>بپرس</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Shared Scene & Deterministic 5e Rules */}
            {activeTab === 'scene' && (
              <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-6 hide-scrollbar">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
                  {/* Left: Shared Scene State Editor */}
                  <section dir="rtl" className="space-y-4">
                    <div className="border-b border-white/10 pb-2.5 flex items-baseline justify-between gap-2">
                      <h3 className="font-serif text-lg font-medium text-[#f5e3be]">
                        وضعیت صحنه و کمپین
                      </h3>
                      <span className="text-[11px] text-slate-400">هم‌زمان برای ایکول و میز</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-400 mb-1.5">نام کمپین</label>
                        <input
                          dir="auto"
                          type="text"
                          value={campaignState.campaignTitle}
                          onChange={(e) => onUpdateCampaignState({ campaignTitle: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/12 focus:border-[#dfc088] text-slate-100 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1.5">مکان فعلی صحنه</label>
                        <input
                          dir="auto"
                          type="text"
                          value={campaignState.location}
                          onChange={(e) => onUpdateCampaignState({ location: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/12 focus:border-[#dfc088] text-slate-100 outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <span className="block text-slate-400">حال‌وهوای صحنه</span>
                      <div className="flex flex-wrap gap-1.5">
                        {SCENE_TONES.map((tone) => (
                          <button
                            key={tone.id}
                            type="button"
                            onClick={() => onUpdateCampaignState({ sceneTone: tone.id })}
                            className={cn(
                              'px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer whitespace-nowrap',
                              campaignState.sceneTone === tone.id
                                ? 'bg-[#dfc088]/18 border-[#dfc088]/55 text-[#f6e2b7]'
                                : 'border-white/10 text-slate-400 hover:text-white'
                            )}
                          >
                            {tone.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="text-xs">
                      <label className="block text-slate-400 mb-1.5">شخصیت‌های حاضر (NPC)</label>
                      <input
                        dir="auto"
                        type="text"
                        value={npcInput}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNpcInput(val);
                          onUpdateCampaignState({
                            activeNpcs: val
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          });
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/12 focus:border-[#dfc088] text-slate-100 outline-none"
                      />
                    </div>

                    <div className="text-xs">
                      <label className="block text-slate-400 mb-1.5">اتفاق یا موقعیت فعلی داستان</label>
                      <textarea
                        dir="auto"
                        rows={3}
                        value={campaignState.currentBeat}
                        onChange={(e) => onUpdateCampaignState({ currentBeat: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/12 focus:border-[#dfc088] text-slate-100 outline-none resize-none leading-relaxed"
                      />
                    </div>

                    <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-4 text-xs text-slate-300">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.includeTableContext}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              includeTableContext: e.target.checked,
                            }))
                          }
                          className="accent-[#dfc088]"
                        />
                        <span>ارسال خودکار وضعیت میز و نقشه به ایکول</span>
                      </label>
                    </div>
                  </section>

                  {/* Right: 5e Skills & SRD Lookup */}
                  <section className="space-y-4">
                    <div dir="rtl" className="border-b border-white/10 pb-2.5 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#dfc088]" />
                      <h3 className="font-serif text-lg font-medium text-[#f5e3be]">
                        مهارت‌ها و مرجع سریع D&amp;D 5e
                      </h3>
                    </div>

                    <input
                      dir="auto"
                      type="text"
                      value={srdQuery}
                      onChange={(e) => setSrdQuery(e.target.value)}
                      placeholder="جستجو در مهارت یا قانون: persuasion, stealth, cover, rest..."
                      className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/12 focus:border-[#dfc088] text-xs text-slate-100 outline-none"
                    />

                    {matchedSkills.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                        {matchedSkills.map((sk) => (
                          <button
                            key={sk.id}
                            type="button"
                            onClick={() => {
                              onExecuteInternalAction({
                                type: 'prepare_check',
                                payload: { checkLabel: sk.nameEn },
                              });
                              onSwitchToDiceMode?.();
                              onClose();
                            }}
                            className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.03] border border-white/8 hover:border-[#dfc088]/45 text-left cursor-pointer transition-colors"
                          >
                            <span className="text-slate-200 truncate">
                              {sk.nameEn} · <span className="text-slate-400">{sk.nameFa}</span>
                            </span>
                            <span className="font-mono text-[10px] text-[#dfc088] ml-2 shrink-0">
                              {sk.ability}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="space-y-2.5 pt-1">
                      {srdMatches.slice(0, 4).map((entry) => (
                        <div
                          key={entry.id}
                          className="pb-2.5 border-b border-white/8 last:border-b-0 space-y-1"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-serif font-semibold text-[#f5e3be]">
                              {entry.title}
                            </span>
                          </div>
                          <p dir="rtl" className="text-xs text-slate-300 leading-relaxed">
                            {entry.summaryFa}
                          </p>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            {entry.summaryEn}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
