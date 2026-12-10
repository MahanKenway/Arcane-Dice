import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  X,
  Compass,
  Send,
  Copy,
  Check,
  Sparkles,
  BookOpen,
  AlertCircle,
  RotateCcw,
  RefreshCw,
  ShieldCheck,
  Dices,
  MapPin,
  Square,
  ChevronRight,
  SlidersHorizontal,
  Globe,
} from 'lucide-react';
import type { A2AAgentCard, A2ATaskState, EquolConnectionConfig } from '../a2a/types';
import {
  DND_5E_SKILLS,
  createEquolA2AMessage,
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
  discoverEquolAgentCard,
  isBuiltinIkolMode,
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
  tableSnapshot: DndTableSnapshot;
  campaignState: DndCampaignSharedState;
  onUpdateCampaignState: (patch: UpdateScenePayload) => void;
  pausedEquolTask: PausedEquolTask | null;
  onSetPausedEquolTask: (task: PausedEquolTask | null) => void;
  agentCard: A2AAgentCard;
  onExecuteInternalAction: (action: InternalAgentAction) => Record<string, unknown>;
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
    query: 'به عنوان کمک‌داور، با توجه به موقعیت فعلی صحنه و آخرین تاس میز، کمک کن داستان به‌شکل طبیعی و جذاب ادامه پیدا کنه.',
    mode: 'story_continue',
  },
  {
    label: 'گزینه‌های تصمیم گروه',
    query: 'گروه الان سر یک دوراهی هست. چند انتخاب منطقی و متنوع (اجتماعی، مخفی‌کاری یا خلاقانه) با پیامدهای احتمالی پیشنهاد بده تا تصمیم بگیریم.',
    mode: 'party_decision',
  },
  {
    label: 'دیالوگ و واکنش NPC',
    query: 'شخصیت‌های حاضر در این صحنه الان چه حسی دارن و با چه لحنی به گروه واکنش نشون میدن؟ یک دیالوگ کوتاه و طبیعی بگو.',
    mode: 'npc_voice',
  },
  {
    label: 'پیشنهاد تاس بعدی',
    query: 'با توجه به شرایط الان میز، چه چک یا تاسی الان طبیعی‌تره و درجه سختی مناسبش چقدره؟',
    mode: 'table_ruling',
  },
];

const SCENE_TONES: { id: DndSceneTone; label: string }[] = [
  { id: 'exploration', label: 'Exploration' },
  { id: 'social', label: 'Social' },
  { id: 'combat', label: 'Combat' },
  { id: 'mystery', label: 'Mystery' },
  { id: 'rest', label: 'Camp / Rest' },
];

