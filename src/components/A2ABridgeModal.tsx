import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Network,
  Compass,
  Send,
  Copy,
  Check,
  Sparkles,
  BookOpen,
  Cpu,
  CheckCircle2,
  AlertCircle,
  Code2,
  RotateCcw,
  ShieldCheck,
  Dices,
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
  type InternalAgentAction,
  type PausedEquolTask,
  type UpdateScenePayload,
} from '../a2a/dndSchema';
import {
  discoverEquolAgentCard,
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
  sender: 'player' | 'equol';
  text: string;
  domain?: DndQuestionDomain;
  taskState?: A2ATaskState;
  timestamp: string;
}

const QUESTION_DOMAINS: { id: DndQuestionDomain; label: string }[] = [
  { id: 'storytelling', label: 'Storytelling' },
  { id: 'rules', label: 'D&D 5e Rules' },
  { id: 'combat', label: 'Combat' },
  { id: 'npc_roleplay', label: 'NPC Roleplay' },
  { id: 'world_lore', label: 'World Lore' },
  { id: 'encounter_design', label: 'Encounter' },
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
  const [activeTab, setActiveTab] = useState<'equol' | 'internal' | 'contract'>('equol');
  const [showAdvancedConnection, setShowAdvancedConnection] = useState(false);
  const [config, setConfig] = useState<EquolConnectionConfig>(() => loadEquolConfig());

  const [discoveredCard, setDiscoveredCard] = useState<A2AAgentCard | null>(null);
  const [discoveredUrl, setDiscoveredUrl] = useState<string | null>(null);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  const [domain, setDomain] = useState<DndQuestionDomain>('storytelling');
  const [testQuery, setTestQuery] = useState(
    'با توجه به نتیجه تاس و درجه سختی فعلی میز، پیامد داستانی این لحظه را روایت کن.'
  );
  const [contextId, setContextId] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `ctx_${Date.now()}`
  );
  const [thread, setThread] = useState<ThreadEntry[]>([]);
  const [streamingPreview, setStreamingPreview] = useState<string>('');
  const [streamingState, setStreamingState] = useState<A2ATaskState | null>(null);

  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [dispatchResult, setDispatchResult] = useState<EquolDispatchResult | null>(null);

  const [npcInput, setNpcInput] = useState(() => campaignState.activeNpcs.join(', '));
  const [srdQuery, setSrdQuery] = useState('persuasion');
  const [internalTestLog, setInternalTestLog] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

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

  const handleDiscover = async () => {
    if (!config.baseUrl.trim()) {
      setDiscoveryError('Enter Equol base URL (e.g. https://your-equol-agent.example.com).');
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

  const handleSendToEquol = async () => {
    if (!testQuery.trim() || isSending) return;
    const queryText = testQuery.trim();
    setIsSending(true);
    setSendError(null);
    setStreamingPreview('');
    setStreamingState('working');

    const controller = new AbortController();
    abortRef.current = controller;

    setThread((prev) => [
      ...prev,
      {
        id: `p_${Date.now()}`,
        sender: 'player',
        text: queryText,
        domain,
        timestamp: new Date().toISOString(),
      },
    ]);

    try {
      const res = await sendQueryToEquol({
        config,
        userQuery: queryText,
        domain,
        snapshot: tableSnapshot,
        contextId,
        signal: controller.signal,
        onProgress: (prog) => {
          setStreamingState(prog.state);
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
          id: `e_${Date.now()}`,
          sender: 'equol',
          text: res.extractedText || 'Structured response received (see JSON payload below).',
          taskState: res.task?.status?.state,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setSendError(err?.message || 'Failed to send A2A message to Equol.');
      }
    } finally {
      abortRef.current = null;
      setStreamingPreview('');
      setStreamingState(null);
      setIsSending(false);
    }
  };

  const handleResumeWithLastRoll = async () => {
    if (!pausedEquolTask || !tableSnapshot.lastRoll || isSending) return;
    setIsSending(true);
    setSendError(null);
    setStreamingPreview('');
    setStreamingState('working');

    const controller = new AbortController();
    abortRef.current = controller;

    const rollSummary = `Rolled ${tableSnapshot.lastRoll.total} (${tableSnapshot.lastRoll.notation}) for ${tableSnapshot.lastRoll.checkLabel || tableSnapshot.checkLabel}`;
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
          setStreamingState(prog.state);
          if (prog.partialText) setStreamingPreview(prog.partialText);
        },
      });
      setDispatchResult(res);
      applyEquolDirectives(res);
      setThread((prev) => [
        ...prev,
        {
          id: `e_roll_${Date.now()}`,
          sender: 'equol',
          text: res.extractedText || 'Task resumed.',
          taskState: res.task?.status?.state,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setSendError(err?.message || 'Failed to resume Equol task.');
      }
    } finally {
      abortRef.current = null;
      setStreamingPreview('');
      setStreamingState(null);
      setIsSending(false);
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
    onSetPausedEquolTask(null);
  };

  const sampleEquolRequestEnvelope = {
    jsonrpc: '2.0',
    id: 'equol-story-sample-1',
    method: config.useStreaming ? 'message/stream' : 'message/send',
    params: {
      message: createEquolA2AMessage({
        userQuery: testQuery.trim() || 'Explain this D&D check outcome dramatically.',
        domain,
        preferredLanguage: config.preferredLanguage || 'fa',
        snapshot: tableSnapshot,
        includeTableContext: config.includeTableContext,
        includeRecentHistory: config.includeRecentHistory,
        contextId,
      }),
    },
  };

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

  const hasFreshRollForPausedTask = Boolean(
    pausedEquolTask &&
      tableSnapshot.lastRoll &&
      tableSnapshot.lastRoll.timestamp >= new Date(pausedEquolTask.createdAt).getTime()
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="a2a-bridge-title"
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#05050a]/78 backdrop-blur-xl"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 cursor-pointer"
            onClick={onClose}
          />

          <motion.div
            initial={{ scale: 0.96, y: 18, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 18, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 330 }}
            className="relative w-full max-w-6xl h-[min(900px,92vh)] flex flex-col bg-[linear-gradient(145deg,rgba(28,23,35,.98),rgba(10,11,20,.98))] border border-white/15 rounded-[28px] overflow-hidden shadow-[0_28px_100px_rgba(0,0,0,.7),0_0_80px_rgba(201,164,97,.08)] z-10"
          >
            {/* Header */}
            <div className="relative flex items-center justify-between px-5 sm:px-7 py-4 bg-white/[.035] border-b border-white/10 shrink-0">
              <div className="pointer-events-none absolute inset-x-20 -top-20 h-32 bg-[#c9a461]/10 blur-3xl" />
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative flex h-11 w-11 items-center justify-center rounded-2xl border border-[#dfc088]/45 bg-[radial-gradient(circle_at_35%_25%,rgba(245,226,183,.34),rgba(201,164,97,.1)_45%,transparent_70%)] text-[#f5e3be] shadow-[0_0_24px_rgba(223,192,136,.12)] shrink-0">
                  <Network className="w-5 h-5" />
                  <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#17131f] bg-emerald-400" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="a2a-bridge-title"
                    className="text-lg sm:text-xl font-semibold font-serif text-[#f4efe6] tracking-wide truncate"
                  >
                    Ikol Link <span className="text-[#dfc088]/65">·</span> Arcane Dice
                  </h2>
                  <p className="text-xs text-slate-400 truncate">
                    A calm control room for your table agent, shared scene and roll handoff
                  </p>
                </div>
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/8 px-2.5 py-1 text-[10px] font-medium text-emerald-200 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> A2A ready
                </span>
              </div>

              <button
                onClick={onClose}
                className="relative p-2.5 rounded-full border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                aria-label="Close A2A Bridge"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tabs */}
            <div className="px-4 sm:px-6 py-3 bg-black/15 border-b border-white/8 flex items-center gap-2 overflow-x-auto hide-scrollbar shrink-0">
              <button
                onClick={() => setActiveTab('equol')}
                className={cn(
                  'px-3.5 py-2 rounded-xl text-xs font-sans font-medium flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0',
                  activeTab === 'equol'
                    ? 'bg-[#dfc088]/12 border border-[#dfc088]/45 text-[#f6e2b7] shadow-[0_4px_18px_rgba(201,164,97,.1)]'
                    : 'border border-transparent text-slate-400 hover:text-white hover:bg-white/6'
                )}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ikol Connector
              </button>

              <button
                onClick={() => setActiveTab('internal')}
                className={cn(
                  'px-3.5 py-2 rounded-xl text-xs font-sans font-medium flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0',
                  activeTab === 'internal'
                    ? 'bg-[#dfc088]/12 border border-[#dfc088]/45 text-[#f6e2b7] shadow-[0_4px_18px_rgba(201,164,97,.1)]'
                    : 'border border-transparent text-slate-400 hover:text-white hover:bg-white/6'
                )}
              >
                <Cpu className="w-3.5 h-3.5" />
                Internal Table Agent
              </button>

              <button
                onClick={() => setActiveTab('contract')}
                className={cn(
                  'px-3.5 py-2 rounded-xl text-xs font-sans font-medium flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0',
                  activeTab === 'contract'
                    ? 'bg-[#dfc088]/12 border border-[#dfc088]/45 text-[#f6e2b7] shadow-[0_4px_18px_rgba(201,164,97,.1)]'
                    : 'border border-transparent text-slate-400 hover:text-white hover:bg-white/6'
                )}
              >
                <Code2 className="w-3.5 h-3.5" />
                Payload &amp; Protocol Spec
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-7 space-y-6 hide-scrollbar">
              {activeTab === 'equol' && (
                <div className="space-y-5">
                  <section className="relative overflow-hidden rounded-[24px] border border-[#dfc088]/25 bg-[radial-gradient(circle_at_88%_12%,rgba(223,192,136,.2),transparent_35%),linear-gradient(135deg,rgba(223,192,136,.11),rgba(255,255,255,.025)_48%,rgba(8,9,17,.34))] p-5 sm:p-6">
                    <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full border border-[#dfc088]/10 shadow-[0_0_80px_rgba(223,192,136,.12)]" />
                    <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                      <div className="max-w-xl">
                        <div className="mb-3 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.22em] text-[#dfc088]/80">
                          <Sparkles className="h-3.5 w-3.5" /> Companion layer
                        </div>
                        <h3 className="font-serif text-3xl leading-tight text-[#fff7e7] sm:text-4xl">
                          Let Ikol hold the thread.
                        </h3>
                        <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-300/85">
                          Send the live table context to your story agent, ask for a ruling or let it turn the last roll into the next scene.
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-3 py-2.5">
                        <span className={cn('h-2.5 w-2.5 rounded-full', discoveredCard ? 'bg-emerald-300 shadow-[0_0_12px_rgba(110,231,183,.8)]' : 'bg-amber-300')} />
                        <div>
                          <p className="text-[11px] font-semibold text-slate-200">{discoveredCard ? 'Agent discovered' : 'Not connected'}</p>
                          <p className="text-[10px] text-slate-500">{discoveredCard?.name || 'Ready for discovery'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="relative mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {[
                        ['01', 'Scene-aware', 'Shares the active table context'],
                        ['02', 'Roll handoff', 'Pauses and resumes with real rolls'],
                        ['03', 'Private by default', 'Token stays in this browser'],
                      ].map(([number, title, detail]) => (
                        <div key={number} className="rounded-2xl border border-white/10 bg-black/15 p-3">
                          <span className="font-mono text-[10px] text-[#dfc088]/70">{number}</span>
                          <p className="mt-1 text-xs font-semibold text-[#f6e2b7]">{title}</p>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{detail}</p>
                        </div>
                      ))}
                    </div>
                  </section>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                  {/* Left Column: Endpoint + Shared Scene State */}
                  <div className="space-y-5">
                    <section className="bg-black/35 border border-white/10 rounded-2xl p-4 space-y-3.5">
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="font-serif text-base font-semibold text-[#f3dfb6]">
                          01. Connect to Ikol Agent
                        </h3>
                        <button
                          onClick={() => setShowAdvancedConnection((value) => !value)}
                          className="rounded-lg border border-white/10 px-2.5 py-1 text-[10px] text-slate-400 transition-colors hover:border-[#dfc088]/35 hover:text-[#f6e2b7]"
                        >
                          {showAdvancedConnection ? 'Simple view' : 'Advanced'}
                        </button>
                      </div>
                      <div className="space-y-2.5 text-xs">
                        <div>
                          <label className="block text-slate-400 mb-1">Ikol Base URL</label>
                          <input
                            type="url"
                            value={config.baseUrl}
                            onChange={(e) =>
                              setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))
                            }
                            placeholder="https://your-equol-host.example.com"
                            className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-slate-100 font-mono text-xs outline-none"
                          />
                        </div>

                        {showAdvancedConnection && (
                          <div className="space-y-2.5 rounded-xl border border-white/8 bg-black/15 p-2.5">
                            <div>
                              <label className="block text-slate-400 mb-1">
                                JSON-RPC Endpoint (auto-filled by discovery or custom)
                              </label>
                              <input
                                type="url"
                                value={config.rpcEndpoint || ''}
                                onChange={(e) =>
                                  setConfig((prev) => ({ ...prev, rpcEndpoint: e.target.value }))
                                }
                                placeholder="https://your-equol-host.example.com/a2a"
                                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-slate-100 font-mono text-xs outline-none"
                              />
                            </div>

                            <div>
                              <label className="block text-slate-400 mb-1">
                                Bearer Token (optional, kept local in browser)
                              </label>
                              <input
                                type="password"
                                value={config.authToken || ''}
                                onChange={(e) =>
                                  setConfig((prev) => ({ ...prev, authToken: e.target.value }))
                                }
                                placeholder="Optional authentication token"
                                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-slate-100 font-mono text-xs outline-none"
                              />
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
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
                            <span>Attach Tabletop State</span>
                          </label>
                          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={config.includeRecentHistory}
                              onChange={(e) =>
                                setConfig((prev) => ({
                                  ...prev,
                                  includeRecentHistory: e.target.checked,
                                }))
                              }
                              className="accent-[#dfc088]"
                            />
                            <span>Include Roll History</span>
                          </label>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-slate-400">Language Hint</span>
                          <div className="flex items-center gap-1">
                            {(['fa', 'en', 'bilingual'] as const).map((lang) => (
                              <button
                                key={lang}
                                onClick={() =>
                                  setConfig((prev) => ({ ...prev, preferredLanguage: lang }))
                                }
                                className={cn(
                                  'px-2.5 py-1 rounded-lg border text-[11px] font-mono uppercase cursor-pointer whitespace-nowrap',
                                  config.preferredLanguage === lang
                                    ? 'bg-[#c9a461]/22 border-[#dfc088]/60 text-[#f6e2b7]'
                                    : 'border-white/10 text-slate-400 hover:text-white'
                                )}
                              >
                                {lang}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={handleDiscover}
                        disabled={isDiscovering}
                        className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/16 border border-[#dfc088]/45 text-xs font-sans font-medium text-[#f6e2b7] flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Compass className="w-4 h-4" />
                        {isDiscovering ? 'Discovering Agent Card...' : 'Discover Ikol Agent Card'}
                      </button>

                      {discoveryError && (
                        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{discoveryError}</span>
                        </div>
                      )}

                      {discoveredCard && (
                        <div className="pt-3 border-t border-white/10 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2 text-emerald-300 font-semibold">
                            <span className="flex items-center gap-1.5 truncate">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              {discoveredCard.name}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-slate-400">
                              v{discoveredCard.version}
                            </span>
                          </div>
                          <p className="text-slate-300 leading-relaxed">{discoveredCard.description}</p>
                          {discoveredUrl && (
                            <p className="text-[11px] font-mono text-slate-400 truncate">
                              {discoveredUrl}
                            </p>
                          )}
                          {discoveredCard.skills?.length > 0 && (
                            <p className="text-[11px] font-mono text-emerald-300/90">
                              Skills: {discoveredCard.skills.map((s) => s.id).join(' · ')}
                            </p>
                          )}
                        </div>
                      )}
                    </section>

                    {/* Single Shared Campaign / Scene State */}
                    <section className="bg-black/35 border border-white/10 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-serif text-base font-semibold text-[#f3dfb6]">
                          02. Shared Scene &amp; Story Context
                        </h3>
                        <span className="text-[11px] text-slate-400">Synced to Ikol</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="block text-slate-400 mb-1">Campaign Title</label>
                          <input
                            type="text"
                            value={campaignState.campaignTitle}
                            onChange={(e) =>
                              onUpdateCampaignState({ campaignTitle: e.target.value })
                            }
                            className="w-full px-3 py-1.5 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-slate-100 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Scene Location</label>
                          <input
                            type="text"
                            value={campaignState.location}
                            onChange={(e) => onUpdateCampaignState({ location: e.target.value })}
                            className="w-full px-3 py-1.5 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-slate-100 outline-none"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <span className="block text-slate-400">Scene Tone</span>
                        <div className="flex flex-wrap gap-1.5">
                          {SCENE_TONES.map((tone) => (
                            <button
                              key={tone.id}
                              onClick={() => onUpdateCampaignState({ sceneTone: tone.id })}
                              className={cn(
                                'px-2.5 py-1 rounded-lg border text-[11px] transition-colors cursor-pointer whitespace-nowrap',
                                campaignState.sceneTone === tone.id
                                  ? 'bg-[#c9a461]/22 border-[#dfc088]/60 text-[#f6e2b7]'
                                  : 'border-white/10 text-slate-400 hover:text-white'
                              )}
                            >
                              {tone.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="text-xs">
                        <label className="block text-slate-400 mb-1">
                          Active NPCs (comma-separated)
                        </label>
                        <input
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
                          className="w-full px-3 py-1.5 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-slate-100 outline-none"
                        />
                      </div>

                      <div className="text-xs">
                        <label className="block text-slate-400 mb-1">Current Narrative Beat</label>
                        <textarea
                          rows={2}
                          value={campaignState.currentBeat}
                          onChange={(e) =>
                            onUpdateCampaignState({ currentBeat: e.target.value })
                          }
                          className="w-full px-3 py-1.5 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-slate-100 outline-none resize-none"
                        />
                      </div>
                    </section>
                  </div>

                  {/* Right Column: Multi-Turn Thread, Streaming & HITL Roll Handoff */}
                  <div className="space-y-4">
                    <section className="bg-black/35 border border-white/10 rounded-2xl p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-serif text-base font-semibold text-[#f3dfb6]">
                            03. Multi-Turn D&amp;D &amp; Story Session
                          </h3>
                          <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                            contextId: {contextId.slice(0, 12)}…
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="flex items-center p-0.5 rounded-lg bg-black/50 border border-white/10 text-[11px]">
                            <button
                              onClick={() =>
                                setConfig((prev) => ({ ...prev, useStreaming: true }))
                              }
                              className={cn(
                                'px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap',
                                config.useStreaming
                                  ? 'bg-[#c9a461]/25 text-[#f6e2b7]'
                                  : 'text-slate-400 hover:text-white'
                              )}
                            >
                              Stream
                            </button>
                            <button
                              onClick={() =>
                                setConfig((prev) => ({ ...prev, useStreaming: false }))
                              }
                              className={cn(
                                'px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap',
                                !config.useStreaming
                                  ? 'bg-[#c9a461]/25 text-[#f6e2b7]'
                                  : 'text-slate-400 hover:text-white'
                              )}
                            >
                              Blocking
                            </button>
                          </div>

                          <button
                            onClick={handleResetThread}
                            className="p-1.5 rounded-lg border border-white/10 text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
                            title="Reset conversation context"
                            aria-label="Reset conversation context"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* HITL Input-Required Prompt Banner */}
                      {pausedEquolTask && (
                        <div className="p-3 rounded-xl bg-[#c9a461]/12 border border-[#dfc088]/45 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#f6e2b7]">
                              Input Required · Ikol Requests Tabletop Roll
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              task: {pausedEquolTask.taskId.slice(0, 8)}
                            </span>
                          </div>
                          <p className="text-slate-200">{pausedEquolTask.promptText}</p>
                          <div className="flex flex-wrap items-center gap-2">
                            {hasFreshRollForPausedTask ? (
                              <button
                                onClick={handleResumeWithLastRoll}
                                disabled={isSending}
                                className="px-3 py-1.5 rounded-lg bg-[#e5cb94] hover:bg-[#f2dfb7] text-[#120e1b] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <Send className="w-3.5 h-3.5" />
                                Resume with Roll ({tableSnapshot.lastRoll?.total})
                              </button>
                            ) : (
                              <button
                                onClick={onClose}
                                className="px-3 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 border border-[#dfc088]/50 text-[#f6e2b7] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <Dices className="w-3.5 h-3.5" />
                                Roll on 3D Table
                              </button>
                            )}
                            <button
                              onClick={() => onSetPausedEquolTask(null)}
                              className="px-2.5 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Domain Pills */}
                      <div className="flex flex-wrap gap-1.5">
                        {QUESTION_DOMAINS.map((d) => (
                          <button
                            key={d.id}
                            onClick={() => setDomain(d.id)}
                            className={cn(
                              'px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer whitespace-nowrap',
                              domain === d.id
                                ? 'bg-[#c9a461]/22 border-[#dfc088]/60 text-[#f6e2b7]'
                                : 'border-white/10 text-slate-400 hover:text-white'
                            )}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>

                      {/* Multi-Turn History / Empty State */}
                      <div className="max-h-56 overflow-y-auto space-y-2.5 pr-1 hide-scrollbar border-y border-white/8 py-3">
                        {thread.length === 0 && !streamingPreview ? (
                          <p className="text-xs text-slate-400 text-center py-6">
                            No messages yet in this A2A context. Send a D&amp;D rule or narrative prompt below.
                          </p>
                        ) : (
                          thread.map((entry) => (
                            <div
                              key={entry.id}
                              className={cn(
                                'p-3 rounded-xl text-xs space-y-1',
                                entry.sender === 'player'
                                  ? 'bg-white/[0.05] text-slate-200 ml-6'
                                  : 'bg-[#0c0a16] border border-[#c9a461]/25 text-slate-100 mr-6'
                              )}
                            >
                              <div className="flex items-center justify-between text-[11px] text-slate-400">
                                <span className="font-medium text-[#dfc088]">
                                  {entry.sender === 'player' ? 'Tabletop Query' : config.agentName}
                                  {entry.domain ? ` · ${entry.domain}` : ''}
                                  {entry.taskState ? ` · ${entry.taskState}` : ''}
                                </span>
                                <span className="font-mono tabular-nums">
                                  {new Date(entry.timestamp).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="whitespace-pre-wrap leading-relaxed">{entry.text}</p>
                            </div>
                          ))
                        )}

                        {streamingPreview && (
                          <div className="p-3 rounded-xl bg-[#0c0a16] border border-[#dfc088]/40 text-xs text-slate-100 mr-6 space-y-1">
                            <span className="text-[11px] font-mono text-[#dfc088]">
                              {config.agentName} · {streamingState || 'working'}
                            </span>
                            <p className="whitespace-pre-wrap leading-relaxed">{streamingPreview}</p>
                          </div>
                        )}
                      </div>

                      <textarea
                        rows={3}
                        value={testQuery}
                        onChange={(e) => setTestQuery(e.target.value)}
                        placeholder="Ask Ikol a D&D 5e rule or storytelling question..."
                        className="w-full p-3 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-sm text-slate-100 outline-none resize-none"
                      />

                      <div className="flex items-center gap-2">
                        <button
                          onClick={handleSendToEquol}
                          disabled={isSending || !testQuery.trim()}
                          className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-b from-[#dfc088]/30 to-[#9c7a3c]/25 border border-[#dfc088]/60 hover:border-[#f5e2ba] text-xs font-sans font-semibold text-[#f6e2b7] flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-45 whitespace-nowrap"
                        >
                          <Send className="w-4 h-4" />
                          {isSending
                            ? config.useStreaming
                              ? 'Streaming via message/stream...'
                              : 'Sending via message/send...'
                            : config.useStreaming
                            ? 'Send via A2A Stream'
                            : 'Send via A2A Blocking'}
                        </button>
                        {isSending && (
                          <button
                            onClick={() => abortRef.current?.abort()}
                            className="py-2.5 px-3 rounded-xl border border-rose-500/40 text-xs text-rose-200 hover:bg-rose-950/40 cursor-pointer whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        )}
                      </div>

                      {sendError && (
                        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/35 text-xs text-rose-200">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{sendError}</span>
                        </div>
                      )}

                      {dispatchResult && (
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between text-xs text-emerald-300">
                            <span>
                              Last Task: {dispatchResult.task?.status?.state || 'received'}
                            </span>
                            <button
                              onClick={() =>
                                copyText(
                                  'equol-response',
                                  JSON.stringify(dispatchResult.response, null, 2)
                                )
                              }
                              className="flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                            >
                              {copiedKey === 'equol-response' ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>Copy Raw JSON</span>
                            </button>
                          </div>
                          <pre className="max-h-40 overflow-auto p-3 rounded-xl bg-[#07060e] border border-white/10 text-[11px] font-mono text-slate-300">
                            {JSON.stringify(dispatchResult.response, null, 2)}
                          </pre>
                        </div>
                      )}
                    </section>
                  </div>
                  </div>
                </div>
              )}

              {activeTab === 'internal' && (
                <div className="space-y-5">
                  {/* Agent Card Discovery + Extensions */}
                  <section className="bg-black/35 border border-white/10 rounded-2xl p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-serif text-base font-semibold text-[#f3dfb6]">
                          Arcane Dice Internal Agent (ایجنت درونی)
                        </h3>
                        <p className="text-xs text-slate-400">
                          Exposes live D&amp;D context, roll triggers, scene sync, and 18-skill SRD lookups over A2A v1.0 &amp; v0.3.
                        </p>
                      </div>
                      <button
                        onClick={() =>
                          copyText('card-url', `${originUrl}/.well-known/agent-card.json`)
                        }
                        className="px-3 py-1.5 rounded-xl bg-black/50 border border-[#c9a461]/30 text-xs font-mono text-[#f6e2b7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        {copiedKey === 'card-url' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>/.well-known/agent-card.json</span>
                      </button>
                    </div>

                    {agentCard.capabilities.extensions && (
                      <div className="pt-2 border-t border-white/8 space-y-1.5 text-xs">
                        <span className="font-medium text-slate-300 block">
                          Declared A2A Protocol Extensions
                        </span>
                        <div className="space-y-1">
                          {agentCard.capabilities.extensions.map((ext) => (
                            <div
                              key={ext.uri}
                              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-[11px] py-1"
                            >
                              <code className="font-mono text-[#dfc088]">{ext.uri}</code>
                              <span className="text-slate-400">{ext.description}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-white/8">
                      {agentCard.skills.map((skill) => (
                        <div
                          key={skill.id}
                          className="p-3 rounded-xl bg-black/45 border border-white/8 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-serif font-semibold text-[#f3dfb6] truncate">
                              {skill.name}
                            </span>
                            <span className="text-[10px] font-mono text-[#dfc088]/80 shrink-0">
                              {skill.id}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            {skill.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Snapshot + Attestation & Deterministic 5e Engine */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                    <section className="bg-black/35 border border-white/10 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="font-serif text-sm font-semibold text-[#f3dfb6]">
                          Live Snapshot &amp; Roll Attestation
                        </h4>
                        <button
                          onClick={() =>
                            copyText('snapshot', JSON.stringify(tableSnapshot, null, 2))
                          }
                          className="text-xs font-mono text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          {copiedKey === 'snapshot' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>Copy JSON</span>
                        </button>
                      </div>

                      {tableSnapshot.lastRoll?.attestation && (
                        <div className="p-2.5 rounded-xl bg-emerald-950/25 border border-emerald-500/30 text-[11px] space-y-1">
                          <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>
                              Attested Roll · {tableSnapshot.lastRoll.attestation.source} ·{' '}
                              {tableSnapshot.lastRoll.attestation.algorithm}
                            </span>
                          </div>
                          <p className="font-mono text-slate-400 truncate">
                            {tableSnapshot.lastRoll.attestation.digest}
                          </p>
                        </div>
                      )}

                      <pre className="max-h-56 overflow-auto p-3 rounded-xl bg-[#07060e] border border-white/10 text-[11px] font-mono text-slate-300">
                        {JSON.stringify(tableSnapshot, null, 2)}
                      </pre>

                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => {
                            const res = onExecuteInternalAction({
                              type: 'prepare_check',
                              payload: {
                                checkLabel: 'Persuasion',
                                dcValue: 18,
                                dcEnabled: true,
                                diceType: 'd20',
                                advantageMode: 'advantage',
                                isGuidanceActive: true,
                              },
                            });
                            setInternalTestLog(JSON.stringify(res, null, 2));
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/15 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          Test: Persuasion DC 18 + Adv
                        </button>
                        <button
                          onClick={() => {
                            const res = onExecuteInternalAction({
                              type: 'update_scene',
                              payload: {
                                location: 'Moonrise Towers — Audience Chamber',
                                sceneTone: 'combat',
                                activeNpcs: ['Ketheric Thorm', 'Isobel'],
                                appendBeat: 'Initiative tension rising before the altar.',
                              },
                            });
                            setInternalTestLog(JSON.stringify(res, null, 2));
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/15 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          Test: Sync Combat Scene
                        </button>
                        <button
                          onClick={() => {
                            const res = onExecuteInternalAction({
                              type: 'trigger_roll',
                              payload: { diceType: 'd20', count: 1 },
                            });
                            setInternalTestLog(JSON.stringify(res, null, 2));
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/15 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          Test: Roll 1d20
                        </button>
                      </div>
                      {internalTestLog && (
                        <pre className="p-2.5 rounded-xl bg-black/50 border border-emerald-500/30 text-[11px] font-mono text-emerald-200 overflow-auto max-h-36">
                          {internalTestLog}
                        </pre>
                      )}
                    </section>

                    {/* Deterministic 5e 18-Skill + SRD Engine */}
                    <section className="bg-black/35 border border-white/10 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-[#dfc088]" />
                        <h4 className="font-serif text-sm font-semibold text-[#f3dfb6]">
                          Deterministic 5e SRD &amp; 18-Skill Engine
                        </h4>
                      </div>
                      <input
                        type="text"
                        value={srdQuery}
                        onChange={(e) => setSrdQuery(e.target.value)}
                        placeholder="Search skill or rule: persuasion, arcana, cover, rest, prone..."
                        className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 focus:border-[#dfc088] text-xs text-slate-100 outline-none"
                      />

                      {matchedSkills.length > 0 && (
                        <div className="space-y-1 border-b border-white/8 pb-2.5">
                          <span className="text-[11px] text-slate-400">5e Skill Mapping</span>
                          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                            {matchedSkills.map((sk) => (
                              <button
                                key={sk.id}
                                onClick={() =>
                                  onExecuteInternalAction({
                                    type: 'prepare_check',
                                    payload: { checkLabel: sk.nameEn },
                                  })
                                }
                                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-black/45 border border-white/8 hover:border-[#dfc088]/45 text-left cursor-pointer"
                                title="Apply skill label to tabletop"
                              >
                                <span className="text-slate-200 truncate">{sk.nameEn}</span>
                                <span className="font-mono text-[#dfc088] ml-2 shrink-0">
                                  {sk.ability}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1 hide-scrollbar">
                        {srdMatches.map((entry) => (
                          <div
                            key={entry.id}
                            className="p-3 rounded-xl bg-black/45 border border-white/8 space-y-1"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-serif font-semibold text-[#f3dfb6]">
                                {entry.title}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                {entry.category}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300 leading-relaxed">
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

              {activeTab === 'contract' && (
                <div className="space-y-4">
                  <section className="bg-black/35 border border-white/10 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-serif text-base font-semibold text-[#f3dfb6]">
                          Ikol Outbound A2A Request Envelope
                        </h3>
                        <p className="text-xs text-slate-400">
                          Includes shared campaign state, SHA-256 roll attestation, resolved 5e skill metadata, and streaming/HITL extension declarations.
                        </p>
                      </div>
                      <button
                        onClick={() =>
                          copyText(
                            'contract-json',
                            JSON.stringify(sampleEquolRequestEnvelope, null, 2)
                          )
                        }
                        className="px-3 py-1.5 rounded-xl bg-black/50 border border-[#c9a461]/30 text-xs font-mono text-[#f6e2b7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        {copiedKey === 'contract-json' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>Copy Envelope</span>
                      </button>
                    </div>

                    <pre className="max-h-72 overflow-auto p-3.5 rounded-xl bg-[#07060e] border border-white/10 text-[11px] font-mono text-slate-300">
                      {JSON.stringify(sampleEquolRequestEnvelope, null, 2)}
                    </pre>
                  </section>

                  <section className="bg-black/35 border border-white/10 rounded-2xl p-4 space-y-2 text-xs text-slate-300">
                    <h4 className="font-serif text-sm font-semibold text-[#f3dfb6]">
                      Bidirectional Actions &amp; HITL Resumption Contract
                    </h4>
                    <ul className="space-y-1 font-mono text-[11px] text-slate-300">
                      <li>• Discovery: GET {originUrl}/.well-known/agent-card.json</li>
                      <li>• JSON-RPC 2.0: POST {originUrl}/a2a (message/send, message/stream, tasks/get, tasks/list, tasks/cancel)</li>
                      <li>• Inbound Actions: prepare_check · trigger_roll · update_scene · lookup_srd_rule · get_context</li>
                      <li>• HITL Flow: Equol returns status.state=&quot;input-required&quot; -&gt; player rolls 3D die -&gt; Arcane Dice resumes same taskId + contextId with attested roll DataPart</li>
                      <li>• Browser Bridges: window.__ARCANE_INTERNAL_AGENT__ · BroadcastChannel(&quot;arcane-dice-a2a&quot;) · CustomEvent(&quot;arcane:a2a:request&quot;)</li>
                    </ul>
                  </section>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
