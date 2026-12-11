import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsOutCardinal,
  ArrowsOutSimple,
  Broadcast,
  Camera,
  Check,
  Compass,
  Copy,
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
  MusicNotes,
  Pause,
  PencilSimple,
  PhoneDisconnect,
  Play,
  Plus,
  Ruler,
  ShieldCheck,
  SidebarSimple,
  SignIn,
  SpeakerSimpleHigh,
  SpeakerSimpleSlash,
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
  getPropBlueprintImageUrl,
  MODEL_3D_CATALOG,
  type Model3DCatalogItem,
  type Model3DCategory,
} from '../table/models3dCatalog';
import {
  createStarterTokenFromPreset,
  createUid,
  DND_CONDITIONS,
  PIN_CATEGORY_META,
  prepareAndUploadTableImage,
  STARTER_MAP_PRESETS,
  STARTER_TOKEN_PRESETS,
  type StarterTokenPreset,
} from '../table/presets';
import {
  IKOL_CO_PLAYER_PEER_ID,
  type DrawingToolKind,
  type FogBrushMode,
  type PinCategory,
  type TableCombatState,
  type TableMapProp,
  type TablePin,
  type TablePingEvent,
  type TableSharedRoll,
  type TableSoundscapeMood,
  type TableToken,
  type TableToolMode,
  type TokenCrop,
  type TokenShape,
  type VoiceChannelId,
  type WallSegmentKind,
} from '../table/types';
import {
  getDmTokenForRoom,
  getInitialPartyCodeFromUrl,
  getInitialRoomIdFromUrl,
  loadLocalProfile,
  saveLocalProfile,
  useTableSync,
  type TableLocalProfile,
} from '../table/useTableSync';
import { normalizePartyCode, resolveEffectivePermissions } from '../table/validation';
import { useWebRTCVoice } from '../table/useWebRTCVoice';
import {
  AMBIENT_MOOD_PRESETS,
  SyncedAmbientEngine,
  VOICE_SOUNDBOARD_CUES,
} from '../table/voiceAudioEngine';
import PartyInvitePanel from './PartyInvitePanel';
import VoiceStudioPanel from './VoiceStudioPanel';
import type {
  IkolCanvasContextSummary,
  IkolCoDmMode,
  IkolMapHookSuggestion,
} from '../a2a/dndSchema';