export default function A2ABridgeModal({
  isOpen,
  onClose,
  tableSnapshot,
  campaignState,
  onUpdateCampaignState,
  pausedEquolTask,
  onSetPausedEquolTask,
  agentCard,
  onExecuteInternalAction,
}: A2ABridgeModalProps) {
  const [activeTab, setActiveTab] = useState<'companion' | 'scene' | 'connections'>('companion');
  const [config, setConfig] = useState<EquolConnectionConfig>(() => loadEquolConfig());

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
  const [dispatchResult, setDispatchResult] = useState<EquolDispatchResult | null>(null);

  const [appliedChoiceId, setAppliedChoiceId] = useState<string | null>(null);
  const [pinnedHookTitles, setPinnedHookTitles] = useState<Record<string, boolean>>({});

  const [discoveredCard, setDiscoveredCard] = useState<A2AAgentCard | null>(null);
  const [discoveredUrl, setDiscoveredUrl] = useState<string | null>(null);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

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

  const builtinMode = isBuiltinIkolMode(config);

  useEffect(() => {
    saveEquolConfig(config);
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

  const applyEquolDirectives = (res: EquolDispatchResult) => {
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
        onExecuteInternalAction({ type: 'trigger_roll' });
      }
    } else if (task?.status?.state === 'completed') {
      onSetPausedEquolTask(null);
    }
  };

  const sendPrompt = async (customQuery?: string, overrideMode?: IkolCoDmMode) => {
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

    setThread((prev) => [
      ...prev,
      {
        id: `p_${Date.now()}`,
        sender: 'player',
        text: cleanQuery,
        mode: activeMode,
        timestamp: new Date().toISOString(),
      },
    ]);

    try {
      const res = await sendQueryToEquol({
        config,
        userQuery: cleanQuery,
        domain: mapModeToDomain(activeMode),
        mode: activeMode,
        snapshot: tableSnapshot,
        contextId,
        signal: controller.signal,
        onProgress: (prog) => {
          if (prog.partialText) setStreamingPreview(prog.partialText);
        },
      });
      if (res.task?.contextId) {
        setContextId(res.task.contextId);
      }
      setDispatchResult(res);
      applyEquolDirectives(res);

      setThread((prev) => [
        ...prev,
        {
          id: `i_${Date.now()}`,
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
        setSendError(err?.message || 'ارتباط با ایکول برقرار نشد.');
      }
    } finally {
      abortRef.current = null;
      setStreamingPreview('');
      setIsSending(false);
    }
  };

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
        id: `p_roll_${Date.now()}`,
        sender: 'player',
        text: rollSummary,
        timestamp: new Date().toISOString(),
      },
    ]);

    try {
      const res = await resumeEquolTaskWithRoll({
        config,
        taskId: pausedEquolTask.taskId,
        contextId: pausedEquolTask.contextId,
        roll: tableSnapshot.lastRoll,
        snapshot: tableSnapshot,
        signal: controller.signal,
        onProgress: (prog) => {
          if (prog.partialText) setStreamingPreview(prog.partialText);
        },
      });
      setDispatchResult(res);
      applyEquolDirectives(res);
      setThread((prev) => [
        ...prev,
        {
          id: `i_roll_${Date.now()}`,
          sender: 'ikol',
          text: res.extractedText || 'داستان با نتیجه تاس ادامه پیدا کرد.',
          taskState: res.task?.status?.state,
          directives: res.directives,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setSendError(err?.message || 'ادامه گفتگو با نتیجه تاس ناموفق بود.');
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
          ...(choice.sceneBeat ? { currentBeat: choice.sceneBeat, appendBeat: choice.label } : { appendBeat: choice.label }),
          ...(choice.tone ? { sceneTone: choice.tone } : {}),
        },
      });
    }
    if (andRoll) {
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

  const handleDiscover = async () => {
    if (!config.baseUrl.trim()) {
      setDiscoveryError('Enter an external A2A base URL first.');
      return;
    }
    setIsDiscovering(true);
    setDiscoveryError(null);
    try {
      const res = await discoverEquolAgentCard(config.baseUrl, config.authToken);
      setDiscoveredCard(res.card);
      setDiscoveredUrl(res.discoveredAt);
      setConfig((prev) => ({
        ...prev,
        mode: 'external',
        agentName: res.card.name || prev.agentName,
        rpcEndpoint: res.preferredRpcUrl,
        useStreaming:
          res.card.capabilities?.streaming !== undefined
            ? Boolean(res.card.capabilities.streaming)
            : prev.useStreaming,
      }));
    } catch (err: any) {
      setDiscoveredCard(null);
      setDiscoveredUrl(null);
      setDiscoveryError(err?.message || 'Discovery failed.');
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleResetThread = () => {
    abortRef.current?.abort();
    const nextCtx =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ctx_${Date.now()}`;
    setContextId(nextCtx);
    setThread([]);
    setDispatchResult(null);
    setSendError(null);
    setAppliedChoiceId(null);
    onSetPausedEquolTask(null);
  };

  const hasFreshRollForPausedTask = Boolean(
    pausedEquolTask &&
      tableSnapshot.lastRoll &&
      tableSnapshot.lastRoll.timestamp >= new Date(pausedEquolTask.createdAt).getTime()
  );

  const originUrl =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const srdMatches = lookupSrdRules(srdQuery);
  const cleanSrdQ = srdQuery.trim().toLowerCase();
  const matchedSkills = DND_5E_SKILLS.filter(
    (s) =>
      !cleanSrdQ ||
      s.nameEn.toLowerCase().includes(cleanSrdQ) ||
      s.nameFa.includes(srdQuery.trim()) ||
      s.ability.toLowerCase() === cleanSrdQ
  ).slice(0, 8);

  const sampleEnvelope = {
    jsonrpc: '2.0',
    id: 'ikol-sample-1',
    method: config.useStreaming ? 'message/stream' : 'message/send',
    params: {
      message: createEquolA2AMessage({
        userQuery: queryText.trim() || 'ادامه صحنه فعلی را پیشنهاد بده.',
        domain: mapModeToDomain(coDmMode),
        mode: coDmMode,
        preferredLanguage: config.preferredLanguage || 'fa',
        snapshot: tableSnapshot,
        includeTableContext: config.includeTableContext,
        includeRecentHistory: config.includeRecentHistory,
        contextId,
      }),
    },
  };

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
            className="relative w-full max-w-5xl h-[min(860px,92vh)] flex flex-col bg-[linear-gradient(155deg,rgba(24,20,33,.94),rgba(10,11,18,.96))] border border-white/14 rounded-[26px] overflow-hidden shadow-[0_32px_110px_rgba(0,0,0,.78)] z-10"
          >
            {/* Clean Anti-Slop Header */}
            <header className="px-5 sm:px-7 py-4 border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="h-10 w-10 rounded-xl border border-[#dfc088]/35 bg-[#dfc088]/10 flex items-center justify-center text-[#f3dfb6] shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2.5">
                    <h2
                      id="ikol-companion-title"
                      className="text-lg sm:text-xl font-serif font-semibold text-[#f6f1e8] tracking-wide truncate"
                    >
                      Ikol
                    </h2>
                    <span className="text-xs text-slate-400 truncate">
                      هم‌سفر داستان و کمک‌داور D&amp;D
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400/90 mt-0.5 truncate">
                    {builtinMode ? 'Built-in A2A Co-DM' : config.agentName} ·{' '}
                    {config.preferredLanguage === 'en'
                      ? 'English'
                      : config.preferredLanguage === 'bilingual'
                      ? 'فارسی / EN'
                      : 'فارسی'}{' '}
                    · {tableSnapshot.checkLabel}
                    {tableSnapshot.dcEnabled ? ` DC ${tableSnapshot.dcValue}` : ''}
                    {tableSnapshot.canvasContext?.mapName
                      ? ` · ${tableSnapshot.canvasContext.mapName}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleResetThread}
                  className="p-2 rounded-full border border-white/10 text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
                  title="شروع گفتگوی تازه / New conversation"
                  aria-label="New conversation"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-full border border-white/10 text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
                  aria-label="Close Ikol"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Minimal Segmented Tabs */}
            <div className="px-5 sm:px-7 border-b border-white/8 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-5 overflow-x-auto hide-scrollbar">
                {(
                  [
                    { id: 'companion', label: 'هم‌سفر و داستان' },
                    { id: 'scene', label: 'صحنه و قوانین 5e' },
                    { id: 'connections', label: 'اتصال A2A' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'py-3 text-xs sm:text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap',
                      activeTab === tab.id
                        ? 'border-[#dfc088] text-[#f5e3be]'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Quiet Language Toggle */}
              <div className="hidden sm:flex items-center gap-1 text-[11px] text-slate-400">
                {(['fa', 'bilingual', 'en'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, preferredLanguage: lang }))}
                    className={cn(
                      'px-2 py-1 rounded-md transition-colors cursor-pointer',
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

            {/* Tab 1: Ask Ikol (Main Co-DM Conversation Canvas) */}
            {activeTab === 'companion' && (
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Co-DM Focus Selector & Live Context Summary */}
                <div className="px-5 sm:px-7 py-2.5 border-b border-white/6 flex flex-wrap items-center justify-between gap-2 bg-white/[0.015] shrink-0">
                  <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar">
                    {CODM_MODES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCoDmMode(m)}
                        title={IKOL_MODE_LABELS[m].hintFa}
                        className={cn(
                          'px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap',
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
                    className="text-[11px] text-slate-400 hover:text-[#f5e3be] flex items-center gap-1 transition-colors cursor-pointer truncate max-w-xs"
                  >
                    <SlidersHorizontal className="w-3 h-3 shrink-0" />
                    <span className="truncate">{campaignState.location}</span>
                    <ChevronRight className="w-3 h-3 shrink-0" />
                  </button>
                </div>

                {/* Conversation Thread */}
                <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-5 space-y-5 hide-scrollbar">
                  {thread.length === 0 && !streamingPreview ? (
                    <div className="h-full flex flex-col justify-center max-w-2xl mx-auto py-6 space-y-6">
                      <div dir="rtl" className="space-y-2 text-right">
                        <h3 className="font-serif text-2xl sm:text-3xl font-medium text-[#f6f1e8] leading-snug">
                          بگو سر میز چه خبره تا با هم ادامه‌ش بدیم.
                        </h3>
                        <p className="text-sm text-slate-400 leading-relaxed">
                          می‌تونی برای ادامه صحنه نظر بخوای، سر دوراهی‌های گروه مشورت بگیری، دیالوگ NPC بسازی یا از ایکول بخوای چک و درجه سختی بعدی میز رو تنظیم کنه.
                        </p>
                      </div>

                      <div dir="rtl" className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {QUICK_PROMPTS.map((item) => (
                          <button
                            key={item.label}
                            type="button"
                            onClick={() => sendPrompt(item.query, item.mode)}
                            disabled={isSending}
                            className="group text-right p-3.5 rounded-2xl border border-white/10 bg-white/[0.025] hover:bg-white/[0.06] hover:border-[#dfc088]/35 transition-all cursor-pointer disabled:opacity-50"
                          >
                            <p className="text-sm font-medium text-[#f5e3be] group-hover:text-white">
                              {item.label}
                            </p>
                            <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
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
                                className="max-w-[85%] rounded-2xl rounded-tr-sm bg-white/[0.06] border border-white/10 px-4 py-3 text-sm text-slate-100 leading-relaxed whitespace-pre-wrap"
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
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                              <span className="font-medium text-[#dfc088]">
                                Ikol · {entry.mode ? IKOL_MODE_LABELS[entry.mode].fa : 'هم‌سفر'}
                                {d?.providerUsed ? ` · ${d.providerUsed}` : ''}
                              </span>
                              <span className="font-mono tabular-nums">
                                {new Date(entry.timestamp).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>

                            <div
                              dir="auto"
                              className="text-sm sm:text-[15px] text-[#f3eee5] leading-[1.85] whitespace-pre-wrap"
                            >
                              {entry.text}
                            </div>

                            {/* Actionable Choices */}
                            {d && d.choices.length > 0 && (
                              <div dir="auto" className="pt-1 space-y-2">
                                <p className="text-[11px] text-slate-400">
                                  گزینه‌های پیشنهادی برای ادامه (با کلیک روی میز ست می‌شود):
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  {d.choices.map((choice) => {
                                    const isApplied = appliedChoiceId === choice.id;
                                    return (
                                      <div
                                        key={choice.id}
                                        className={cn(
                                          'rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-colors',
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
                                            <p className="text-[10px] font-mono text-[#dfc088]/90 pt-0.5">
                                              {choice.skill || 'Ability Check'}
                                              {choice.dc ? ` · DC ${choice.dc}` : ''}
                                            </p>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-1.5 pt-1">
                                          <button
                                            type="button"
                                            onClick={() => handleApplyChoice(choice, false)}
                                            className="flex-1 py-1.5 px-2 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[11px] text-slate-100 cursor-pointer transition-colors whitespace-nowrap"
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
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs border-t border-white/8">
                                <span className="text-slate-300">
                                  چک پیشنهادی:{' '}
                                  <strong className="text-[#f5e3be] font-medium">
                                    {d.checkConfig.checkLabel || tableSnapshot.checkLabel}
                                  </strong>
                                  {d.checkConfig.dcValue ? ` · DC ${d.checkConfig.dcValue}` : ''}
                                  {d.checkConfig.advantageMode && d.checkConfig.advantageMode !== 'none'
                                    ? ` · ${d.checkConfig.advantageMode}`
                                    : ''}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onExecuteInternalAction({
                                      type: 'prepare_check',
                                      payload: d.checkConfig!,
                                    });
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
                            {/* Turn Utility Actions: Copy, Retry, Continue Story */}
                            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-400">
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
                                <Sparkles className="w-3 h-3 text-[#dfc088]" />
                                <span>ادامه داستان</span>
                              </button>
                            </div>
                          </article>
                        );
                      })}

                      {streamingPreview && (
                        <article className="space-y-2 pt-4 border-t border-white/10">
                          <span className="text-[11px] font-medium text-[#dfc088]">
                            Ikol · در حال پاسخ...
                          </span>
                          <p
                            dir="auto"
                            className="text-sm text-[#f3eee5] leading-[1.85] whitespace-pre-wrap"
                          >
                            {streamingPreview}
                          </p>
                        </article>
                      )}
                      <div ref={threadEndRef} />
                    </div>
                  )}
                </div>

                {/* HITL Input-Required Prompt & Composer */}
                <div className="px-5 sm:px-7 py-4 border-t border-white/10 bg-[#0b0913]/85 space-y-3 shrink-0">
                  {pausedEquolTask && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[#dfc088]/40 bg-[#dfc088]/10 text-xs">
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
                            onClick={onClose}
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
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200 max-w-3xl mx-auto">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span dir="auto" className="break-words">{sendError}</span>
                      </div>
                      {lastAttempt && (
                        <button
                          type="button"
                          disabled={isSending}
                          onClick={() => void sendPrompt(lastAttempt.query, lastAttempt.mode)}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-100 flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>تلاش دوباره</span>
                        </button>
                      )}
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
                  <section className="space-y-4">
                    <div className="border-b border-white/10 pb-2.5 flex items-baseline justify-between">
                      <h3 className="font-serif text-lg font-medium text-[#f5e3be]">
                        وضعیت صحنه و کمپین
                      </h3>
                      <span className="text-[11px] text-slate-400">هم‌زمان برای ایکول و میز</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-400 mb-1.5">Campaign Title</label>
                        <input
                          dir="auto"
                          type="text"
                          value={campaignState.campaignTitle}
                          onChange={(e) => onUpdateCampaignState({ campaignTitle: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/12 focus:border-[#dfc088] text-slate-100 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1.5">Location</label>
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
                      <span className="block text-slate-400">Scene Tone</span>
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
                      <label className="block text-slate-400 mb-1.5">Active NPCs</label>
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
                      <label className="block text-slate-400 mb-1.5">Current Narrative Beat</label>
                      <textarea
                        dir="auto"
                        rows={3}
                        value={campaignState.currentBeat}
                        onChange={(e) => onUpdateCampaignState({ currentBeat: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/12 focus:border-[#dfc088] text-slate-100 outline-none resize-none leading-relaxed"
                      />
                    </div>

                    {tableSnapshot.lastRoll?.attestation && (
                      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-xs text-slate-300">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                          <span>
                            Last Roll Attested · {tableSnapshot.lastRoll.total} ({tableSnapshot.lastRoll.attestation.source})
                          </span>
                        </span>
                        <code className="font-mono text-[10px] text-slate-400 truncate max-w-[140px]">
                          {tableSnapshot.lastRoll.attestation.digest}
                        </code>
                      </div>
                    )}
                  </section>

                  {/* Right: 5e Skills & SRD Lookup */}
                  <section className="space-y-4">
                    <div className="border-b border-white/10 pb-2.5 flex items-center gap-2">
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
                      <div className="grid grid-cols-2 gap-1.5 text-xs">
                        {matchedSkills.map((sk) => (
                          <button
                            key={sk.id}
                            type="button"
                            onClick={() =>
                              onExecuteInternalAction({
                                type: 'prepare_check',
                                payload: { checkLabel: sk.nameEn },
                              })
                            }
                            className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.03] border border-white/8 hover:border-[#dfc088]/45 text-left cursor-pointer transition-colors"
                          >
                            <span className="text-slate-200 truncate">{sk.nameEn}</span>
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
                            <span className="text-[10px] font-mono text-slate-500">
                              {entry.category}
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

            {/* Tab 3: A2A Provider & Protocol Contract */}
            {activeTab === 'connections' && (
              <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-6 space-y-6 hide-scrollbar">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
                  {/* Left: Mode Toggle + External Federation */}
                  <section className="space-y-4">
                    <div className="border-b border-white/10 pb-2.5 flex items-center justify-between">
                      <h3 className="font-serif text-lg font-medium text-[#f5e3be]">
                        مسیر اجرای ایجنت A2A
                      </h3>
                      <span className="text-[11px] text-slate-400 font-mono">
                        {builtinMode ? '/a2a (Local / Edge)' : 'External A2A'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            mode: 'builtin',
                            agentName: 'Ikol Co-DM (ایکول)',
                          }))
                        }
                        className={cn(
                          'p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1',
                          builtinMode
                            ? 'border-[#dfc088]/60 bg-[#dfc088]/10 text-[#f5e3be]'
                            : 'border-white/10 bg-white/[0.02] text-slate-300 hover:border-white/25'
                        )}
                      >
                        <p className="font-semibold">Built-in Ikol Co-DM</p>
                        <p className="text-[11px] text-slate-400">
                          اجرای مستقیم روی سرور خود اپ و کلادفلر ورکر
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            mode: 'external',
                          }))
                        }
                        className={cn(
                          'p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1',
                          !builtinMode
                            ? 'border-[#dfc088]/60 bg-[#dfc088]/10 text-[#f5e3be]'
                            : 'border-white/10 bg-white/[0.02] text-slate-300 hover:border-white/25'
                        )}
                      >
                        <p className="font-semibold">External A2A Agent</p>
                        <p className="text-[11px] text-slate-400">
                          اتصال به ورکر یا سرور A2A دلخواه
                        </p>
                      </button>
                    </div>

                    {!builtinMode && (
                      <div className="space-y-3 pt-1 text-xs">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-slate-400">External Agent Base URL</label>
                            <button
                              type="button"
                              onClick={() =>
                                setConfig((prev) => ({
                                  ...prev,
                                  baseUrl: 'https://ikol.mahankenway.workers.dev',
                                  rpcEndpoint: 'https://ikol.mahankenway.workers.dev/a2a',
                                }))
                              }
                              className="text-[11px] text-[#dfc088] hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <Globe className="w-3 h-3" />
                              <span>ikol.mahankenway.workers.dev</span>
                            </button>
                          </div>
                          <input
                            type="url"
                            value={config.baseUrl}
                            onChange={(e) =>
                              setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))
                            }
                            placeholder="https://your-a2a-worker.workers.dev"
                            className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/14 focus:border-[#dfc088] text-slate-100 font-mono outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-400 mb-1">JSON-RPC Endpoint</label>
                          <input
                            type="url"
                            value={config.rpcEndpoint || ''}
                            onChange={(e) =>
                              setConfig((prev) => ({ ...prev, rpcEndpoint: e.target.value }))
                            }
                            placeholder="https://your-a2a-worker.workers.dev/a2a"
                            className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/14 focus:border-[#dfc088] text-slate-100 font-mono outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-400 mb-1">Bearer Token (Optional)</label>
                          <input
                            type="password"
                            value={config.authToken || ''}
                            onChange={(e) =>
                              setConfig((prev) => ({ ...prev, authToken: e.target.value }))
                            }
                            placeholder="Optional token stored locally in browser"
                            className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/14 focus:border-[#dfc088] text-slate-100 font-mono outline-none"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={handleDiscover}
                          disabled={isDiscovering}
                          className="w-full py-2.5 px-4 rounded-xl border border-[#dfc088]/45 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-[#f6e2b7] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          <Compass className="w-4 h-4" />
                          <span>{isDiscovering ? 'Discovering...' : 'Discover External Agent Card'}</span>
                        </button>

                        {discoveryError && (
                          <p className="text-xs text-rose-300">{discoveryError}</p>
                        )}

                        {discoveredCard && (
                          <div className="pt-2 border-t border-white/10 space-y-1 text-xs">
                            <p className="text-emerald-300 font-medium">{discoveredCard.name}</p>
                            <p className="text-slate-400">{discoveredCard.description}</p>
                            {discoveredUrl && (
                              <p className="font-mono text-[11px] text-slate-500 truncate">
                                {discoveredUrl}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-4 text-xs text-slate-300">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.includeTableContext}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, includeTableContext: e.target.checked }))
                          }
                          className="accent-[#dfc088]"
                        />
                        <span>ارسال وضعیت میز و نقشه</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.useStreaming !== false}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, useStreaming: e.target.checked }))
                          }
                          className="accent-[#dfc088]"
                        />
                        <span>A2A Streaming (SSE)</span>
                      </label>
                    </div>
                  </section>

                  {/* Right: Local Agent Card & Live Snapshot Inspector */}
                  <section className="space-y-4">
                    <div className="border-b border-white/10 pb-2.5 flex items-center justify-between gap-2">
                      <h3 className="font-serif text-lg font-medium text-[#f5e3be]">
                        قرارداد و دیسکاوری میز ({agentCard.version})
                      </h3>
                      <button
                        type="button"
                        onClick={() => copyText('card-url', `${originUrl}/.well-known/agent-card.json`)}
                        className="text-xs font-mono text-[#dfc088] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'card-url' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>agent-card.json</span>
                      </button>
                    </div>

                    <div className="space-y-1.5 text-xs text-slate-300">
                      {agentCard.skills.map((skill) => (
                        <div
                          key={skill.id}
                          className="flex items-baseline justify-between gap-3 py-1 border-b border-white/6 last:border-b-0"
                        >
                          <span className="font-medium text-[#f5e3be]">{skill.name}</span>
                          <code className="font-mono text-[10px] text-slate-500 shrink-0">
                            {skill.id}
                          </code>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2 pt-2">
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>Outbound A2A Payload Preview</span>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              'payload-json',
                              JSON.stringify(dispatchResult?.response || sampleEnvelope, null, 2)
                            )
                          }
                          className="flex items-center gap-1 hover:text-white cursor-pointer"
                        >
                          {copiedKey === 'payload-json' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>Copy JSON</span>
                        </button>
                      </div>
                      <pre className="max-h-52 overflow-auto p-3 rounded-xl bg-black/45 border border-white/10 text-[11px] font-mono text-slate-300">
                        {JSON.stringify(dispatchResult?.response || sampleEnvelope, null, 2)}
                      </pre>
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
