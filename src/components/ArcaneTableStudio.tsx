import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsOutCardinal,
  ArrowsOutSimple,
  Broadcast,
  Camera,
  ChatCircleText,
  Check,
  CloudRain,
  Compass,
  Copy,
  CrosshairSimple,
  CrownSimple,
  Cube,
  Cursor,
  DiceFive,
  DoorOpen,
  DownloadSimple,
  Eraser,
  Eye,
  EyeSlash,
  Feather,
  Fire,
  Flame,
  HandGrabbing,
  Heart,
  Images,
  Key,
  Lock,
  LockOpen,
  Magnet,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  MapPin,
  MapTrifold,
  Microphone,
  MicrophoneSlash,
  Moon,
  MusicNotes,
  Pause,
  PencilSimple,
  PhoneDisconnect,
  Play,
  Plus,
  Ruler,
  ShieldCheck,
  ShieldWarning,
  SidebarSimple,
  SignIn,
  Snowflake,
  Sparkle,
  SpeakerSimpleHigh,
  SpeakerSimpleSlash,
  Sun,
  Trash,
  UploadSimple,
  UserPlus,
  UsersThree,
  Wall,
  X,
} from '@phosphor-icons/react';
import { cn } from '../utils';
import { soundFx } from '../utils/soundFx';
import type { RollResult, DiceType } from '../gameLogic';
import type { DiceNotationInput } from './PhysicsDice';
import ArcaneTableCanvas, {
  type ArcaneTableCanvasHandle,
  type CanvasSnapOverride,
  type TableBackdropSnapshot,
} from './ArcaneTableCanvas';
import ArcaneTable3DCanvas from './ArcaneTable3DCanvas';
import InitiativeTrackerBar from './InitiativeTrackerBar';
import TokenSheet5eSection from './TokenSheet5eSection';
import LiquidGlassSurface, { LiquidGlassBackdropProvider } from './LiquidGlassSurface';
import {
  ATMOSPHERE_PRESET_LIST,
  CHARACTER_3D_CATALOG,
  getPropBlueprintImageUrl,
  MODEL_3D_CATALOG,
  parseTableRollMiniDice,
  type Character3DCatalogItem,
  type Character3DCategory,
  type Model3DCatalogItem,
  type Model3DCategory,
} from '../table/models3dCatalog';
import {
  createStarterTokenFromPreset,
  createUid,
  DND_CONDITIONS,
  isTokenInsideSpellTemplate,
  PIN_CATEGORY_META,
  prepareAndUploadGlbModel,
  prepareAndUploadTableImage,
  SPELL_TEMPLATE_PRESETS,
  STARTER_MAP_PRESETS,
  STARTER_TOKEN_PRESETS,
  type SpellTemplatePreset,
  type StarterTokenPreset,
} from '../table/presets';
import {
  IKOL_CO_PLAYER_PEER_ID,
  type DrawingToolKind,
  type FogBrushMode,
  type PinCategory,
  type TableAtmospherePreset,
  type TableCombatFxEvent,
  type TableCombatState,
  type TableHandout,
  type TableMapProp,
  type TablePin,
  type TablePingEvent,
  type TableSharedRoll,
  type TableSoundscapeMood,
  type TableSpellTemplate,
  type TableToken,
  type TableToolMode,
  type TokenCrop,
  type TokenShape,
  type VoiceChannelId,
  type WallSegmentKind,
} from '../table/types';
import {
  createNewPersonalRoom,
  ensureDmTokenForRoom,
  getDmTokenForRoom,
  getInitialPartyCodeFromUrl,
  getInitialRoomIdFromUrl,
  hasExplicitRoomInUrl,
  loadLocalProfile,
  saveLocalProfile,
  useTableSync,
  type TableLocalProfile,
} from '../table/useTableSync';
import {
  normalizePartyCode,
  resolveEffectivePermissions,
  sanitizeSafeMediaUrl,
} from '../table/validation';
import { useWebRTCVoice } from '../table/useWebRTCVoice';
import {
  AMBIENT_MOOD_PRESETS,
  SyncedAmbientEngine,
  VOICE_SOUNDBOARD_CUES,
} from '../table/voiceAudioEngine';
import PartyInvitePanel from './PartyInvitePanel';
import TableCommsPanel from './TableCommsPanel';
import VoiceStudioPanel from './VoiceStudioPanel';
import type {
  IkolCanvasContextSummary,
  IkolCoDmMode,
  IkolMapHookSuggestion,
} from '../a2a/dndSchema';
import {
  L,
  translateAmbientMood,
  translateAtmosphere,
  translateCharCategory,
  translateCheckLabel,
  translateCondition,
  translateModelCategory,
  translatePinCategory,
  translateRollNotation,
  translateSoundboardCue,
  translateStarterMapName,
  translateStarterTokenName,
  translate3DCharacterName,
  translate3DModelName,
  useAppLanguage,
} from '../i18n';

interface ArcaneTableStudioProps {
  isActive: boolean;
  soundEnabled: boolean;
  latestDiceRoll: RollResult | null;
  onOpenDiceMode: () => void;
  onTableRollReceived?: (roll: TableSharedRoll) => void;
  onRollTablePhysicsDice?: (
    notation: DiceNotationInput
  ) => Promise<{
    rolls: Array<{ type: DiceType; value: number }>;
    total: number;
  } | null>;
  onClearTablePhysicsDice?: () => void;
  onCanvasContextChange?: (ctx: IkolCanvasContextSummary) => void;
  pendingIkolPin?: IkolMapHookSuggestion | null;
  onConsumePendingIkolPin?: () => void;
  onAskIkolTurn?: (payload: { query: string; mode: IkolCoDmMode }) => void;
}

interface CustomTokenDraft {
  name: string;
  imageUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  shape: TokenShape;
  borderColor: string;
  sizeUnits: number;
  hpMax: number;
  ac: number;
  cropZoom: number;
  cropOffsetX: number; // -40..40
  cropOffsetY: number; // -40..40
}

const ACCENT_COLORS = ['#e5c17b', '#38bdf8', '#34d399', '#c084fc', '#fb923c', '#f43f5e'];
const QUICK_ROLL_DICE: DiceType[] = ['d20', 'd12', 'd10', 'd8', 'd6', 'd4', 'd100'];
const HEX_CLIP_PATH = 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)';

function computeTokenCrop(draft: CustomTokenDraft): TokenCrop | undefined {
  if (!draft.naturalWidth || !draft.naturalHeight) return undefined;
  const minSide = Math.min(draft.naturalWidth, draft.naturalHeight);
  const cropSide = Math.max(24, minSide / Math.max(1, draft.cropZoom));
  const maxShiftX = Math.max(0, (draft.naturalWidth - cropSide) / 2);
  const maxShiftY = Math.max(0, (draft.naturalHeight - cropSide) / 2);
  const centerX = draft.naturalWidth / 2 - (draft.cropOffsetX / 50) * maxShiftX;
  const centerY = draft.naturalHeight / 2 - (draft.cropOffsetY / 50) * maxShiftY;
  return {
    x: Math.max(0, Math.min(draft.naturalWidth - cropSide, centerX - cropSide / 2)),
    y: Math.max(0, Math.min(draft.naturalHeight - cropSide, centerY - cropSide / 2)),
    width: cropSide,
    height: cropSide,
  };
}