interface ArcaneTableStudioProps {
  isActive: boolean;
  soundEnabled: boolean;
  latestDiceRoll: RollResult | null;
  onOpenDiceMode: () => void;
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
const QUICK_ROLL_DICE: DiceType[] = ['d20', 'd12', 'd10', 'd8', 'd6', 'd4'];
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
  onCanvasContextChange,
  pendingIkolPin,
  onConsumePendingIkolPin,
  onAskIkolTurn,
}: ArcaneTableStudioProps) {
  const canvasRef = useRef<ArcaneTableCanvasHandle | null>(null);
  const fieldPrefix = useId();

  const initialPartyCode = useMemo(() => getInitialPartyCodeFromUrl(), []);
  const [roomId, setRoomId] = useState<string>(() => getInitialRoomIdFromUrl());
  const [roomInput, setRoomInput] = useState<string>(() => getInitialRoomIdFromUrl());
  const [profile, setProfile] = useState<TableLocalProfile>(() => loadLocalProfile());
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
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [tokenInspectorTab, setTokenInspectorTab] = useState<'vitals' | 'sheet'>('vitals');
  const [hpCurrentDraft, setHpCurrentDraft] = useState<string>('');
  const [hpMaxDraft, setHpMaxDraft] = useState<string>('');
  const [hpStepInput, setHpStepInput] = useState<string>('5');
  const [armedPreset, setArmedPreset] = useState<StarterTokenPreset>(STARTER_TOKEN_PRESETS[0]);
  const [customTokenDraft, setCustomTokenDraft] = useState<CustomTokenDraft | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'tokens' | 'map' | 'voice'>('tokens');
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null);
  const [activePings, setActivePings] = useState<TablePingEvent[]>([]);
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
      ambientEngineRef.current?.dispose();
      ambientEngineRef.current = null;
    };
  }, []);

  // Clear selection when switching rooms so stale inspector overlays don't linger
  useEffect(() => {
    setSelectedTokenId(null);
    setSelectedPropId(null);
    setSelectedPinId(null);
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

  const sync = useTableSync({
    roomId,
    profile,
    voiceState: voiceSyncMeta,
    onRemotePing: handleRemotePing,
    onWebRtcSignal: (fromPeerId, signal) => {
      rtcSignalHandlerRef.current(fromPeerId, signal);
    },
    onSoundboardCue: (evt) => {
      const cueMeta = VOICE_SOUNDBOARD_CUES.find((c) => c.id === evt.cueId);
      showSoundboardBanner(`${evt.senderName}: ${cueMeta?.label || evt.cueId}`);
    },
    onServerEnforcedRole: (serverRole) => {
      setProfile((prev) => {
        if (prev.role === serverRole) return prev;
        const next = { ...prev, role: serverRole };
        saveLocalProfile(next);
        return next;
      });
      setIsGmView(serverRole === 'gm');
    },
    onTableError: (message) => {
      setTableNotice(message);
    },
  });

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
      setProfile((prev) => {
        const next = { ...prev, role: 'player' as const };
        saveLocalProfile(next);
        return next;
      });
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
      showSoundboardBanner(`${profile.name}: ${cueMeta?.label || cueId}`);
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
  useEffect(() => {
    if (!latestDiceRoll || latestDiceRoll.id === lastForwardedRollIdRef.current) return;
    lastForwardedRollIdRef.current = latestDiceRoll.id;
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
    showSoundboardBanner(`Ikol pinned "${pendingIkolPin.title}"`);
    onConsumePendingIkolPin?.();
  }, [
    pendingIkolPin,
    sync.roomState.map.width,
    sync.roomState.map.height,
    sync.upsertPin,
    showSoundboardBanner,
    onConsumePendingIkolPin,
  ]);

  const handleQuickTableRoll = (dice: DiceType) => {
    soundFx.rollStart(soundEnabled);
    const sides = parseInt(dice.slice(1), 10);
    const val = Math.floor(Math.random() * sides) + 1;
    const isCrit = dice === 'd20' && val === 20;
    const isFail = dice === 'd20' && val === 1;
    const shared: TableSharedRoll = {
      id: createUid('roll'),
      senderName: profile.name,
      senderColor: profile.color,
      checkLabel: `Quick ${dice.toUpperCase()}`,
      notation: `1${dice}`,
      total: val,
      rolls: [val],
      isCriticalSuccess: isCrit,
      isCriticalFailure: isFail,
      timestamp: Date.now(),
    };
    sync.broadcastRoll(shared);
    if (isCrit) soundFx.criticalSuccess(soundEnabled);
    else if (isFail) soundFx.criticalFailure(soundEnabled);
    else soundFx.click(soundEnabled);
  };

  const selectedToken = useMemo(() => {
    const tok = sync.roomState.tokens.find((t) => t.id === selectedTokenId) || null;
    if (!tok || (tok.hiddenFromPlayers && !effectiveIsGmView)) return null;
    return tok;
  }, [sync.roomState.tokens, selectedTokenId, effectiveIsGmView]);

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
      else if (key === 'q' && effectivePermissions.ping) setToolMode('ping');
      else if (key === 'escape') {
        setToolMode('select');
        setSelectedTokenId(null);
        setSelectedPropId(null);
        setSelectedPinId(null);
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
        title: 'New Map Pin',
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
      setUploadNotice(err instanceof Error ? err.message : 'Failed to upload battlemap.');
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
      setUploadNotice(err instanceof Error ? err.message : 'Failed to process token image.');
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
      setTableNotice(err instanceof Error ? err.message : 'Failed to upload custom icon photo.');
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
      setUploadNotice(err instanceof Error ? err.message : 'Failed to place map prop image.');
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
    setViewDimension('3d');
    setTimeout(() => canvasRef.current?.focusPoint(prop.x, prop.y), 90);
    soundFx.click(soundEnabled);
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
      setUploadNotice('Could not export room snapshot.');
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
        setUploadNotice('Invalid Arcane Table snapshot file.');
        return;
      }
      sync.importRoomSnapshot(parsed);
      setTimeout(() => canvasRef.current?.fitToMap(), 80);
    } catch {
      setUploadNotice('Could not parse selected snapshot JSON.');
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
    setRoomId(cleaned);
    setRoomInput(cleaned);
    updateBrowserInviteUrl(cleaned);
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
      label: 'Select',
      shortcut: 'S',
      icon: <Cursor weight="duotone" className="w-4 h-4" />,
      allowed: true,
    },
    {
      id: 'pan',
      label: 'Pan Map',
      shortcut: 'W',
      icon: <HandGrabbing weight="duotone" className="w-4 h-4" />,
      allowed: true,
    },
    {
      id: 'token',
      label: 'Place Token',
      shortcut: 'T',
      icon: <UserPlus weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.manageTokens,
    },
    {
      id: 'pin',
      label: 'Drop Pin',
      shortcut: 'P',
      icon: <MapPin weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.pins,
    },
    {
      id: 'measure',
      label: 'Measure',
      shortcut: 'M',
      icon: <Ruler weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.measure,
    },
    {
      id: 'draw',
      label: 'Draw / AoE',
      shortcut: 'D',
      icon: <PencilSimple weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.draw,
    },
    {
      id: 'eraser',
      label: 'Eraser',
      shortcut: 'E',
      icon: <Eraser weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.draw || effectivePermissions.eraseAny || isGm,
    },
    {
      id: 'fog',
      label: 'Fog of War',
      shortcut: 'F',
      icon: <EyeSlash weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.fog,
    },
    {
      id: 'wall',
      label: 'Walls & Doors',
      shortcut: 'L',
      icon: <Wall weight="duotone" className="w-4 h-4" />,
      allowed: effectivePermissions.fog,
    },
    {
      id: 'ping',
      label: 'Ping',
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
            selectedPropId={selectedPropId}
            selectedPinId={selectedPinId}
            activePings={activePings}
            participants={voice.effectiveVoiceParticipants}
            remoteCursors={sync.remoteCursors}
            drawerOpen={drawerOpen}
            voiceJoined={voice.voiceJoined}
            onSelectToken={handleSelectToken}
            onSelectProp={handleSelectProp}
            onSelectPin={handleSelectPin}
            onPlaceTokenAt={handlePlaceTokenAt}
            onPlacePinAt={handlePlacePinAt}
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
            selectedPropId={selectedPropId}
            selectedPinId={selectedPinId}
            activePings={activePings}
            participants={voice.effectiveVoiceParticipants}
            remoteCursors={sync.remoteCursors}
            onSelectToken={handleSelectToken}
            onSelectProp={handleSelectProp}
            onSelectPin={handleSelectPin}
            onPlaceTokenAt={handlePlaceTokenAt}
            onPlacePinAt={handlePlacePinAt}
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
          onBroadcastRoll={sync.broadcastRoll}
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
              {voice.isSpeaking ? 'Speaking' : voice.rawMuted ? 'Muted' : 'Voice Live'}
            </span>
            <span aria-hidden="true" className="w-px h-3.5 bg-white/15" />
            <span className="font-sans text-slate-200 whitespace-nowrap">
              {voice.voiceChannel === 'whisper-sanctum'
                ? 'Whisper'
                : voice.voiceChannel === 'tavern-lounge'
                ? 'Tavern'
                : 'Main Hall'}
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
              title="Toggle Microphone"
            >
              {voice.rawMuted ? <MicrophoneSlash className="w-3 h-3" /> : <Microphone className="w-3 h-3" />}
              <span>{voice.rawMuted ? 'Muted' : 'Mic'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(true);
                setActiveTab('voice');
              }}
              className="px-2 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 text-[#f5e3be] cursor-pointer whitespace-nowrap transition-colors"
            >
              Studio
            </button>
            <button
              type="button"
              onClick={() => voice.leaveVoice()}
              className="p-1 rounded bg-rose-900/40 hover:bg-rose-800/60 border border-rose-400/45 text-rose-200 cursor-pointer transition-colors"
              title="Leave Voice"
              aria-label="Leave Voice"
            >
              <PhoneDisconnect className="w-3 h-3" />
            </button>
          </LiquidGlassSurface>
        )}

        {/* Party Denied / Kicked / Permission Alert Banner */}
        {(sync.partyError || tableNotice) && !joinModalOpen && (
          <div
            role="alert"
            className="absolute top-3 start-1/2 -translate-x-1/2 z-30 max-w-md bg-[#160d14]/95 border border-rose-400/50 rounded-md px-3.5 py-2 text-xs text-rose-100 shadow-lg flex items-center gap-2.5"
          >
            <span className="flex-1">{sync.partyError || tableNotice}</span>
            <button
              type="button"
              onClick={() => {
                sync.setPartyError(null);
                setTableNotice(null);
              }}
              aria-label="Dismiss party alert"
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
            aria-label="Join DM Party"
            className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleJoinModalSubmit}
              className="w-full max-w-sm rounded-lg bg-[#0e0c16] border border-[#dfc088]/40 p-5 space-y-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-serif text-lg font-semibold text-[#f4efe6] flex items-center gap-2">
                    <Key weight="duotone" className="w-4 h-4 text-[#dfc088]" />
                    <span>Join DM Party</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Enter your Dungeon Master&apos;s invite code and your character name.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setJoinModalOpen(false)}
                  aria-label="Close join dialog"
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
                    DM Party Code
                  </label>
                  <input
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
                    Your Hero Name
                  </label>
                  <input
                    id={`${fieldPrefix}-modal-player-name`}
                    aria-label="Modal Hero Name"
                    type="text"
                    maxLength={32}
                    value={joinModalName}
                    onChange={(e) => setJoinModalName(e.target.value)}
                    placeholder="Aelar the Ranger"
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
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sync.partyBusy || normalizePartyCode(joinModalCode).length < 4}
                  className="px-4 py-1.5 rounded bg-[#dfc088] hover:bg-[#ebd19f] text-[#090810] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <SignIn className="w-3.5 h-3.5" />
                  <span>{sync.partyBusy ? 'Joining...' : 'Join Party'}</span>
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
            title="Fit Map to Screen"
            aria-label="Fit Map to Screen"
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
              title="Undo Last Drawing (Ctrl+Z)"
              aria-label="Undo Last Drawing"
              className="w-9 h-9 rounded-md flex items-center justify-center text-slate-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ArrowCounterClockwise className="w-4 h-4" />
            </button>
          )}
        </LiquidGlassSurface>

        {/* Top-Left Contextual Tool Bar (Draw / Eraser / Fog / Wall / Armed Token) */}
        {(toolMode === 'draw' ||
          toolMode === 'eraser' ||
          toolMode === 'fog' ||
          toolMode === 'wall' ||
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
                {(['brush', 'line', 'rect', 'circle', 'cone'] as DrawingToolKind[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setDrawingKind(kind)}
                    className={cn(
                      'px-2.5 py-1 rounded text-xs font-sans font-medium capitalize cursor-pointer transition-colors whitespace-nowrap border',
                      drawingKind === kind
                        ? 'bg-[#dfc088]/22 text-[#faf0d7] border-[#dfc088]/60'
                        : 'text-slate-300 hover:bg-white/[0.08] border-transparent'
                    )}
                  >
                    {kind === 'cone' ? '5e Cone' : kind}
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
                    Clear All
                  </button>
                )}
              </>
            )}

            {toolMode === 'eraser' && (
              <>
                <div className="flex items-center gap-1.5 text-xs text-[#f5e3be]">
                  <Eraser className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                  <span>
                    {isGm || effectivePermissions.eraseAny
                      ? 'Click or drag across any stroke to erase'
                      : 'Click or drag across your strokes to erase'}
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
                    Clear All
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
                  Reveal Brush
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
                  Cover Brush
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
                    title="Auto-reveal raycast line of sight from party tokens"
                  >
                    Dynamic Sight: {sync.roomState.dynamicVision ? 'On' : 'Off'}
                  </button>
                )}
                {isGm && (
                  <button
                    type="button"
                    onClick={() => setIsGmView((v) => !v)}
                    className="px-2.5 py-1 rounded text-xs bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {effectiveIsGmView ? 'GM View' : 'Player View'}
                  </button>
                )}
              </>
            )}

            {toolMode === 'wall' && (
              <>
                {(
                  [
                    ['wall', 'Stone Wall', <Wall key="w" className="w-3.5 h-3.5" />],
                    ['door', 'Toggle Door', <DoorOpen key="d" className="w-3.5 h-3.5" />],
                    ['window', 'Glass Window', <Eye key="v" className="w-3.5 h-3.5" />],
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
                  Sight: {sync.roomState.dynamicVision ? 'On' : 'Off'}
                </button>
                <span className="text-[11px] text-slate-400 hidden md:inline">
                  Click door to open/close · Double-click wall to remove
                </span>
                {isGm && sync.roomState.walls.length > 0 && (
                  <button
                    type="button"
                    onClick={() => sync.clearWalls()}
                    className="px-2 py-1 rounded text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    Clear Walls ({sync.roomState.walls.length})
                  </button>
                )}
              </>
            )}

            {toolMode === 'token' && (
              <div className="flex items-center gap-2.5 text-xs text-[#f5e3be]">
                <UserPlus className="w-3.5 h-3.5 text-[#dfc088] shrink-0" />
                <span>
                  Click map to drop{' '}
                  <strong className="font-semibold">
                    {customTokenDraft ? customTokenDraft.name : armedPreset.name}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setToolMode('select')}
                  className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer transition-colors"
                >
                  Done
                </button>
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
              aria-label="Selected token inspector"
              className="absolute start-16 sm:start-[68px] bottom-16 z-20 w-[308px] sm:w-[354px] max-h-[calc(100dvh-160px)] overflow-y-auto hide-scrollbar bg-[#0c0b13]/96 border border-white/15 rounded-lg p-3.5 space-y-3 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {canEditOwnToken ? (
                    <label
                      title="Upload custom photo for this token"
                      className="relative group w-10 h-10 shrink-0 cursor-pointer"
                    >
                      {!brokenImages[selectedToken.id] ? (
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
                  ) : !brokenImages[selectedToken.id] ? (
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
                          Owner: {assignedOwnerName}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {canEditOwnToken && (
                  <label
                    title="Swap token portrait photo"
                    className="px-2 py-1 rounded bg-white/[0.06] hover:bg-[#dfc088]/20 border border-white/12 hover:border-[#dfc088]/50 text-[11px] text-[#f5e3be] flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                  >
                    <Camera weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                    <span>Photo</span>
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
                  Vitals &amp; Board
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
                  5e Sheet &amp; Rolls
                </button>
              </div>

              {tokenInspectorTab === 'sheet' ? (
                <TokenSheet5eSection
                  token={selectedToken}
                  canEdit={canEditOwnToken}
                  canManage={canManageSelectedToken}
                  soundEnabled={soundEnabled}
                  localPeerName={profile.name}
                  localPeerColor={profile.color}
                  combat={sync.roomState.combat}
                  onUpsertToken={sync.upsertToken}
                  onUpdateCombat={sync.updateCombat}
                  onBroadcastRoll={sync.broadcastRoll}
                />
              ) : (
                <>
                  {/* Customizable HP / AC / Elevation Columns (Hairline dividers) */}
                  <div className="grid grid-cols-[1.45fr_0.65fr_0.9fr] divide-x divide-white/10 border-b border-white/10 pb-2.5 text-xs">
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
                        title="Restore to Max HP"
                      >
                        Full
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
                          title={`Subtract ${parsedStep} HP`}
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
                          title="Custom damage/heal amount"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            sync.upsertToken({
                              ...selectedToken,
                              hpCurrent: Math.min(9999, selectedToken.hpCurrent + parsedStep),
                            })
                          }
                          title={`Add ${parsedStep} HP`}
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
                    <span>Elev</span>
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
                      {(['circle', 'square', 'hex'] as TokenShape[]).map((sh) => (
                        <button
                          key={sh}
                          type="button"
                          onClick={() => sync.upsertToken({ ...selectedToken, shape: sh })}
                          className={cn(
                            'px-2 py-1 rounded capitalize cursor-pointer border transition-colors',
                            selectedToken.shape === sh
                              ? 'bg-[#dfc088]/20 text-[#f5e3be] border-[#dfc088]/60'
                              : 'bg-transparent border-white/10 text-slate-400 hover:text-white'
                          )}
                        >
                          {sh}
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
                        title="Rotate counter-clockwise 45°"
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
                        title="Rotate clockwise 45°"
                        aria-label="Rotate token clockwise"
                      >
                        <ArrowClockwise className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">Ring Color</span>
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
                        <option value={0}>No Aura</option>
                        <option value={10}>10ft Aura</option>
                        <option value={15}>15ft Aura</option>
                        <option value={30}>30ft Aura</option>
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
                        <option value={0.5}>Tiny (0.5 sq)</option>
                        <option value={1}>Medium (1 sq)</option>
                        <option value={2}>Large (2 sq)</option>
                        <option value={3}>Huge (3 sq)</option>
                      </select>
                    </div>
                  )}

                  {isGm && (
                    <label className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-400">
                      <span className="shrink-0">Assigned To</span>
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
                        <option value="">Unassigned (DM Only)</option>
                        <option value={IKOL_CO_PLAYER_PEER_ID}>Ikol AI (Co-Player)</option>
                        {assignablePlayers.map((p) => (
                          <option key={p.peerId} value={p.peerId}>
                            {p.name} {p.role === 'gm' ? '(DM)' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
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
                        {cond}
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
                        {cond}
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
                        <span>{selectedToken.locked ? 'Locked' : 'Lock'}</span>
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
                        <span>{selectedToken.hiddenFromPlayers ? 'Hidden' : 'Visible'}</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">Co-Builder access</span>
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
                    <span>Remove</span>
                  </button>
                </div>
              ) : (
                <div className="pt-2 border-t border-white/10 text-[11px] text-slate-400">
                  {selectedToken.locked
                    ? 'Locked by the DM.'
                    : canEditOwnToken
                    ? 'Your token — drag freely, edit HP, or tap Photo to upload an icon.'
                    : 'View-only — DM manages this token.'}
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
              aria-label="Selected map prop inspector"
              className="absolute start-16 sm:start-[68px] bottom-16 z-20 w-[300px] sm:w-[344px] bg-[#0c0b13]/96 border border-white/15 rounded-lg p-3.5 space-y-3 shadow-[0_24px_60px_rgba(0,0,0,0.85)] text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Images weight="duotone" className="w-4 h-4 text-[#dfc088] shrink-0" />
                  {canEditProp ? (
                    <input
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
                      {selectedProp.name}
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
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">Width (px)</span>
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
                      <span className="text-[11px] text-slate-400">Height (px)</span>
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
                      <span className="text-[11px] text-slate-400">Elev (ft)</span>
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
                        <span>Opacity</span>
                        <span className="font-mono tabular-nums">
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
                        title="Rotate prop left 45°"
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
                        title="Rotate prop right 45°"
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
                        <span>{selectedProp.locked ? 'Locked' : 'Lock'}</span>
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
                        <span>{selectedProp.hiddenFromPlayers ? 'Hidden' : 'Visible'}</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">Map Tile</span>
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
                    <span>Remove</span>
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
              aria-label="Selected map pin inspector"
              className="absolute start-16 sm:start-[68px] bottom-16 z-20 w-[300px] sm:w-[344px] bg-[#0c0b13]/96 border border-white/15 rounded-lg p-3.5 space-y-2.5 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <MapPin weight="duotone" className="w-4 h-4 shrink-0" style={{ color: selectedPin.color }} />
                  {canEditSelectedPin ? (
                    <input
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
                      placeholder="Pin title"
                      className="bg-[#14121e] border border-white/15 rounded px-2 py-1 text-sm font-serif text-[#faf6ee] w-full focus:border-[#dfc088]"
                    />
                  ) : (
                    <span className="text-sm font-serif text-[#faf6ee] truncate">
                      {selectedPin.title || 'Map Pin'}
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
                          {meta.label}
                        </button>
                      );
                    })}
                  </div>

                  <textarea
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
                    placeholder="Secret DC check, treasure cache, NPC motive, or room lore..."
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
                        <span>{selectedPin.gmOnly ? 'GM Only' : 'Visible to Party'}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Visible to Party</span>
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
                      <span>Delete</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-[11px] font-mono text-[#dfc088] capitalize">
                    {PIN_CATEGORY_META[selectedPin.category]?.label || selectedPin.category}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {selectedPin.notes || 'No notes attached to this pin.'}
                  </p>
                  <div className="pt-2 border-t border-white/10 text-[11px] text-slate-400">
                    Read-only — DM manages map pins.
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
              <span>Table Studio</span>
            </button>
          </LiquidGlassSurface>
        )}

        {/* Right Collapsible Tabletop Studio Ledger Drawer (Liquid Glass) */}
        {drawerOpen && (
          <aside
            aria-label="Arcane Table sidebar"
            className="absolute end-0 top-0 bottom-0 z-20 w-[312px] sm:w-[356px] liquid-glass-drawer border-s border-white/14 flex flex-col overflow-hidden"
          >
            {/* Drawer Header & Segmented Tabs */}
            <div className="px-4 pt-3.5 pb-0 border-b border-white/10 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-serif text-[17px] font-semibold text-[#f4efe6] truncate leading-tight">
                    {sync.roomState.map.name}
                  </h2>
                  <p className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                    {roomId} · {visiblePeersCount} online
                    {voicePeersCount > 0 ? ` · ${voicePeersCount} voice` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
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
                      className="min-w-0 flex items-center gap-1.5 text-left cursor-pointer hover:text-white"
                      title="Open Party Roster & Voice"
                    >
                      <CrownSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088] shrink-0" />
                      <span className="font-mono font-semibold text-[#f5e3be] tracking-wider tabular-nums truncate">
                        {sync.party.formattedCode || sync.party.code}
                      </span>
                      <span className="text-slate-400 tabular-nums shrink-0">
                        · {sync.party.memberCount}p
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyInviteLink(sync.party?.code)}
                        aria-label="Copy party link"
                        className="px-2 py-0.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 text-[#f5e3be] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                      >
                        {copiedInvite ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedInvite ? 'Copied' : 'Invite'}</span>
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
                      <span>Host DM Code</span>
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
                      <span>Join Code</span>
                    </button>
                  </>
                )}
              </div>

              <div role="tablist" aria-label="Studio panels" className="grid grid-cols-3 text-xs font-sans">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'tokens'}
                  onClick={() => setActiveTab('tokens')}
                  className={cn(
                    'py-2 flex items-center justify-center gap-1.5 border-b-2 -mb-px cursor-pointer transition-colors whitespace-nowrap',
                    activeTab === 'tokens'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  <UsersThree weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                  <span>Tokens</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'map'}
                  onClick={() => setActiveTab('map')}
                  className={cn(
                    'py-2 flex items-center justify-center gap-1.5 border-b-2 -mb-px cursor-pointer transition-colors whitespace-nowrap',
                    activeTab === 'map'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  <MapTrifold weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                  <span>Map</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'voice'}
                  onClick={() => setActiveTab('voice')}
                  className={cn(
                    'py-2 flex items-center justify-center gap-1.5 border-b-2 -mb-px cursor-pointer transition-colors whitespace-nowrap',
                    activeTab === 'voice'
                      ? 'border-[#dfc088] text-[#faf0d7] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  )}
                >
                  <Microphone weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                  <span>Voice</span>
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
                    aria-label="Dismiss upload notice"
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
                            Custom Token Art
                          </h3>
                          <label className="px-2.5 py-1 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 border border-[#dfc088]/45 text-xs font-sans font-medium text-[#f5e3be] flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors">
                            <UploadSimple className="w-3.5 h-3.5" />
                            <span>Upload Art</span>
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
                                <img
                                  src={customTokenDraft.imageUrl}
                                  alt={customTokenDraft.name}
                                  className="w-full h-full object-cover"
                                  style={{
                                    transform: `translate(${customTokenDraft.cropOffsetX}%, ${customTokenDraft.cropOffsetY}%) scale(${customTokenDraft.cropZoom})`,
                                  }}
                                />
                              </div>
                              <div className="flex-1 space-y-1.5 min-w-0">
                                <input
                                  id={`${fieldPrefix}-custom-tok-name`}
                                  aria-label="Custom token name"
                                  type="text"
                                  value={customTokenDraft.name}
                                  onChange={(e) =>
                                    setCustomTokenDraft((d) =>
                                      d ? { ...d, name: e.target.value } : d
                                    )
                                  }
                                  placeholder="Token name"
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
                                      {sh}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-400">
                              <label className="space-y-0.5">
                                <span>Zoom</span>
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
                                <span>Pan X</span>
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
                                <span>Pan Y</span>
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
                              <div className="flex items-center gap-1.5">
                                <label className="flex items-center gap-1 text-[11px] text-slate-400">
                                  <span>HP</span>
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
                                  <span>AC</span>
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
                                  Click Map to Place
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
                                  Drop Center
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCustomTokenDraft(null)}
                                  className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
                                  title="Discard draft"
                                  aria-label="Discard custom token draft"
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
                                    Apply to {selectedToken.name}
                                  </button>
                                )}
                                {effectivePermissions.map && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      sync.updateMap({
                                        id: createUid('map'),
                                        name: customTokenDraft.name.trim() || 'Custom Map',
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
                                    Use as Battlemap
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
                          Starter Tokens
                        </h3>
                        <div className="grid grid-cols-2 gap-1.5">
                          {STARTER_TOKEN_PRESETS.map((preset) => {
                            const armed =
                              !customTokenDraft &&
                              armedPreset.id === preset.id &&
                              toolMode === 'token';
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
                                  'flex items-center gap-2 px-2 py-2 rounded-md border text-left transition-colors cursor-pointer',
                                  armed
                                    ? 'bg-[#dfc088]/16 border-[#dfc088]/65'
                                    : 'bg-white/[0.02] border-white/10 hover:border-white/25'
                                )}
                              >
                                <img
                                  src={preset.imageUrl}
                                  alt={preset.name}
                                  className="w-7 h-7 rounded-full shrink-0 border"
                                  style={{ borderColor: preset.borderColor }}
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-slate-100 truncate">
                                    {preset.name}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                                    HP {preset.hpMax} · AC {preset.ac}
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
                      <div className="font-medium text-[#f4efe6]">DM Controls Token Spawning</div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {effectivePermissions.moveOwnTokens
                          ? 'You can move and adjust HP/Elevation on tokens assigned to you.'
                          : 'Token spawning and movement are currently locked by the DM.'}
                      </p>
                    </section>
                  )}

                  {/* Active Tokens Ledger */}
                  <section className="space-y-2 pt-3.5 border-t border-white/[0.08]">
                    <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                      On Board (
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
                              'w-full flex items-center justify-between gap-2 px-2 py-2 text-left cursor-pointer transition-colors',
                              selectedTokenId === tok.id
                                ? 'bg-[#dfc088]/12 text-[#faf0d7]'
                                : 'hover:bg-white/[0.04] text-slate-200'
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <img
                                src={tok.imageUrl}
                                alt={tok.name}
                                className="w-6 h-6 rounded-full object-cover border shrink-0"
                                style={{ borderColor: tok.borderColor }}
                              />
                              <span className="text-xs font-medium truncate">{tok.name}</span>
                              {tok.ownerPeerId === profile.peerId && (
                                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-emerald-800/40 text-emerald-200 shrink-0">
                                  You
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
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
                        Map Pins (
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
                          <span>Add Pin</span>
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
                              'w-full flex items-center justify-between gap-2 px-2 py-2 text-left cursor-pointer transition-colors',
                              selectedPinId === pin.id
                                ? 'bg-[#dfc088]/12 text-[#faf0d7]'
                                : 'hover:bg-white/[0.04] text-slate-200'
                            )}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: pin.color }} />
                              <span className="text-xs truncate">
                                {pin.title || 'Map Pin'}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-400 capitalize shrink-0">
                              {pin.gmOnly ? 'GM' : pin.category}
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
                          Battlemap &amp; Map Photos
                        </h3>
                        {sync.roomState.map.imageUrl && (
                          <div className="flex items-center gap-2.5 rounded-md bg-white/[0.03] border border-white/10 p-2">
                            <img
                              src={sync.roomState.map.imageUrl}
                              alt={sync.roomState.map.name}
                              className="w-12 h-9 rounded object-cover border border-white/15 shrink-0 bg-[#12101c]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[#f4efe6] truncate">
                                {sync.roomState.map.name}
                              </div>
                              <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                                {sync.roomState.map.width}×{sync.roomState.map.height}px
                              </div>
                            </div>
                          </div>
                        )}
                        <label className="flex flex-col items-center justify-center border border-dashed border-white/25 hover:border-[#dfc088]/70 rounded-md p-3.5 cursor-pointer bg-white/[0.02] hover:bg-white/[0.05] transition-colors">
                          <UploadSimple weight="duotone" className="w-4 h-4 text-[#dfc088] mb-1.5" />
                          <span className="text-xs text-slate-100 font-medium">
                            Upload Custom Battlemap
                          </span>
                          <span className="text-[11px] text-slate-400 mt-0.5">
                            PNG, JPG, WebP · Replace full scene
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
                            <span>Drop Image Prop / Tile on Map</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleUploadMapPropImage}
                              className="hidden"
                            />
                          </label>
                        )}
                        {(isGm || effectivePermissions.manageTokens || effectivePermissions.map) && (
                          <div className="pt-2 space-y-2 border-t border-white/[0.08]">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="font-serif text-[14px] font-semibold text-[#f4efe6] flex items-center gap-1.5">
                                <Cube weight="duotone" className="w-4 h-4 text-[#dfc088]" />
                                <span>3D Diorama Models (CC0)</span>
                              </h4>
                              <button
                                type="button"
                                onClick={() => setViewDimension((v) => (v === '3d' ? '2d' : '3d'))}
                                className="px-2 py-0.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 border border-[#dfc088]/45 text-[10px] font-mono text-[#faf0d7] cursor-pointer whitespace-nowrap"
                              >
                                {viewDimension === '3d' ? '3D Active' : 'Switch to 3D'}
                              </button>
                            </div>
                            <div className="grid grid-cols-5 gap-1 text-[10px]">
                              {(['all', 'dungeon', 'tavern', 'nature', 'arcane'] as const).map((cat) => (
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
                                  {cat}
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                              {MODEL_3D_CATALOG.filter(
                                (m) => model3dCategory === 'all' || m.category === model3dCategory
                              ).map((item) => (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => handleSpawn3DProp(item)}
                                  className="px-2 py-1.5 rounded bg-[#14121e] hover:bg-[#dfc088]/15 border border-white/10 hover:border-[#dfc088]/45 text-left flex items-center justify-between gap-1.5 cursor-pointer transition-colors group"
                                  title={`Spawn ${item.name} (${item.squaresW}x${item.squaresH} sq)`}
                                >
                                  <span className="text-[11px] text-slate-200 group-hover:text-[#faf0d7] truncate">
                                    {item.name}
                                  </span>
                                  <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-white/[0.06] text-[#dfc088] shrink-0">
                                    {item.blueprintCode}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {sync.roomState.props.filter(
                          (p) => !p.hiddenFromPlayers || effectiveIsGmView
                        ).length > 0 && (
                          <div className="pt-1 space-y-1">
                            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                              Props on Map ({sync.roomState.props.length})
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
                                      'w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs text-left cursor-pointer transition-colors',
                                      selectedPropId === prop.id
                                        ? 'bg-[#dfc088]/15 text-[#faf0d7]'
                                        : 'text-slate-200 hover:bg-white/[0.04]'
                                    )}
                                  >
                                    <span className="truncate flex items-center gap-1.5">
                                      <span className="truncate">{prop.name}</span>
                                      {prop.model3dUrl && (
                                        <span className="text-[9px] font-mono px-1 rounded bg-[#dfc088]/15 text-[#dfc088] shrink-0">
                                          3D
                                        </span>
                                      )}
                                    </span>
                                    <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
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
                          Starter Scenes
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
                                'w-full px-2 py-2.5 text-left text-xs flex items-center justify-between cursor-pointer transition-colors',
                                sync.roomState.map.id === preset.id
                                  ? 'bg-[#dfc088]/14 text-[#faf0d7] font-medium'
                                  : 'text-slate-300 hover:bg-white/[0.04]'
                              )}
                            >
                              <span className="truncate">{preset.name}</span>
                              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                                {preset.width}×{preset.height}
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>

                      <section className="space-y-3 pt-3.5 border-t border-white/[0.08] text-xs">
                        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                          Tactical Grid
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
                              {gt}
                            </button>
                          ))}
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-slate-300">
                            <label htmlFor={`${fieldPrefix}-cell-size`}>Cell Size</label>
                            <span className="font-mono text-[#dfc088] tabular-nums">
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
                            <label htmlFor={`${fieldPrefix}-grid-opacity`}>Grid Opacity</label>
                            <span className="font-mono text-[#dfc088] tabular-nums">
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
                            Snap: {sync.roomState.map.snapToGrid ? 'On' : 'Off'}
                          </button>
                          <select
                            aria-label="Feet per grid square"
                            value={sync.roomState.map.feetPerSquare}
                            onChange={(e) =>
                              sync.updateMap({ feetPerSquare: Number(e.target.value) })
                            }
                            className="bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-200 cursor-pointer"
                          >
                            <option value={5}>5 ft / sq</option>
                            <option value={10}>10 ft / sq</option>
                          </select>
                        </div>
                      </section>
                    </>
                  ) : (
                    <section className="space-y-2 text-xs">
                      <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                        Scene &amp; Grid
                      </h3>
                      <div className="rounded-md bg-white/[0.03] border border-white/10 px-3 py-2.5 space-y-1 text-slate-300">
                        <div className="font-medium text-[#faf6ee]">
                          {sync.roomState.map.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 capitalize">
                          {sync.roomState.map.gridType === 'none'
                            ? 'Grid hidden'
                            : `${sync.roomState.map.gridType} · ${sync.roomState.map.feetPerSquare} ft/sq`}
                        </div>
                        <p className="text-[11px] text-slate-400 pt-1">
                          Battlemap scenes and tactical grid settings are managed by the DM.
                        </p>
                      </div>
                    </section>
                  )}

                  {(effectivePermissions.fog || isGm) && (
                    <section className="space-y-2.5 pt-3.5 border-t border-white/[0.08] text-xs">
                      <div className="flex items-center justify-between">
                        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                          Fog of War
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
                            {sync.roomState.fogEnabled ? 'Enabled' : 'Disabled'}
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
                            {effectiveIsGmView ? 'Viewing as GM' : 'Viewing as Player'}
                          </button>
                        )}
                        {effectivePermissions.fog && (
                          <button
                            type="button"
                            onClick={() => sync.clearFog()}
                            className="py-1.5 rounded bg-rose-900/35 hover:bg-rose-800/50 text-rose-200 cursor-pointer transition-colors"
                          >
                            Reset Fog Cover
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
                            <span>Dynamic Token Line-of-Sight</span>
                          </span>
                          <span className="font-mono text-[11px]">
                            {sync.roomState.dynamicVision ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      )}
                    </section>
                  )}
                </>
              )}

              {/* TAB 3: VOICE CHAT, PARTY & SHARED DICE FEED */}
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
                        <span>Party Soundscape</span>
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
                        title="Mute ambient soundscape locally"
                      >
                        {localAmbientMuted ? (
                          <SpeakerSimpleSlash className="w-3.5 h-3.5" />
                        ) : (
                          <SpeakerSimpleHigh className="w-3.5 h-3.5 text-[#dfc088]" />
                        )}
                        <span>{localAmbientMuted ? 'Muted' : 'Listening'}</span>
                      </button>
                    </div>

                    {isGm ? (
                      <div className="space-y-2 rounded-md bg-[#14121e] border border-white/10 p-2.5">
                        <div className="grid grid-cols-2 gap-1.5">
                          {AMBIENT_MOOD_PRESETS.map((preset) => {
                            const active = sync.roomState.soundscape.mood === preset.id;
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
                                  'px-2 py-1.5 rounded border text-left cursor-pointer transition-colors',
                                  active
                                    ? 'bg-[#dfc088]/20 border-[#dfc088]/65 text-[#faf0d7]'
                                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                                )}
                              >
                                <div className="text-[11px] font-medium truncate">
                                  {preset.label}
                                </div>
                                <div className="text-[9px] text-slate-400 truncate">
                                  {preset.caption}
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
                            <span>{sync.roomState.soundscape.playing ? 'Pause' : 'Play'}</span>
                          </button>
                          <label className="flex-1 flex items-center gap-2 text-[11px] font-mono text-slate-300 tabular-nums">
                            <span>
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
                              aria-label="Party soundscape master volume"
                            />
                          </label>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded bg-[#14121e] border border-white/10 px-2.5 py-2 text-[11px] text-slate-300 flex items-center justify-between">
                        <span>
                          Scene Audio:{' '}
                          <strong className="text-[#f5e3be]">
                            {AMBIENT_MOOD_PRESETS.find(
                              (m) => m.id === sync.roomState.soundscape.mood
                            )?.label || 'Silence'}
                          </strong>
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {sync.roomState.soundscape.playing ? 'Live' : 'Paused'}
                        </span>
                      </div>
                    )}
                  </section>

                  {/* Room & Identity Settings */}
                  <section className="space-y-3 pt-3.5 border-t border-white/[0.08] text-xs">
                    <div className="flex items-baseline justify-between">
                      <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6]">
                        Room &amp; Identity
                      </h3>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {sync.status === 'connected'
                          ? sync.capabilities.runtime === 'cloudflare-workers'
                            ? `Cloudflare${sync.rttMs ? ` · ${sync.rttMs}ms` : ''}`
                            : `WebSocket${sync.rttMs ? ` · ${sync.rttMs}ms` : ''}`
                          : sync.status === 'connecting'
                          ? 'Connecting'
                          : 'Local Sync'}
                      </span>
                    </div>

                    <form onSubmit={handleJoinRoomSubmit} className="space-y-1">
                      <label htmlFor={`${fieldPrefix}-room-slug`} className="block text-[11px] text-slate-400">
                        Room Slug
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          id={`${fieldPrefix}-room-slug`}
                          aria-label="Room slug"
                          type="text"
                          value={roomInput}
                          onChange={(e) => setRoomInput(e.target.value)}
                          placeholder="arcane-hall"
                          className="flex-1 bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-100 font-mono"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/16 text-white font-medium cursor-pointer transition-colors"
                        >
                          Join
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyInviteLink}
                          className="px-2.5 py-1.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 text-[#f5e3be] flex items-center gap-1 cursor-pointer transition-colors"
                          title="Copy invite link"
                          aria-label="Copy room invite link"
                        >
                          {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </form>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor={`${fieldPrefix}-peer-name`} className="block text-[11px] text-slate-400 mb-1">
                          Display Name
                        </label>
                        <input
                          id={`${fieldPrefix}-peer-name`}
                          aria-label="Display name"
                          type="text"
                          value={profile.name}
                          onChange={(e) => updateProfile({ name: e.target.value })}
                          placeholder="Tav"
                          className="w-full bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-100"
                        />
                      </div>
                      <div>
                        <label htmlFor={`${fieldPrefix}-peer-role`} className="block text-[11px] text-slate-400 mb-1">
                          Table Role {sync.party && !sync.isHostDm ? '(Party Locked)' : ''}
                        </label>
                        <select
                          id={`${fieldPrefix}-peer-role`}
                          disabled={Boolean(sync.party && !sync.isHostDm)}
                          value={profile.role}
                          onChange={(e) => {
                            const role = e.target.value === 'player' ? 'player' : 'gm';
                            updateProfile({ role });
                            setIsGmView(role === 'gm');
                          }}
                          className="w-full bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-slate-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          <option value="gm">Game Master</option>
                          <option value="player">Player</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor={`${fieldPrefix}-custom-ws`} className="block text-[11px] text-slate-400 mb-1">
                        Custom Sync Endpoint (Optional)
                      </label>
                      <input
                        id={`${fieldPrefix}-custom-ws`}
                        aria-label="Custom sync endpoint URL"
                        type="url"
                        value={profile.customWsUrl}
                        onChange={(e) => updateProfile({ customWsUrl: e.target.value })}
                        placeholder="wss://worker.example.workers.dev"
                        className="w-full bg-[#14121e] border border-white/15 rounded px-2.5 py-1.5 text-[11px] text-slate-300 font-mono"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
                      <span className="font-mono">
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
                          title="Export room JSON backup"
                        >
                          <DownloadSimple className="w-3 h-3" />
                          <span>Export</span>
                        </button>
                        {effectivePermissions.map && (
                          <label className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center gap-1 cursor-pointer transition-colors">
                            <UploadSimple className="w-3 h-3" />
                            <span>Import</span>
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
                        Table Dice Log
                      </h3>
                      <button
                        type="button"
                        onClick={onOpenDiceMode}
                        className="text-[11px] text-[#dfc088] hover:text-[#f5e3be] cursor-pointer"
                      >
                        Open 3D Dice
                      </button>
                    </div>

                    {sync.roomState.recentRolls.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Roll below or switch to Arcane Dice to share rolls with the party.
                      </p>
                    ) : (
                      <div className="divide-y divide-white/[0.06]">
                        {sync.roomState.recentRolls.slice(0, 8).map((r) => (
                          <div
                            key={r.id}
                            className="py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-slate-200 truncate">
                                {r.senderName} · {r.checkLabel}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 truncate tabular-nums">
                                {r.notation} [{r.rolls.join(', ')}]
                              </div>
                            </div>
                            <span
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
                        ))}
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
              title="2D Tactical Grid View"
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
              title="3D Diorama Tabletop View"
            >
              <Cube weight="duotone" className="w-3.5 h-3.5" />
              <span>3D</span>
            </button>
          </div>

          <span aria-hidden="true" className="w-px h-4 bg-white/15 shrink-0" />

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => canvasRef.current?.zoomBy(0.85)}
              className="p-1 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer transition-colors"
              title="Zoom Out"
              aria-label="Zoom Out"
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
              title="Zoom In"
              aria-label="Zoom In"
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
            title="Toggle Free Move vs Grid Snap (or hold Shift while dragging, right-drag to pan)"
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
            <span>{!effectiveSnap ? 'Free Move' : 'Grid Snap'}</span>
          </button>

          <span aria-hidden="true" className="w-px h-4 bg-white/15 shrink-0" />

          <div className="hidden sm:flex items-center gap-1.5 font-mono text-[11px] text-slate-300 tabular-nums shrink-0">
            <Compass weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
            <span>{cursorCoords ? `${cursorCoords.x}, ${cursorCoords.y}` : 'Table'}</span>
          </div>

          <span aria-hidden="true" className="hidden sm:block w-px h-4 bg-white/15 shrink-0" />

          <div className="flex items-center gap-1 shrink-0">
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
                <strong className="text-[#f5e3be] font-mono">
                  {sync.roomState.recentRolls[0].total}
                </strong>
              </span>
            </>
          )}
        </LiquidGlassSurface>
      </div>
    </LiquidGlassBackdropProvider>
  );
}