export default function ArcaneTableStudio({
  isActive,
  soundEnabled,
  latestDiceRoll,
  onOpenDiceMode,
  onTableRollReceived,
  onRollTablePhysicsDice,
  onClearTablePhysicsDice,
  onCanvasContextChange,
  pendingIkolPin,
  onConsumePendingIkolPin,
  onAskIkolTurn,
}: ArcaneTableStudioProps) {
  const { lang, isFa } = useAppLanguage();
  const langRef = useRef(lang);
  langRef.current = lang;
  const canvasRef = useRef<ArcaneTableCanvasHandle | null>(null);
  const fieldPrefix = useId();

  const initialPartyCode = useMemo(() => getInitialPartyCodeFromUrl(), []);
  const [roomId, setRoomId] = useState<string>(() => getInitialRoomIdFromUrl());
  const [roomInput, setRoomInput] = useState<string>(() => getInitialRoomIdFromUrl());
  const [profile, setProfile] = useState<TableLocalProfile>(() => {
    const loaded = loadLocalProfile();
    if (!hasExplicitRoomInUrl() && !getInitialPartyCodeFromUrl()) {
      return { ...loaded, role: 'gm' };
    }
    return loaded;
  });
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [joinModalOpen, setJoinModalOpen] = useState<boolean>(() => {
    const code = getInitialPartyCodeFromUrl();
    const initialRoom = getInitialRoomIdFromUrl();
    return Boolean(code) && !getDmTokenForRoom(initialRoom);
  });
  const [joinModalCode, setJoinModalCode] = useState<string>(() => getInitialPartyCodeFromUrl());
  const [joinModalName, setJoinModalName] = useState<string>(() => {
    const loaded = loadLocalProfile();
    return loaded.name === 'Dungeon Master' ? '' : loaded.name;
  });

  const [viewDimension, setViewDimension] = useState<'2d' | '3d'>('2d');
  const [model3dCategory, setModel3dCategory] = useState<'all' | Model3DCategory>('all');
  const [char3dCategory, setChar3dCategory] = useState<'all' | Character3DCategory>('all');
  const [custom3dBusy, setCustom3dBusy] = useState<boolean>(false);
  const [toolMode, setToolMode] = useState<TableToolMode>('select');
  const [snapOverride, setSnapOverride] = useState<CanvasSnapOverride>('room');
  const [drawingKind, setDrawingKind] = useState<DrawingToolKind>('brush');
  const [drawingColor, setDrawingColor] = useState<string>('#e5c17b');
  const [drawingStrokeWidth, setDrawingStrokeWidth] = useState<number>(4);
  const [eraserSize, setEraserSize] = useState<number>(28);
  const [fogBrushMode, setFogBrushMode] = useState<FogBrushMode>('reveal');
  const [fogBrushSize, setFogBrushSize] = useState<number>(110);
  const [wallKind, setWallKind] = useState<WallSegmentKind>('wall');
  const [localAmbientMuted, setLocalAmbientMuted] = useState<boolean>(false);
  const [isGmView, setIsGmView] = useState<boolean>(() => profile.role === 'gm');
  const [tableNotice, setTableNotice] = useState<string | null>(null);

  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [targetTokenId, setTargetTokenId] = useState<string | null>(null);
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [armedTemplatePreset, setArmedTemplatePreset] = useState<SpellTemplatePreset>(
    SPELL_TEMPLATE_PRESETS[0]
  );
  const [tokenInspectorTab, setTokenInspectorTab] = useState<'vitals' | 'sheet'>('vitals');
  const [hpCurrentDraft, setHpCurrentDraft] = useState<string>('');
  const [hpMaxDraft, setHpMaxDraft] = useState<string>('');
  const [hpStepInput, setHpStepInput] = useState<string>('5');
  const [armedPreset, setArmedPreset] = useState<StarterTokenPreset>(STARTER_TOKEN_PRESETS[0]);
  const [customTokenDraft, setCustomTokenDraft] = useState<CustomTokenDraft | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [importMapUrlInput, setImportMapUrlInput] = useState<string>('');
  const [importMapNameInput, setImportMapNameInput] = useState<string>('');
  const [importMapBusy, setImportMapBusy] = useState<boolean>(false);
  const [importMapFeedback, setImportMapFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'tokens' | 'map' | 'comms' | 'voice'>('tokens');
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);
  const [activePings, setActivePings] = useState<TablePingEvent[]>([]);
  const [activeCombatFx, setActiveCombatFx] = useState<TableCombatFxEvent[]>([]);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [presentedHandout, setPresentedHandout] = useState<TableHandout | null>(null);
  const [concentrationPrompt, setConcentrationPrompt] = useState<{
    tokenId: string;
    tokenName: string;
    tokenColor: string;
    dc: number;
    conMod: number;
  } | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Shared live backdrop state for dashersw/liquid-glass-js WebGL surfaces
  const [backdropSnapshot, setBackdropSnapshot] = useState<{
    canvas: HTMLCanvasElement | null;
    viewportWidth: number;
    viewportHeight: number;
    originLeft: number;
    originTop: number;
    version: number;
  }>({
    canvas: null,
    viewportWidth: 1200,
    viewportHeight: 800,
    originLeft: 0,
    originTop: 0,
    version: 0,
  });

  const handleBackdropSnapshot = useCallback((snap: TableBackdropSnapshot) => {
    setBackdropSnapshot((prev) => ({
      canvas: snap.canvas,
      viewportWidth: snap.viewportWidth,
      viewportHeight: snap.viewportHeight,
      originLeft: snap.originLeft,
      originTop: snap.originTop,
      version: prev.version + 1,
    }));
  }, []);

  const rtcSignalHandlerRef = useRef<(fromPeerId: string, signal: any) => void>(() => {});
  const soundboardBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const fxTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const lastSeenChatCountRef = useRef<number>(0);
  const lastPresentedHandoutTsRef = useRef<number>(0);
  const [soundboardBanner, setSoundboardBanner] = useState<string | null>(null);
  const [voiceSyncMeta, setVoiceSyncMeta] = useState<{
    voiceJoined: boolean;
    micMuted: boolean;
    isSpeaking: boolean;
    voiceChannel: VoiceChannelId;
  }>({
    voiceJoined: false,
    micMuted: false,
    isSpeaking: false,
    voiceChannel: 'main-hall',
  });

  const ambientEngineRef = useRef<SyncedAmbientEngine | null>(null);

  useEffect(() => {
    return () => {
      if (soundboardBannerTimerRef.current !== null) {
        clearTimeout(soundboardBannerTimerRef.current);
      }
      pingTimersRef.current.forEach((t) => clearTimeout(t));
      pingTimersRef.current.clear();
      fxTimersRef.current.forEach((t) => clearTimeout(t));
      fxTimersRef.current.clear();
      ambientEngineRef.current?.dispose();
      ambientEngineRef.current = null;
    };
  }, []);

  // Clear selection when switching rooms so stale inspector overlays don't linger
  useEffect(() => {
    setSelectedTokenId(null);
    setTargetTokenId(null);
    setSelectedPropId(null);
    setSelectedPinId(null);
    setSelectedTemplateId(null);
    setConcentrationPrompt(null);
  }, [roomId]);

  const showSoundboardBanner = useCallback((label: string) => {
    setSoundboardBanner(label);
    if (soundboardBannerTimerRef.current !== null) {
      clearTimeout(soundboardBannerTimerRef.current);
    }
    soundboardBannerTimerRef.current = setTimeout(() => {
      setSoundboardBanner(null);
      soundboardBannerTimerRef.current = null;
    }, 2800);
  }, []);

  const handleRemotePing = useCallback((ping: TablePingEvent) => {
    setActivePings((prev) => [...prev.slice(-8), ping]);
    const timer = setTimeout(() => {
      pingTimersRef.current.delete(timer);
      setActivePings((prev) => prev.filter((item) => item.id !== ping.id));
    }, 1550);
    pingTimersRef.current.add(timer);
  }, []);

  const pushTransientCombatFx = useCallback((fx: TableCombatFxEvent) => {
    setActiveCombatFx((prev) => [...prev.slice(-10), fx]);
    const timer = setTimeout(() => {
      fxTimersRef.current.delete(timer);
      setActiveCombatFx((prev) => prev.filter((item) => item.id !== fx.id));
    }, 950);
    fxTimersRef.current.add(timer);
  }, []);

  const sync = useTableSync({
    roomId,
    profile,
    voiceState: voiceSyncMeta,
    onRemotePing: handleRemotePing,
    onCombatFx: pushTransientCombatFx,
    onWebRtcSignal: (fromPeerId, signal) => {
      rtcSignalHandlerRef.current(fromPeerId, signal);
    },
    onSoundboardCue: (evt) => {
      const cueMeta = VOICE_SOUNDBOARD_CUES.find((c) => c.id === evt.cueId);
      const cueLabel = translateSoundboardCue(evt.cueId, cueMeta?.label || evt.cueId, langRef.current);
      showSoundboardBanner(`${evt.senderName}: ${cueLabel}`);
    },
    onServerEnforcedRole: (serverRole) => {
      setProfile((prev) => {
        if (prev.role === serverRole) return prev;
        return { ...prev, role: serverRole };
      });
      setIsGmView(serverRole === 'gm');
    },
    onTableError: (message) => {
      setTableNotice(message);
    },
  });

  const emitCombatFx = useCallback(
    (partial: Omit<TableCombatFxEvent, 'id' | 'timestamp'>) => {
      const fx: TableCombatFxEvent = {
        ...partial,
        id: createUid('fx'),
        timestamp: Date.now(),
      };
      pushTransientCombatFx(fx);
      sync.emitCombatFx(fx);
    },
    [pushTransientCombatFx, sync.emitCombatFx]
  );

  // Track unread chat messages & auto-present shared Handouts
  useEffect(() => {
    const count = sync.roomState.chatMessages.length;
    if (activeTab === 'comms' && drawerOpen) {
      lastSeenChatCountRef.current = count;
      setUnreadChatCount(0);
    } else if (count > lastSeenChatCountRef.current) {
      const added = sync.roomState.chatMessages.slice(lastSeenChatCountRef.current);
      const visibleNew = added.filter(
        (m) =>
          m.senderPeerId !== profile.peerId &&
          (!m.recipientPeerId || m.recipientPeerId === profile.peerId)
      );
      if (visibleNew.length > 0) {
        setUnreadChatCount((u) => u + visibleNew.length);
      }
      lastSeenChatCountRef.current = count;
    } else if (count < lastSeenChatCountRef.current) {
      lastSeenChatCountRef.current = count;
    }
  }, [sync.roomState.chatMessages, activeTab, drawerOpen, profile.peerId]);

  useEffect(() => {
    let newest: TableHandout | null = null;
    for (const h of sync.roomState.handouts) {
      if (!h.presentedAt) continue;
      if (h.recipientPeerId && h.recipientPeerId !== profile.peerId && profile.role !== 'gm') {
        continue;
      }
      if (
        h.presentedAt > lastPresentedHandoutTsRef.current &&
        Date.now() - h.presentedAt < 25000 &&
        (!newest || h.presentedAt > (newest.presentedAt || 0))
      ) {
        newest = h;
      }
    }
    if (newest && newest.presentedAt) {
      lastPresentedHandoutTsRef.current = newest.presentedAt;
      setPresentedHandout(newest);
      soundFx.healChime(soundEnabled);
    }
  }, [sync.roomState.handouts, profile.peerId, profile.role, soundEnabled]);

  const isGm = profile.role === 'gm';
  const effectiveIsGmView = isGm && isGmView;
  const effectivePermissions = useMemo(
    () => resolveEffectivePermissions(sync.roomState, profile.peerId, profile.role),
    [sync.roomState, profile.peerId, profile.role]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('join') === 'player' && !getDmTokenForRoom(roomId) && profile.role !== 'player') {
      setProfile((prev) => ({ ...prev, role: 'player' as const }));
      setIsGmView(false);
    }
  }, [roomId, profile.role]);

  useEffect(() => {
    if (!isGm && isGmView) setIsGmView(false);
  }, [isGm, isGmView]);

  useEffect(() => {
    if (toolMode === 'token' && !effectivePermissions.manageTokens) setToolMode('select');
    else if (toolMode === 'pin' && !effectivePermissions.pins) setToolMode('select');
    else if (toolMode === 'measure' && !effectivePermissions.measure) setToolMode('select');
    else if (toolMode === 'draw' && !effectivePermissions.draw) setToolMode('select');
    else if (
      toolMode === 'template' &&
      !isGm &&
      !effectivePermissions.draw &&
      !effectivePermissions.manageTokens
    ) {
      setToolMode('select');
    } else if (
      toolMode === 'eraser' &&
      !effectivePermissions.draw &&
      !effectivePermissions.eraseAny &&
      !isGm
    ) {
      setToolMode('select');
    } else if ((toolMode === 'fog' || toolMode === 'wall') && !effectivePermissions.fog) {
      setToolMode('select');
    } else if (toolMode === 'ping' && !effectivePermissions.ping) setToolMode('select');
  }, [toolMode, effectivePermissions, isGm]);

  const voice = useWebRTCVoice({
    roomId,
    localPeerId: profile.peerId,
    localPeerName: profile.name,
    localPeerColor: profile.color,
    localRole: profile.role,
    apiHttpOrigin: sync.apiHttpOrigin,
    wsConnected: sync.status === 'connected',
    participants: sync.participants,
    tokens: sync.roomState.tokens,
    gridSizePx: sync.roomState.map.gridSizePx,
    feetPerSquare: sync.roomState.map.feetPerSquare,
    sendSignal: sync.sendWebRtcSignal,
    onSoundboardTrigger: (channel, cueId) => {
      const cueMeta = VOICE_SOUNDBOARD_CUES.find((c) => c.id === cueId);
      const cueLabel = translateSoundboardCue(cueId, cueMeta?.label || cueId, langRef.current);
      showSoundboardBanner(`${profile.name}: ${cueLabel}`);
      sync.emitSoundboardCue(channel, cueId, profile.name);
    },
  });

  useEffect(() => {
    rtcSignalHandlerRef.current = voice.handleIncomingSignal;
  }, [voice.handleIncomingSignal]);

  useEffect(() => {
    setVoiceSyncMeta({
      voiceJoined: voice.voiceJoined,
      micMuted: voice.micMuted,
      isSpeaking: voice.isSpeaking,
      voiceChannel: voice.voiceChannel,
    });
  }, [voice.voiceJoined, voice.micMuted, voice.isSpeaking, voice.voiceChannel]);

  const updateProfile = useCallback((patch: Partial<TableLocalProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      saveLocalProfile(next);
      return next;
    });
  }, []);

  const lastForwardedRollIdRef = useRef<string | null>(null);
  const emittedAppRollIdsRef = useRef<Set<string>>(new Set());
  const lastObservedTableRollIdRef = useRef<string | null>(null);
  const localPhysicsRolledIdsRef = useRef<Set<string>>(new Set());
  const quickRollLockRef = useRef(false);
  const mountTimeRef = useRef<number>(Date.now());
  const tableRollClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeTableRollBanner, setActiveTableRollBanner] = useState<TableSharedRoll | null>(null);

  const scheduleTableDiceCleanup = useCallback(
    (shared: TableSharedRoll) => {
      setActiveTableRollBanner(shared);
      if (tableRollClearTimerRef.current !== null) {
        clearTimeout(tableRollClearTimerRef.current);
      }
      tableRollClearTimerRef.current = setTimeout(() => {
        tableRollClearTimerRef.current = null;
        setActiveTableRollBanner(null);
        onClearTablePhysicsDice?.();
      }, 9000);
    },
    [onClearTablePhysicsDice]
  );

  const dismissTableDiceBanner = useCallback(() => {
    if (tableRollClearTimerRef.current !== null) {
      clearTimeout(tableRollClearTimerRef.current);
      tableRollClearTimerRef.current = null;
    }
    setActiveTableRollBanner(null);
    onClearTablePhysicsDice?.();
  }, [onClearTablePhysicsDice]);

  useEffect(() => {
    if (!isActive) {
      if (tableRollClearTimerRef.current !== null) {
        clearTimeout(tableRollClearTimerRef.current);
        tableRollClearTimerRef.current = null;
      }
      setActiveTableRollBanner(null);
    }
  }, [isActive]);

  useEffect(() => {
    return () => {
      if (tableRollClearTimerRef.current !== null) {
        clearTimeout(tableRollClearTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!latestDiceRoll || latestDiceRoll.id === lastForwardedRollIdRef.current) return;
    lastForwardedRollIdRef.current = latestDiceRoll.id;
    emittedAppRollIdsRef.current.add(latestDiceRoll.id);
    const shared: TableSharedRoll = {
      id: latestDiceRoll.id,
      senderName: profile.name,
      senderColor: profile.color,
      checkLabel: latestDiceRoll.checkLabel || 'Arcane Dice',
      notation: latestDiceRoll.notation,
      total: latestDiceRoll.total,
      rolls: latestDiceRoll.rolls,
      dcTarget: latestDiceRoll.dcTarget,
      dcPassed: latestDiceRoll.dcPassed,
      isCriticalSuccess: latestDiceRoll.isCriticalSuccess,
      isCriticalFailure: latestDiceRoll.isCriticalFailure,
      timestamp: latestDiceRoll.timestamp,
    };
    sync.broadcastRoll(shared);
  }, [latestDiceRoll, profile.name, profile.color, sync.broadcastRoll]);

  // Reverse sync: every Quick Roll, 5e Sheet roll, Initiative roll, or remote Party roll flows into Arcane Dice & visually drops miniature 3D physics dice when on the Table
  useEffect(() => {
    const latest = sync.roomState.recentRolls[0];
    if (!latest || latest.id === lastObservedTableRollIdRef.current) return;
    lastObservedTableRollIdRef.current = latest.id;

    const isFresh =
      latest.timestamp >= mountTimeRef.current - 5000 && Date.now() - latest.timestamp <= 25000;

    if (isActive && isFresh) {
      scheduleTableDiceCleanup(latest);
      if (!localPhysicsRolledIdsRef.current.has(latest.id) && onRollTablePhysicsDice) {
        localPhysicsRolledIdsRef.current.add(latest.id);
        const specs = parseTableRollMiniDice(latest);
        if (specs.length > 0) {
          const counts: Record<string, number> = {};
          for (const s of specs) {
            counts[s.dieType] = (counts[s.dieType] || 0) + 1;
          }
          const notationItems = Object.entries(counts).map(([dieType, qty]) => ({
            sides: dieType,
            qty,
          }));
          if (notationItems.length > 0) {
            void onRollTablePhysicsDice(notationItems);
          }
        }
      }
    }

    if (!onTableRollReceived) return;
    if (emittedAppRollIdsRef.current.has(latest.id)) return;
    if (!isFresh) return;
    lastForwardedRollIdRef.current = latest.id;
    emittedAppRollIdsRef.current.add(latest.id);
    onTableRollReceived(latest);
  }, [
    sync.roomState.recentRolls,
    isActive,
    onTableRollReceived,
    onRollTablePhysicsDice,
    scheduleTableDiceCleanup,
  ]);

  // Synchronize ambient party soundscape locally across all clients
  useEffect(() => {
    if (!ambientEngineRef.current) {
      ambientEngineRef.current = new SyncedAmbientEngine();
    }
    ambientEngineRef.current.sync({
      mood: sync.roomState.soundscape.mood,
      playing: sync.roomState.soundscape.playing,
      volume: sync.roomState.soundscape.volume,
      localMuted: localAmbientMuted || !soundEnabled,
    });
  }, [
    sync.roomState.soundscape.mood,
    sync.roomState.soundscape.playing,
    sync.roomState.soundscape.volume,
    localAmbientMuted,
    soundEnabled,
  ]);

  useEffect(() => {
    const unlock = () => {
      ambientEngineRef.current?.unlock();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  // Report compact battlemap + turn-based combat context to Ikol Co-DM
  useEffect(() => {
    if (!onCanvasContextChange) return;
    const visibleTokens = sync.roomState.tokens
      .filter((t) => !t.hiddenFromPlayers)
      .slice(0, 12)
      .map((t) => ({
        name: t.name,
        hpCurrent: t.hpCurrent,
        hpMax: t.hpMax,
        ac: t.ac,
        conditions: t.conditions,
      }));
    const visiblePins = sync.roomState.pins
      .filter((p) => !p.gmOnly)
      .slice(0, 10)
      .map((p) => ({
        title: p.title,
        category: p.category,
        notes: p.notes,
      }));
    const activeEntry =
      sync.roomState.combat.active && sync.roomState.combat.entries.length > 0
        ? sync.roomState.combat.entries[
            Math.max(
              0,
              Math.min(
                sync.roomState.combat.currentTurnIndex,
                sync.roomState.combat.entries.length - 1
              )
            )
          ]
        : null;
    const activeToken = activeEntry
      ? sync.roomState.tokens.find((t) => t.id === activeEntry.tokenId)
      : undefined;
    const activeOwnerLabel = activeToken?.ownerPeerId
      ? activeToken.ownerPeerId === IKOL_CO_PLAYER_PEER_ID
        ? 'Ikol AI'
        : sync.participants.find((p) => p.peerId === activeToken.ownerPeerId)?.name || 'Player'
      : 'DM';

    onCanvasContextChange({
      roomId,
      mapName: sync.roomState.map.name,
      tokenCount: sync.roomState.tokens.length,
      pinCount: sync.roomState.pins.length,
      visibleTokens,
      visiblePins,
      combat: sync.roomState.combat.active
        ? {
            active: true,
            round: sync.roomState.combat.round,
            activeTokenName: activeToken?.name,
            activeOwnerLabel,
            turnOrder: sync.roomState.combat.entries
              .map((e) => sync.roomState.tokens.find((t) => t.id === e.tokenId)?.name)
              .filter((n): n is string => Boolean(n)),
          }
        : undefined,
    });
  }, [
    onCanvasContextChange,
    roomId,
    sync.roomState.map.name,
    sync.roomState.tokens,
    sync.roomState.pins,
    sync.roomState.combat,
    sync.participants,
  ]);

  // Materialize map pins spawned directly by Ikol Co-DM into the active Canvas room
  useEffect(() => {
    if (!pendingIkolPin) return;
    const mapW = sync.roomState.map.width || 1200;
    const mapH = sync.roomState.map.height || 800;
    const jitterX = (Math.random() - 0.5) * 140;
    const jitterY = (Math.random() - 0.5) * 120;
    const newPin: TablePin = {
      id: createUid('pin'),
      x: Math.round(mapW / 2 + jitterX),
      y: Math.round(mapH / 2 + jitterY),
      title: pendingIkolPin.title,
      notes: pendingIkolPin.notes,
      category: pendingIkolPin.category,
      color: PIN_CATEGORY_META[pendingIkolPin.category]?.color || PIN_CATEGORY_META.lore.color,
      gmOnly: Boolean(pendingIkolPin.gmOnly),
      createdBy: 'Ikol Co-DM',
      updatedAt: Date.now(),
    };
    sync.upsertPin(newPin);
    setSelectedPinId(newPin.id);
    setSelectedTokenId(null);
    showSoundboardBanner(
      L(
        langRef.current,
        `Ikol pinned "${pendingIkolPin.title}"`,
        `ایکول «${pendingIkolPin.title}» رو روی نقشه سنجاق کرد`
      )
    );
    onConsumePendingIkolPin?.();
  }, [
    pendingIkolPin,
    sync.roomState.map.width,
    sync.roomState.map.height,
    sync.upsertPin,
    showSoundboardBanner,
    onConsumePendingIkolPin,
  ]);

  const rollTableNotation = useCallback(
    async (
      expr: string
    ): Promise<{ total: number; rolls: number[]; clean: string } | null> => {
      const clean = expr.replace(/\s+/g, '').toLowerCase();
      const match = clean.match(/^(\d*)d(\d+)([+-]\d+)?$/);
      if (!match) {
        const flat = parseInt(clean, 10);
        if (Number.isFinite(flat)) return { total: flat, rolls: [flat], clean: String(flat) };
        return null;
      }
      const count = Math.max(1, Math.min(20, parseInt(match[1] || '1', 10)));
      const sides = Math.max(2, Math.min(100, parseInt(match[2], 10)));
      const bonus = parseInt(match[3] || '0', 10);
      const cleanNotation = `${count}d${sides}${bonus !== 0 ? (bonus > 0 ? `+${bonus}` : bonus) : ''}`;
      const supportedSides = [4, 6, 8, 10, 12, 20, 100];

      if (onRollTablePhysicsDice && supportedSides.includes(sides)) {
        const phys = await onRollTablePhysicsDice(`${count}d${sides}`);
        if (phys && phys.rolls.length > 0) {
          const vals = phys.rolls.map((r) => r.value);
          const sum = vals.reduce((acc, v) => acc + v, 0);
          return {
            total: sum + bonus,
            rolls: vals,
            clean: cleanNotation,
          };
        }
      }

      const rolls: number[] = [];
      let sum = 0;
      for (let i = 0; i < count; i += 1) {
        const v = Math.floor(Math.random() * sides) + 1;
        rolls.push(v);
        sum += v;
      }
      return {
        total: sum + bonus,
        rolls,
        clean: cleanNotation,
      };
    },
    [onRollTablePhysicsDice]
  );

  const handleBroadcastTablePhysicsRoll = useCallback(
    (shared: TableSharedRoll) => {
      localPhysicsRolledIdsRef.current.add(shared.id);
      scheduleTableDiceCleanup(shared);
      sync.broadcastRoll(shared);
    },
    [sync.broadcastRoll, scheduleTableDiceCleanup]
  );

  const handleQuickTableRoll = async (dice: DiceType) => {
    if (quickRollLockRef.current) return;
    quickRollLockRef.current = true;
    try {
      soundFx.rollStart(soundEnabled);
      const res = await rollTableNotation(`1${dice}`);
      const sides = parseInt(dice.slice(1), 10);
      const val = res?.rolls[0] ?? Math.floor(Math.random() * sides) + 1;
      const isCrit = dice === 'd20' && val === 20;
      const isFail = dice === 'd20' && val === 1;
      const shared: TableSharedRoll = {
        id: createUid('roll'),
        senderName: profile.name,
        senderColor: profile.color,
        checkLabel: `Quick ${dice.toUpperCase()}`,
        notation: `1${dice}`,
        total: res?.total ?? val,
        rolls: res?.rolls ?? [val],
        isCriticalSuccess: isCrit,
        isCriticalFailure: isFail,
        timestamp: Date.now(),
      };
      handleBroadcastTablePhysicsRoll(shared);
      if (isCrit) soundFx.criticalSuccess(soundEnabled);
      else if (isFail) soundFx.criticalFailure(soundEnabled);
      else soundFx.click(soundEnabled);
    } finally {
      quickRollLockRef.current = false;
    }
  };

  const selectedToken = useMemo(() => {
    const tok = sync.roomState.tokens.find((t) => t.id === selectedTokenId) || null;
    if (!tok || (tok.hiddenFromPlayers && !effectiveIsGmView)) return null;
    return tok;
  }, [sync.roomState.tokens, selectedTokenId, effectiveIsGmView]);

  const targetToken = useMemo(() => {
    const tok = sync.roomState.tokens.find((t) => t.id === targetTokenId) || null;
    if (!tok || (tok.hiddenFromPlayers && !effectiveIsGmView)) return null;
    return tok;
  }, [sync.roomState.tokens, targetTokenId, effectiveIsGmView]);

  const selectedTemplate = useMemo(
    () => sync.roomState.spellTemplates.find((t) => t.id === selectedTemplateId) || null,
    [sync.roomState.spellTemplates, selectedTemplateId]
  );

  const applyRollHpToToken = useCallback(
    (amount: number, mode: 'damage' | 'half' | 'heal', explicitTokenId?: string) => {
      const recipient =
        (explicitTokenId
          ? sync.roomState.tokens.find((t) => t.id === explicitTokenId)
          : null) ||
        targetToken ||
        selectedToken;
      if (!recipient) return;
      const canModify =
        isGm ||
        effectivePermissions.manageTokens ||
        (effectivePermissions.moveOwnTokens && recipient.ownerPeerId === profile.peerId);
      if (!canModify) return;

      const safeAmt = Math.max(0, Math.round(amount));
      if (mode === 'heal') {
        const nextHp = Math.min(recipient.hpMax, recipient.hpCurrent + safeAmt);
        const nextStats = recipient.stats5e
          ? { ...recipient.stats5e, deathSaves: { successes: 0, failures: 0 } }
          : recipient.stats5e;
        sync.upsertToken({
          ...recipient,
          hpCurrent: nextHp,
          stats5e: nextStats,
        });
        soundFx.healChime(soundEnabled);
        emitCombatFx({
          kind: 'heal',
          x: recipient.x,
          y: recipient.y,
          color: '#34d399',
          label: `+${safeAmt} HP`,
        });
      } else {
        const applied = mode === 'half' ? Math.floor(safeAmt / 2) : safeAmt;
        const nextHp = Math.max(0, recipient.hpCurrent - applied);
        sync.upsertToken({
          ...recipient,
          hpCurrent: nextHp,
        });
        soundFx.hitImpact(soundEnabled);
        emitCombatFx({
          kind: 'hit',
          x: recipient.x,
          y: recipient.y,
          color: '#f43f5e',
          label: `-${applied} HP`,
        });
        if (applied > 0 && nextHp > 0 && recipient.conditions.includes('Concentrating')) {
          const conScore = recipient.stats5e?.con ?? 10;
          setConcentrationPrompt({
            tokenId: recipient.id,
            tokenName: recipient.name,
            tokenColor: recipient.borderColor || '#dfc088',
            dc: Math.max(10, Math.floor(applied / 2)),
            conMod: Math.floor((conScore - 10) / 2),
          });
        }
      }
    },
    [
      sync.roomState.tokens,
      targetToken,
      selectedToken,
      isGm,
      effectivePermissions.manageTokens,
      effectivePermissions.moveOwnTokens,
      profile.peerId,
      sync.upsertToken,
      soundEnabled,
      emitCombatFx,
    ]
  );

  const handleRollConcentrationSave = useCallback(async () => {
    if (!concentrationPrompt || quickRollLockRef.current) return;
    quickRollLockRef.current = true;
    try {
      const tok = sync.roomState.tokens.find((t) => t.id === concentrationPrompt.tokenId);
      const modStr =
        concentrationPrompt.conMod >= 0
          ? `+${concentrationPrompt.conMod}`
          : String(concentrationPrompt.conMod);
      soundFx.rollStart(soundEnabled);
      const phys = await rollTableNotation(`1d20${modStr}`);
      const raw = phys?.rolls[0] ?? Math.floor(Math.random() * 20) + 1;
      const total = phys ? phys.total : raw + concentrationPrompt.conMod;
      const passed = total >= concentrationPrompt.dc;

      if (passed) {
        soundFx.healChime(soundEnabled);
      } else {
        soundFx.criticalFailure(soundEnabled);
        if (tok) {
          sync.upsertToken({
            ...tok,
            conditions: tok.conditions.filter((c) => c !== 'Concentrating'),
          });
        }
      }

      handleBroadcastTablePhysicsRoll({
        id: createUid('roll'),
        senderName: concentrationPrompt.tokenName,
        senderColor: concentrationPrompt.tokenColor,
        checkLabel: 'Concentration',
        notation: `1d20${modStr}`,
        total,
        rolls: [raw],
        dcTarget: concentrationPrompt.dc,
        dcPassed: passed,
        isCriticalSuccess: raw === 20,
        isCriticalFailure: raw === 1,
        timestamp: Date.now(),
      });
      setConcentrationPrompt(null);
    } finally {
      quickRollLockRef.current = false;
    }
  }, [
    concentrationPrompt,
    sync.roomState.tokens,
    soundEnabled,
    rollTableNotation,
    sync.upsertToken,
    handleBroadcastTablePhysicsRoll,
  ]);

  const effectiveSnap =
    sync.roomState.map.gridType === 'none'
      ? false
      : snapOverride === 'free'
      ? false
      : snapOverride === 'snap'
      ? true
      : sync.roomState.map.snapToGrid;

  useEffect(() => {
    if (!selectedToken) {
      setHpCurrentDraft('');
      setHpMaxDraft('');
      return;
    }
    setHpCurrentDraft(String(selectedToken.hpCurrent));
    setHpMaxDraft(String(selectedToken.hpMax));
  }, [selectedToken?.id, selectedToken?.hpCurrent, selectedToken?.hpMax]);

  const selectedProp = useMemo(() => {
    const prop = sync.roomState.props.find((p) => p.id === selectedPropId) || null;
    if (!prop || (prop.hiddenFromPlayers && !effectiveIsGmView)) return null;
    return prop;
  }, [sync.roomState.props, selectedPropId, effectiveIsGmView]);

  const selectedPin = useMemo(() => {
    const pin = sync.roomState.pins.find((p) => p.id === selectedPinId) || null;
    if (!pin || (pin.gmOnly && !effectiveIsGmView)) return null;
    return pin;
  }, [sync.roomState.pins, selectedPinId, effectiveIsGmView]);

  const assignablePlayers = useMemo(() => {
    const map = new Map<string, { peerId: string; name: string; role: 'gm' | 'player' }>();
    for (const p of voice.effectiveVoiceParticipants) {
      map.set(p.peerId, { peerId: p.peerId, name: p.name, role: p.role });
    }
    if (sync.party?.members) {
      for (const m of sync.party.members) {
        if (!map.has(m.peerId)) {
          map.set(m.peerId, { peerId: m.peerId, name: m.name, role: m.role });
        }
      }
    }
    return Array.from(map.values());
  }, [voice.effectiveVoiceParticipants, sync.party]);

  // Keyboard shortcuts strictly scoped to active Arcane Table view
  useEffect(() => {
    if (!isActive) return;

    const isEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable)
      );
    };

    const pttBind = voice.pttKey.toLowerCase();

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const key = e.key === ' ' ? 'space' : e.key.toLowerCase();

      if ((e.metaKey || e.ctrlKey) && key === 'z') {
        if (!effectivePermissions.draw) return;
        e.preventDefault();
        sync.undoDrawing();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.metaKey && !e.ctrlKey) {
        if (
          selectedToken &&
          !selectedToken.locked &&
          (isGm || effectivePermissions.manageTokens)
        ) {
          e.preventDefault();
          sync.deleteToken(selectedToken.id);
          setSelectedTokenId(null);
          return;
        }
        if (
          selectedProp &&
          !selectedProp.locked &&
          (isGm || effectivePermissions.manageTokens || effectivePermissions.map)
        ) {
          e.preventDefault();
          sync.deleteProp(selectedProp.id);
          setSelectedPropId(null);
          return;
        }
        if (
          selectedPin &&
          (isGm || (effectivePermissions.pins && !selectedPin.gmOnly))
        ) {
          e.preventDefault();
          sync.deletePin(selectedPin.id);
          setSelectedPinId(null);
          return;
        }
      }

      if (key === pttBind && voice.voiceJoined && voice.pttEnabled) {
        if (!e.repeat) voice.setPttHeld(true);
        return;
      }

      if (
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const canNudgeToken =
          selectedToken &&
          !selectedToken.locked &&
          (isGm ||
            effectivePermissions.manageTokens ||
            (effectivePermissions.moveOwnTokens && selectedToken.ownerPeerId === profile.peerId));
        if (canNudgeToken) {
          e.preventDefault();
          const useGridStep =
            effectiveSnap && sync.roomState.map.gridType !== 'none' && !e.shiftKey;
          const step = useGridStep
            ? Math.max(24, sync.roomState.map.gridSizePx || 64)
            : e.shiftKey
            ? 2
            : 12;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          sync.moveToken(
            selectedToken.id,
            Math.round(selectedToken.x + dx),
            Math.round(selectedToken.y + dy),
            true
          );
          return;
        }
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (key === 's') setToolMode('select');
      else if (key === 'w') setToolMode('pan');
      else if (key === 't' && effectivePermissions.manageTokens) setToolMode('token');
      else if (key === 'p' && effectivePermissions.pins) setToolMode('pin');
      else if (key === 'm' && effectivePermissions.measure) setToolMode('measure');
      else if (key === 'd' && effectivePermissions.draw) setToolMode('draw');
      else if (
        key === 'e' &&
        (effectivePermissions.draw || effectivePermissions.eraseAny || isGm)
      ) {
        setToolMode('eraser');
      } else if (key === 'f' && effectivePermissions.fog) setToolMode('fog');
      else if (key === 'l' && effectivePermissions.fog) setToolMode('wall');
      else if (
        key === 'a' &&
        (isGm || effectivePermissions.draw || effectivePermissions.manageTokens)
      ) {
        setToolMode('template');
      } else if (key === 'q' && effectivePermissions.ping) setToolMode('ping');
      else if (key === 'escape') {
        setToolMode('select');
        setSelectedTokenId(null);
        setSelectedPropId(null);
        setSelectedPinId(null);
        setSelectedTemplateId(null);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key === ' ' ? 'space' : e.key.toLowerCase();
      if (key === pttBind && voice.pttEnabled) {
        voice.setPttHeld(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    isActive,
    isGm,
    profile.peerId,
    effectiveSnap,
    sync.roomState.map.gridType,
    sync.roomState.map.gridSizePx,
    effectivePermissions,
    voice.voiceJoined,
    voice.pttEnabled,
    voice.pttKey,
    voice.setPttHeld,
    selectedToken,
    selectedProp,
    selectedPin,
    sync.moveToken,
    sync.deleteToken,
    sync.deleteProp,
    sync.deletePin,
    sync.undoDrawing,
  ]);

  const handleSelectToken = useCallback((tokenId: string | null) => {
    setSelectedTokenId(tokenId);
    if (tokenId) {
      setSelectedPropId(null);
      setSelectedPinId(null);
    }
  }, []);

  const handleSelectProp = useCallback((propId: string | null) => {
    setSelectedPropId(propId);
    if (propId) {
      setSelectedTokenId(null);
      setSelectedPinId(null);
    }
  }, []);

  const handleSelectPin = useCallback((pinId: string | null) => {
    setSelectedPinId(pinId);
    if (pinId) {
      setSelectedTokenId(null);
      setSelectedPropId(null);
    }
  }, []);

  const buildTokenFromArmedSource = (x: number, y: number): TableToken => {
    if (customTokenDraft && customTokenDraft.imageUrl) {
      return {
        id: createUid('tok'),
        name: customTokenDraft.name.trim() || 'Hero',
        x,
        y,
        sizeUnits: customTokenDraft.sizeUnits,
        rotation: 0,
        shape: customTokenDraft.shape,
        imageUrl: customTokenDraft.imageUrl,
        crop: computeTokenCrop(customTokenDraft),
        borderColor: customTokenDraft.borderColor,
        hpCurrent: customTokenDraft.hpMax,
        hpMax: customTokenDraft.hpMax,
        ac: customTokenDraft.ac,
        elevationFt: 0,
        auraRadiusFt: 0,
        auraColor: 'rgba(223, 192, 136, 0.16)',
        conditions: [],
        locked: false,
        hiddenFromPlayers: false,
        ownerPeerId: profile.peerId,
      };
    }
    return createStarterTokenFromPreset(armedPreset, x, y, profile.peerId);
  };

  const handlePlaceTokenAt = useCallback(
    (x: number, y: number) => {
      soundFx.click(soundEnabled);
      const token = buildTokenFromArmedSource(x, y);
      sync.upsertToken(token);
      setSelectedTokenId(token.id);
      setSelectedPinId(null);
      setToolMode('select');
    },
    [armedPreset, customTokenDraft, profile.peerId, soundEnabled, sync.upsertToken]
  );

  const handlePlacePinAt = useCallback(
    (x: number, y: number) => {
      soundFx.click(soundEnabled);
      const newPin: TablePin = {
        id: createUid('pin'),
        x,
        y,
        title: L(langRef.current, 'New Map Pin', 'سنجاق جدید'),
        notes: '',
        category: 'lore',
        color: PIN_CATEGORY_META.lore.color,
        gmOnly: false,
        createdBy: profile.name,
        updatedAt: Date.now(),
      };
      sync.upsertPin(newPin);
      setSelectedPinId(newPin.id);
      setSelectedTokenId(null);
      setToolMode('select');
    },
    [profile.name, soundEnabled, sync.upsertPin]
  );

  const handlePlaceTemplateAt = useCallback(
    (x: number, y: number) => {
      soundFx.spellCast(soundEnabled);
      const tpl: TableSpellTemplate = {
        id: createUid('tpl'),
        label: langRef.current === 'fa' ? armedTemplatePreset.faLabel : armedTemplatePreset.label,
        shape: armedTemplatePreset.shape,
        x,
        y,
        sizeFt: armedTemplatePreset.sizeFt,
        widthFt: armedTemplatePreset.widthFt,
        rotationDeg: 0,
        color: armedTemplatePreset.color,
        opacity: 0.24,
        ownerPeerId: profile.peerId,
        createdAt: Date.now(),
      };
      sync.upsertTemplate(tpl);
      setSelectedTemplateId(tpl.id);
      emitCombatFx({
        kind: 'spell',
        x,
        y,
        color: tpl.color,
        label: tpl.label.split(' ')[0],
      });
    },
    [armedTemplatePreset, profile.peerId, soundEnabled, sync.upsertTemplate, emitCombatFx]
  );

  const handleUploadBattlemap = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadNotice(null);
    try {
      const processed = await prepareAndUploadTableImage(
        file,
        2400,
        0.85,
        sync.apiHttpOrigin
      );
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Custom Battlemap';
      sync.updateMap({
        id: createUid('map'),
        name: cleanName,
        imageUrl: processed.imageUrl,
        width: processed.width,
        height: processed.height,
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      });
      setTimeout(() => canvasRef.current?.fitToMap(), 60);
    } catch (err) {
      setUploadNotice(
        err instanceof Error
          ? err.message
          : L(langRef.current, 'Failed to upload battlemap.', 'آپلود نقشه انجام نشد.')
      );
    }
  };

  const probeRemoteImageSize = (url: string): Promise<{ width: number; height: number }> =>
    new Promise((resolve) => {
      const fallback = {
        width: Math.max(800, sync.roomState.map.width || 1600),
        height: Math.max(600, sync.roomState.map.height || 1000),
      };
      if (typeof Image === 'undefined') {
        resolve(fallback);
        return;
      }
      let settled = false;
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve(fallback);
      }, 4500);
      img.onload = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (img.naturalWidth >= 32 && img.naturalHeight >= 32) {
          resolve({
            width: Math.min(8000, img.naturalWidth),
            height: Math.min(8000, img.naturalHeight),
          });
        } else {
          resolve(fallback);
        }
      };
      img.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(fallback);
      };
      img.src = url;
    });

  const handleImportMapFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportMapFeedback(null);
    setImportMapBusy(true);

    try {
      const lowerName = file.name.toLowerCase();
      const baseName =
        importMapNameInput.trim() ||
        file.name.replace(/\.(dd2vtt|uvtt|json|png|jpe?g|webp|gif)$/i, '').slice(0, 60) ||
        'Imported Battlemap';

      if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(lowerName)) {
        const processed = await prepareAndUploadTableImage(
          file,
          2400,
          0.85,
          sync.apiHttpOrigin
        );
        sync.updateMap({
          id: createUid('map'),
          name: baseName,
          imageUrl: processed.imageUrl,
          width: processed.width,
          height: processed.height,
          offsetX: 0,
          offsetY: 0,
          scale: 1,
        });
        setTimeout(() => canvasRef.current?.fitToMap(), 60);
        setImportMapFeedback({
          tone: 'success',
          text: L(langRef.current, `Imported "${baseName}".`, `نقشه «${baseName}» ایمپورت شد.`),
        });
        return;
      }

      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as Record<string, any>;
      if (!parsed || typeof parsed !== 'object') {
        throw new Error(L(langRef.current, 'Unrecognized map file format.', 'فرمت فایل نقشه معتبر نیست.'));
      }

      // Universal VTT (.dd2vtt / .uvtt) support (Dungeondraft, Dungeon Alchemist, Inkarnate)
      if (typeof parsed.image === 'string' && parsed.image.trim().length > 32) {
        const rawB64 = parsed.image.trim();
        const dataUrl = rawB64.startsWith('data:image/')
          ? rawB64
          : `data:image/png;base64,${rawB64}`;
        const blobRes = await fetch(dataUrl);
        const blob = await blobRes.blob();
        const imgFile = new File([blob], `${baseName}.png`, {
          type: blob.type && blob.type.startsWith('image/') ? blob.type : 'image/png',
        });
        const processed = await prepareAndUploadTableImage(
          imgFile,
          2400,
          0.85,
          sync.apiHttpOrigin
        );

        const ppgRaw = Number(parsed.resolution?.pixels_per_grid);
        const colsRaw = Number(parsed.resolution?.map_size?.x);
        const rowsRaw = Number(parsed.resolution?.map_size?.y);
        const targetWidth =
          Number.isFinite(colsRaw) && Number.isFinite(ppgRaw) && colsRaw > 0 && ppgRaw > 0
            ? Math.max(200, Math.min(8000, Math.round(colsRaw * ppgRaw)))
            : processed.width;
        const targetHeight =
          Number.isFinite(rowsRaw) && Number.isFinite(ppgRaw) && rowsRaw > 0 && ppgRaw > 0
            ? Math.max(200, Math.min(8000, Math.round(rowsRaw * ppgRaw)))
            : processed.height;
        const nextGridPx =
          Number.isFinite(ppgRaw) && ppgRaw >= 16
            ? Math.max(28, Math.min(140, Math.round(ppgRaw * (targetWidth / Math.max(1, colsRaw * ppgRaw)))))
            : sync.roomState.map.gridSizePx;

        sync.updateMap({
          id: createUid('map'),
          name: baseName,
          imageUrl: processed.imageUrl,
          width: processed.width,
          height: processed.height,
          gridSizePx: nextGridPx,
          offsetX: 0,
          offsetY: 0,
          scale: 1,
        });

        const scaleX = processed.width / Math.max(1, colsRaw || processed.width / nextGridPx);
        const scaleY = processed.height / Math.max(1, rowsRaw || processed.height / nextGridPx);
        let wallCount = 0;

        if (Array.isArray(parsed.line_of_sight)) {
          for (const poly of parsed.line_of_sight.slice(0, 120)) {
            if (!Array.isArray(poly) || poly.length < 2) continue;
            for (let i = 0; i < poly.length - 1; i++) {
              const a = poly[i];
              const b = poly[i + 1];
              if (
                a &&
                b &&
                Number.isFinite(Number(a.x)) &&
                Number.isFinite(Number(a.y)) &&
                Number.isFinite(Number(b.x)) &&
                Number.isFinite(Number(b.y))
              ) {
                sync.upsertWall({
                  id: createUid('wall'),
                  x1: Math.round(Number(a.x) * scaleX),
                  y1: Math.round(Number(a.y) * scaleY),
                  x2: Math.round(Number(b.x) * scaleX),
                  y2: Math.round(Number(b.y) * scaleY),
                  kind: 'wall',
                  doorOpen: false,
                });
                wallCount += 1;
              }
            }
          }
        }

        if (Array.isArray(parsed.portals)) {
          for (const portal of parsed.portals.slice(0, 60)) {
            const bounds = Array.isArray(portal?.bounds) ? portal.bounds : null;
            if (!bounds || bounds.length < 2) continue;
            const a = bounds[0];
            const b = bounds[1];
            if (
              a &&
              b &&
              Number.isFinite(Number(a.x)) &&
              Number.isFinite(Number(a.y)) &&
              Number.isFinite(Number(b.x)) &&
              Number.isFinite(Number(b.y))
            ) {
              sync.upsertWall({
                id: createUid('door'),
                x1: Math.round(Number(a.x) * scaleX),
                y1: Math.round(Number(a.y) * scaleY),
                x2: Math.round(Number(b.x) * scaleX),
                y2: Math.round(Number(b.y) * scaleY),
                kind: 'door',
                doorOpen: Boolean(portal.closed === false),
              });
              wallCount += 1;
            }
          }
        }

        setTimeout(() => canvasRef.current?.fitToMap(), 60);
        setImportMapFeedback({
          tone: 'success',
          text: wallCount > 0
            ? L(
                langRef.current,
                `Imported UVTT map "${baseName}" + ${wallCount} walls/doors.`,
                `نقشه UVTT «${baseName}» و ${wallCount} دیوار/در ایمپورت شد.`
              )
            : L(langRef.current, `Imported UVTT map "${baseName}".`, `نقشه UVTT «${baseName}» ایمپورت شد.`),
        });
        return;
      }

      // JSON map preset or exported Arcane Table JSON
      const candidateMap =
        parsed.map && typeof parsed.map === 'object' ? parsed.map : parsed;
      const safeUrl = sanitizeSafeMediaUrl(candidateMap.imageUrl || candidateMap.url);
      if (!safeUrl && !candidateMap.name) {
        throw new Error(
          L(langRef.current, 'JSON file does not contain a valid map configuration.', 'فایل JSON تنظیمات معتبر نقشه ندارد.')
        );
      }
      const nextWidth = Number(candidateMap.width);
      const nextHeight = Number(candidateMap.height);
      const nextGrid = Number(candidateMap.gridSizePx);
      sync.updateMap({
        id: createUid('map'),
        name:
          importMapNameInput.trim() ||
          (typeof candidateMap.name === 'string' && candidateMap.name.trim()
            ? candidateMap.name.trim().slice(0, 60)
            : baseName),
        imageUrl: safeUrl,
        width: Number.isFinite(nextWidth) && nextWidth >= 100 ? Math.min(8000, Math.round(nextWidth)) : 2000,
        height: Number.isFinite(nextHeight) && nextHeight >= 100 ? Math.min(8000, Math.round(nextHeight)) : 1400,
        gridSizePx: Number.isFinite(nextGrid) && nextGrid >= 28 ? Math.min(140, Math.round(nextGrid)) : sync.roomState.map.gridSizePx,
        gridType:
          candidateMap.gridType === 'square' || candidateMap.gridType === 'hex' || candidateMap.gridType === 'none'
            ? candidateMap.gridType
            : sync.roomState.map.gridType,
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      });
      setTimeout(() => canvasRef.current?.fitToMap(), 60);
      setImportMapFeedback({
        tone: 'success',
        text: L(langRef.current, `Imported map "${baseName}".`, `نقشه «${baseName}» ایمپورت شد.`),
      });
    } catch (err) {
      setImportMapFeedback({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : L(langRef.current, 'Could not import selected map file.', 'فایل نقشه ایمپورت نشد.'),
      });
    } finally {
      setImportMapBusy(false);
    }
  };

  const handleImportMapUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportMapFeedback(null);
    const trimmedUrl = importMapUrlInput.trim();
    const safeUrl = sanitizeSafeMediaUrl(trimmedUrl);
    if (!safeUrl || safeUrl.startsWith('data:') && !safeUrl.startsWith('data:image/')) {
      setImportMapFeedback({
        tone: 'error',
        text: L(
          langRef.current,
          'Enter a valid HTTPS image URL for your battlemap.',
          'یک لینک معتبر HTTPS یا HTTP عکس نقشه وارد کن.'
        ),
      });
      return;
    }

    setImportMapBusy(true);
    try {
      const dims = await probeRemoteImageSize(safeUrl);
      let inferredName = 'Imported Map';
      try {
        const u = new URL(safeUrl, window.location.origin);
        const lastSeg = u.pathname.split('/').filter(Boolean).pop() || '';
        const cleanSeg = decodeURIComponent(lastSeg).replace(/\.[^.]+$/, '').slice(0, 48);
        if (cleanSeg) inferredName = cleanSeg;
      } catch {
        // Keep fallback name
      }
      const mapName = importMapNameInput.trim() || inferredName;

      sync.updateMap({
        id: createUid('map'),
        name: mapName,
        imageUrl: safeUrl,
        width: dims.width,
        height: dims.height,
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      });
      setImportMapUrlInput('');
      setImportMapNameInput('');
      setTimeout(() => canvasRef.current?.fitToMap(), 60);
      setImportMapFeedback({
        tone: 'success',
        text: L(langRef.current, `Map "${mapName}" imported.`, `نقشه «${mapName}» ایمپورت شد.`),
      });
    } finally {
      setImportMapBusy(false);
    }
  };

  const handleUploadCustomTokenImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadNotice(null);
    try {
      const processed = await prepareAndUploadTableImage(
        file,
        600,
        0.88,
        sync.apiHttpOrigin
      );
      const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Custom Hero';
      setCustomTokenDraft({
        name: cleanName,
        imageUrl: processed.imageUrl,
        naturalWidth: processed.width,
        naturalHeight: processed.height,
        shape: 'circle',
        borderColor: profile.color || '#e5c17b',
        sizeUnits: 1,
        hpMax: 30,
        ac: 15,
        cropZoom: 1,
        cropOffsetX: 0,
        cropOffsetY: 0,
      });
    } catch (err) {
      setUploadNotice(
        err instanceof Error
          ? err.message
          : L(langRef.current, 'Failed to process token image.', 'عکس مهره آماده نشد.')
      );
    }
  };

  const handleSwapSelectedTokenImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedToken) return;
    setUploadNotice(null);
    setTableNotice(null);
    try {
      const processed = await prepareAndUploadTableImage(
        file,
        800,
        0.88,
        sync.apiHttpOrigin
      );
      setBrokenImages((prev) => {
        if (!prev[selectedToken.id]) return prev;
        const next = { ...prev };
        delete next[selectedToken.id];
        return next;
      });
      sync.upsertToken({
        ...selectedToken,
        imageUrl: processed.imageUrl,
        crop: undefined,
      });
      soundFx.click(soundEnabled);
    } catch (err) {
      setTableNotice(
        err instanceof Error
          ? err.message
          : L(langRef.current, 'Failed to upload custom icon photo.', 'عکس مهره عوض نشد.')
      );
    }
  };

  const handleUploadMapPropImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadNotice(null);
    try {
      const processed = await prepareAndUploadTableImage(
        file,
        1600,
        0.86,
        sync.apiHttpOrigin
      );
      const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 32) || 'Map Prop';
      const targetMaxDim = 260;
      const ratio =
        processed.width > 0 && processed.height > 0 ? processed.width / processed.height : 1;
      const width = ratio >= 1 ? targetMaxDim : Math.max(80, Math.round(targetMaxDim * ratio));
      const height =
        ratio >= 1 ? Math.max(80, Math.round(targetMaxDim / ratio)) : targetMaxDim;
      const prop: TableMapProp = {
        id: createUid('prop'),
        name: cleanName,
        imageUrl: processed.imageUrl,
        x: Math.round((sync.roomState.map.width || 1200) / 2),
        y: Math.round((sync.roomState.map.height || 800) / 2),
        width,
        height,
        rotation: 0,
        opacity: 1,
        locked: false,
        hiddenFromPlayers: false,
      };
      sync.upsertProp(prop);
      setSelectedPropId(prop.id);
      setSelectedTokenId(null);
      setSelectedPinId(null);
      canvasRef.current?.focusPoint(prop.x, prop.y);
      soundFx.click(soundEnabled);
    } catch (err) {
      setUploadNotice(
        err instanceof Error
          ? err.message
          : L(langRef.current, 'Failed to place map prop image.', 'عکس روی نقشه قرار نگرفت.')
      );
    }
  };

  const handleSpawn3DProp = (item: Model3DCatalogItem) => {
    const grid = Math.max(24, sync.roomState.map.gridSizePx || 70);
    const cx = Math.round((sync.roomState.map.width || 1200) / 2);
    const cy = Math.round((sync.roomState.map.height || 800) / 2);
    const existingNearby = sync.roomState.props.filter(
      (p) => Math.hypot(p.x - cx, p.y - cy) < grid * 2.5
    ).length;
    const spreadOffset = (existingNearby % 5) * Math.round(grid * 0.45);
    const prop: TableMapProp = {
      id: createUid('prop'),
      name: item.name,
      imageUrl: getPropBlueprintImageUrl(item),
      model3dId: item.id,
      model3dUrl: item.modelUrl,
      elevationFt: 0,
      x: cx + spreadOffset - Math.round(grid * 0.5),
      y: cy + ((existingNearby % 3) - 1) * Math.round(grid * 0.4),
      width: Math.max(28, Math.round(grid * item.squaresW)),
      height: Math.max(28, Math.round(grid * item.squaresH)),
      rotation: 0,
      opacity: 1,
      locked: false,
      hiddenFromPlayers: false,
    };
    sync.upsertProp(prop);
    setSelectedPropId(prop.id);
    setSelectedTokenId(null);
    setSelectedPinId(null);
    setTimeout(() => canvasRef.current?.focusPoint(prop.x, prop.y), 90);
    soundFx.click(soundEnabled);
  };

  const handleUploadCustomPropGlb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadNotice(null);
    setCustom3dBusy(true);
    try {
      const uploaded = await prepareAndUploadGlbModel(file, sync.apiHttpOrigin);
      const grid = Math.max(24, sync.roomState.map.gridSizePx || 70);
      const cx = Math.round((sync.roomState.map.width || 1200) / 2);
      const cy = Math.round((sync.roomState.map.height || 800) / 2);
      const placeholderItem: Model3DCatalogItem = {
        id: 'custom_glb',
        name: uploaded.name,
        category: 'arcane',
        modelUrl: uploaded.modelUrl,
        squaresW: 1.4,
        squaresH: 1.4,
        fitFactor: 0.9,
        blueprintColor: '#dfc088',
        blueprintCode: '3D',
      };
      const prop: TableMapProp = {
        id: createUid('prop'),
        name: uploaded.name,
        imageUrl: getPropBlueprintImageUrl(placeholderItem),
        model3dUrl: uploaded.modelUrl,
        elevationFt: 0,
        x: cx,
        y: cy,
        width: Math.max(36, Math.round(grid * 1.4)),
        height: Math.max(36, Math.round(grid * 1.4)),
        rotation: 0,
        opacity: 1,
        locked: false,
        hiddenFromPlayers: false,
      };
      sync.upsertProp(prop);
      setSelectedPropId(prop.id);
      setSelectedTokenId(null);
      setSelectedPinId(null);
      showSoundboardBanner(
        L(
          langRef.current,
          `Added custom 3D prop "${uploaded.name}"`,
          `مدل سه‌بعدی «${uploaded.name}» اضافه شد`
        )
      );
      soundFx.click(soundEnabled);
    } catch (err) {
      setUploadNotice(
        err instanceof Error
          ? err.message
          : L(langRef.current, 'Failed to upload .glb 3D prop.', 'آپلود مدل .glb انجام نشد.')
      );
    } finally {
      setCustom3dBusy(false);
    }
  };

  const handleSelectTokenCharacter3D = (item: Character3DCatalogItem | null) => {
    if (!selectedToken) return;
    if (!item) {
      sync.upsertToken({
        ...selectedToken,
        model3dId: undefined,
        model3dUrl: undefined,
      });
    } else {
      sync.upsertToken({
        ...selectedToken,
        model3dId: item.id,
        model3dUrl: item.modelUrl,
      });
    }
    soundFx.click(soundEnabled);
  };

  const handleUploadCustomTokenGlb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedToken) return;
    setTableNotice(null);
    setCustom3dBusy(true);
    try {
      const uploaded = await prepareAndUploadGlbModel(file, sync.apiHttpOrigin);
      sync.upsertToken({
        ...selectedToken,
        model3dId: undefined,
        model3dUrl: uploaded.modelUrl,
      });
      showSoundboardBanner(
        L(
          langRef.current,
          `Bound "${uploaded.name}" 3D miniature to ${selectedToken.name}`,
          `فیگور «${uploaded.name}» برای ${selectedToken.name} تنظیم شد`
        )
      );
      soundFx.click(soundEnabled);
    } catch (err) {
      setTableNotice(
        err instanceof Error
          ? err.message
          : L(langRef.current, 'Failed to upload .glb miniature.', 'آپلود فیگور .glb انجام نشد.')
      );
    } finally {
      setCustom3dBusy(false);
    }
  };

  const handleUploadBackdropImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadNotice(null);
    try {
      const processed = await prepareAndUploadTableImage(
        file,
        1920,
        0.86,
        sync.apiHttpOrigin
      );
      sync.updateMap({ customBackdropUrl: processed.imageUrl });
      showSoundboardBanner(
        L(
          langRef.current,
          'Custom sky & void backdrop synced (2D & 3D)',
          'آسمون و پس‌زمینه جدید برای ۲D و ۳D ست شد'
        )
      );
      soundFx.click(soundEnabled);
    } catch (err) {
      setUploadNotice(
        err instanceof Error
          ? err.message
          : L(langRef.current, 'Failed to upload sky backdrop.', 'آپلود آسمون انجام نشد.')
      );
    }
  };

  const handleAskIkolTurnFromBar = useCallback(
    (payload: { token: TableToken; combat: TableCombatState; orderedNames: string[] }) => {
      if (!onAskIkolTurn) return;
      const { token, combat, orderedNames } = payload;
      const statsText = token.stats5e
        ? `STR ${token.stats5e.str}, DEX ${token.stats5e.dex}, CON ${token.stats5e.con}, INT ${token.stats5e.int}, WIS ${token.stats5e.wis}, CHA ${token.stats5e.cha}, Speed ${token.stats5e.speedFt}ft${
            token.stats5e.attacks.length > 0
              ? `, Attacks: ${token.stats5e.attacks
                  .map((a) => `${a.name} (${a.bonus >= 0 ? `+${a.bonus}` : a.bonus}, ${a.damage})`)
                  .join(' / ')}`
              : ''
          }`
        : '';
      const condText =
        token.conditions.length > 0 ? ` · Conditions: ${token.conditions.join(', ')}` : '';
      const query = `نوبت شخصیت «${token.name}» است که الان تحت کنترل تو (Ikol AI) در حالت نوبتی بازی قرار دارد. وضعیت فعلی: راند ${combat.round}، HP ${token.hpCurrent}/${token.hpMax}، AC ${token.ac}${condText}${
        statsText ? `، آمار ۵e: ${statsText}` : ''
      }. ترتیب نوبت میز: ${orderedNames.join(' → ')}. به‌عنوان همراه و هم‌بازی هوشمندانه‌ی گروه، یک تصمیم تاکتیکی و داستانی کوتاه برای نوبت این کاراکتر پیشنهاد بده و اگر نیاز به چک یا حمله هست تاس دقیقش را آماده کن تا روی میز اجرا کنیم.`;
      onAskIkolTurn({ query, mode: 'story_continue' });
    },
    [onAskIkolTurn]
  );

  const handleExportRoomSnapshot = () => {
    try {
      const blob = new Blob([JSON.stringify(sync.roomState, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${roomId}.arcane-table.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    } catch {
      setUploadNotice(
        L(langRef.current, 'Could not export room snapshot.', 'خروجی گرفتن از میز انجام نشد.')
      );
    }
  };

  const handleImportRoomSnapshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !parsed.map) {
        setUploadNotice(
          L(langRef.current, 'Invalid Arcane Table snapshot file.', 'فایل میز معتبر نیست.')
        );
        return;
      }
      sync.importRoomSnapshot(parsed);
      setTimeout(() => canvasRef.current?.fitToMap(), 80);
    } catch {
      setUploadNotice(
        L(langRef.current, 'Could not parse selected snapshot JSON.', 'فایل انتخاب‌شده خونده نشد.')
      );
    }
  };

  const updateBrowserInviteUrl = useCallback((nextRoomId: string, nextCode?: string) => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('mode', 'table');
      url.searchParams.set('room', nextRoomId);
      if (nextCode) {
        url.searchParams.set('code', nextCode);
      } else {
        url.searchParams.delete('code');
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore URL rewrite errors in sandboxed frames
    }
  }, []);

  const handleCopyInviteLink = async (overrideCode?: string) => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('mode', 'table');
      url.searchParams.set('room', roomId);
      const code = overrideCode || sync.party?.code;
      if (code) {
        url.searchParams.set('code', code);
        url.searchParams.delete('join');
      } else {
        url.searchParams.delete('code');
        url.searchParams.set('join', 'player');
      }
      await navigator.clipboard.writeText(url.toString());
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCreateParty = async (title: string) => {
    try {
      const res = await sync.createParty({
        title,
        bindCurrentRoom: false,
        firestoreUid: voice.firebaseUser?.uid || null,
      });
      setRoomId(res.roomId);
      setRoomInput(res.roomId);
      updateProfile({ role: 'gm' });
      setIsGmView(true);
      updateBrowserInviteUrl(res.roomId, res.party.code);
      return res.party;
    } catch {
      return null;
    }
  };

  const handleJoinPartyByCode = async (code: string, playerName: string) => {
    try {
      const res = await sync.joinPartyByCode({
        code,
        playerName,
        firestoreUid: voice.firebaseUser?.uid || null,
      });
      setRoomId(res.roomId);
      setRoomInput(res.roomId);
      updateProfile({ name: playerName, role: res.role });
      setIsGmView(res.role === 'gm');
      setJoinModalOpen(false);
      updateBrowserInviteUrl(res.roomId, res.party.code);
      return res.party;
    } catch {
      return null;
    }
  };

  const handleJoinModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizePartyCode(joinModalCode);
    if (cleaned.length < 4) return;
    const playerName =
      (joinModalName || (profile.name === 'Dungeon Master' ? '' : profile.name) || 'Adventurer').trim() ||
      'Adventurer';
    await handleJoinPartyByCode(cleaned, playerName);
  };

  const handleJoinRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomInput.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48);
    if (!cleaned) return;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('join') !== 'player' && !getDmTokenForRoom(cleaned)) {
        // Generate an ownership token candidate when creating/entering a room;
        // if another host already claimed this room on the server, the server enforces 'player'.
        ensureDmTokenForRoom(cleaned);
      }
    }
    setRoomId(cleaned);
    setRoomInput(cleaned);
    updateBrowserInviteUrl(cleaned);
  };

  const handleStartNewPrivateRoom = () => {
    const freshRoom = createNewPersonalRoom();
    setRoomId(freshRoom);
    setRoomInput(freshRoom);
    updateProfile({ role: 'gm' });
    setIsGmView(true);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      url.searchParams.delete('code');
      url.searchParams.delete('join');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore URL cleanup error
    }
  };

  const visiblePeersCount = Math.max(1, voice.effectiveVoiceParticipants.length);
  const voicePeersCount = voice.effectiveVoiceParticipants.filter((p) => p.voiceJoined).length;

  const toolButtons: {
    id: TableToolMode;
    label: string;
    shortcut: string;
    icon: React.ReactNode;
    allowed: boolean;
  }[] = [
    {
      id: 'select',
      label: L(lang, 'Select', 'ابزار انتخاب'),
      shortcut: 'S',
      icon: <Cursor weight="duotone" className="w-4 h-4" />,
      allowed: true,
    },
    {
      id: 'pan',
      label: L(lang, 'Pan Map', 'جابه‌جایی نقشه'),
      shortcut: 'W',
      icon: <HandGrabbing weight="duotone" className="w-4 h-4" />,
      allowed: true,
    },
    {
      id: 'token',
      label: L(lang, 'Place Token', 'گذاشتن مهره'),
      shortcut: 'T',
      icon: <UserPlus weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.manageTokens,
    },
    {
      id: 'pin',
      label: L(lang, 'Drop Pin', 'سنجاق نقشه'),
      shortcut: 'P',
      icon: <MapPin weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.pins,
    },
    {
      id: 'measure',
      label: L(lang, 'Measure', 'خط‌کش'),
      shortcut: 'M',
      icon: <Ruler weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.measure,
    },
    {
      id: 'draw',
      label: L(lang, 'Draw / AoE', 'نقاشی / محدوده'),
      shortcut: 'D',
      icon: <PencilSimple weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.draw,
    },
    {
      id: 'eraser',
      label: L(lang, 'Eraser', 'پاک‌کن'),
      shortcut: 'E',
      icon: <Eraser weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.draw || effectivePermissions.eraseAny || isGm,
    },
    {
      id: 'fog',
      label: L(lang, 'Fog of War', 'مه نبرد'),
      shortcut: 'F',
      icon: <EyeSlash weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.fog,
    },
    {
      id: 'wall',
      label: L(lang, 'Walls & Doors', 'دیوار و در'),
      shortcut: 'L',
      icon: <Wall weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.fog,
    },
    {
      id: 'template',
      label: L(lang, 'AoE Spell Templates', 'الگوی جادو (AoE)'),
      shortcut: 'A',
      icon: <Fire weight="duotone" className="w-4 h-4" />,
      allowed: isGm || effectivePermissions.draw || effectivePermissions.manageTokens,
    },
    {
      id: 'ping',
      label: L(lang, 'Ping', 'پینگ روی نقشه'),
      shortcut: 'Q',
      icon: <Broadcast weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.ping,
    },
  ];
  const visibleToolButtons = toolButtons.filter((t) => t.allowed);

  return (
    <LiquidGlassBackdropProvider
      snapshot={backdropSnapshot}
      disableWebgl={viewDimension === '3d'}
    >
      <div className="relative w-full h-[calc(100dvh-64px)] overflow-hidden bg-[#07060d] select-none">
        {viewDimension === '3d' ? (
          <ArcaneTable3DCanvas
            canvasRef={canvasRef}
            isActive={isActive}
            roomState={sync.roomState}
            toolMode={toolMode}
            snapOverride={snapOverride}
            isGmView={effectiveIsGmView}
            permissions={effectivePermissions}
            localPeerId={profile.peerId}
            localPeerName={profile.name}
            localPeerColor={profile.color}
            selectedTokenId={selectedTokenId}
            targetTokenId={targetTokenId}
            selectedPropId={selectedPropId}
            selectedPinId={selectedPinId}
            selectedTemplateId={selectedTemplateId}
            activePings={activePings}
            activeFx={activeCombatFx}
            participants={voice.effectiveVoiceParticipants}
            remoteCursors={sync.remoteCursors}
            drawerOpen={drawerOpen}
            voiceJoined={voice.voiceJoined}
            onSelectToken={handleSelectToken}
            onSelectProp={handleSelectProp}
            onSelectPin={handleSelectPin}
            onPlaceTokenAt={handlePlaceTokenAt}
            onPlacePinAt={handlePlacePinAt}
            onPlaceTemplateAt={handlePlaceTemplateAt}
            onMoveToken={sync.moveToken}
            onUpsertProp={sync.upsertProp}
            onMovePin={sync.upsertPin}
            onUpsertWall={sync.upsertWall}
            onEmitPing={sync.emitPing}
            onEmitCursor={sync.emitCursor}
            onZoomChange={setZoomPercent}
            onCursorCoordsChange={setCursorCoords}
          />
        ) : (
          <ArcaneTableCanvas
            canvasRef={canvasRef}
            isActive={isActive}
            roomState={sync.roomState}
            toolMode={toolMode}
            snapOverride={snapOverride}
            drawingKind={drawingKind}
            drawingColor={drawingColor}
            drawingStrokeWidth={drawingStrokeWidth}
            eraserSize={eraserSize}
            fogBrushMode={fogBrushMode}
            fogBrushSize={fogBrushSize}
            wallKind={wallKind}
            isGmView={effectiveIsGmView}
            permissions={effectivePermissions}
            localPeerId={profile.peerId}
            localPeerName={profile.name}
            localPeerColor={profile.color}
            selectedTokenId={selectedTokenId}
            targetTokenId={targetTokenId}
            selectedPropId={selectedPropId}
            selectedPinId={selectedPinId}
            selectedTemplateId={selectedTemplateId}
            activePings={activePings}
            activeFx={activeCombatFx}
            participants={voice.effectiveVoiceParticipants}
            remoteCursors={sync.remoteCursors}
            onSelectToken={handleSelectToken}
            onSelectProp={handleSelectProp}
            onSelectPin={handleSelectPin}
            onSelectTemplate={setSelectedTemplateId}
            onPlaceTokenAt={handlePlaceTokenAt}
            onPlacePinAt={handlePlacePinAt}
            onPlaceTemplateAt={handlePlaceTemplateAt}
            onUpsertTemplate={sync.upsertTemplate}
            onMoveToken={sync.moveToken}
            onUpsertProp={sync.upsertProp}
            onMovePin={sync.upsertPin}
            onAddDrawing={sync.addDrawing}
            onEraseDrawings={sync.eraseDrawings}
            onAddFogShape={sync.addFogShape}
            onUpsertWall={sync.upsertWall}
            onDeleteWall={sync.deleteWall}
            onEmitPing={sync.emitPing}
            onEmitCursor={sync.emitCursor}
            onZoomChange={setZoomPercent}
            onCursorCoordsChange={setCursorCoords}
            onBackdropSnapshot={handleBackdropSnapshot}
          />
        )}

        {/* Turn-Based Mode & Initiative Tracker Bar */}
        <InitiativeTrackerBar
          combat={sync.roomState.combat}
          tokens={sync.roomState.tokens}
          selectedTokenId={selectedTokenId}
          isGm={isGm}
          isGmView={effectiveIsGmView}
          localPeerId={profile.peerId}
          localPeerName={profile.name}
          localPeerColor={profile.color}
          soundEnabled={soundEnabled}
          assignablePlayers={assignablePlayers}
          drawerOpen={drawerOpen}
          onUpdateCombat={sync.updateCombat}
          onUpdateTokenOwner={(tokenId, ownerPeerId) => {
            const target = sync.roomState.tokens.find((t) => t.id === tokenId);
            if (target) {
              sync.upsertToken({ ...target, ownerPeerId });
            }
          }}
          onSelectAndFocusToken={(tok) => {
            handleSelectToken(tok.id);
            canvasRef.current?.focusPoint(tok.x, tok.y);
          }}
          onBroadcastRoll={handleBroadcastTablePhysicsRoll}
          onRollTableNotation={rollTableNotation}
          onAskIkolTurn={handleAskIkolTurnFromBar}
        />

        {/* Compact Active Voice Strip (dashersw/liquid-glass-js WebGL Surface) */}
        {voice.voiceJoined && (activeTab !== 'voice' || !drawerOpen) && (
          <LiquidGlassSurface
            borderRadius={8}
            tintOpacity={0.38}
            className="hidden sm:flex absolute bottom-14 end-4 z-20 px-3 py-1.5 items-center gap-2.5 text-xs"
          >
            <span className="font-mono text-[11px] text-emerald-300 whitespace-nowrap">
              {voice.isSpeaking
                ? L(lang, 'Speaking', 'در حال صحبت')
                : voice.rawMuted
                ? L(lang, 'Muted', 'بی‌صدا')
                : L(lang, 'Voice Live', 'ویس وصله')}
            </span>
            <span aria-hidden="true" className="w-px h-3.5 bg-white/15" />
            <span className="font-sans text-slate-200 whitespace-nowrap">
              {voice.voiceChannel === 'whisper-sanctum'
                ? L(lang, 'Whisper', 'پچ‌پچ مخفی')
                : voice.voiceChannel === 'tavern-lounge'
                ? L(lang, 'Tavern', 'گوشه میخانه')
                : L(lang, 'Main Hall', 'سالن اصلی')}
            </span>
            <button
              type="button"
              onClick={() => voice.setMicMuted(!voice.rawMuted)}
              className={cn(
                'px-2 py-0.5 rounded border cursor-pointer flex items-center gap-1 whitespace-nowrap transition-colors',
                voice.rawMuted
                  ? 'bg-rose-900/45 border-rose-400/50 text-rose-100'
                  : 'bg-white/[0.08] border-white/15 text-slate-100'
              )}
              title={L(lang, 'Toggle Microphone', 'قطع و وصل میکروفون')}
            >
              {voice.rawMuted ? <MicrophoneSlash className="w-3 h-3" /> : <Microphone className="w-3 h-3" />}
              <span>{voice.rawMuted ? L(lang, 'Muted', 'بی‌صدا') : L(lang, 'Mic', 'میکروفون')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(true);
                setActiveTab('voice');
              }}
              className="px-2 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 text-[#f5e3be] cursor-pointer whitespace-nowrap transition-colors"
            >
              {L(lang, 'Studio', 'استودیو')}
            </button>
            <button
              type="button"
              onClick={() => voice.leaveVoice()}
              className="p-1 rounded bg-rose-900/40 hover:bg-rose-800/60 border border-rose-400/45 text-rose-200 cursor-pointer transition-colors"
              title={L(lang, 'Leave Voice', 'خروج از ویس')}
              aria-label={L(lang, 'Leave Voice', 'خروج از ویس')}
            >
              <PhoneDisconnect className="w-3 h-3" />
            </button>
          </LiquidGlassSurface>
        )}

        {/* Party Denied / Kicked / Permission Alert Banner */}
        {(sync.partyError || tableNotice) && !joinModalOpen && (
          <div
            role="alert"
            dir={isFa ? 'rtl' : 'ltr'}
            className="absolute top-3 start-1/2 -translate-x-1/2 z-30 max-w-md bg-[#160d14]/95 border border-rose-400/50 rounded-md px-3.5 py-2 text-xs text-rose-100 shadow-lg flex items-center gap-2.5"
          >
            <span className="flex-1">{sync.partyError || tableNotice}</span>
            <button
              type="button"
              onClick={() => {
                sync.setPartyError(null);
                setTableNotice(null);
              }}
              aria-label={L(lang, 'Dismiss party alert', 'بستن پیام')}
              className="text-rose-200 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Join by DM Code Modal */}
        {joinModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={L(lang, 'Join DM Party', 'ورود با کد دی‌ام')}
            className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-4"
          >
            <form
              dir={isFa ? 'rtl' : 'ltr'}
              onSubmit={handleJoinModalSubmit}
              className="w-full max-w-sm rounded-lg bg-[#0e0c16] border border-[#dfc088]/40 p-5 space-y-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-serif text-lg font-semibold text-[#f4efe6] flex items-center gap-2">
                    <Key weight="duotone" className="w-4 h-4 text-[#dfc088]" />
                    <span>{L(lang, 'Join DM Party', 'ورود به میز دی‌ام')}</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {L(
                      lang,
                      "Enter your Dungeon Master's invite code and your character name.",
                      'کد دعوت دی‌ام و اسم کاراکترت رو بنویس تا بریم سر میز.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setJoinModalOpen(false)}
                  aria-label={L(lang, 'Close join dialog', 'بستن پنجره')}
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {sync.partyError && (
                <div
                  role="alert"
                  className="border-s-2 border-rose-400 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
                >
                  {sync.partyError}
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor={`${fieldPrefix}-modal-dm-code`}
                    className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1"
                  >
                    {L(lang, 'DM Party Code', 'کد دعوت دی‌ام')}
                  </label>
                  <input
                    dir="ltr"
                    id={`${fieldPrefix}-modal-dm-code`}
                    aria-label="Modal DM Party Code"
                    type="text"
                    maxLength={9}
                    value={joinModalCode}
                    onChange={(e) => setJoinModalCode(e.target.value.toUpperCase())}
                    placeholder="K7P-9M2"
                    className="w-full bg-[#151320] border border-white/15 rounded px-3 py-2 text-base font-mono tracking-[0.16em] text-[#f5e3be] uppercase focus:border-[#dfc088]"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${fieldPrefix}-modal-player-name`}
                    className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1"
                  >
                    {L(lang, 'Your Hero Name', 'اسم کاراکترت')}
                  </label>
                  <input
                    dir="auto"
                    id={`${fieldPrefix}-modal-player-name`}
                    aria-label="Modal Hero Name"
                    type="text"
                    maxLength={32}
                    value={joinModalName}
                    onChange={(e) => setJoinModalName(e.target.value)}
                    placeholder={L(lang, 'Aelar the Ranger', 'آرتور کماندار')}
                    className="w-full bg-[#151320] border border-white/15 rounded px-3 py-2 text-sm text-slate-100 focus:border-[#dfc088]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setJoinModalOpen(false)}
                  className="px-3 py-1.5 rounded border border-white/15 text-xs text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  {L(lang, 'Cancel', 'بی‌خیال')}
                </button>
                <button
                  type="submit"
                  disabled={sync.partyBusy || normalizePartyCode(joinModalCode).length < 4}
                  className="px-4 py-1.5 rounded bg-[#dfc088] hover:bg-[#ebd19f] text-[#090810] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <SignIn className="w-3.5 h-3.5" />
                  <span>
                    {sync.partyBusy
                      ? L(lang, 'Joining...', 'داره وصل میشه...')
                      : L(lang, 'Join Party', 'بزن بریم تو!')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Left Drafting Tool Rail (dashersw/liquid-glass-js WebGL Surface) */}
        <LiquidGlassSurface
          as="aside"
          borderRadius={10}
          tintOpacity={0.40}
          aria-label="Arcane Table canvas tools"
          className="absolute start-3 sm:start-4 top-3 z-20 flex flex-col items-center gap-0.5 p-1"
        >
          {visibleToolButtons.map((tool) => {
            const active = toolMode === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  soundFx.click(soundEnabled);
                  if (
                    viewDimension === '3d' &&
                    (tool.id === 'draw' ||
                      tool.id === 'eraser' ||
                      tool.id === 'fog' ||
                      tool.id === 'wall')
                  ) {
                    setViewDimension('2d');
                  }
                  setToolMode(tool.id);
                  if (tool.id === 'fog' && !sync.roomState.fogEnabled && effectivePermissions.fog) {
                    sync.toggleFog(true);
                  }
                }}
                title={`${tool.label} (${tool.shortcut})`}
                aria-label={`${tool.label} (${tool.shortcut})`}
                aria-pressed={active}
                className={cn(
                  'w-9 h-9 rounded-md flex items-center justify-center transition-colors cursor-pointer relative',
                  active
                    ? 'bg-[#dfc088]/20 text-[#faf0d7] border border-[#dfc088]/65'
                    : 'text-slate-300 hover:bg-white/[0.08] hover:text-white border border-transparent'
                )}
              >
                {tool.icon}
              </button>
            );
          })}

          <div aria-hidden="true" className="w-6 h-px bg-white/15 my-1" />

          <button
            type="button"
            onClick={() => {
              soundFx.click(soundEnabled);
              canvasRef.current?.fitToMap();
            }}
            title={L(lang, 'Fit Map to Screen', 'جا دادن نقشه توی صفحه')}
            aria-label={L(lang, 'Fit Map to Screen', 'جا دادن نقشه توی صفحه')}
            className="w-9 h-9 rounded-md flex items-center justify-center text-slate-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
          >
            <ArrowsOutSimple className="w-4 h-4" />
          </button>

          {effectivePermissions.draw && (
            <button
              type="button"
              onClick={() => {
                soundFx.click(soundEnabled);
                sync.undoDrawing();
              }}
              disabled={
                isGm
                  ? sync.roomState.drawings.length === 0
                  : !sync.roomState.drawings.some((d) => d.authorId === profile.peerId)
              }
              title={L(lang, 'Undo Last Drawing (Ctrl+Z)', 'برگشت خط آخر (Ctrl+Z)')}
              aria-label={L(lang, 'Undo Last Drawing', 'برگشت خط آخر')}
              className="w-9 h-9 rounded-md flex items-center justify-center text-slate-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ArrowCounterClockwise className="w-4 h-4" />
            </button>
          )}
        </LiquidGlassSurface>

        {/* Top-Left Contextual Tool Bar (Draw / Eraser / Fog / Wall / Template / Armed Token) */}
        {(toolMode === 'draw' ||
          toolMode === 'eraser' ||
          toolMode === 'fog' ||
          toolMode === 'wall' ||
          toolMode === 'template' ||
          toolMode === 'token') && (
          <LiquidGlassSurface
            borderRadius={8}
            tintOpacity={0.82}
            className={cn(
              'absolute start-16 sm:start-[68px] z-20 px-3 py-2 flex flex-wrap items-center gap-2',
              sync.roomState.combat.active
                ? 'top-[92px]'
                : isGm
                ? 'top-[54px]'
                : 'top-3',
              drawerOpen
                ? 'max-w-[calc(100vw-92px)] sm:max-w-[calc(100vw-440px)]'
                : 'max-w-[calc(100vw-92px)]'
            )}
          >
            {toolMode === 'draw' && (
              <>
                {(
                  [
                    ['brush', L(lang, 'Brush', 'قلم‌مو')],
                    ['line', L(lang, 'Line', 'خط')],
                    ['rect', L(lang, 'Rect', 'مربع')],
                    ['circle', L(lang, 'Circle', 'دایره')],
                    ['cone', L(lang, '5e Cone', 'مخروط ۵e')],
                  ] as const
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setDrawingKind(kind)}
                    className={cn(
                      'px-2.5 py-1 rounded text-xs font-sans font-medium cursor-pointer transition-colors whitespace-nowrap border',
                      drawingKind === kind
                        ? 'bg-[#dfc088]/22 text-[#faf0d7] border-[#dfc088]/60'
                        : 'text-slate-300 hover:bg-white/[0.08] border-transparent'
                    )}
                  >
                    {label}
                  </button>
                ))}
                <span aria-hidden="true" className="w-px h-4 bg-white/15" />
                <div className="flex items-center gap-1.5">
                  {ACCENT_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setDrawingColor(col)}
                      className={cn(
                        'w-4 h-4 rounded-xs border cursor-pointer transition-transform',
                        drawingColor === col ? 'border-white scale-115' : 'border-white/30'
                      )}
                      style={{ backgroundColor: col }}
                      aria-label={`Drawing color ${col}`}
                    />
                  ))}
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-mono text-slate-300">
                  <span>{drawingStrokeWidth}px</span>
                  <input
                    type="range"
                    min={2}
                    max={14}
                    value={drawingStrokeWidth}
                    onChange={(e) => setDrawingStrokeWidth(Number(e.target.value))}
                    className="w-16 accent-[#dfc088] cursor-pointer"
                    aria-label="Drawing stroke width"
                  />
                </label>
                {(isGm || effectivePermissions.eraseAny) && sync.roomState.drawings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => sync.clearDrawings()}
                    className="px-2 py-1 rounded text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {L(lang, 'Clear All', 'پاک کردن همه')}
                  </button>
                )}
              </>
            )}

            {toolMode === 'eraser' && (
              <>
                <div dir={isFa ? 'rtl' : 'ltr'} className="flex items-center gap-1.5 text-xs text-[#f5e3be]">
                  <Eraser className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                  <span>
                    {isGm || effectivePermissions.eraseAny
                      ? L(lang, 'Click or drag across any stroke to erase', 'روی هر خطی بکشی پاک میشه')
                      : L(lang, 'Click or drag across your strokes to erase', 'روی خط‌های خودت بکشی پاک میشن')}
                  </span>
                </div>
                <span aria-hidden="true" className="w-px h-4 bg-white/15" />
                <label className="flex items-center gap-1.5 text-[11px] font-mono text-slate-300 tabular-nums">
                  <span>{eraserSize}px</span>
                  <input
                    type="range"
                    min={12}
                    max={64}
                    step={2}
                    value={eraserSize}
                    onChange={(e) => setEraserSize(Number(e.target.value))}
                    className="w-20 accent-[#dfc088] cursor-pointer"
                    aria-label="Eraser size"
                  />
                </label>
                {(isGm || effectivePermissions.eraseAny) && sync.roomState.drawings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => sync.clearDrawings()}
                    className="px-2 py-1 rounded text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {L(lang, 'Clear All', 'پاک کردن همه')}
                  </button>
                )}
              </>
            )}

            {toolMode === 'fog' && (
              <>
                <button
                  type="button"
                  onClick={() => setFogBrushMode('reveal')}
                  className={cn(
                    'px-2.5 py-1 rounded text-xs font-sans font-medium cursor-pointer whitespace-nowrap border transition-colors',
                    fogBrushMode === 'reveal'
                      ? 'bg-emerald-700/35 text-emerald-100 border-emerald-400/60'
                      : 'text-slate-300 hover:bg-white/[0.08] border-transparent'
                  )}
                >
                  {L(lang, 'Reveal Brush', 'برش مه (باز کردن)')}
                </button>
                <button
                  type="button"
                  onClick={() => setFogBrushMode('cover')}
                  className={cn(
                    'px-2.5 py-1 rounded text-xs font-sans font-medium cursor-pointer whitespace-nowrap border transition-colors',
                    fogBrushMode === 'cover'
                      ? 'bg-rose-800/40 text-rose-100 border-rose-400/60'
                      : 'text-slate-300 hover:bg-white/[0.08] border-transparent'
                  )}
                >
                  {L(lang, 'Cover Brush', 'پوشاندن مه')}
                </button>
                <label className="flex items-center gap-1.5 text-xs text-slate-300 font-mono tabular-nums">
                  <span>{fogBrushSize}px</span>
                  <input
                    type="range"
                    min={35}
                    max={260}
                    step={5}
                    value={fogBrushSize}
                    onChange={(e) => setFogBrushSize(Number(e.target.value))}
                    className="w-20 accent-[#dfc088] cursor-pointer"
                    aria-label="Fog brush radius"
                  />
                </label>
                {effectivePermissions.fog && (
                  <button
                    type="button"
                    onClick={() => sync.toggleDynamicVision(!sync.roomState.dynamicVision)}
                    className={cn(
                      'px-2.5 py-1 rounded border text-xs cursor-pointer whitespace-nowrap transition-colors',
                      sync.roomState.dynamicVision
                        ? 'bg-[#dfc088]/22 border-[#dfc088]/65 text-[#faf0d7]'
                        : 'bg-white/[0.06] border-white/12 text-slate-300'
                    )}
                    title={L(
                      lang,
                      'Auto-reveal raycast line of sight from party tokens',
                      'باز شدن خودکار دید اطراف مهره‌های گروه'
                    )}
                  >
                    {sync.roomState.dynamicVision
                      ? L(lang, 'Dynamic Sight: On', 'دید خودکار: روشن')
                      : L(lang, 'Dynamic Sight: Off', 'دید خودکار: خاموش')}
                  </button>
                )}
                {isGm && (
                  <button
                    type="button"
                    onClick={() => setIsGmView((v) => !v)}
                    className="px-2.5 py-1 rounded text-xs bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {effectiveIsGmView
                      ? L(lang, 'GM View', 'نمای دی‌ام')
                      : L(lang, 'Player View', 'نمای بازیکن')}
                  </button>
                )}
              </>
            )}

            {toolMode === 'wall' && (
              <>
                {(
                  [
                    ['wall', L(lang, 'Stone Wall', 'دیوار سنگی'), <Wall key="w" className="w-3.5 h-3.5" />],
                    ['door', L(lang, 'Toggle Door', 'درِ بازشو'), <DoorOpen key="d" className="w-3.5 h-3.5" />],
                    ['window', L(lang, 'Glass Window', 'پنجره شیشه‌ای'), <Eye key="v" className="w-3.5 h-3.5" />],
                  ] as const
                ).map(([kind, label, icon]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setWallKind(kind)}
                    className={cn(
                      'px-2.5 py-1 rounded text-xs font-sans font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap border transition-colors',
                      wallKind === kind
                        ? 'bg-[#dfc088]/22 text-[#faf0d7] border-[#dfc088]/65'
                        : 'text-slate-300 hover:bg-white/[0.08] border-transparent'
                    )}
                  >
                    {icon}
                    <span>{label}</span>
                  </button>
                ))}
                <span aria-hidden="true" className="w-px h-4 bg-white/15" />
                <button
                  type="button"
                  onClick={() => sync.toggleDynamicVision(!sync.roomState.dynamicVision)}
                  className={cn(
                    'px-2.5 py-1 rounded text-xs border cursor-pointer whitespace-nowrap transition-colors',
                    sync.roomState.dynamicVision
                      ? 'bg-emerald-800/35 border-emerald-400/55 text-emerald-100'
                      : 'bg-white/[0.06] border-white/12 text-slate-300'
                  )}
                >
                  {sync.roomState.dynamicVision
                    ? L(lang, 'Sight: On', 'دید خطی: روشن')
                    : L(lang, 'Sight: Off', 'دید خطی: خاموش')}
                </button>
                <span className="text-[11px] text-slate-400 hidden md:inline">
                  {L(
                    lang,
                    'Click door to open/close · Double-click wall to remove',
                    'روی در بزن تا باز و بسته بشه · دبل‌کلیک روی دیوار برای حذف'
                  )}
                </span>
                {isGm && sync.roomState.walls.length > 0 && (
                  <button
                    type="button"
                    onClick={() => sync.clearWalls()}
                    className="px-2 py-1 rounded text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {L(
                      lang,
                      `Clear Walls (${sync.roomState.walls.length})`,
                      `حذف دیوارها (${sync.roomState.walls.length})`
                    )}
                  </button>
                )}
              </>
            )}

            {toolMode === 'token' && (
              <div dir={isFa ? 'rtl' : 'ltr'} className="flex items-center gap-2.5 text-xs text-[#f5e3be]">
                <UserPlus className="w-3.5 h-3.5 text-[#dfc088] shrink-0" />
                <span>
                  {isFa ? (
                    <>
                      روی نقشه کلیک کن تا{' '}
                      <strong className="font-semibold">
                        {customTokenDraft
                          ? customTokenDraft.name
                          : translateStarterTokenName(armedPreset.id, armedPreset.name, lang)}
                      </strong>{' '}
                      بذاری
                    </>
                  ) : (
                    <>
                      Click map to drop{' '}
                      <strong className="font-semibold">
                        {customTokenDraft ? customTokenDraft.name : armedPreset.name}
                      </strong>
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setToolMode('select')}
                  className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer transition-colors"
                >
                  {L(lang, 'Done', 'تموم شد')}
                </button>
              </div>
            )}

            {toolMode === 'template' && (
              <div dir={isFa ? 'rtl' : 'ltr'} className="flex flex-wrap items-center gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1">
                  {SPELL_TEMPLATE_PRESETS.map((preset) => {
                    const active = armedTemplatePreset.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setArmedTemplatePreset(preset)}
                        className={cn(
                          'px-2 py-1 rounded border text-[11px] flex items-center gap-1.5 cursor-pointer transition-colors',
                          active
                            ? 'bg-[#dfc088]/22 border-[#dfc088]/65 text-[#faf0d7] font-semibold'
                            : 'bg-white/[0.05] border-white/10 text-slate-300 hover:text-white'
                        )}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: preset.color }}
                        />
                        <span>{isFa ? preset.faLabel : preset.label}</span>
                      </button>
                    );
                  })}
                </div>
                {selectedTemplate && (
                  <div className="flex items-center gap-1.5 ps-2 border-s border-white/15">
                    {selectedTemplate.shape !== 'circle' && (
                      <label className="flex items-center gap-1 text-[11px] text-slate-300">
                        <span>{L(lang, 'Angle', 'زاویه')}:</span>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          step={5}
                          value={selectedTemplate.rotationDeg}
                          onChange={(e) =>
                            sync.upsertTemplate({
                              ...selectedTemplate,
                              rotationDeg: Number(e.target.value),
                            })
                          }
                          className="w-20 accent-[#dfc088]"
                        />
                      </label>
                    )}
                    <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-[#faf0d7]">
                      {
                        sync.roomState.tokens.filter(
                          (t) =>
                            !(t.hiddenFromPlayers && !effectiveIsGmView) &&
                            isTokenInsideSpellTemplate(t, selectedTemplate, sync.roomState.map)
                        ).length
                      }{' '}
                      {L(lang, 'hit', 'هدف')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        sync.deleteTemplate(selectedTemplate.id);
                        setSelectedTemplateId(null);
                      }}
                      className="p-1 rounded bg-rose-950/50 text-rose-200 hover:bg-rose-900/70 cursor-pointer"
                      title={L(lang, 'Delete selected AoE', 'حذف محدوده‌ی انتخاب‌شده')}
                    >
                      <Trash className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {sync.roomState.spellTemplates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      sync.clearTemplates();
                      setSelectedTemplateId(null);
                    }}
                    className="px-2 py-1 rounded bg-rose-950/45 border border-rose-400/35 text-[11px] text-rose-200 hover:bg-rose-900/60 cursor-pointer"
                  >
                    {L(lang, 'Clear All AoE', 'پاک کردن همه')}
                  </button>
                )}
              </div>
            )}
          </LiquidGlassSurface>
        )}

        {/* Selected Token Quick Inspector (Single-Elevation Obsidian Slate Panel) */}
        {selectedToken && (() => {
          const canManageSelectedToken =
            isGm || (effectivePermissions.manageTokens && !selectedToken.locked);
          const canEditOwnToken =
            !selectedToken.locked &&
            (canManageSelectedToken ||
              (effectivePermissions.moveOwnTokens && selectedToken.ownerPeerId === profile.peerId));
          const assignedOwnerName = selectedToken.ownerPeerId
            ? selectedToken.ownerPeerId === IKOL_CO_PLAYER_PEER_ID
              ? 'Ikol AI'
              : assignablePlayers.find((p) => p.peerId === selectedToken.ownerPeerId)?.name ||
                (selectedToken.ownerPeerId === profile.peerId ? profile.name : 'Player')
            : null;
          const parsedStep = Math.max(1, Math.min(999, parseInt(hpStepInput, 10) || 1));

          const commitHpCurrent = (raw: string) => {
            const parsed = parseInt(raw, 10);
            if (!Number.isFinite(parsed)) {
              setHpCurrentDraft(String(selectedToken.hpCurrent));
              return;
            }
            const nextHp = Math.max(0, Math.min(9999, parsed));
            setHpCurrentDraft(String(nextHp));
            if (nextHp !== selectedToken.hpCurrent) {
              sync.upsertToken({ ...selectedToken, hpCurrent: nextHp });
            }
          };

          const commitHpMax = (raw: string) => {
            const parsed = parseInt(raw, 10);
            if (!Number.isFinite(parsed)) {
              setHpMaxDraft(String(selectedToken.hpMax));
              return;
            }
            const nextMax = Math.max(1, Math.min(9999, parsed));
            setHpMaxDraft(String(nextMax));
            if (nextMax !== selectedToken.hpMax) {
              sync.upsertToken({ ...selectedToken, hpMax: nextMax });
            }
          };

          return (
            <div
              role="region"
              dir={isFa ? 'rtl' : 'ltr'}
              aria-label="Selected token inspector"
              className="absolute start-16 sm:start-[68px] bottom-16 z-20 w-[308px] sm:w-[354px] max-h-[calc(100dvh-160px)] overflow-y-auto hide-scrollbar bg-[#0c0b13]/96 border border-white/15 rounded-lg p-3.5 space-y-3 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {canEditOwnToken ? (
                    <label
                      title={L(lang, 'Upload custom photo for this token', 'عوض کردن عکس این مهره')}
                      className="relative group w-10 h-10 shrink-0 cursor-pointer"
                    >
                      {selectedToken.imageUrl && !brokenImages[selectedToken.id] ? (
                        <img
                          src={selectedToken.imageUrl}
                          alt={selectedToken.name}
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [selectedToken.id]: true }))
                          }
                          className="w-10 h-10 rounded-md object-cover border bg-[#141122]"
                          style={{ borderColor: selectedToken.borderColor }}
                        />
                      ) : (
                        <div
                          className="w-10 h-10 rounded-md border bg-[#141122] flex items-center justify-center text-xs font-serif text-[#dfc088]"
                          style={{ borderColor: selectedToken.borderColor }}
                        >
                          {selectedToken.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <span className="absolute -bottom-1 -end-1 w-4 h-4 rounded-full bg-[#151320] border border-[#dfc088]/70 flex items-center justify-center text-[#dfc088] group-hover:bg-[#dfc088] group-hover:text-[#090810] transition-colors">
                        <Camera weight="duotone" className="w-2.5 h-2.5" />
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleSwapSelectedTokenImage}
                        aria-label="Upload custom token icon photo"
                        className="hidden"
                      />
                    </label>
                  ) : selectedToken.imageUrl && !brokenImages[selectedToken.id] ? (
                    <img
                      src={selectedToken.imageUrl}
                      alt={selectedToken.name}
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, [selectedToken.id]: true }))
                      }
                      className="w-10 h-10 rounded-md object-cover border shrink-0 bg-[#141122]"
                      style={{ borderColor: selectedToken.borderColor }}
                    />
                  ) : (
                    <div
                      className="w-10 h-10 rounded-md border shrink-0 bg-[#141122] flex items-center justify-center text-xs font-serif text-[#dfc088]"
                      style={{ borderColor: selectedToken.borderColor }}
                    >
                      {selectedToken.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  {canEditOwnToken ? (
                    <input
                      dir="auto"
                      id={`${fieldPrefix}-sel-tok-name`}
                      aria-label="Selected token name"
                      type="text"
                      value={selectedToken.name}
                      onChange={(e) =>
                        sync.upsertToken({ ...selectedToken, name: e.target.value })
                      }
                      className="bg-[#14121e] border border-white/15 rounded-md px-2.5 py-1 text-sm font-serif text-[#faf6ee] w-full focus:border-[#dfc088]"
                    />
                  ) : (
                    <div className="min-w-0">
                      <div className="text-sm font-serif text-[#faf6ee] truncate">
                        {selectedToken.name}
                      </div>
                      {assignedOwnerName && (
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          {L(lang, 'Owner:', 'دست:')} {assignedOwnerName}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {canEditOwnToken && (
                  <label
                    title={L(lang, 'Swap token portrait photo', 'تغییر عکس مهره')}
                    className="px-2 py-1 rounded bg-white/[0.06] hover:bg-[#dfc088]/20 border border-white/12 hover:border-[#dfc088]/50 text-[11px] text-[#f5e3be] flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                  >
                    <Camera weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                    <span>{L(lang, 'Photo', 'عکس')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleSwapSelectedTokenImage}
                      aria-label="Swap selected token photo"
                      className="hidden"
                    />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setTargetTokenId((prev) =>
                      prev === selectedToken.id ? null : selectedToken.id
                    )
                  }
                  className={cn(
                    'px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer shrink-0 transition-colors',
                    targetTokenId === selectedToken.id
                      ? 'bg-rose-500/25 border-rose-400/65 text-rose-100 font-semibold'
                      : 'bg-white/[0.06] hover:bg-rose-500/15 border-white/12 text-slate-300'
                  )}
                  title={L(lang, 'Mark as Combat Target (compare AC & auto-apply damage)', 'تنظیم به عنوان هدف نبرد (مقایسه زره و دمیج خودکار)')}
                >
                  <CrosshairSimple weight="duotone" className="w-3.5 h-3.5" />
                  <span>
                    {targetTokenId === selectedToken.id
                      ? L(lang, 'Targeted', 'هدف نبرد')
                      : L(lang, 'Target', 'نشانه‌گیری')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTokenId(null)}
                  className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
                  aria-label="Close token inspector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Inspector Mode Tabs: Vitals vs 5e Character Sheet */}
              <div className="grid grid-cols-2 border-b border-white/10 text-xs">
                <button
                  type="button"
                  onClick={() => setTokenInspectorTab('vitals')}
                  className={cn(
                    'py-1.5 border-b-2 -mb-px cursor-pointer transition-colors',
                    tokenInspectorTab === 'vitals'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  {L(lang, 'Vitals & Board', 'وضعیت و تخته')}
                </button>
                <button
                  type="button"
                  onClick={() => setTokenInspectorTab('sheet')}
                  className={cn(
                    'py-1.5 border-b-2 -mb-px cursor-pointer transition-colors',
                    tokenInspectorTab === 'sheet'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  {L(lang, '5e Sheet & Rolls', 'برگه ۵e و تاس')}
                </button>
              </div>

              {tokenInspectorTab === 'sheet' ? (
                <TokenSheet5eSection
                  token={selectedToken}
                  targetToken={targetToken && targetToken.id !== selectedToken.id ? targetToken : null}
                  canEdit={canEditOwnToken}
                  canManage={canManageSelectedToken}
                  soundEnabled={soundEnabled}
                  localPeerName={profile.name}
                  localPeerColor={profile.color}
                  combat={sync.roomState.combat}
                  onUpsertToken={sync.upsertToken}
                  onUpdateCombat={sync.updateCombat}
                  onBroadcastRoll={handleBroadcastTablePhysicsRoll}
                  onCombatFx={emitCombatFx}
                  onRollTableNotation={rollTableNotation}
                />
              ) : (
                <>
                  {/* Customizable HP / AC / Elevation Columns (Hairline dividers) */}
                  <div dir="ltr" className="grid grid-cols-[1.45fr_0.65fr_0.9fr] divide-x divide-white/10 border-b border-white/10 pb-2.5 text-xs">
                <div className="pe-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="flex items-center gap-1">
                      <Heart weight="duotone" className="w-3 h-3 text-rose-400" /> HP
                    </span>
                    {canEditOwnToken ? (
                      <button
                        type="button"
                        onClick={() => {
                          const targetMax = Math.max(
                            1,
                            parseInt(hpMaxDraft, 10) || selectedToken.hpMax
                          );
                          setHpCurrentDraft(String(targetMax));
                          sync.upsertToken({
                            ...selectedToken,
                            hpMax: targetMax,
                            hpCurrent: targetMax,
                          });
                        }}
                        className="text-[10px] font-mono text-emerald-300 hover:text-emerald-200 cursor-pointer"
                        title={L(lang, 'Restore to Max HP', 'پر کردن کامل جان')}
                      >
                        {L(lang, 'Full', 'فول')}
                      </button>
                    ) : (
                      <span className="font-mono text-slate-100 tabular-nums">
                        {selectedToken.hpCurrent}/{selectedToken.hpMax}
                      </span>
                    )}
                  </div>

                  {canEditOwnToken && (
                    <>
                      <div className="flex items-center gap-1">
                        <input
                          id={`${fieldPrefix}-sel-tok-hp`}
                          aria-label="Current HP"
                          type="number"
                          min={0}
                          max={9999}
                          value={hpCurrentDraft}
                          onChange={(e) => setHpCurrentDraft(e.target.value)}
                          onBlur={() => commitHpCurrent(hpCurrentDraft)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              commitHpCurrent(hpCurrentDraft);
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="w-full min-w-0 bg-[#14121e] border border-white/15 focus:border-[#dfc088] rounded px-1 py-0.5 font-mono text-slate-100 text-center tabular-nums"
                        />
                        <span className="text-slate-500 font-mono">/</span>
                        <input
                          id={`${fieldPrefix}-sel-tok-hpmax`}
                          aria-label="Max HP"
                          type="number"
                          min={1}
                          max={9999}
                          value={hpMaxDraft}
                          onChange={(e) => setHpMaxDraft(e.target.value)}
                          onBlur={() => commitHpMax(hpMaxDraft)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              commitHpMax(hpMaxDraft);
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="w-full min-w-0 bg-[#14121e] border border-white/15 focus:border-[#dfc088] rounded px-1 py-0.5 font-mono text-slate-300 text-center tabular-nums"
                        />
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            sync.upsertToken({
                              ...selectedToken,
                              hpCurrent: Math.max(0, selectedToken.hpCurrent - parsedStep),
                            })
                          }
                          title={`-${parsedStep} HP`}
                          className="px-1.5 py-0.5 rounded bg-rose-900/40 hover:bg-rose-800/55 text-rose-200 font-mono cursor-pointer transition-colors"
                        >
                          -{parsedStep}
                        </button>
                        <input
                          aria-label="Custom HP step"
                          type="number"
                          min={1}
                          max={999}
                          value={hpStepInput}
                          onChange={(e) => setHpStepInput(e.target.value)}
                          className="w-9 bg-[#14121e] border border-white/12 rounded px-0.5 py-0.5 text-[10px] font-mono text-slate-300 text-center tabular-nums"
                          title={L(lang, 'Custom damage/heal amount', 'مقدار تغییر جان')}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            sync.upsertToken({
                              ...selectedToken,
                              hpCurrent: Math.min(9999, selectedToken.hpCurrent + parsedStep),
                            })
                          }
                          title={`+${parsedStep} HP`}
                          className="px-1.5 py-0.5 rounded bg-emerald-900/40 hover:bg-emerald-800/55 text-emerald-200 font-mono cursor-pointer transition-colors"
                        >
                          +{parsedStep}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div className="px-2 space-y-1">
                  <label
                    htmlFor={`${fieldPrefix}-sel-tok-ac`}
                    className="flex items-center gap-1 text-slate-400"
                  >
                    <ShieldCheck weight="duotone" className="w-3 h-3 text-[#dfc088]" /> AC
                  </label>
                  {canManageSelectedToken ? (
                    <input
                      id={`${fieldPrefix}-sel-tok-ac`}
                      type="number"
                      min={1}
                      max={40}
                      value={selectedToken.ac}
                      onChange={(e) =>
                        sync.upsertToken({
                          ...selectedToken,
                          ac: Math.max(1, Number(e.target.value) || 10),
                        })
                      }
                      className="w-full bg-[#14121e] border border-white/15 rounded px-1 py-0.5 font-mono text-slate-100 text-center tabular-nums"
                    />
                  ) : (
                    <div className="font-mono text-slate-100 text-center py-0.5 tabular-nums">
                      {selectedToken.ac}
                    </div>
                  )}
                </div>

                <div className="ps-2 space-y-1">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>{L(lang, 'Elev', 'ارتفاع')}</span>
                    <span className="font-mono text-sky-300 tabular-nums">
                      {selectedToken.elevationFt}ft
                    </span>
                  </div>
                  {canEditOwnToken && (
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertToken({
                            ...selectedToken,
                            elevationFt: selectedToken.elevationFt - 5,
                          })
                        }
                        className="flex-1 py-0.5 rounded bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 font-mono cursor-pointer transition-colors"
                      >
                        -5
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertToken({
                            ...selectedToken,
                            elevationFt: selectedToken.elevationFt + 5,
                          })
                        }
                        className="flex-1 py-0.5 rounded bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 font-mono cursor-pointer transition-colors"
                      >
                        +5
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Shape, Ring Color, Rotation, Aura, Size & Owner Assignment */}
              {(canManageSelectedToken || canEditOwnToken) && (
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {(
                        [
                          ['circle', L(lang, 'Circle', 'دایره')],
                          ['square', L(lang, 'Square', 'مربع')],
                          ['hex', L(lang, 'Hex', 'شش‌ضلعی')],
                        ] as const
                      ).map(([sh, label]) => (
                        <button
                          key={sh}
                          type="button"
                          onClick={() => sync.upsertToken({ ...selectedToken, shape: sh })}
                          className={cn(
                            'px-2 py-1 rounded cursor-pointer border transition-colors',
                            selectedToken.shape === sh
                              ? 'bg-[#dfc088]/20 text-[#f5e3be] border-[#dfc088]/60'
                              : 'bg-transparent border-white/10 text-slate-400 hover:text-white'
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertToken({
                            ...selectedToken,
                            rotation: (selectedToken.rotation - 45 + 360) % 360,
                          })
                        }
                        className="p-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                        title={L(lang, 'Rotate counter-clockwise 45°', 'چرخش ۴۵ درجه به چپ')}
                        aria-label="Rotate token counter-clockwise"
                      >
                        <ArrowCounterClockwise className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertToken({
                            ...selectedToken,
                            rotation: (selectedToken.rotation + 45) % 360,
                          })
                        }
                        className="p-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                        title={L(lang, 'Rotate clockwise 45°', 'چرخش ۴۵ درجه به راست')}
                        aria-label="Rotate token clockwise"
                      >
                        <ArrowClockwise className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      {L(lang, 'Ring Color', 'رنگ حلقه')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {ACCENT_COLORS.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => sync.upsertToken({ ...selectedToken, borderColor: col })}
                          className={cn(
                            'w-4 h-4 rounded-xs border cursor-pointer transition-transform',
                            selectedToken.borderColor === col
                              ? 'border-white scale-115'
                              : 'border-white/25'
                          )}
                          style={{ backgroundColor: col }}
                          aria-label={`Set token ring color ${col}`}
                        />
                      ))}
                    </div>
                  </div>

                  {canManageSelectedToken && (
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label="Token aura radius"
                        value={selectedToken.auraRadiusFt}
                        onChange={(e) =>
                          sync.upsertToken({
                            ...selectedToken,
                            auraRadiusFt: Number(e.target.value),
                          })
                        }
                        className="bg-[#14121e] border border-white/15 rounded px-2 py-1 text-slate-200 cursor-pointer"
                      >
                        <option value={0}>{L(lang, 'No Aura', 'بدون هاله')}</option>
                        <option value={10}>{L(lang, '10ft Aura', 'هاله ۱۰ فوت')}</option>
                        <option value={15}>{L(lang, '15ft Aura', 'هاله ۱۵ فوت')}</option>
                        <option value={30}>{L(lang, '30ft Aura', 'هاله ۳۰ فوت')}</option>
                      </select>
                      <select
                        aria-label="Creature size"
                        value={selectedToken.sizeUnits}
                        onChange={(e) =>
                          sync.upsertToken({
                            ...selectedToken,
                            sizeUnits: Number(e.target.value),
                          })
                        }
                        className="bg-[#14121e] border border-white/15 rounded px-2 py-1 text-slate-200 cursor-pointer"
                      >
                        <option value={0.5}>{L(lang, 'Tiny (0.5 sq)', 'کوچیک (۰.۵ خونه)')}</option>
                        <option value={1}>{L(lang, 'Medium (1 sq)', 'متوسط (۱ خونه)')}</option>
                        <option value={2}>{L(lang, 'Large (2 sq)', 'بزرگ (۲ خونه)')}</option>
                        <option value={3}>{L(lang, 'Huge (3 sq)', 'عظیم (۳ خونه)')}</option>
                      </select>
                    </div>
                  )}

                  {isGm && (
                    <label className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-400">
                      <span className="shrink-0">{L(lang, 'Assigned To', 'دست کی باشه')}</span>
                      <select
                        aria-label="Assigned player"
                        value={selectedToken.ownerPeerId || ''}
                        onChange={(e) =>
                          sync.upsertToken({
                            ...selectedToken,
                            ownerPeerId: e.target.value || undefined,
                          })
                        }
                        className="flex-1 min-w-0 bg-[#14121e] border border-white/15 rounded px-2 py-1 text-xs text-slate-200 cursor-pointer"
                      >
                        <option value="">{L(lang, 'Unassigned (DM Only)', 'فقط دست دی‌ام')}</option>
                        <option value={IKOL_CO_PLAYER_PEER_ID}>
                          {L(lang, 'Ikol AI (Co-Player)', 'هوش ایکول (هم‌بازی)')}
                        </option>
                        {assignablePlayers.map((p) => (
                          <option key={p.peerId} value={p.peerId}>
                            {p.name} {p.role === 'gm' ? L(lang, '(DM)', '(دی‌ام)') : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {/* 3D Character & Creature Miniature Selector (renders in 3D & top-down 2D!) */}
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#f5e3be] flex items-center gap-1">
                        <Cube weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                        <span>{L(lang, '3D Miniature', 'فیگور سه‌بعدی')}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSelectTokenCharacter3D(null)}
                        className={cn(
                          'px-2 py-0.5 rounded text-[10px] border cursor-pointer transition-colors',
                          !selectedToken.model3dId && !selectedToken.model3dUrl
                            ? 'bg-[#dfc088]/22 border-[#dfc088]/65 text-[#faf0d7]'
                            : 'bg-white/[0.04] border-white/12 text-slate-400 hover:text-white'
                        )}
                      >
                        {L(lang, 'Portrait Standee', 'استند عکس‌دار')}
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1 text-[10px]">
                      {(['all', 'heroes', 'mounts', 'creatures'] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setChar3dCategory(cat)}
                          className={cn(
                            'py-0.5 rounded border cursor-pointer transition-colors',
                            char3dCategory === cat
                              ? 'bg-[#dfc088]/20 border-[#dfc088]/60 text-[#faf0d7]'
                              : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                          )}
                        >
                          {translateCharCategory(cat, lang)}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-1 max-h-32 overflow-y-auto pr-0.5">
                      {CHARACTER_3D_CATALOG.filter(
                        (item) => char3dCategory === 'all' || item.category === char3dCategory
                      ).map((item) => {
                        const isActiveMini =
                          selectedToken.model3dId === item.id ||
                          selectedToken.model3dUrl === item.modelUrl;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectTokenCharacter3D(item)}
                            className={cn(
                              'px-2 py-1 rounded border text-start flex items-center justify-between gap-1 cursor-pointer transition-colors',
                              isActiveMini
                                ? 'bg-[#dfc088]/22 border-[#dfc088]/70 text-[#faf0d7]'
                                : 'bg-[#14121e] border-white/10 text-slate-300 hover:border-[#dfc088]/45 hover:text-white'
                            )}
                          >
                            <span className="text-[10.5px] truncate">
                              {translate3DCharacterName(item.id, item.name, lang)}
                            </span>
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: item.accentColor }}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <label
                      title={L(
                        lang,
                        'Upload custom .glb miniature for this character',
                        'آپلود فایل .glb اختصاصی برای این کاراکتر'
                      )}
                      className="flex items-center justify-center gap-1.5 border border-dashed border-white/20 hover:border-[#dfc088]/60 rounded px-2 py-1 cursor-pointer bg-white/[0.02] hover:bg-white/[0.06] text-[10.5px] text-slate-300 hover:text-[#faf0d7] transition-colors"
                    >
                      <UploadSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                      <span>
                        {custom3dBusy
                          ? L(lang, 'Uploading .glb…', 'داره آپلود میشه…')
                          : L(lang, 'Upload Custom .glb Miniature', 'آپلود فیگور .glb دلخواه')}
                      </span>
                      <input
                        type="file"
                        accept=".glb,model/gltf-binary"
                        disabled={custom3dBusy}
                        onChange={handleUploadCustomTokenGlb}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Conditions */}
              {canEditOwnToken ? (
                <div className="flex flex-wrap gap-1">
                  {DND_CONDITIONS.map((cond) => {
                    const active = selectedToken.conditions.includes(cond);
                    return (
                      <button
                        key={cond}
                        type="button"
                        onClick={() =>
                          sync.upsertToken({
                            ...selectedToken,
                            conditions: active
                              ? selectedToken.conditions.filter((c) => c !== cond)
                              : [...selectedToken.conditions, cond],
                          })
                        }
                        className={cn(
                          'px-2 py-0.5 rounded text-[11px] cursor-pointer transition-colors border',
                          active
                            ? 'bg-purple-800/45 border-purple-400/60 text-purple-100'
                            : 'bg-transparent border-white/12 text-slate-400 hover:text-slate-200'
                        )}
                      >
                        {translateCondition(cond, lang)}
                      </button>
                    );
                  })}
                </div>
              ) : (
                selectedToken.conditions.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {selectedToken.conditions.map((cond) => (
                      <span
                        key={cond}
                        className="px-2 py-0.5 rounded text-[11px] bg-purple-800/45 border border-purple-400/60 text-purple-100"
                      >
                        {translateCondition(cond, lang)}
                      </span>
                    ))}
                  </div>
                )
              )}

              {/* Lock / Hide / Delete or Read-Only Notice */}
              {canManageSelectedToken ? (
                <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                  {isGm ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertToken({ ...selectedToken, locked: !selectedToken.locked })
                        }
                        className={cn(
                          'px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors',
                          selectedToken.locked
                            ? 'bg-amber-800/40 text-amber-200'
                            : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                        )}
                      >
                        {selectedToken.locked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <LockOpen className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {selectedToken.locked
                            ? L(lang, 'Locked', 'قفل شده')
                            : L(lang, 'Lock', 'قفل کردن')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertToken({
                            ...selectedToken,
                            hiddenFromPlayers: !selectedToken.hiddenFromPlayers,
                          })
                        }
                        className={cn(
                          'px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors',
                          selectedToken.hiddenFromPlayers
                            ? 'bg-indigo-800/45 text-indigo-100'
                            : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                        )}
                      >
                        {selectedToken.hiddenFromPlayers ? (
                          <EyeSlash className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {selectedToken.hiddenFromPlayers
                            ? L(lang, 'Hidden', 'مخفی')
                            : L(lang, 'Visible', 'پیدا')}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      {L(lang, 'Co-Builder access', 'دسترسی همکار نقشه')}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      sync.deleteToken(selectedToken.id);
                      setSelectedTokenId(null);
                    }}
                    className="px-2.5 py-1 rounded bg-rose-900/40 hover:bg-rose-800/60 text-rose-200 flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Trash className="w-3.5 h-3.5" />
                    <span>{L(lang, 'Remove', 'حذف')}</span>
                  </button>
                </div>
              ) : (
                <div className="pt-2 border-t border-white/10 text-[11px] text-slate-400">
                  {selectedToken.locked
                    ? L(lang, 'Locked by the DM.', 'توسط دی‌ام قفل شده.')
                    : canEditOwnToken
                    ? L(
                        lang,
                        'Your token — drag freely, edit HP, or tap Photo to upload an icon.',
                        'مهره خودته — راحت تکونش بده، جونش رو تغییر بده یا عکسش رو عوض کن.'
                      )
                    : L(lang, 'View-only — DM manages this token.', 'فقط تماشا — این مهره دست دی‌امه.')}
                </div>
              )}
                </>
              )}
            </div>
          );
        })()}

        {/* Selected Map Prop Inspector */}
        {selectedProp && (() => {
          const canEditProp =
            !selectedProp.locked &&
            (isGm || effectivePermissions.manageTokens || effectivePermissions.map);
          return (
            <div
              role="region"
              dir={isFa ? 'rtl' : 'ltr'}
              aria-label="Selected map prop inspector"
              className="absolute start-16 sm:start-[68px] bottom-16 z-20 w-[300px] sm:w-[344px] bg-[#0c0b13]/96 border border-white/15 rounded-lg p-3.5 space-y-3 shadow-[0_24px_60px_rgba(0,0,0,0.85)] text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Images weight="duotone" className="w-4 h-4 text-[#dfc088] shrink-0" />
                  {canEditProp ? (
                    <input
                      dir="auto"
                      type="text"
                      aria-label="Prop name"
                      value={selectedProp.name}
                      onChange={(e) =>
                        sync.upsertProp({ ...selectedProp, name: e.target.value })
                      }
                      className="bg-[#14121e] border border-white/15 rounded px-2 py-1 text-sm font-serif text-[#faf6ee] w-full focus:border-[#dfc088]"
                    />
                  ) : (
                    <span className="text-sm font-serif text-[#faf6ee] truncate">
                      {selectedProp.model3dId
                        ? translate3DModelName(selectedProp.model3dId, selectedProp.name, lang)
                        : selectedProp.name}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPropId(null)}
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Close prop inspector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {canEditProp && (
                <>
                  <div dir="ltr" className="grid grid-cols-3 gap-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">
                        {L(lang, 'Width (px)', 'عرض (px)')}
                      </span>
                      <input
                        type="number"
                        min={24}
                        max={2400}
                        step={10}
                        value={Math.round(selectedProp.width)}
                        onChange={(e) =>
                          sync.upsertProp({
                            ...selectedProp,
                            width: Math.max(24, Math.min(2400, Number(e.target.value) || 120)),
                          })
                        }
                        className="w-full bg-[#14121e] border border-white/15 rounded px-2 py-1 font-mono text-slate-100 tabular-nums"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">
                        {L(lang, 'Height (px)', 'طول (px)')}
                      </span>
                      <input
                        type="number"
                        min={24}
                        max={2400}
                        step={10}
                        value={Math.round(selectedProp.height)}
                        onChange={(e) =>
                          sync.upsertProp({
                            ...selectedProp,
                            height: Math.max(24, Math.min(2400, Number(e.target.value) || 120)),
                          })
                        }
                        className="w-full bg-[#14121e] border border-white/15 rounded px-2 py-1 font-mono text-slate-100 tabular-nums"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">
                        {L(lang, 'Elev (ft)', 'ارتفاع (ft)')}
                      </span>
                      <input
                        type="number"
                        min={-100}
                        max={200}
                        step={5}
                        value={Math.round(selectedProp.elevationFt || 0)}
                        onChange={(e) =>
                          sync.upsertProp({
                            ...selectedProp,
                            elevationFt: Math.max(-100, Math.min(200, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full bg-[#14121e] border border-white/15 rounded px-2 py-1 font-mono text-slate-100 tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="flex-1 space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-400">
                        <span>{L(lang, 'Opacity', 'شفافیت')}</span>
                        <span className="font-mono tabular-nums" dir="ltr">
                          {Math.round(selectedProp.opacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={1}
                        step={0.05}
                        value={selectedProp.opacity}
                        onChange={(e) =>
                          sync.upsertProp({ ...selectedProp, opacity: Number(e.target.value) })
                        }
                        className="w-full accent-[#dfc088] cursor-pointer"
                      />
                    </label>
                    <div className="flex items-center gap-1 pt-3">
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertProp({
                            ...selectedProp,
                            rotation: (selectedProp.rotation - 45 + 360) % 360,
                          })
                        }
                        className="p-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                        title={L(lang, 'Rotate prop left 45°', 'چرخش ۴۵ درجه به چپ')}
                      >
                        <ArrowCounterClockwise className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertProp({
                            ...selectedProp,
                            rotation: (selectedProp.rotation + 45) % 360,
                          })
                        }
                        className="p-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer"
                        title={L(lang, 'Rotate prop right 45°', 'چرخش ۴۵ درجه به راست')}
                      >
                        <ArrowClockwise className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </>
              )}

              {(isGm || effectivePermissions.manageTokens || effectivePermissions.map) && (
                <div className="flex items-center justify-between pt-2 border-t border-white/10">
                  {isGm ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertProp({ ...selectedProp, locked: !selectedProp.locked })
                        }
                        className={cn(
                          'px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors',
                          selectedProp.locked
                            ? 'bg-amber-800/40 text-amber-200'
                            : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                        )}
                      >
                        {selectedProp.locked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <LockOpen className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {selectedProp.locked
                            ? L(lang, 'Locked', 'قفل شده')
                            : L(lang, 'Lock', 'قفل کردن')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertProp({
                            ...selectedProp,
                            hiddenFromPlayers: !selectedProp.hiddenFromPlayers,
                          })
                        }
                        className={cn(
                          'px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors',
                          selectedProp.hiddenFromPlayers
                            ? 'bg-indigo-800/45 text-indigo-100'
                            : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                        )}
                      >
                        {selectedProp.hiddenFromPlayers ? (
                          <EyeSlash className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {selectedProp.hiddenFromPlayers
                            ? L(lang, 'Hidden', 'مخفی')
                            : L(lang, 'Visible', 'پیدا')}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      {L(lang, 'Map Tile', 'آیتم نقشه')}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      sync.deleteProp(selectedProp.id);
                      setSelectedPropId(null);
                    }}
                    className="px-2.5 py-1 rounded bg-rose-900/40 hover:bg-rose-800/60 text-rose-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash className="w-3.5 h-3.5" />
                    <span>{L(lang, 'Remove', 'حذف')}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* Selected Pin Quick Inspector */}
        {selectedPin && (() => {
          const canEditSelectedPin = isGm || (effectivePermissions.pins && !selectedPin.gmOnly);
          return (
            <div
              role="region"
              dir={isFa ? 'rtl' : 'ltr'}
              aria-label="Selected map pin inspector"
              className="absolute start-16 sm:start-[68px] bottom-16 z-20 w-[300px] sm:w-[344px] bg-[#0c0b13]/96 border border-white/15 rounded-lg p-3.5 space-y-2.5 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <MapPin weight="duotone" className="w-4 h-4 shrink-0" style={{ color: selectedPin.color }} />
                  {canEditSelectedPin ? (
                    <input
                      dir="auto"
                      id={`${fieldPrefix}-pin-title`}
                      aria-label="Map pin title"
                      type="text"
                      value={selectedPin.title}
                      onChange={(e) =>
                        sync.upsertPin({
                          ...selectedPin,
                          title: e.target.value,
                          updatedAt: Date.now(),
                        })
                      }
                      placeholder={L(lang, 'Pin title', 'عنوان سنجاق')}
                      className="bg-[#14121e] border border-white/15 rounded px-2 py-1 text-sm font-serif text-[#faf6ee] w-full focus:border-[#dfc088]"
                    />
                  ) : (
                    <span className="text-sm font-serif text-[#faf6ee] truncate">
                      {selectedPin.title || L(lang, 'Map Pin', 'سنجاق نقشه')}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPinId(null)}
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Close pin inspector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {canEditSelectedPin ? (
                <>
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(PIN_CATEGORY_META) as PinCategory[]).map((cat) => {
                      const meta = PIN_CATEGORY_META[cat];
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() =>
                            sync.upsertPin({
                              ...selectedPin,
                              category: cat,
                              color: meta.color,
                              updatedAt: Date.now(),
                            })
                          }
                          className={cn(
                            'px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer border transition-colors',
                            selectedPin.category === cat
                              ? 'bg-white/14 text-white border-[#dfc088]/65'
                              : 'bg-transparent text-slate-400 border-white/12 hover:text-white'
                          )}
                        >
                          {translatePinCategory(cat, meta.label, lang)}
                        </button>
                      );
                    })}
                  </div>

                  <textarea
                    dir="auto"
                    id={`${fieldPrefix}-pin-notes`}
                    aria-label="Map pin notes"
                    rows={3}
                    value={selectedPin.notes}
                    onChange={(e) =>
                      sync.upsertPin({
                        ...selectedPin,
                        notes: e.target.value,
                        updatedAt: Date.now(),
                      })
                    }
                    placeholder={L(
                      lang,
                      'Secret DC check, treasure cache, NPC motive, or room lore...',
                      'مثلاً: تله مخفی با چک DC 15، صندوق گنج یا انگیزه این شخصیت...'
                    )}
                    className="w-full bg-[#14121e] border border-white/15 rounded px-2.5 py-2 text-xs text-slate-200 focus:border-[#dfc088] resize-none"
                  />

                  <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                    {isGm ? (
                      <button
                        type="button"
                        onClick={() =>
                          sync.upsertPin({
                            ...selectedPin,
                            gmOnly: !selectedPin.gmOnly,
                            updatedAt: Date.now(),
                          })
                        }
                        className={cn(
                          'px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors',
                          selectedPin.gmOnly
                            ? 'bg-purple-800/45 text-purple-100'
                            : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                        )}
                      >
                        {selectedPin.gmOnly ? (
                          <EyeSlash className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {selectedPin.gmOnly
                            ? L(lang, 'GM Only', 'فقط دی‌ام ببینه')
                            : L(lang, 'Visible to Party', 'همه می‌بینن')}
                        </span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        {L(lang, 'Visible to Party', 'همه می‌بینن')}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        sync.deletePin(selectedPin.id);
                        setSelectedPinId(null);
                      }}
                      className="px-2.5 py-1 rounded bg-rose-900/40 hover:bg-rose-800/60 text-rose-200 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Trash className="w-3.5 h-3.5" />
                      <span>{L(lang, 'Delete', 'حذف')}</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-[11px] font-mono text-[#dfc088]">
                    {translatePinCategory(
                      selectedPin.category,
                      PIN_CATEGORY_META[selectedPin.category]?.label || selectedPin.category,
                      lang
                    )}
                  </div>
                  <p dir="auto" className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {selectedPin.notes || L(lang, 'No notes attached to this pin.', 'توضیحی برای این سنجاق ننوشتن.')}
                  </p>
                  <div className="pt-2 border-t border-white/10 text-[11px] text-slate-400">
                    {L(lang, 'Read-only — DM manages map pins.', 'فقط خواندنی — دی‌ام سنجاق‌ها رو مدیریت می‌کنه.')}
                  </div>
                </>
              )}
            </div>
          );
        })()}

        {/* Right Collapsible Drawer Toggle (dashersw/liquid-glass-js WebGL Surface) */}
        {!drawerOpen && (
          <LiquidGlassSurface
            borderRadius={8}
            tintOpacity={0.40}
            className="absolute end-4 top-3 z-20"
          >
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="h-9 px-3 flex items-center gap-2 text-xs font-sans font-medium text-[#f4efe6] hover:text-white cursor-pointer whitespace-nowrap"
            >
              <SidebarSimple weight="duotone" className="w-4 h-4 text-[#dfc088]" />
              <span>{L(lang, 'Table Studio', 'تخته بازی')}</span>
            </button>
          </LiquidGlassSurface>
        )}

        {/* Right Collapsible Tabletop Studio Ledger Drawer (Liquid Glass) */}
        {drawerOpen && (
          <aside
            dir={isFa ? 'rtl' : 'ltr'}
            aria-label={L(lang, 'Arcane Table sidebar', 'منوی تخته بازی')}
            className="absolute end-0 top-0 bottom-0 z-20 w-[312px] sm:w-[356px] liquid-glass-drawer border-s border-white/14 flex flex-col overflow-hidden"
          >
            {/* Drawer Header & Segmented Tabs */}
            <div className="px-4 pt-3.5 pb-0 border-b border-white/10 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-serif text-[17px] font-semibold text-[#f4efe6] truncate leading-tight">
                    {translateStarterMapName(sync.roomState.map.id, sync.roomState.map.name, lang)}
                  </h2>
                  <p className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                    <span dir="ltr" className="inline-block">{roomId}</span> · {visiblePeersCount} {L(lang, 'online', 'آنلاین')}
                    {voicePeersCount > 0 ? ` · ${voicePeersCount} ${L(lang, 'voice', 'توی ویس')}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
                  title={L(lang, 'Collapse sidebar', 'بستن منو')}
                  aria-label={L(lang, 'Collapse sidebar', 'بستن منو')}
                >
                  <SidebarSimple weight="duotone" className="w-4 h-4" />
                </button>
              </div>

              {/* Persistent DM Party Strip (Accessible from every studio tab) */}
              <div className="flex items-center justify-between gap-2 rounded bg-[#14121e] border border-white/10 px-2.5 py-1.5 text-[11px]">
                {sync.party ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveTab('voice')}
                      className="min-w-0 flex items-center gap-1.5 text-start cursor-pointer hover:text-white"
                      title={L(lang, 'Open Party Roster & Voice', 'باز کردن لیست گروه و ویس')}
                    >
                      <CrownSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088] shrink-0" />
                      <span dir="ltr" className="font-mono font-semibold text-[#f5e3be] tracking-wider tabular-nums truncate">
                        {sync.party.formattedCode || sync.party.code}
                      </span>
                      <span className="text-slate-400 tabular-nums shrink-0">
                        · {sync.party.memberCount}{L(lang, 'p', ' نفر')}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyInviteLink(sync.party?.code)}
                        aria-label={L(lang, 'Copy party link', 'کپی لینک دعوت گروه')}
                        className="px-2 py-0.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 text-[#f5e3be] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                      >
                        {copiedInvite ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedInvite ? L(lang, 'Copied', 'کپی شد!') : L(lang, 'Invite', 'دعوت')}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={sync.partyBusy}
                      onClick={() => {
                        setActiveTab('voice');
                        void handleCreateParty(sync.roomState.map.name);
                      }}
                      className="flex items-center gap-1 text-[#f5e3be] hover:text-white font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <CrownSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                      <span>{L(lang, 'Host DM Code', 'ساخت کد دی‌ام')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setJoinModalCode(initialPartyCode || '');
                        setJoinModalOpen(true);
                      }}
                      className="px-2 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-slate-100 flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <SignIn className="w-3 h-3" />
                      <span>{L(lang, 'Join Code', 'ورود با کد')}</span>
                    </button>
                  </>
                )}
              </div>

              <div role="tablist" aria-label={L(lang, 'Studio panels', 'بخش‌های میز')} className="grid grid-cols-4 text-[11px] font-sans">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'tokens'}
                  onClick={() => setActiveTab('tokens')}
                  className={cn(
                    'py-2 flex items-center justify-center gap-1 border-b-2 -mb-px cursor-pointer transition-colors whitespace-nowrap',
                    activeTab === 'tokens'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  <UsersThree weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                  <span>{L(lang, 'Tokens', 'مهره‌ها')}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'map'}
                  onClick={() => setActiveTab('map')}
                  className={cn(
                    'py-2 flex items-center justify-center gap-1 border-b-2 -mb-px cursor-pointer transition-colors whitespace-nowrap',
                    activeTab === 'map'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  <MapTrifold weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                  <span>{L(lang, 'Map', 'نقشه')}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'comms'}
                  onClick={() => {
                    setActiveTab('comms');
                    setUnreadChatCount(0);
                    lastSeenChatCountRef.current = sync.roomState.chatMessages.length;
                  }}
                  className={cn(
                    'py-2 flex items-center justify-center gap-1 border-b-2 -mb-px cursor-pointer transition-colors whitespace-nowrap relative',
                    activeTab === 'comms'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  <ChatCircleText weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                  <span>{L(lang, 'Chat', 'چت')}</span>
                  {unreadChatCount > 0 && (
                    <span className="px-1 min-w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {unreadChatCount > 9 ? '9+' : unreadChatCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'voice'}
                  onClick={() => setActiveTab('voice')}
                  className={cn(
                    'py-2 flex items-center justify-center gap-1 border-b-2 -mb-px cursor-pointer transition-colors whitespace-nowrap',
                    activeTab === 'voice'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  <Microphone weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                  <span>{L(lang, 'Voice', 'ویس')}</span>
                </button>
              </div>
            </div>

            {/* Tab Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-5 hide-scrollbar">
              {uploadNotice && (
                <div
                  role="status"
                  className="border-s-2 border-rose-400 bg-rose-950/35 px-3 py-2 text-xs text-rose-200 flex items-center justify-between gap-2"
                >
                  <span>{uploadNotice}</span>
                  <button
                    type="button"
                    onClick={() => setUploadNotice(null)}
                    className="text-rose-200 hover:text-white cursor-pointer"
                    aria-label={L(lang, 'Dismiss upload notice', 'بستن پیام')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* TAB 1: TOKENS & PINS */}
              {activeTab === 'tokens' && (
                <>
                  {effectivePermissions.manageTokens ? (
                    <>
                      {/* Custom Portrait Token Forge */}
                      <section className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                            {L(lang, 'Custom Token Art', 'ساخت مهره با عکس دلخواه')}
                          </h3>
                          <label className="px-2.5 py-1 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 border border-[#dfc088]/45 text-xs font-sans font-medium text-[#f5e3be] flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors">
                            <UploadSimple className="w-3.5 h-3.5" />
                            <span>{L(lang, 'Upload Art', 'آپلود عکس')}</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleUploadCustomTokenImage}
                              className="hidden"
                            />
                          </label>
                        </div>

                        {customTokenDraft && (
                          <div className="pt-3 border-t border-white/[0.08] space-y-3">
                            <div className="flex items-center gap-3">
                              <div
                                className={cn(
                                  'w-16 h-16 shrink-0 overflow-hidden bg-[#141122] border-2 relative',
                                  customTokenDraft.shape === 'circle'
                                    ? 'rounded-full'
                                    : customTokenDraft.shape === 'square'
                                    ? 'rounded-lg'
                                    : ''
                                )}
                                style={{
                                  borderColor: customTokenDraft.borderColor,
                                  clipPath:
                                    customTokenDraft.shape === 'hex' ? HEX_CLIP_PATH : undefined,
                                }}
                              >
                                {customTokenDraft.imageUrl ? (
                                  <img
                                    src={customTokenDraft.imageUrl}
                                    alt={customTokenDraft.name}
                                    className="w-full h-full object-cover"
                                    style={{
                                      transform: `translate(${customTokenDraft.cropOffsetX}%, ${customTokenDraft.cropOffsetY}%) scale(${customTokenDraft.cropZoom})`,
                                    }}
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-sm font-serif text-[#dfc088]">
                                    {(customTokenDraft.name || '?').slice(0, 2).toUpperCase()}
                                  </div>
                                )}
                              </div>
                              <div className="flex-1 space-y-1.5 min-w-0">
                                <input
                                  id={`${fieldPrefix}-custom-tok-name`}
                                  aria-label={L(lang, 'Custom token name', 'اسم مهره دلخواه')}
                                  type="text"
                                  value={customTokenDraft.name}
                                  onChange={(e) =>
                                    setCustomTokenDraft((d) =>
                                      d ? { ...d, name: e.target.value } : d
                                    )
                                  }
                                  placeholder={L(lang, 'Token name', 'اسم مهره')}
                                  className="w-full bg-[#14121e] border border-white/15 rounded px-2 py-1 text-xs text-white"
                                />
                                <div className="flex items-center gap-1">
                                  {(['circle', 'square', 'hex'] as TokenShape[]).map((sh) => (
                                    <button
                                      key={sh}
                                      type="button"
                                      onClick={() =>
                                        setCustomTokenDraft((d) => (d ? { ...d, shape: sh } : d))
                                      }
                                      className={cn(
                                        'flex-1 py-0.5 rounded text-[11px] capitalize cursor-pointer border transition-colors',
                                        customTokenDraft.shape === sh
                                          ? 'bg-white/14 border-[#dfc088]/55 text-[#f5e3be]'
                                          : 'border-white/10 text-slate-400 hover:text-white'
                                      )}
                                    >
                                      {sh === 'circle'
                                        ? L(lang, 'circle', 'دایره')
                                        : sh === 'square'
                                        ? L(lang, 'square', 'مربع')
                                        : L(lang, 'hex', 'شش‌ضلعی')}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-400">
                              <label className="space-y-0.5">
                                <span>{L(lang, 'Zoom', 'بزرگ‌نمایی')}</span>
                                <input
                                  type="range"
                                  min={1}
                                  max={2.4}
                                  step={0.05}
                                  value={customTokenDraft.cropZoom}
                                  onChange={(e) =>
                                    setCustomTokenDraft((d) =>
                                      d ? { ...d, cropZoom: Number(e.target.value) } : d
                                    )
                                  }
                                  className="w-full accent-[#dfc088]"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span>{L(lang, 'Pan X', 'چپ و راست')}</span>
                                <input
                                  type="range"
                                  min={-40}
                                  max={40}
                                  value={customTokenDraft.cropOffsetX}
                                  onChange={(e) =>
                                    setCustomTokenDraft((d) =>
                                      d ? { ...d, cropOffsetX: Number(e.target.value) } : d
                                    )
                                  }
                                  className="w-full accent-[#dfc088]"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span>{L(lang, 'Pan Y', 'بالا و پایین')}</span>
                                <input
                                  type="range"
                                  min={-40}
                                  max={40}
                                  value={customTokenDraft.cropOffsetY}
                                  onChange={(e) =>
                                    setCustomTokenDraft((d) =>
                                      d ? { ...d, cropOffsetY: Number(e.target.value) } : d
                                    )
                                  }
                                  className="w-full accent-[#dfc088]"
                                />
                              </label>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-1.5">
                                {ACCENT_COLORS.map((col) => (
                                  <button
                                    key={col}
                                    type="button"
                                    onClick={() =>
                                      setCustomTokenDraft((d) =>
                                        d ? { ...d, borderColor: col } : d
                                      )
                                    }
                                    className={cn(
                                      'w-4 h-4 rounded-xs border cursor-pointer',
                                      customTokenDraft.borderColor === col
                                        ? 'border-white scale-110'
                                        : 'border-white/25'
                                    )}
                                    style={{ backgroundColor: col }}
                                    aria-label={`Border color ${col}`}
                                  />
                                ))}
                              </div>
                                <div className="flex items-center gap-1.5" dir="ltr">
                                <label className="flex items-center gap-1 text-[11px] text-slate-400">
                                  <span>{L(lang, 'HP', 'جان')}</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={999}
                                    value={customTokenDraft.hpMax}
                                    onChange={(e) =>
                                      setCustomTokenDraft((d) =>
                                        d
                                          ? {
                                              ...d,
                                              hpMax: Math.max(1, Number(e.target.value) || 10),
                                            }
                                          : d
                                      )
                                    }
                                    className="w-12 bg-[#14121e] border border-white/15 rounded px-1 py-0.5 text-center font-mono text-white tabular-nums"
                                  />
                                </label>
                                <label className="flex items-center gap-1 text-[11px] text-slate-400">
                                  <span>{L(lang, 'AC', 'زره')}</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={35}
                                    value={customTokenDraft.ac}
                                    onChange={(e) =>
                                      setCustomTokenDraft((d) =>
                                        d
                                          ? { ...d, ac: Math.max(1, Number(e.target.value) || 10) }
                                          : d
                                      )
                                    }
                                    className="w-11 bg-[#14121e] border border-white/15 rounded px-1 py-0.5 text-center font-mono text-white tabular-nums"
                                  />
                                </label>
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setToolMode('token')}
                                  className="flex-1 py-1.5 rounded bg-[#e5cb94] hover:bg-[#f2dfb7] text-[#120e1b] font-sans text-xs font-semibold cursor-pointer transition-colors"
                                >
                                  {L(lang, 'Click Map to Place', 'کلیک روی نقشه برای گذاشتن')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const tok = buildTokenFromArmedSource(
                                      Math.round(sync.roomState.map.width / 2),
                                      Math.round(sync.roomState.map.height / 2)
                                    );
                                    sync.upsertToken(tok);
                                    setSelectedTokenId(tok.id);
                                    canvasRef.current?.focusPoint(tok.x, tok.y);
                                  }}
                                  className="px-2.5 py-1.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-xs text-white cursor-pointer transition-colors"
                                >
                                  {L(lang, 'Drop Center', 'بذار وسط نقشه')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCustomTokenDraft(null)}
                                  className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
                                  title={L(lang, 'Discard draft', 'حذف پیش‌نویس')}
                                  aria-label={L(lang, 'Discard custom token draft', 'حذف پیش‌نویس مهره')}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {selectedToken && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBrokenImages((prev) => {
                                        if (!prev[selectedToken.id]) return prev;
                                        const next = { ...prev };
                                        delete next[selectedToken.id];
                                        return next;
                                      });
                                      sync.upsertToken({
                                        ...selectedToken,
                                        imageUrl: customTokenDraft.imageUrl,
                                        crop: computeTokenCrop(customTokenDraft),
                                        shape: customTokenDraft.shape,
                                        borderColor: customTokenDraft.borderColor,
                                      });
                                    }}
                                    className="px-2.5 py-1 rounded bg-white/[0.06] hover:bg-[#dfc088]/20 border border-white/12 hover:border-[#dfc088]/50 text-[11px] text-[#f5e3be] cursor-pointer transition-colors"
                                  >
                                    {L(lang, `Apply to ${selectedToken.name}`, `اعمال روی ${selectedToken.name}`)}
                                  </button>
                                )}
                                {effectivePermissions.map && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      sync.updateMap({
                                        id: createUid('map'),
                                        name: customTokenDraft.name.trim() || L(lang, 'Custom Map', 'نقشه دلخواه'),
                                        imageUrl: customTokenDraft.imageUrl,
                                        width: Math.max(800, customTokenDraft.naturalWidth || 1600),
                                        height: Math.max(600, customTokenDraft.naturalHeight || 1000),
                                        offsetX: 0,
                                        offsetY: 0,
                                        scale: 1,
                                      });
                                      setTimeout(() => canvasRef.current?.fitToMap(), 60);
                                    }}
                                    className="px-2.5 py-1 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 text-[11px] text-slate-200 cursor-pointer transition-colors"
                                  >
                                    {L(lang, 'Use as Battlemap', 'بذار جای نقشه اصلی')}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </section>

                      {/* Starter Tokens Tray */}
                      <section className="space-y-2 pt-3.5 border-t border-white/[0.08]">
                        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                          {L(lang, 'Starter Tokens', 'مهره‌های آماده')}
                        </h3>
                        <div className="grid grid-cols-2 gap-1.5">
                          {STARTER_TOKEN_PRESETS.map((preset) => {
                            const armed =
                              !customTokenDraft &&
                              armedPreset.id === preset.id &&
                              toolMode === 'token';
                            const displayPresetName = translateStarterTokenName(preset.id, preset.name, lang);
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => {
                                  setCustomTokenDraft(null);
                                  setArmedPreset(preset);
                                  setToolMode('token');
                                }}
                                className={cn(
                                  'flex items-center gap-2 px-2 py-2 rounded-md border text-start transition-colors cursor-pointer',
                                  armed
                                    ? 'bg-[#dfc088]/16 border-[#dfc088]/65'
                                    : 'bg-white/[0.02] border-white/10 hover:border-white/25'
                                )}
                              >
                                {preset.imageUrl ? (
                                  <img
                                    src={preset.imageUrl}
                                    alt={displayPresetName}
                                    className="w-7 h-7 rounded-full shrink-0 border"
                                    style={{ borderColor: preset.borderColor }}
                                  />
                                ) : (
                                  <span
                                    className="w-7 h-7 rounded-full shrink-0 border bg-[#141122] flex items-center justify-center text-[10px] font-serif text-[#dfc088]"
                                    style={{ borderColor: preset.borderColor }}
                                  >
                                    {preset.name.slice(0, 2).toUpperCase()}
                                  </span>
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-slate-100 truncate">
                                    {displayPresetName}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                                    {L(lang, `HP ${preset.hpMax} · AC ${preset.ac}`, `جان ${preset.hpMax} · زره ${preset.ac}`)}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    </>
                  ) : (
                    <section className="rounded-md bg-white/[0.03] border border-white/10 px-3 py-2.5 text-xs text-slate-300 space-y-1">
                      <div className="font-medium text-[#f4efe6]">
                        {L(lang, 'DM Controls Token Spawning', 'دی‌ام مهره‌ها رو میذاره')}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {effectivePermissions.moveOwnTokens
                          ? L(
                              lang,
                              'You can move and adjust HP/Elevation on tokens assigned to you.',
                              'می‌تونی مهره‌هایی که مال خودته رو جابه‌جا کنی و جون یا ارتفاعشونو تغییر بدی.'
                            )
                          : L(
                              lang,
                              'Token spawning and movement are currently locked by the DM.',
                              'ساخت و جابه‌جایی مهره‌ها فعلاً توسط دی‌ام قفل شده.'
                            )}
                      </p>
                    </section>
                  )}

                  {/* Active Tokens Ledger */}
                  <section className="space-y-2 pt-3.5 border-t border-white/[0.08]">
                    <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                      {L(lang, 'On Board', 'روی تخته')} (
                      {
                        sync.roomState.tokens.filter(
                          (t) => !t.hiddenFromPlayers || effectiveIsGmView
                        ).length
                      }
                      )
                    </h3>
                    <div className="divide-y divide-white/[0.06]">
                      {sync.roomState.tokens
                        .filter((tok) => !tok.hiddenFromPlayers || effectiveIsGmView)
                        .map((tok) => (
                          <button
                            key={tok.id}
                            type="button"
                            onClick={() => {
                              setSelectedTokenId(tok.id);
                              setSelectedPinId(null);
                              canvasRef.current?.focusPoint(tok.x, tok.y);
                            }}
                            className={cn(
                              'w-full flex items-center justify-between gap-2 px-2 py-2 text-start cursor-pointer transition-colors',
                              selectedTokenId === tok.id
                                ? 'bg-[#dfc088]/12 text-[#faf0d7]'
                                : 'hover:bg-white/[0.04] text-slate-200'
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {tok.imageUrl && !brokenImages[tok.id] ? (
                                <img
                                  src={tok.imageUrl}
                                  alt={tok.name}
                                  onError={() =>
                                    setBrokenImages((prev) => ({ ...prev, [tok.id]: true }))
                                  }
                                  className="w-6 h-6 rounded-full object-cover border shrink-0"
                                  style={{ borderColor: tok.borderColor }}
                                />
                              ) : (
                                <span
                                  className="w-6 h-6 rounded-full border shrink-0 bg-[#141122] flex items-center justify-center text-[9px] font-serif text-[#dfc088]"
                                  style={{ borderColor: tok.borderColor }}
                                >
                                  {(tok.name || '?').slice(0, 2).toUpperCase()}
                                </span>
                              )}
                              <span className="text-xs font-medium truncate">{tok.name}</span>
                              {tok.ownerPeerId === profile.peerId && (
                                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-emerald-800/40 text-emerald-200 shrink-0">
                                  {L(lang, 'You', 'تو')}
                                </span>
                              )}
                            </div>
                            <span dir="ltr" className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                              {tok.hpCurrent}/{tok.hpMax}
                            </span>
                          </button>
                        ))}
                    </div>
                  </section>

                  {/* Map Pins Directory */}
                  <section className="space-y-2 pt-3.5 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between">
                      <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                        {L(lang, 'Map Pins', 'سنجاق‌های نقشه')} (
                        {
                          sync.roomState.pins.filter(
                            (p) => !p.gmOnly || effectiveIsGmView
                          ).length
                        }
                        )
                      </h3>
                      {effectivePermissions.pins && (
                        <button
                          type="button"
                          onClick={() => setToolMode('pin')}
                          className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.14] text-[11px] text-[#f5e3be] flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{L(lang, 'Add Pin', 'سنجاق جدید')}</span>
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-white/[0.06]">
                      {sync.roomState.pins.map((pin) => {
                        if (pin.gmOnly && !effectiveIsGmView) return null;
                        return (
                          <button
                            key={pin.id}
                            type="button"
                            onClick={() => {
                              setSelectedPinId(pin.id);
                              setSelectedTokenId(null);
                              canvasRef.current?.focusPoint(pin.x, pin.y);
                            }}
                            className={cn(
                              'w-full flex items-center justify-between gap-2 px-2 py-2 text-start cursor-pointer transition-colors',
                              selectedPinId === pin.id
                                ? 'bg-[#dfc088]/12 text-[#faf0d7]'
                                : 'hover:bg-white/[0.04] text-slate-200'
                            )}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: pin.color }} />
                              <span className="text-xs truncate">
                                {pin.title || L(lang, 'Map Pin', 'سنجاق نقشه')}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-400 capitalize shrink-0">
                              {pin.gmOnly
                                ? L(lang, 'GM', 'دی‌ام')
                                : translatePinCategory(pin.category, pin.category, lang)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </>
              )}

              {/* TAB 2: MAP, GRID & FOG */}
              {activeTab === 'map' && (
                <>
                  {effectivePermissions.map ? (
                    <>
                      <section className="space-y-2.5">
                        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                          {L(lang, 'Battlemap & Map Photos', 'نقشه و عکس‌های صحنه')}
                        </h3>
                        {Boolean(sync.roomState.map.imageUrl?.trim()) && (
                          <div className="flex items-center gap-2.5 rounded-md bg-white/[0.03] border border-white/10 p-2">
                            <img
                              src={sync.roomState.map.imageUrl}
                              alt={translateStarterMapName(sync.roomState.map.id, sync.roomState.map.name, lang)}
                              className="w-12 h-9 rounded object-cover border border-white/15 shrink-0 bg-[#12101c]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[#f4efe6] truncate">
                                {translateStarterMapName(sync.roomState.map.id, sync.roomState.map.name, lang)}
                              </div>
                              <div dir="ltr" className="text-[10px] font-mono text-slate-400 tabular-nums">
                                {sync.roomState.map.width}×{sync.roomState.map.height}px
                              </div>
                            </div>
                          </div>
                        )}
                        <label className="flex flex-col items-center justify-center border border-dashed border-white/25 hover:border-[#dfc088]/70 rounded-md p-3.5 cursor-pointer bg-white/[0.02] hover:bg-white/[0.05] transition-colors">
                          <UploadSimple weight="duotone" className="w-4 h-4 text-[#dfc088] mb-1.5" />
                          <span className="text-xs text-slate-100 font-medium">
                            {L(lang, 'Upload Custom Battlemap', 'آپلود نقشه دلخواه')}
                          </span>
                          <span className="text-[11px] text-slate-400 mt-0.5">
                            {L(lang, 'PNG, JPG, WebP · Replace full scene', 'PNG, JPG, WebP · جایگزینی کل صحنه')}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleUploadBattlemap}
                            className="hidden"
                          />
                        </label>
                        {(isGm || effectivePermissions.manageTokens) && (
                          <label className="flex items-center justify-center gap-2 border border-white/12 hover:border-[#dfc088]/55 rounded-md px-3 py-2 cursor-pointer bg-white/[0.03] hover:bg-white/[0.07] text-xs text-slate-200 hover:text-[#faf0d7] transition-colors">
                            <Images weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                            <span>{L(lang, 'Drop Image Prop / Tile on Map', 'گذاشتن عکس یا تایل روی نقشه')}</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleUploadMapPropImage}
                              className="hidden"
                            />
                          </label>
                        )}
                        {(isGm || effectivePermissions.manageTokens || effectivePermissions.map) && (
                          <div className="pt-2 space-y-3 border-t border-white/[0.08]">
                            {/* Outside-Table Atmosphere, Sky, Weather & Custom Backdrop (2D & 3D) */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <h4 className="font-serif text-[14px] font-semibold text-[#f4efe6] flex items-center gap-1.5">
                                  <Sparkle weight="duotone" className="w-4 h-4 text-[#dfc088]" />
                                  <span>{L(lang, 'Atmosphere & Sky (2D & 3D)', 'حال‌وهوا و آسمون (۲D و ۳D)')}</span>
                                </h4>
                                {sync.roomState.map.customBackdropUrl && (
                                  <button
                                    type="button"
                                    onClick={() => sync.updateMap({ customBackdropUrl: undefined })}
                                    className="px-1.5 py-0.5 rounded bg-rose-950/50 hover:bg-rose-900/60 border border-rose-400/35 text-[10px] text-rose-200 cursor-pointer"
                                  >
                                    {L(lang, 'Reset Sky', 'حالت عادی')}
                                  </button>
                                )}
                              </div>
                              <div className="grid grid-cols-4 gap-1 text-[10px]">
                                {ATMOSPHERE_PRESET_LIST.map((preset) => {
                                  const activeAtmo =
                                    (sync.roomState.map.atmospherePreset || 'obsidian') ===
                                    preset.id;
                                  const trAtmo = translateAtmosphere(
                                    preset.id as TableAtmospherePreset,
                                    preset.label,
                                    preset.shortLabel,
                                    lang
                                  );
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() =>
                                        sync.updateMap({
                                          atmospherePreset: preset.id as TableAtmospherePreset,
                                        })
                                      }
                                      title={trAtmo.label}
                                      className={cn(
                                        'px-1.5 py-1 rounded border flex items-center justify-center gap-1 cursor-pointer transition-colors',
                                        activeAtmo
                                          ? 'bg-[#dfc088]/22 border-[#dfc088]/70 text-[#faf0d7]'
                                          : 'bg-[#14121e] border-white/10 text-slate-300 hover:border-white/25'
                                      )}
                                    >
                                      {preset.id === 'daylight' && <Sun className="w-3 h-3 text-amber-300 shrink-0" />}
                                      {preset.id === 'sunset' && <Sun className="w-3 h-3 text-orange-400 shrink-0" />}
                                      {(preset.id === 'night' || preset.id === 'obsidian') && (
                                        <Moon className="w-3 h-3 text-indigo-300 shrink-0" />
                                      )}
                                      {preset.id === 'rain' && <CloudRain className="w-3 h-3 text-sky-300 shrink-0" />}
                                      {preset.id === 'snow' && <Snowflake className="w-3 h-3 text-cyan-200 shrink-0" />}
                                      {preset.id === 'ember' && <Flame className="w-3 h-3 text-orange-400 shrink-0" />}
                                      <span className="truncate">{trAtmo.short}</span>
                                    </button>
                                  );
                                })}
                              </div>
                              <label className="flex items-center justify-center gap-2 border border-dashed border-white/20 hover:border-[#dfc088]/55 rounded-md px-3 py-1.5 cursor-pointer bg-white/[0.02] hover:bg-white/[0.06] text-[11px] text-slate-200 hover:text-[#faf0d7] transition-colors">
                                <UploadSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                                <span>{L(lang, 'Upload Custom Outside Sky / Horizon', 'آپلود آسمون یا پس‌زمینه دلخواه')}</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={handleUploadBackdropImage}
                                  className="hidden"
                                />
                              </label>
                            </div>

                            {/* Expanded 3D Diorama Models Catalog (renders natively in 3D & as overhead sprites in 2D) */}
                            <div className="pt-2 space-y-2 border-t border-white/[0.08]">
                              <div className="flex items-center justify-between gap-2">
                                <h4 className="font-serif text-[14px] font-semibold text-[#f4efe6] flex items-center gap-1.5">
                                  <Cube weight="duotone" className="w-4 h-4 text-[#dfc088]" />
                                  <span>{L(lang, `3D Diorama Models (${MODEL_3D_CATALOG.length})`, `مدل‌های سه‌بعدی محیط (${MODEL_3D_CATALOG.length})`)}</span>
                                </h4>
                                <button
                                  type="button"
                                  onClick={() => setViewDimension((v) => (v === '3d' ? '2d' : '3d'))}
                                  className="px-2 py-0.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 border border-[#dfc088]/45 text-[10px] font-mono text-[#faf0d7] cursor-pointer whitespace-nowrap"
                                >
                                  {viewDimension === '3d'
                                    ? L(lang, 'Viewing 3D', 'نمای ۳D فعاله')
                                    : L(lang, 'Switch to 3D', 'برو به نمای ۳D')}
                                </button>
                              </div>
                              <div className="grid grid-cols-4 gap-1 text-[10px]">
                                {(
                                  ['all', 'dungeon', 'tavern', 'ships', 'village', 'nature', 'arcane'] as const
                                ).map((cat) => (
                                  <button
                                    key={cat}
                                    type="button"
                                    onClick={() => setModel3dCategory(cat)}
                                    className={cn(
                                      'py-1 rounded capitalize border cursor-pointer transition-colors',
                                      model3dCategory === cat
                                        ? 'bg-[#dfc088]/20 border-[#dfc088]/60 text-[#faf0d7]'
                                        : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                                    )}
                                  >
                                    {translateModelCategory(cat, lang)}
                                  </button>
                                ))}
                              </div>
                              <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
                                {MODEL_3D_CATALOG.filter(
                                  (m) => model3dCategory === 'all' || m.category === model3dCategory
                                ).map((item) => {
                                  const displayItemName = translate3DModelName(item.id, item.name, lang);
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      onClick={() => handleSpawn3DProp(item)}
                                      className="px-2 py-1.5 rounded bg-[#14121e] hover:bg-[#dfc088]/15 border border-white/10 hover:border-[#dfc088]/45 text-start flex items-center justify-between gap-1.5 cursor-pointer transition-colors group"
                                      title={L(
                                        lang,
                                        `Spawn ${displayItemName} (${item.squaresW}x${item.squaresH} sq)`,
                                        `گذاشتن ${displayItemName} (${item.squaresW}×${item.squaresH} خونه)`
                                      )}
                                    >
                                      <span className="text-[11px] text-slate-200 group-hover:text-[#faf0d7] truncate">
                                        {displayItemName}
                                      </span>
                                      <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-white/[0.06] text-[#dfc088] shrink-0">
                                        {item.blueprintCode}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                              <label className="flex items-center justify-center gap-2 border border-dashed border-white/20 hover:border-[#dfc088]/55 rounded-md px-3 py-1.5 cursor-pointer bg-white/[0.02] hover:bg-white/[0.06] text-[11px] text-slate-200 hover:text-[#faf0d7] transition-colors">
                                <UploadSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                                <span>
                                  {custom3dBusy
                                    ? L(lang, 'Uploading .glb…', 'داره آپلود میشه…')
                                    : L(lang, 'Upload Custom .glb 3D Prop', 'آپلود مدل .glb دلخواه')}
                                </span>
                                <input
                                  type="file"
                                  accept=".glb,model/gltf-binary"
                                  disabled={custom3dBusy}
                                  onChange={handleUploadCustomPropGlb}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          </div>
                        )}
                        {sync.roomState.props.filter(
                          (p) => !p.hiddenFromPlayers || effectiveIsGmView
                        ).length > 0 && (
                          <div className="pt-1 space-y-1">
                            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                              {L(lang, `Props on Map (${sync.roomState.props.length})`, `وسایل روی نقشه (${sync.roomState.props.length})`)}
                            </div>
                            <div className="divide-y divide-white/[0.06] border border-white/10 rounded bg-[#14121e]">
                              {sync.roomState.props
                                .filter((p) => !p.hiddenFromPlayers || effectiveIsGmView)
                                .map((prop) => (
                                  <button
                                    key={prop.id}
                                    type="button"
                                    onClick={() => {
                                      handleSelectProp(prop.id);
                                      canvasRef.current?.focusPoint(prop.x, prop.y);
                                    }}
                                    className={cn(
                                      'w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs text-start cursor-pointer transition-colors',
                                      selectedPropId === prop.id
                                        ? 'bg-[#dfc088]/15 text-[#faf0d7]'
                                        : 'text-slate-200 hover:bg-white/[0.04]'
                                    )}
                                  >
                                    <span className="truncate flex items-center gap-1.5">
                                      <span className="truncate">
                                        {prop.model3dId
                                          ? translate3DModelName(prop.model3dId, prop.name, lang)
                                          : prop.name}
                                      </span>
                                      {prop.model3dUrl && (
                                        <span className="text-[9px] font-mono px-1 rounded bg-[#dfc088]/15 text-[#dfc088] shrink-0">
                                          3D
                                        </span>
                                      )}
                                    </span>
                                    <span dir="ltr" className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
                                      {Math.round(prop.width)}×{Math.round(prop.height)}
                                    </span>
                                  </button>
                                ))}
                            </div>
                          </div>
                        )}
                      </section>

                      <section className="space-y-2 pt-3.5 border-t border-white/[0.08]">
                        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                          {L(lang, 'Starter Scenes', 'صحنه‌های آماده')}
                        </h3>
                        <div className="divide-y divide-white/[0.06] border-t border-b border-white/[0.06]">
                          {STARTER_MAP_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => {
                                sync.updateMap({
                                  id: preset.id,
                                  name: preset.name,
                                  imageUrl: preset.imageUrl,
                                  width: preset.width,
                                  height: preset.height,
                                  offsetX: 0,
                                  offsetY: 0,
                                  scale: 1,
                                });
                                setTimeout(() => canvasRef.current?.fitToMap(), 60);
                              }}
                              className={cn(
                                'w-full px-2 py-2.5 text-start text-xs flex items-center justify-between cursor-pointer transition-colors',
                                sync.roomState.map.id === preset.id
                                  ? 'bg-[#dfc088]/14 text-[#faf0d7] font-medium'
                                  : 'text-slate-300 hover:bg-white/[0.04]'
                              )}
                            >
                              <span className="truncate">
                                {translateStarterMapName(preset.id, preset.name, lang)}
                              </span>
                              <span dir="ltr" className="text-[10px] font-mono text-slate-400 tabular-nums">
                                {preset.width}×{preset.height}
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>

                      <section className="space-y-3 pt-3.5 border-t border-white/[0.08] text-xs">
                        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                          {L(lang, 'Tactical Grid', 'خط‌کشی تاکتیکی')}
                        </h3>

                        <div className="grid grid-cols-3 gap-1.5">
                          {(['square', 'hex', 'none'] as const).map((gt) => (
                            <button
                              key={gt}
                              type="button"
                              onClick={() => sync.updateMap({ gridType: gt })}
                              className={cn(
                                'py-1.5 rounded capitalize cursor-pointer border transition-colors',
                                sync.roomState.map.gridType === gt
                                  ? 'bg-[#dfc088]/22 border-[#dfc088]/65 text-[#faf0d7]'
                                  : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                              )}
                            >
                              {gt === 'square'
                                ? L(lang, 'square', 'مربعی')
                                : gt === 'hex'
                                ? L(lang, 'hex', 'شش‌ضلعی')
                                : L(lang, 'none', 'بدون خط')}
                            </button>
                          ))}
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-slate-300">
                            <label htmlFor={`${fieldPrefix}-cell-size`}>
                              {L(lang, 'Cell Size', 'اندازه خونه')}
                            </label>
                            <span dir="ltr" className="font-mono text-[#dfc088] tabular-nums">
                              {sync.roomState.map.gridSizePx}px
                            </span>
                          </div>
                          <input
                            id={`${fieldPrefix}-cell-size`}
                            type="range"
                            min={28}
                            max={140}
                            step={2}
                            value={sync.roomState.map.gridSizePx}
                            onChange={(e) => sync.updateMap({ gridSizePx: Number(e.target.value) })}
                            className="w-full accent-[#dfc088] cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-slate-300">
                            <label htmlFor={`${fieldPrefix}-grid-opacity`}>
                              {L(lang, 'Grid Opacity', 'شفافیت خطوط')}
                            </label>
                            <span dir="ltr" className="font-mono text-[#dfc088] tabular-nums">
                              {Math.round(sync.roomState.map.gridOpacity * 100)}%
                            </span>
                          </div>
                          <input
                            id={`${fieldPrefix}-grid-opacity`}
                            type="range"
                            min={0}
                            max={0.85}
                            step={0.05}
                            value={sync.roomState.map.gridOpacity}
                            onChange={(e) => sync.updateMap({ gridOpacity: Number(e.target.value) })}
                            className="w-full accent-[#dfc088] cursor-pointer"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              sync.updateMap({ snapToGrid: !sync.roomState.map.snapToGrid })
                            }
                            className={cn(
                              'flex-1 py-1.5 rounded border cursor-pointer transition-colors',
                              sync.roomState.map.snapToGrid
                                ? 'bg-emerald-800/35 border-emerald-400/50 text-emerald-100'
                                : 'bg-white/[0.03] border-white/10 text-slate-400'
                            )}
                          >
                            {sync.roomState.map.snapToGrid
                              ? L(lang, 'Snap: On', 'چسبیدن به خونه: روشن')
                              : L(lang, 'Snap: Off', 'چسبیدن به خونه: خاموش')}
                          </button>
                          <select
                            aria-label={L(lang, 'Feet per grid square', 'مقیاس هر خونه')}
                            value={sync.roomState.map.feetPerSquare}
                            onChange={(e) =>
                              sync.updateMap({ feetPerSquare: Number(e.target.value) })
                            }
                            className="bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-200 cursor-pointer"
                          >
                            <option value={5}>{L(lang, '5 ft / sq', '۵ فوت / خونه')}</option>
                            <option value={10}>{L(lang, '10 ft / sq', '۱۰ فوت / خونه')}</option>
                          </select>
                        </div>
                      </section>
                    </>
                  ) : (
                    <section className="space-y-2 text-xs">
                      <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                        {L(lang, 'Scene & Grid', 'صحنه و خط‌کشی')}
                      </h3>
                      <div className="rounded-md bg-white/[0.03] border border-white/10 px-3 py-2.5 space-y-1 text-slate-300">
                        <div className="font-medium text-[#faf6ee]">
                          {translateStarterMapName(sync.roomState.map.id, sync.roomState.map.name, lang)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 capitalize">
                          {sync.roomState.map.gridType === 'none'
                            ? L(lang, 'Grid hidden', 'بدون خط‌کشی')
                            : `${
                                sync.roomState.map.gridType === 'square'
                                  ? L(lang, 'square', 'مربعی')
                                  : L(lang, 'hex', 'شش‌ضلعی')
                              } · ${sync.roomState.map.feetPerSquare} ${L(lang, 'ft/sq', 'فوت/خونه')}`}
                        </div>
                        <p className="text-[11px] text-slate-400 pt-1">
                          {L(
                            lang,
                            'Battlemap scenes and tactical grid settings are managed by the DM.',
                            'تغییر نقشه و تنظیمات خط‌کشی تاکتیکی دست دی‌امه.'
                          )}
                        </p>
                      </div>
                    </section>
                  )}

                  {(effectivePermissions.fog || isGm) && (
                    <section className="space-y-2.5 pt-3.5 border-t border-white/[0.08] text-xs">
                      <div className="flex items-center justify-between">
                        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                          {L(lang, 'Fog of War', 'مه نبرد')}
                        </h3>
                        {effectivePermissions.fog && (
                          <button
                            type="button"
                            onClick={() => sync.toggleFog(!sync.roomState.fogEnabled)}
                            className={cn(
                              'px-2.5 py-1 rounded border cursor-pointer transition-colors',
                              sync.roomState.fogEnabled
                                ? 'bg-purple-800/40 border-purple-400/60 text-purple-100'
                                : 'bg-white/[0.03] border-white/12 text-slate-300'
                            )}
                          >
                            {sync.roomState.fogEnabled
                              ? L(lang, 'Enabled', 'روشن')
                              : L(lang, 'Disabled', 'خاموش')}
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {isGm && (
                          <button
                            type="button"
                            onClick={() => setIsGmView((v) => !v)}
                            className="py-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 cursor-pointer transition-colors"
                          >
                            {effectiveIsGmView
                              ? L(lang, 'Viewing as GM', 'دید دی‌ام')
                              : L(lang, 'Viewing as Player', 'دید بازیکن')}
                          </button>
                        )}
                        {effectivePermissions.fog && (
                          <button
                            type="button"
                            onClick={() => sync.clearFog()}
                            className="py-1.5 rounded bg-rose-900/35 hover:bg-rose-800/50 text-rose-200 cursor-pointer transition-colors"
                          >
                            {L(lang, 'Reset Fog Cover', 'پوشاندن کل مه')}
                          </button>
                        )}
                      </div>

                      {effectivePermissions.fog && (
                        <button
                          type="button"
                          onClick={() => sync.toggleDynamicVision(!sync.roomState.dynamicVision)}
                          className={cn(
                            'w-full py-1.5 px-2.5 rounded border flex items-center justify-between cursor-pointer transition-colors',
                            sync.roomState.dynamicVision
                              ? 'bg-[#dfc088]/16 border-[#dfc088]/55 text-[#faf0d7]'
                              : 'bg-white/[0.03] border-white/12 text-slate-300'
                          )}
                        >
                          <span className="flex items-center gap-1.5">
                            <Wall weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                            <span>{L(lang, 'Dynamic Token Line-of-Sight', 'دید خطی خودکار مهره‌ها')}</span>
                          </span>
                          <span className="font-mono text-[11px]">
                            {sync.roomState.dynamicVision
                              ? L(lang, 'ON', 'روشن')
                              : L(lang, 'OFF', 'خاموش')}
                          </span>
                        </button>
                      )}
                    </section>
                  )}

                  {/* Bottom Section: Dedicated Import Map (Image, UVTT .dd2vtt/.uvtt, JSON, or Image URL) */}
                  <section
                    id="import-map-section"
                    className="space-y-2.5 pt-3.5 border-t border-white/[0.08] text-xs"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                        {L(lang, 'Import Map', 'ایمپورت نقشه')}
                      </h3>
                      <span dir="ltr" className="text-[10px] font-mono text-slate-400">
                        PNG · WebP · UVTT · URL
                      </span>
                    </div>

                    {effectivePermissions.map ? (
                      <div className="space-y-2">
                        <input
                          id={`${fieldPrefix}-import-map-name`}
                          aria-label={L(lang, 'Imported map title (optional)', 'نام نقشه (اختیاری)')}
                          type="text"
                          value={importMapNameInput}
                          onChange={(e) => setImportMapNameInput(e.target.value)}
                          placeholder={L(lang, 'Map title (optional)', 'اسم نقشه (اختیاری)')}
                          className="w-full bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500"
                        />

                        <label className="flex items-center justify-center gap-2 border border-dashed border-white/25 hover:border-[#dfc088]/70 rounded-md px-3 py-2 cursor-pointer bg-white/[0.02] hover:bg-white/[0.06] text-slate-100 transition-colors">
                          <UploadSimple weight="duotone" className="w-4 h-4 text-[#dfc088] shrink-0" />
                          <span className="truncate font-medium">
                            {importMapBusy
                              ? L(lang, 'Importing map…', 'در حال ایمپورت نقشه…')
                              : L(
                                  lang,
                                  'Import File (Image, .dd2vtt, .uvtt, .json)',
                                  'ایمپورت فایل (عکس، .dd2vtt، .uvtt یا JSON)'
                                )}
                          </span>
                          <input
                            type="file"
                            accept="image/*,.dd2vtt,.uvtt,.json,application/json"
                            disabled={importMapBusy}
                            onChange={handleImportMapFile}
                            className="hidden"
                          />
                        </label>

                        <form onSubmit={handleImportMapUrlSubmit} className="flex gap-1.5">
                          <input
                            id={`${fieldPrefix}-import-map-url`}
                            aria-label={L(lang, 'Battlemap image URL', 'لینک عکس نقشه')}
                            dir="ltr"
                            type="url"
                            value={importMapUrlInput}
                            onChange={(e) => setImportMapUrlInput(e.target.value)}
                            placeholder="https://.../battlemap.webp"
                            className="flex-1 min-w-0 bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-100 font-mono text-[11px] placeholder:text-slate-500"
                          />
                          <button
                            type="submit"
                            disabled={importMapBusy || !importMapUrlInput.trim()}
                            className="px-3 py-1.5 rounded bg-[#dfc088]/20 hover:bg-[#dfc088]/30 border border-[#dfc088]/50 text-[#faf0d7] font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0"
                          >
                            {L(lang, 'Import', 'ایمپورت')}
                          </button>
                        </form>

                        {importMapFeedback && (
                          <p
                            className={cn(
                              'text-[11px] rounded px-2.5 py-1.5 border',
                              importMapFeedback.tone === 'error'
                                ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                                : 'bg-emerald-950/45 border-emerald-500/35 text-emerald-200'
                            )}
                          >
                            {importMapFeedback.text}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400">
                        {L(
                          lang,
                          'Only the DM (or players granted map permission) can import a battlemap.',
                          'فقط دی‌ام (یا بازیکنی که اجازه تغییر نقشه داشته باشد) می‌تواند نقشه ایمپورت کند.'
                        )}
                      </p>
                    )}
                  </section>
                </>
              )}

              {/* TAB 3: CHAT, WHISPERS, HANDOUTS & CLOUD CAMPAIGNS */}
              {activeTab === 'comms' && (
                <TableCommsPanel
                  roomState={sync.roomState}
                  participants={voice.effectiveVoiceParticipants}
                  localPeerId={profile.peerId}
                  localPeerName={profile.name}
                  localPeerColor={profile.color}
                  isGm={isGm}
                  soundEnabled={soundEnabled}
                  onSendChat={sync.sendChatMessage}
                  onUpsertHandout={sync.upsertHandout}
                  onDeleteHandout={sync.deleteHandout}
                  onPresentHandout={setPresentedHandout}
                  onImportSnapshot={sync.importRoomSnapshot}
                />
              )}

              {/* TAB 4: VOICE CHAT, PARTY & SHARED DICE FEED */}
              {activeTab === 'voice' && (
                <>
                  <PartyInvitePanel
                    party={sync.party}
                    isHostDm={sync.isHostDm}
                    isGm={isGm}
                    partyBusy={sync.partyBusy}
                    partyError={sync.partyError}
                    localPeerId={profile.peerId}
                    localName={profile.name}
                    participants={voice.effectiveVoiceParticipants}
                    playerPermissionsMap={sync.roomState.playerPermissions || {}}
                    initialJoinCode={initialPartyCode}
                    onCreateParty={handleCreateParty}
                    onJoinPartyByCode={handleJoinPartyByCode}
                    onToggleLock={(locked) =>
                      sync.togglePartyLock(locked, voice.firebaseUser?.uid || null)
                    }
                    onRotateCode={() => sync.rotatePartyCode()}
                    onKickMember={(targetPeerId) =>
                      sync.kickPartyMember(targetPeerId, voice.firebaseUser?.uid || null)
                    }
                    onSetPlayerPermissions={sync.setPlayerPermissions}
                    onCopyInviteLink={handleCopyInviteLink}
                    onDismissError={() => sync.setPartyError(null)}
                  />

                  <VoiceStudioPanel
                    localPeerId={profile.peerId}
                    participants={voice.effectiveVoiceParticipants}
                    voiceJoined={voice.voiceJoined}
                    testMicActive={voice.testMicActive}
                    micMuted={voice.micMuted}
                    rawMuted={voice.rawMuted}
                    deafened={voice.deafened}
                    pttEnabled={voice.pttEnabled}
                    pttKey={voice.pttKey}
                    pttHeld={voice.pttHeld}
                    voiceChannel={voice.voiceChannel}
                    codecPreset={voice.codecPreset}
                    micGainPercent={voice.micGainPercent}
                    noiseGateEnabled={voice.noiseGateEnabled}
                    noiseGateThresholdDb={voice.noiseGateThresholdDb}
                    gateOpen={voice.gateOpen}
                    spatialAudioEnabled={voice.spatialAudioEnabled}
                    isSpeaking={voice.isSpeaking}
                    micLevel={voice.micLevel}
                    remoteSpeaking={voice.remoteSpeaking}
                    voiceError={voice.voiceError}
                    engineMode={voice.engineMode}
                    iceProvider={voice.iceProvider}
                    turnActive={voice.turnActive}
                    syncRuntime={sync.capabilities.runtime}
                    cloudflareActors={sync.capabilities.cloudflareActors}
                    peerVolumes={voice.peerVolumes}
                    mutedPeers={voice.mutedPeers}
                    peerTelemetry={voice.peerTelemetry}
                    inputDevices={voice.inputDevices}
                    outputDevices={voice.outputDevices}
                    selectedInputId={voice.selectedInputId}
                    selectedOutputId={voice.selectedOutputId}
                    firebaseUser={
                      voice.firebaseUser
                        ? {
                            displayName: voice.firebaseUser.displayName,
                            email: voice.firebaseUser.email,
                          }
                        : null
                    }
                    firebaseAuthBusy={voice.firebaseAuthBusy}
                    usingFirestoreSignaling={voice.usingFirestoreSignaling}
                    lastSoundboardBanner={soundboardBanner}
                    onJoinVoice={() => voice.joinVoice()}
                    onLeaveVoice={() => voice.leaveVoice()}
                    onToggleMicTest={() => voice.toggleMicTest()}
                    onToggleMicMute={() => voice.setMicMuted(!voice.rawMuted)}
                    onToggleDeafen={() => voice.setDeafened(!voice.deafened)}
                    onTogglePtt={() => voice.setPttEnabled(!voice.pttEnabled)}
                    onChangePttKey={(key) => voice.setPttKey(key)}
                    onPttHoldChange={(held) => voice.setPttHeld(held)}
                    onSwitchChannel={(ch) => voice.switchVoiceChannel(ch)}
                    onChangeCodecPreset={(preset) => voice.setCodecPreset(preset)}
                    onChangeMicGain={(percent) => voice.setMicGainPercent(percent)}
                    onToggleNoiseGate={() => voice.setNoiseGateEnabled(!voice.noiseGateEnabled)}
                    onChangeNoiseGateThreshold={(db) => voice.setNoiseGateThresholdDb(db)}
                    onToggleSpatialAudio={() => voice.setSpatialAudioEnabled(!voice.spatialAudioEnabled)}
                    onSetPeerVolume={(peerId, vol) => voice.setPeerVolume(peerId, vol)}
                    onTogglePeerMute={(peerId) => voice.togglePeerLocalMute(peerId)}
                    onSelectInputDevice={(id) => voice.switchInputDevice(id)}
                    onSelectOutputDevice={(id) => voice.switchOutputDevice(id)}
                    onTriggerSoundboard={(cueId) => voice.triggerSoundboardCue(cueId)}
                    onSignInGoogle={() => voice.signInCloudVoice()}
                    onSignOutGoogle={() => voice.signOutCloudVoice()}
                  />

                  {/* Synchronized Party Soundscape & Ambience */}
                  <section className="space-y-2.5 pt-3.5 border-t border-white/[0.08] text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6] flex items-center gap-1.5">
                        <MusicNotes weight="duotone" className="w-4 h-4 text-[#dfc088]" />
                        <span>{L(lang, 'Party Soundscape', 'آهنگ و صدای محیط گروه')}</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => setLocalAmbientMuted((v) => !v)}
                        className={cn(
                          'px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer transition-colors',
                          localAmbientMuted
                            ? 'bg-rose-950/45 border-rose-400/45 text-rose-200'
                            : 'bg-white/[0.05] border-white/12 text-slate-200 hover:text-white'
                        )}
                        title={L(lang, 'Mute ambient soundscape locally', 'بی‌صدا کردن آهنگ محیط برای خودت')}
                      >
                        {localAmbientMuted ? (
                          <SpeakerSimpleSlash className="w-3.5 h-3.5" />
                        ) : (
                          <SpeakerSimpleHigh className="w-3.5 h-3.5 text-[#dfc088]" />
                        )}
                        <span>
                          {localAmbientMuted ? L(lang, 'Muted', 'بی‌صدا') : L(lang, 'Listening', 'در حال پخش')}
                        </span>
                      </button>
                    </div>

                    {isGm ? (
                      <div className="space-y-2 rounded-md bg-[#14121e] border border-white/10 p-2.5">
                        <div className="grid grid-cols-2 gap-1.5">
                          {AMBIENT_MOOD_PRESETS.map((preset) => {
                            const active = sync.roomState.soundscape.mood === preset.id;
                            const trMood = translateAmbientMood(
                              preset.id as TableSoundscapeMood,
                              preset.label,
                              preset.caption,
                              lang
                            );
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() =>
                                  sync.updateSoundscape({
                                    ...sync.roomState.soundscape,
                                    mood: preset.id as TableSoundscapeMood,
                                    playing: preset.id !== 'silence',
                                    updatedBy: profile.name,
                                    updatedAt: Date.now(),
                                  })
                                }
                                className={cn(
                                  'px-2 py-1.5 rounded border text-start cursor-pointer transition-colors',
                                  active
                                    ? 'bg-[#dfc088]/20 border-[#dfc088]/65 text-[#faf0d7]'
                                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                                )}
                              >
                                <div className="text-[11px] font-medium truncate">
                                  {trMood.label}
                                </div>
                                <div className="text-[9px] text-slate-400 truncate">
                                  {trMood.caption}
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={sync.roomState.soundscape.mood === 'silence'}
                            onClick={() =>
                              sync.updateSoundscape({
                                ...sync.roomState.soundscape,
                                playing: !sync.roomState.soundscape.playing,
                                updatedBy: profile.name,
                                updatedAt: Date.now(),
                              })
                            }
                            className="px-2.5 py-1 rounded bg-[#dfc088]/20 hover:bg-[#dfc088]/32 border border-[#dfc088]/50 text-[#faf0d7] flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            {sync.roomState.soundscape.playing ? (
                              <Pause weight="fill" className="w-3 h-3" />
                            ) : (
                              <Play weight="fill" className="w-3 h-3" />
                            )}
                            <span>
                              {sync.roomState.soundscape.playing
                                ? L(lang, 'Pause', 'توقف')
                                : L(lang, 'Play', 'پخش')}
                            </span>
                          </button>
                          <label className="flex-1 flex items-center gap-2 text-[11px] font-mono text-slate-300 tabular-nums">
                            <span dir="ltr">
                              {Math.round(sync.roomState.soundscape.volume * 100)}%
                            </span>
                            <input
                              type="range"
                              min={0.05}
                              max={1}
                              step={0.05}
                              value={sync.roomState.soundscape.volume}
                              onChange={(e) =>
                                sync.updateSoundscape({
                                  ...sync.roomState.soundscape,
                                  volume: Number(e.target.value),
                                  updatedBy: profile.name,
                                  updatedAt: Date.now(),
                                })
                              }
                              className="w-full accent-[#dfc088] cursor-pointer"
                              aria-label={L(lang, 'Party soundscape master volume', 'میزان صدای محیط گروه')}
                            />
                          </label>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded bg-[#14121e] border border-white/10 px-2.5 py-2 text-[11px] text-slate-300 flex items-center justify-between">
                        <span>
                          {L(lang, 'Scene Audio:', 'صدای صحنه:')}{' '}
                          <strong className="text-[#f5e3be]">
                            {(() => {
                              const found = AMBIENT_MOOD_PRESETS.find(
                                (m) => m.id === sync.roomState.soundscape.mood
                              );
                              return found
                                ? translateAmbientMood(
                                    found.id as TableSoundscapeMood,
                                    found.label,
                                    found.caption,
                                    lang
                                  ).label
                                : L(lang, 'Silence', 'سکوت');
                            })()}
                          </strong>
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {sync.roomState.soundscape.playing
                            ? L(lang, 'Live', 'پخش زنده')
                            : L(lang, 'Paused', 'متوقف')}
                        </span>
                      </div>
                    )}
                  </section>

                  {/* Room & Identity Settings */}
                  <section className="space-y-3 pt-3.5 border-t border-white/[0.08] text-xs">
                    <div className="flex items-baseline justify-between">
                      <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                        {L(lang, 'Room & Identity', 'اتاق و مشخصات')}
                      </h3>
                      <span dir="ltr" className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {sync.status === 'connected'
                          ? sync.capabilities.runtime === 'cloudflare-workers'
                            ? `Cloudflare${sync.rttMs ? ` · ${sync.rttMs}ms` : ''}`
                            : `WebSocket${sync.rttMs ? ` · ${sync.rttMs}ms` : ''}`
                          : sync.status === 'connecting'
                          ? L(lang, 'Connecting', 'در حال اتصال')
                          : L(lang, 'Local Sync', 'ذخیره محلی')}
                      </span>
                    </div>

                    <form onSubmit={handleJoinRoomSubmit} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor={`${fieldPrefix}-room-slug`} className="block text-[11px] text-slate-400">
                          {L(lang, 'Room Slug', 'اسم اتاق')}
                        </label>
                        <button
                          type="button"
                          onClick={handleStartNewPrivateRoom}
                          className="text-[10px] font-medium text-[#dfc088] hover:text-[#faf0d7] cursor-pointer transition-colors"
                        >
                          {L(lang, '+ New Private Room', '+ اتاق شخصی جدید')}
                        </button>
                      </div>
                      <div className="flex gap-1.5">
                        <input
                          id={`${fieldPrefix}-room-slug`}
                          aria-label={L(lang, 'Room slug', 'اسم اتاق')}
                          dir="ltr"
                          type="text"
                          value={roomInput}
                          onChange={(e) => setRoomInput(e.target.value)}
                          placeholder="my-campaign-table"
                          className="flex-1 bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/16 text-white font-medium cursor-pointer transition-colors"
                        >
                          {L(lang, 'Join', 'برو داخل')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyInviteLink()}
                          className="px-2.5 py-1.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 text-[#f5e3be] flex items-center gap-1 cursor-pointer transition-colors"
                          title={L(lang, 'Copy invite link', 'کپی لینک دعوت')}
                          aria-label={L(lang, 'Copy room invite link', 'کپی لینک دعوت اتاق')}
                        >
                          {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </form>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor={`${fieldPrefix}-peer-name`} className="block text-[11px] text-slate-400 mb-1">
                          {L(lang, 'Display Name', 'اسم نمایشی')}
                        </label>
                        <input
                          id={`${fieldPrefix}-peer-name`}
                          aria-label={L(lang, 'Display name', 'اسم نمایشی')}
                          type="text"
                          value={profile.name}
                          onChange={(e) => updateProfile({ name: e.target.value })}
                          placeholder="Tav"
                          className="w-full bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-100"
                        />
                      </div>
                      <div>
                        <label htmlFor={`${fieldPrefix}-peer-role`} className="block text-[11px] text-slate-400 mb-1">
                          {L(lang, 'Table Role', 'نقش سر میز')}{' '}
                          {!sync.canClaimGm ? L(lang, '(Host Locked)', '(قفل‌شده)') : ''}
                        </label>
                        <select
                          id={`${fieldPrefix}-peer-role`}
                          disabled={!sync.canClaimGm}
                          value={profile.role}
                          onChange={(e) => {
                            if (!sync.canClaimGm) return;
                            const role = e.target.value === 'player' ? 'player' : 'gm';
                            updateProfile({ role });
                            setIsGmView(role === 'gm');
                          }}
                          className="w-full bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          <option value="gm">{L(lang, 'Game Master', 'دی‌ام (استاد بازی)')}</option>
                          <option value="player">{L(lang, 'Player', 'بازیکن')}</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor={`${fieldPrefix}-custom-ws`} className="block text-[11px] text-slate-400 mb-1">
                        {L(lang, 'Custom Sync Endpoint (Optional)', 'سرور سینک دلخواه (اختیاری)')}
                      </label>
                      <input
                        id={`${fieldPrefix}-custom-ws`}
                        aria-label={L(lang, 'Custom sync endpoint URL', 'آدرس سرور سینک دلخواه')}
                        dir="ltr"
                        type="url"
                        value={profile.customWsUrl}
                        onChange={(e) => updateProfile({ customWsUrl: e.target.value })}
                        placeholder="wss://worker.example.workers.dev"
                        className="w-full bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-[11px] text-slate-300 font-mono"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
                      <span dir="ltr" className="font-mono">
                        {sync.capabilities.assetStore} ·{' '}
                        {voice.turnActive || sync.capabilities.turnConfigured
                          ? 'TURN Relay'
                          : 'STUN P2P'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleExportRoomSnapshot}
                          className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center gap-1 cursor-pointer transition-colors"
                          title={L(lang, 'Export room JSON backup', 'ذخیره فایل پشتیبان اتاق')}
                        >
                          <DownloadSimple className="w-3 h-3" />
                          <span>{L(lang, 'Export', 'خروجی فایل')}</span>
                        </button>
                        {effectivePermissions.map && (
                          <label className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center gap-1 cursor-pointer transition-colors">
                            <UploadSimple className="w-3 h-3" />
                            <span>{L(lang, 'Import', 'بارگذاری فایل')}</span>
                            <input
                              type="file"
                              accept="application/json,.json"
                              onChange={handleImportRoomSnapshot}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  </section>

                  {/* Shared Dice Log */}
                  <section className="space-y-2 pt-3.5 border-t border-white/[0.08]">
                    <div className="flex items-baseline justify-between">
                      <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                        {L(lang, 'Table Dice Log', 'تاس‌های اخیر میز')}
                      </h3>
                      <button
                        type="button"
                        onClick={onOpenDiceMode}
                        className="text-[11px] text-[#dfc088] hover:text-[#f5e3be] cursor-pointer"
                      >
                        {L(lang, 'Open 3D Dice', 'باز کردن تاس سه‌بعدی')}
                      </button>
                    </div>

                    {sync.roomState.recentRolls.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        {L(
                          lang,
                          'Roll below or switch to Arcane Dice to share rolls with the party.',
                          'از پایین تاس بنداز یا برو بخش تاس سه‌بعدی تا بقیه هم تاس‌هاتو ببینن.'
                        )}
                      </p>
                    ) : (
                      <div className="divide-y divide-white/[0.06]">
                        {sync.roomState.recentRolls.slice(0, 8).map((r) => {
                          const canApplyRecipient = Boolean(
                            r.targetTokenId || targetToken || selectedToken
                          );
                          return (
                            <div
                              key={r.id}
                              className="py-2 flex flex-col gap-1 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-medium text-slate-200 truncate flex items-center gap-1.5">
                                    <span className="truncate">
                                      {r.senderName} · {translateCheckLabel(r.checkLabel, lang)}
                                    </span>
                                    {r.attackOutcome && (
                                      <span
                                        className={cn(
                                          'px-1.5 py-0.2 rounded text-[9px] font-bold uppercase shrink-0',
                                          r.attackOutcome === 'crit_hit' || r.attackOutcome === 'hit'
                                            ? 'bg-emerald-500/25 text-emerald-200'
                                            : 'bg-rose-500/20 text-rose-200'
                                        )}
                                      >
                                        {r.attackOutcome === 'crit_hit'
                                          ? 'CRIT HIT'
                                          : r.attackOutcome === 'hit'
                                          ? `HIT${r.targetAc ? ` AC ${r.targetAc}` : ''}`
                                          : r.attackOutcome === 'crit_miss'
                                          ? 'FUMBLE'
                                          : `MISS${r.targetAc ? ` AC ${r.targetAc}` : ''}`}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-400 truncate tabular-nums">
                                    <span dir="ltr" className="inline-block">
                                      {translateRollNotation(r.notation, lang)} [{r.rolls.join(', ')}]
                                    </span>
                                    {r.targetName && (
                                      <span className="ms-1.5 text-slate-500">→ {r.targetName}</span>
                                    )}
                                  </div>
                                </div>
                                <span
                                  dir="ltr"
                                  className={cn(
                                    'font-serif text-xl font-bold tabular-nums shrink-0',
                                    r.isCriticalSuccess
                                      ? 'text-amber-300'
                                      : r.isCriticalFailure
                                      ? 'text-rose-400'
                                      : 'text-[#faf6ee]'
                                  )}
                                >
                                  {r.total}
                                </span>
                              </div>
                              {canApplyRecipient && r.total > 0 && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      applyRollHpToToken(
                                        r.suggestedDamage ?? r.total,
                                        'damage',
                                        r.targetTokenId
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-rose-950/45 hover:bg-rose-900/65 border border-rose-400/35 text-[10px] text-rose-200 cursor-pointer"
                                  >
                                    -{r.suggestedDamage ?? r.total} {L(lang, 'Dmg', 'دمیج')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      applyRollHpToToken(
                                        r.suggestedDamage ?? r.total,
                                        'half',
                                        r.targetTokenId
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-amber-950/40 hover:bg-amber-900/60 border border-amber-400/30 text-[10px] text-amber-200 cursor-pointer"
                                  >
                                    ½
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      applyRollHpToToken(
                                        r.suggestedDamage ?? r.total,
                                        'heal',
                                        r.targetTokenId
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-emerald-950/40 hover:bg-emerald-900/60 border border-emerald-400/35 text-[10px] text-emerald-200 cursor-pointer"
                                  >
                                    +{r.suggestedDamage ?? r.total} {L(lang, 'Heal', 'درمان')}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          </aside>
        )}

        {/* Bottom Canvas Telemetry & Quick-Dice Bar (dashersw/liquid-glass-js WebGL Surface) */}
        <LiquidGlassSurface
          borderRadius={8}
          tintOpacity={0.40}
          className={cn(
            'absolute start-3 sm:start-4 bottom-3 z-20 px-2.5 py-1.5 flex items-center gap-2 text-xs max-w-[calc(100vw-24px)] overflow-x-auto hide-scrollbar',
            drawerOpen && 'sm:max-w-[calc(100vw-384px)]'
          )}
        >
          <div className="flex items-center rounded border border-white/15 bg-[#12101c] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundFx.click(soundEnabled);
                setViewDimension('2d');
              }}
              aria-pressed={viewDimension === '2d'}
              className={cn(
                'px-2 py-0.5 rounded text-[11px] font-mono flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap',
                viewDimension === '2d'
                  ? 'bg-[#dfc088] text-[#090810] font-semibold'
                  : 'text-slate-300 hover:text-white'
              )}
              title={L(lang, '2D Tactical Grid View', 'نمای تاکتیکی ۲D')}
            >
              <MapTrifold weight="duotone" className="w-3.5 h-3.5" />
              <span>2D</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundFx.click(soundEnabled);
                setViewDimension('3d');
              }}
              aria-pressed={viewDimension === '3d'}
              className={cn(
                'px-2 py-0.5 rounded text-[11px] font-mono flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap',
                viewDimension === '3d'
                  ? 'bg-[#dfc088] text-[#090810] font-semibold'
                  : 'text-slate-300 hover:text-white'
              )}
              title={L(lang, '3D Diorama Tabletop View', 'نمای سه‌بعدی ۳D')}
            >
              <Cube weight="duotone" className="w-3.5 h-3.5" />
              <span>3D</span>
            </button>
          </div>

          <span aria-hidden="true" className="w-px h-4 bg-white/15 shrink-0" />

          <div className="flex items-center gap-1 shrink-0" dir="ltr">
            <button
              type="button"
              onClick={() => canvasRef.current?.zoomBy(0.85)}
              className="p-1 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer transition-colors"
              title={L(lang, 'Zoom Out', 'کوچیک‌نمایی')}
              aria-label={L(lang, 'Zoom Out', 'کوچیک‌نمایی')}
            >
              <MagnifyingGlassMinus className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[11px] text-[#f5e3be] tabular-nums w-10 text-center">
              {zoomPercent}%
            </span>
            <button
              type="button"
              onClick={() => canvasRef.current?.zoomBy(1.18)}
              className="p-1 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer transition-colors"
              title={L(lang, 'Zoom In', 'بزرگ‌نمایی')}
              aria-label={L(lang, 'Zoom In', 'بزرگ‌نمایی')}
            >
              <MagnifyingGlassPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          <span aria-hidden="true" className="w-px h-4 bg-white/15 shrink-0" />

          <button
            type="button"
            disabled={sync.roomState.map.gridType === 'none'}
            onClick={() =>
              setSnapOverride((prev) => {
                if (prev === 'free') return 'snap';
                if (prev === 'snap') return 'free';
                return sync.roomState.map.snapToGrid ? 'free' : 'snap';
              })
            }
            title={L(
              lang,
              'Toggle Free Move vs Grid Snap (or hold Shift while dragging, right-drag to pan)',
              'تغییر بین حرکت آزاد و چسبیدن به خونه (با نگه داشتن Shift هم می‌شه)'
            )}
            className={cn(
              'px-2 py-0.5 rounded border flex items-center gap-1 text-[11px] whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-65 disabled:cursor-default',
              !effectiveSnap
                ? 'bg-[#dfc088]/20 border-[#dfc088]/55 text-[#faf0d7]'
                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/12 text-slate-200'
            )}
          >
            {!effectiveSnap ? (
              <ArrowsOutCardinal weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
            ) : (
              <Magnet weight="duotone" className="w-3.5 h-3.5 text-emerald-300" />
            )}
            <span>
              {!effectiveSnap ? L(lang, 'Free Move', 'حرکت آزاد') : L(lang, 'Grid Snap', 'چسبیده به خونه')}
            </span>
          </button>

          <span aria-hidden="true" className="w-px h-4 bg-white/15 shrink-0" />

          <div className="hidden sm:flex items-center gap-1.5 font-mono text-[11px] text-slate-300 tabular-nums shrink-0">
            <Compass weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
            {cursorCoords ? (
              <span dir="ltr">{`${cursorCoords.x}, ${cursorCoords.y}`}</span>
            ) : (
              <span>{L(lang, 'Table', 'روی میز')}</span>
            )}
          </div>

          <span aria-hidden="true" className="hidden sm:block w-px h-4 bg-white/15 shrink-0" />

          <div className="flex items-center gap-1 shrink-0" dir="ltr">
            <DiceFive weight="duotone" className="w-3.5 h-3.5 text-[#dfc088] me-0.5" />
            {QUICK_ROLL_DICE.map((die) => (
              <button
                key={die}
                type="button"
                onClick={() => handleQuickTableRoll(die)}
                className="px-2 py-0.5 rounded bg-white/[0.06] hover:bg-[#dfc088]/22 border border-white/10 hover:border-[#dfc088]/55 text-[11px] font-mono text-slate-200 hover:text-[#faf0d7] cursor-pointer transition-colors whitespace-nowrap"
              >
                {die}
              </button>
            ))}
          </div>

          {sync.roomState.recentRolls[0] && (
            <>
              <span aria-hidden="true" className="w-px h-4 bg-white/15 shrink-0" />
              <span className="font-sans text-[11px] text-slate-200 whitespace-nowrap shrink-0 tabular-nums">
                {sync.roomState.recentRolls[0].senderName}:{' '}
                <strong dir="ltr" className="text-[#f5e3be] font-mono">
                  {sync.roomState.recentRolls[0].total}
                </strong>
              </span>
            </>
          )}
        </LiquidGlassSurface>

        {/* Compact Floating Miniature Physics Roll Result Strip */}
        {activeTableRollBanner && (
          <div
            role="status"
            dir={isFa ? 'rtl' : 'ltr'}
            className="absolute bottom-14 start-1/2 -translate-x-1/2 z-20 pointer-events-auto flex flex-wrap items-center justify-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0c0a14]/95 border border-[#dfc088]/40 shadow-[0_12px_32px_rgba(0,0,0,0.72)] text-xs max-w-[92vw]"
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: activeTableRollBanner.senderColor || '#dfc088' }}
            />
            <span className="text-slate-200 font-medium truncate max-w-[130px]">
              {activeTableRollBanner.senderName}
            </span>
            <span className="text-slate-400 truncate max-w-[130px]">
              {translateCheckLabel(activeTableRollBanner.checkLabel, lang)}
            </span>
            {activeTableRollBanner.attackOutcome && (
              <span
                className={cn(
                  'px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0',
                  activeTableRollBanner.attackOutcome === 'crit_hit' ||
                    activeTableRollBanner.attackOutcome === 'hit'
                    ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/45'
                    : 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                )}
              >
                {activeTableRollBanner.attackOutcome === 'crit_hit'
                  ? L(lang, 'CRIT HIT!', 'ضربه‌ی مهلک!')
                  : activeTableRollBanner.attackOutcome === 'hit'
                  ? L(
                      lang,
                      `HIT vs AC ${activeTableRollBanner.targetAc ?? ''}`,
                      `اصابت (زره ${activeTableRollBanner.targetAc ?? ''})`
                    )
                  : activeTableRollBanner.attackOutcome === 'crit_miss'
                  ? L(lang, 'FUMBLE', 'خطای کامل')
                  : L(
                      lang,
                      `MISS vs AC ${activeTableRollBanner.targetAc ?? ''}`,
                      `خطا (زره ${activeTableRollBanner.targetAc ?? ''})`
                    )}
              </span>
            )}
            <span dir="ltr" className="font-mono text-[11px] text-slate-300 shrink-0 tabular-nums">
              {translateRollNotation(activeTableRollBanner.notation, lang)} [
              {activeTableRollBanner.rolls.join(', ')}]
            </span>
            <strong
              dir="ltr"
              className={cn(
                'font-serif text-lg font-bold leading-none tabular-nums shrink-0',
                activeTableRollBanner.isCriticalSuccess
                  ? 'text-amber-300'
                  : activeTableRollBanner.isCriticalFailure
                  ? 'text-rose-400'
                  : 'text-[#faf6ee]'
              )}
            >
              {activeTableRollBanner.total}
            </strong>
            {(targetToken || selectedToken || activeTableRollBanner.targetTokenId) &&
              activeTableRollBanner.total > 0 && (
                <div className="flex items-center gap-1 ps-1.5 border-s border-white/15">
                  <button
                    type="button"
                    onClick={() =>
                      applyRollHpToToken(
                        activeTableRollBanner.suggestedDamage ?? activeTableRollBanner.total,
                        'damage',
                        activeTableRollBanner.targetTokenId
                      )
                    }
                    className="px-2 py-0.5 rounded-full bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/45 text-[10px] font-semibold text-rose-100 cursor-pointer"
                  >
                    -{activeTableRollBanner.suggestedDamage ?? activeTableRollBanner.total}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyRollHpToToken(
                        activeTableRollBanner.suggestedDamage ?? activeTableRollBanner.total,
                        'half',
                        activeTableRollBanner.targetTokenId
                      )
                    }
                    className="px-1.5 py-0.5 rounded-full bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-[10px] font-semibold text-amber-100 cursor-pointer"
                  >
                    ½
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyRollHpToToken(
                        activeTableRollBanner.suggestedDamage ?? activeTableRollBanner.total,
                        'heal',
                        activeTableRollBanner.targetTokenId
                      )
                    }
                    className="px-2 py-0.5 rounded-full bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/45 text-[10px] font-semibold text-emerald-100 cursor-pointer"
                  >
                    +{activeTableRollBanner.suggestedDamage ?? activeTableRollBanner.total}
                  </button>
                </div>
              )}
            <button
              type="button"
              onClick={dismissTableDiceBanner}
              aria-label={L(lang, 'Clear tabletop dice', 'پاک کردن تاس‌های روی میز')}
              title={L(lang, 'Clear tabletop dice', 'پاک کردن تاس‌های روی میز')}
              className="p-0.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Automatic Concentration Check Prompt */}
        {concentrationPrompt && (
          <div
            role="alert"
            dir={isFa ? 'rtl' : 'ltr'}
            className="fixed bottom-24 start-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-4 py-2 rounded-xl bg-[#131020]/96 border border-amber-400/55 shadow-[0_14px_38px_rgba(0,0,0,0.75)] text-xs"
          >
            <ShieldWarning weight="duotone" className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="text-slate-100">
              {L(
                lang,
                `${concentrationPrompt.tokenName} took damage while Concentrating — DC ${concentrationPrompt.dc} CON Save`,
                `${concentrationPrompt.tokenName} حین تمرکز ضربه خورد — تاس بنیه با سختی ${concentrationPrompt.dc}`
              )}
            </span>
            <button
              type="button"
              onClick={handleRollConcentrationSave}
              className="px-2.5 py-1 rounded-lg bg-[#dfc088] hover:bg-[#ebcf9b] text-[#090810] font-semibold text-[11px] cursor-pointer"
            >
              {L(lang, 'Roll Save', 'تاس تمرکز')}
            </button>
            <button
              type="button"
              onClick={() => setConcentrationPrompt(null)}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
              aria-label={L(lang, 'Dismiss', 'بستن')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Presented Handout / Item Card Full Modal */}
        {presentedHandout && (
          <div
            role="dialog"
            aria-modal="true"
            dir={isFa ? 'rtl' : 'ltr'}
            onClick={() => setPresentedHandout(null)}
            className="fixed inset-0 z-50 bg-black/82 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-[#100e18] border border-[#dfc088]/45 shadow-[0_28px_80px_rgba(0,0,0,0.85)] overflow-hidden"
            >
              {presentedHandout.imageUrl && (
                <div className="w-full max-h-60 overflow-hidden bg-[#090810] border-b border-white/10">
                  <img
                    src={presentedHandout.imageUrl}
                    alt={presentedHandout.title}
                    className="w-full h-56 object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
              )}
              <div className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#dfc088]">
                      {presentedHandout.rarity} · {presentedHandout.category}
                    </div>
                    <h3 className="font-serif text-2xl font-bold text-[#faf6ee] leading-tight mt-0.5">
                      {presentedHandout.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPresentedHandout(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                    aria-label={L(lang, 'Close card', 'بستن کارت')}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {presentedHandout.description && (
                  <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                    {presentedHandout.description}
                  </p>
                )}
                <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    {L(lang, `Shared by ${presentedHandout.createdBy}`, `ارسال از ${presentedHandout.createdBy}`)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPresentedHandout(null)}
                    className="px-3 py-1 rounded-lg bg-[#dfc088] text-[#090810] font-semibold text-xs cursor-pointer"
                  >
                    {L(lang, 'Close', 'بستن')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </LiquidGlassBackdropProvider>
  );
}
