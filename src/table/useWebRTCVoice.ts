import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  LocalAudioTrack,
  RemoteParticipant,
  RemoteTrack,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
import {
  loadCloudVoicePreferences,
  removeFirestoreVoicePeer,
  saveCloudVoicePreferences,
  sendFirestoreRtcSignal,
  signInWithGooglePopup,
  signOutFirebase,
  subscribeFirebaseAuth,
  subscribeFirestoreVoiceRoom,
  upsertFirestoreVoicePeer,
  type FirestoreVoicePeer,
} from './firebaseVoice';
import type {
  TableParticipant,
  TableToken,
  VoiceChannelId,
  VoiceCodecPreset,
  WebRtcSignal,
} from './types';
import {
  attachNoiseGateWorklet,
  computeSpatialMix,
  createAudioContext,
  playSoundboardCue,
  tuneOpusSdp,
  type SoundboardCueMeta,
} from './voiceAudioEngine';

export type VoiceEngineMode = 'webrtc-mesh' | 'livekit-sfu' | 'firestore-mesh';

export interface PeerVoiceTelemetry {
  connectionState: RTCPeerConnectionState;
  rttMs: number | null;
  packetLossPct: number | null;
  bitrateKbps: number | null;
  iceType: 'host' | 'stun' | 'turn-relay' | 'sfu' | 'unknown';
  distanceFt: number | null;
}

interface MeshPeerEntry {
  pc: RTCPeerConnection;
  anchorAudio: HTMLAudioElement;
  sourceNode: MediaStreamAudioSourceNode | null;
  pannerNode: StereoPannerNode | null;
  gainNode: GainNode | null;
  analyserNode: AnalyserNode | null;
  pendingCandidates: RTCIceCandidateInit[];
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  restartAttempted: boolean;
  prevBytesReceived: number;
  prevStatsAt: number;
}

interface SfuRemoteTrackEntry {
  anchorAudio: HTMLAudioElement;
  sourceNode: MediaStreamAudioSourceNode | null;
  pannerNode: StereoPannerNode | null;
  gainNode: GainNode | null;
  analyserNode: AnalyserNode | null;
}

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  {
    urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'],
  },
];

export function useWebRTCVoice(params: {
  roomId: string;
  localPeerId: string;
  localPeerName: string;
  localPeerColor: string;
  localRole: 'gm' | 'player';
  apiHttpOrigin: string | null;
  wsConnected: boolean;
  participants: TableParticipant[];
  tokens: TableToken[];
  gridSizePx: number;
  feetPerSquare: number;
  sendSignal: (toPeerId: string, signal: WebRtcSignal) => void;
  onSoundboardTrigger?: (channel: VoiceChannelId, cueId: SoundboardCueMeta['id']) => void;
}) {
  const {
    roomId,
    localPeerId,
    localPeerName,
    localPeerColor,
    localRole,
    apiHttpOrigin,
    wsConnected,
    participants,
    tokens,
    gridSizePx,
    feetPerSquare,
    sendSignal,
    onSoundboardTrigger,
  } = params;

  const [voiceJoined, setVoiceJoined] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [pttEnabled, setPttEnabled] = useState(false);
  const [pttKey, setPttKey] = useState('v');
  const [pttHeld, setPttHeld] = useState(false);
  const [voiceChannel, setVoiceChannel] = useState<VoiceChannelId>('main-hall');
  const [codecPreset, setCodecPreset] = useState<VoiceCodecPreset>('speech');

  // Web Audio Studio DSP states
  const [micGainPercent, setMicGainPercent] = useState(110);
  const [noiseGateEnabled, setNoiseGateEnabled] = useState(true);
  const [noiseGateThresholdDb, setNoiseGateThresholdDb] = useState(-48);
  const [gateOpen, setGateOpen] = useState(true);
  const [spatialAudioEnabled, setSpatialAudioEnabled] = useState(false);

  // Live meters & diagnostics
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [remoteSpeaking, setRemoteSpeaking] = useState<Record<string, boolean>>({});
  const [remoteLevels, setRemoteLevels] = useState<Record<string, number>>({});
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [testMicActive, setTestMicActive] = useState(false);
  const [engineMode, setEngineMode] = useState<VoiceEngineMode>('webrtc-mesh');
  const [iceProvider, setIceProvider] = useState<string>('public-stun');
  const [turnActive, setTurnActive] = useState(false);
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [mutedPeers, setMutedPeers] = useState<Record<string, boolean>>({});
  const [connectedPeers, setConnectedPeers] = useState<Record<string, RTCPeerConnectionState>>({});
  const [peerTelemetry, setPeerTelemetry] = useState<Record<string, PeerVoiceTelemetry>>({});

  // Audio Devices
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>('default');
  const [selectedOutputId, setSelectedOutputId] = useState<string>('default');

  // Firebase Auth & Cloud Voice Room fallback (for static GitHub Pages / cross-device prefs)
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseAuthBusy, setFirebaseAuthBusy] = useState(false);
  const [firestorePeers, setFirestorePeers] = useState<FirestoreVoicePeer[]>([]);

  // Core Audio Graph & Transport Refs
  const rawStreamRef = useRef<MediaStream | null>(null);
  const processedStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rawSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const highpassRef = useRef<BiquadFilterNode | null>(null);
  const noiseGateNodeRef = useRef<AudioWorkletNode | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const preampGainRef = useRef<GainNode | null>(null);
  const localAnalyserRef = useRef<AnalyserNode | null>(null);
  const outgoingDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const testMonitorGainRef = useRef<GainNode | null>(null);

  const peersRef = useRef<Map<string, MeshPeerEntry>>(new Map());
  const livekitRoomRef = useRef<Room | null>(null);
  const sfuRemoteEntriesRef = useRef<Map<string, SfuRemoteTrackEntry>>(new Map());
  const meterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const statsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>(FALLBACK_ICE_SERVERS);
  const voiceJoinedRef = useRef<boolean>(false);
  const isJoiningRef = useRef<boolean>(false);
  const pendingIncomingSignalsRef = useRef<
    Array<{ fromPeerId: string; signal: WebRtcSignal; at: number }>
  >([]);

  const sendSignalRef = useRef(sendSignal);
  sendSignalRef.current = sendSignal;
  const peerVolumesRef = useRef(peerVolumes);
  peerVolumesRef.current = peerVolumes;
  const mutedPeersRef = useRef(mutedPeers);
  mutedPeersRef.current = mutedPeers;
  const deafenedRef = useRef(deafened);
  deafenedRef.current = deafened;
  const codecPresetRef = useRef(codecPreset);
  codecPresetRef.current = codecPreset;
  const spatialEnabledRef = useRef(spatialAudioEnabled);
  spatialEnabledRef.current = spatialAudioEnabled;
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const gridMetaRef = useRef({ gridSizePx, feetPerSquare });
  gridMetaRef.current = { gridSizePx, feetPerSquare };
  const firestorePeersRef = useRef(firestorePeers);
  firestorePeersRef.current = firestorePeers;
  const firebaseUserRef = useRef(firebaseUser);
  firebaseUserRef.current = firebaseUser;
  const wsConnectedRef = useRef(wsConnected);
  wsConnectedRef.current = wsConnected;

  const isEffectivelyMuted = micMuted || (pttEnabled && !pttHeld);
  const usingFirestoreSignaling = !wsConnected && Boolean(firebaseUser);

  // Merge WS participants with Firestore fallback peers when WS is unavailable (e.g., GitHub Pages)
  const effectiveVoiceParticipants = useMemo(() => {
    if (wsConnected) return participants;
    if (firebaseUser && firestorePeers.length > 0) return firestorePeers;
    return participants;
  }, [wsConnected, participants, firebaseUser, firestorePeers]);

  // 1. Firebase Auth subscription + auto-load Cloud Voice Preferences
  useEffect(() => {
    const unsub = subscribeFirebaseAuth(async ({ authReady, user }) => {
      if (!authReady) return;
      setFirebaseUser(user);
      if (user) {
        try {
          const prefs = await loadCloudVoicePreferences(user.uid);
          if (prefs) {
            setMicGainPercent(prefs.micGainPercent);
            setNoiseGateEnabled(prefs.noiseGateEnabled);
            setNoiseGateThresholdDb(prefs.noiseGateThresholdDb);
            setSpatialAudioEnabled(prefs.spatialAudioEnabled);
            setCodecPreset(prefs.codecPreset);
            setPttEnabled(prefs.pttEnabled);
            setPttKey(prefs.pttKey);
          }
        } catch {
          // Non-fatal if user hasn't saved cloud prefs yet
        }
      }
    });
    return () => unsub();
  }, []);

  // Debounced cloud sync of user Voice Studio DSP preferences
  useEffect(() => {
    if (!firebaseUser) return;
    const timer = setTimeout(() => {
      saveCloudVoicePreferences(firebaseUser.uid, {
        micGainPercent,
        noiseGateEnabled,
        noiseGateThresholdDb,
        spatialAudioEnabled,
        codecPreset,
        pttEnabled,
        pttKey,
      }).catch(() => {});
    }, 1300);
    return () => clearTimeout(timer);
  }, [
    firebaseUser,
    micGainPercent,
    noiseGateEnabled,
    noiseGateThresholdDb,
    spatialAudioEnabled,
    codecPreset,
    pttEnabled,
    pttKey,
  ]);

  const signInCloudVoice = useCallback(async () => {
    setFirebaseAuthBusy(true);
    setVoiceError(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setFirebaseAuthBusy(false);
    }
  }, []);

  const signOutCloudVoice = useCallback(async () => {
    setFirebaseAuthBusy(true);
    try {
      await signOutFirebase();
    } finally {
      setFirebaseAuthBusy(false);
    }
  }, []);

  // 2. Enumerate audio input & output devices cleanly
  const refreshAudioDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setInputDevices(devices.filter((d) => d.kind === 'audioinput'));
      setOutputDevices(devices.filter((d) => d.kind === 'audiooutput'));
    } catch {
      // Ignore permission-restricted enumerate failure
    }
  }, []);

  useEffect(() => {
    refreshAudioDevices();
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.addEventListener) return;
    md.addEventListener('devicechange', refreshAudioDevices);
    return () => md.removeEventListener('devicechange', refreshAudioDevices);
  }, [refreshAudioDevices]);

  // 3. Fetch Cloudflare Realtime TURN + Coturn HMAC ICE servers
  const fetchDynamicIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    if (!apiHttpOrigin) {
      setTurnActive(false);
      setIceProvider('public-stun');
      iceServersRef.current = FALLBACK_ICE_SERVERS;
      return FALLBACK_ICE_SERVERS;
    }
    try {
      const res = await fetch(`${apiHttpOrigin}/api/rtc/ice-servers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ peerId: localPeerId }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          iceServers?: RTCIceServer[];
          turnConfigured?: boolean;
          provider?: string;
        };
        if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers;
          setTurnActive(Boolean(data.turnConfigured));
          setIceProvider(String(data.provider || 'public-stun'));
          return data.iceServers;
        }
      }
    } catch {
      // Offline / fallback cleanly to Anycast STUN
    }
    setTurnActive(false);
    setIceProvider('public-stun');
    iceServersRef.current = FALLBACK_ICE_SERVERS;
    return FALLBACK_ICE_SERVERS;
  }, [apiHttpOrigin, localPeerId]);

  // 4. Keep DSP parameters synced live on active AudioContext nodes
  useEffect(() => {
    const ctx = audioCtxRef.current;
    const preamp = preampGainRef.current;
    if (ctx && preamp) {
      preamp.gain.setTargetAtTime(isEffectivelyMuted ? 0 : micGainPercent / 100, ctx.currentTime, 0.018);
    }
    const stream = rawStreamRef.current;
    if (stream) {
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !isEffectivelyMuted;
      });
    }
    const processed = processedStreamRef.current;
    if (processed) {
      processed.getAudioTracks().forEach((track) => {
        track.enabled = !isEffectivelyMuted;
      });
    }
    if (isEffectivelyMuted) {
      setIsSpeaking(false);
      setMicLevel(0);
    }
  }, [isEffectivelyMuted, micGainPercent, voiceJoined]);

  useEffect(() => {
    const gate = noiseGateNodeRef.current;
    const ctx = audioCtxRef.current;
    if (!gate || !ctx) return;
    const enabledParam = gate.parameters.get('gateEnabled');
    const threshParam = gate.parameters.get('thresholdDb');
    if (enabledParam) enabledParam.setValueAtTime(noiseGateEnabled ? 1 : 0, ctx.currentTime);
    if (threshParam) threshParam.setValueAtTime(noiseGateThresholdDb, ctx.currentTime);
  }, [noiseGateEnabled, noiseGateThresholdDb]);

  // Dispatch signaling via WS/Socket.IO or Firestore fallback
  const dispatchSignal = useCallback((toPeerId: string, signal: WebRtcSignal) => {
    if (!wsConnectedRef.current && firebaseUserRef.current) {
      const targetPeer = firestorePeersRef.current.find((p) => p.peerId === toPeerId);
      if (targetPeer?.ownerUid) {
        sendFirestoreRtcSignal({
          roomId,
          fromPeerId: localPeerId,
          toPeerId,
          fromUid: firebaseUserRef.current.uid,
          toUid: targetPeer.ownerUid,
          signal,
        }).catch(() => {});
        return;
      }
    }
    sendSignalRef.current(toPeerId, signal);
  }, [roomId, localPeerId]);

  // Update per-peer remote GainNode + StereoPannerNode dynamically
  const applyRemoteAudioMix = useCallback(
    (peerId: string, gainNode: GainNode | null, pannerNode: StereoPannerNode | null) => {
      const ctx = audioCtxRef.current;
      if (!ctx || !gainNode) return;
      const baseVol = (peerVolumesRef.current[peerId] ?? 100) / 100;
      const isIndivMuted = Boolean(mutedPeersRef.current[peerId]);
      const isGlobalDeaf = deafenedRef.current;

      let panVal = 0;
      let distAtten = 1;
      if (spatialEnabledRef.current) {
        const mix = computeSpatialMix({
          localPeerId,
          remotePeerId: peerId,
          tokens: tokensRef.current,
          gridSizePx: gridMetaRef.current.gridSizePx,
          feetPerSquare: gridMetaRef.current.feetPerSquare,
        });
        panVal = mix.pan;
        distAtten = mix.attenuation;
      }

      const targetGain = isGlobalDeaf || isIndivMuted ? 0 : Math.min(2, baseVol * distAtten);
      gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.045);
      if (pannerNode) {
        pannerNode.pan.setTargetAtTime(panVal, ctx.currentTime, 0.045);
      }
    },
    [localPeerId]
  );

  // Re-evaluate spatial pan & distance attenuation whenever tokens or deafen/volume states change
  useEffect(() => {
    if (!voiceJoined) return;
    for (const [peerId, entry] of peersRef.current.entries()) {
      applyRemoteAudioMix(peerId, entry.gainNode, entry.pannerNode);
    }
    for (const [peerId, entry] of sfuRemoteEntriesRef.current.entries()) {
      applyRemoteAudioMix(peerId, entry.gainNode, entry.pannerNode);
    }
  }, [
    voiceJoined,
    tokens,
    gridSizePx,
    feetPerSquare,
    spatialAudioEnabled,
    deafened,
    peerVolumes,
    mutedPeers,
    applyRemoteAudioMix,
  ]);

  const attachRemoteStreamToMixer = useCallback(
    (peerId: string, stream: MediaStream) => {
      const ctx = audioCtxRef.current;
      if (!ctx) return null;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      // Hidden muted <audio> keeps Chromium WebRTC decoder clocked cleanly
      const anchorAudio = document.createElement('audio');
      anchorAudio.autoplay = true;
      anchorAudio.muted = true;
      anchorAudio.setAttribute('playsinline', 'true');
      anchorAudio.srcObject = stream;
      anchorAudio.play().catch(() => {});

      const sourceNode = ctx.createMediaStreamSource(stream);
      const pannerNode =
        typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      const gainNode = ctx.createGain();
      const analyserNode = ctx.createAnalyser();
      analyserNode.fftSize = 128;

      if (pannerNode) {
        sourceNode.connect(pannerNode);
        pannerNode.connect(gainNode);
      } else {
        sourceNode.connect(gainNode);
      }
      gainNode.connect(analyserNode);
      analyserNode.connect(ctx.destination);

      applyRemoteAudioMix(peerId, gainNode, pannerNode);
      return { anchorAudio, sourceNode, pannerNode, gainNode, analyserNode };
    },
    [applyRemoteAudioMix]
  );

  const closeMeshPeer = useCallback((remotePeerId: string) => {
    const entry = peersRef.current.get(remotePeerId);
    if (!entry) return;
    try {
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.onnegotiationneeded = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.close();
    } catch {
      // Ignore close error
    }
    try {
      entry.sourceNode?.disconnect();
      entry.pannerNode?.disconnect();
      entry.gainNode?.disconnect();
      entry.analyserNode?.disconnect();
      entry.anchorAudio.pause();
      entry.anchorAudio.srcObject = null;
    } catch {
      // Ignore audio cleanup error
    }
    peersRef.current.delete(remotePeerId);
    setConnectedPeers((prev) => {
      const next = { ...prev };
      delete next[remotePeerId];
      return next;
    });
    setPeerTelemetry((prev) => {
      const next = { ...prev };
      delete next[remotePeerId];
      return next;
    });
  }, []);

  const getOrCreateMeshPeer = useCallback(
    (remotePeerId: string): MeshPeerEntry => {
      const existing = peersRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      const anchorAudio = document.createElement('audio');
      anchorAudio.autoplay = true;
      anchorAudio.muted = true;
      anchorAudio.setAttribute('playsinline', 'true');

      const entry: MeshPeerEntry = {
        pc,
        anchorAudio,
        sourceNode: null,
        pannerNode: null,
        gainNode: null,
        analyserNode: null,
        pendingCandidates: [],
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        restartAttempted: false,
        prevBytesReceived: 0,
        prevStatsAt: 0,
      };

      const stream = processedStreamRef.current || rawStreamRef.current;
      if (stream) {
        stream.getAudioTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });
      }

      // Perfect Negotiation Pattern: only deterministic initiator offers initially, both may renegotiate once established
      pc.onnegotiationneeded = async () => {
        if (localPeerId > remotePeerId && !pc.currentRemoteDescription) {
          return;
        }
        try {
          entry.makingOffer = true;
          const offer = await pc.createOffer();
          const tunedSdp = offer.sdp ? tuneOpusSdp(offer.sdp, codecPresetRef.current) : offer.sdp;
          await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
          if (pc.localDescription) {
            dispatchSignal(remotePeerId, {
              kind: 'offer',
              sdp: pc.localDescription.toJSON(),
            });
          }
        } catch {
          // Ignore transient negotiation race
        } finally {
          entry.makingOffer = false;
        }
      };

      pc.onicecandidate = (evt) => {
        if (evt.candidate) {
          dispatchSignal(remotePeerId, {
            kind: 'ice',
            candidate: evt.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (evt) => {
        const remoteStream = evt.streams[0] || new MediaStream([evt.track]);
        if (entry.sourceNode) {
          try {
            entry.sourceNode.disconnect();
            entry.pannerNode?.disconnect();
            entry.gainNode?.disconnect();
            entry.analyserNode?.disconnect();
          } catch {
            // Ignore cleanup
          }
        }
        const attached = attachRemoteStreamToMixer(remotePeerId, remoteStream);
        if (attached) {
          entry.anchorAudio = attached.anchorAudio;
          entry.sourceNode = attached.sourceNode;
          entry.pannerNode = attached.pannerNode;
          entry.gainNode = attached.gainNode;
          entry.analyserNode = attached.analyserNode;
        }
      };

      pc.onconnectionstatechange = async () => {
        const state = pc.connectionState;
        setConnectedPeers((prev) => ({ ...prev, [remotePeerId]: state }));

        if (state === 'connected') {
          entry.restartAttempted = false;
          return;
        }

        if (
          (state === 'disconnected' || state === 'failed') &&
          !entry.restartAttempted &&
          localPeerId < remotePeerId
        ) {
          entry.restartAttempted = true;
          try {
            const freshServers = await fetchDynamicIceServers();
            pc.setConfiguration({ iceServers: freshServers });
            const offer = await pc.createOffer({ iceRestart: true });
            const tunedSdp = offer.sdp ? tuneOpusSdp(offer.sdp, codecPresetRef.current) : offer.sdp;
            await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
            if (pc.localDescription) {
              dispatchSignal(remotePeerId, {
                kind: 'offer',
                sdp: pc.localDescription.toJSON(),
              });
            }
          } catch {
            if (state === 'failed') closeMeshPeer(remotePeerId);
          }
        } else if (state === 'closed') {
          closeMeshPeer(remotePeerId);
        }
      };

      peersRef.current.set(remotePeerId, entry);
      return entry;
    },
    [attachRemoteStreamToMixer, closeMeshPeer, dispatchSignal, fetchDynamicIceServers, localPeerId]
  );

  const leaveVoice = useCallback(() => {
    voiceJoinedRef.current = false;
    isJoiningRef.current = false;
    pendingIncomingSignalsRef.current = [];

    if (meterTimerRef.current !== null) {
      clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (statsTimerRef.current !== null) {
      clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }

    if (livekitRoomRef.current) {
      livekitRoomRef.current.disconnect().catch(() => {});
      livekitRoomRef.current = null;
    }
    for (const entry of sfuRemoteEntriesRef.current.values()) {
      try {
        entry.sourceNode?.disconnect();
        entry.pannerNode?.disconnect();
        entry.gainNode?.disconnect();
        entry.analyserNode?.disconnect();
        entry.anchorAudio.pause();
        entry.anchorAudio.srcObject = null;
      } catch {
        // Ignore cleanup
      }
    }
    sfuRemoteEntriesRef.current.clear();

    const openIds: string[] = Array.from(peersRef.current.keys());
    for (const peerId of openIds) {
      closeMeshPeer(peerId);
    }

    try {
      testMonitorGainRef.current?.disconnect();
      rawSourceRef.current?.disconnect();
      highpassRef.current?.disconnect();
      noiseGateNodeRef.current?.disconnect();
      compressorRef.current?.disconnect();
      preampGainRef.current?.disconnect();
      localAnalyserRef.current?.disconnect();
    } catch {
      // Ignore node disconnect failure
    }
    testMonitorGainRef.current = null;
    rawSourceRef.current = null;
    highpassRef.current = null;
    noiseGateNodeRef.current = null;
    compressorRef.current = null;
    preampGainRef.current = null;
    localAnalyserRef.current = null;
    outgoingDestRef.current = null;

    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    if (rawStreamRef.current) {
      rawStreamRef.current.getTracks().forEach((t) => t.stop());
      rawStreamRef.current = null;
    }
    if (processedStreamRef.current) {
      processedStreamRef.current.getTracks().forEach((t) => t.stop());
      processedStreamRef.current = null;
    }

    if (firebaseUserRef.current && !wsConnectedRef.current) {
      removeFirestoreVoicePeer(roomId, localPeerId).catch(() => {});
    }

    setTestMicActive(false);
    setVoiceJoined(false);
    setIsSpeaking(false);
    setMicLevel(0);
    setRemoteSpeaking({});
    setRemoteLevels({});
    setConnectedPeers({});
    setPeerTelemetry({});
    setPttHeld(false);
  }, [closeMeshPeer, localPeerId, roomId]);

  const buildLocalAudioDspGraph = useCallback(
    async (stream: MediaStream) => {
      const ctx = createAudioContext();
      if (!ctx) {
        processedStreamRef.current = stream;
        return stream;
      }
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      audioCtxRef.current = ctx;

      // Apply selected speaker output device if supported by browser AudioContext
      if (
        selectedOutputId &&
        selectedOutputId !== 'default' &&
        'setSinkId' in ctx &&
        typeof (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId ===
          'function'
      ) {
        (ctx as AudioContext & { setSinkId: (id: string) => Promise<void> })
          .setSinkId(selectedOutputId)
          .catch(() => {});
      }

      const rawSource = ctx.createMediaStreamSource(stream);
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.setValueAtTime(85, ctx.currentTime);
      highpass.Q.setValueAtTime(0.7, ctx.currentTime);

      const gateNode = await attachNoiseGateWorklet(ctx);
      if (gateNode) {
        gateNode.parameters.get('gateEnabled')?.setValueAtTime(noiseGateEnabled ? 1 : 0, ctx.currentTime);
        gateNode.parameters.get('thresholdDb')?.setValueAtTime(noiseGateThresholdDb, ctx.currentTime);
        gateNode.port.onmessage = (evt) => {
          if (typeof evt.data?.gateOpen === 'boolean') {
            setGateOpen(evt.data.gateOpen);
          }
        };
      }

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-18, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(4, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.14, ctx.currentTime);

      const preamp = ctx.createGain();
      preamp.gain.setValueAtTime(
        micMuted || (pttEnabled && !pttHeld) ? 0 : micGainPercent / 100,
        ctx.currentTime
      );

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      const outgoingDest = ctx.createMediaStreamDestination();

      rawSource.connect(highpass);
      if (gateNode) {
        highpass.connect(gateNode);
        gateNode.connect(compressor);
      } else {
        highpass.connect(compressor);
      }
      compressor.connect(preamp);
      preamp.connect(analyser);
      preamp.connect(outgoingDest);

      rawSourceRef.current = rawSource;
      highpassRef.current = highpass;
      noiseGateNodeRef.current = gateNode;
      compressorRef.current = compressor;
      preampGainRef.current = preamp;
      localAnalyserRef.current = analyser;
      outgoingDestRef.current = outgoingDest;
      processedStreamRef.current = outgoingDest.stream;

      // Live 12fps local + remote speaking level meter loop
      const localBuf = new Uint8Array(analyser.frequencyBinCount);
      meterTimerRef.current = setInterval(() => {
        const trackEnabled = rawStreamRef.current?.getAudioTracks()[0]?.enabled ?? false;
        if (!trackEnabled) {
          setMicLevel(0);
          setIsSpeaking(false);
        } else {
          analyser.getByteTimeDomainData(localBuf);
          let sumSq = 0;
          for (let i = 0; i < localBuf.length; i++) {
            const norm = (localBuf[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / localBuf.length);
          const scaled = Math.min(1, rms * 6.2);
          setMicLevel(scaled);
          setIsSpeaking(scaled > 0.09);
        }

        // Measure remote speaking levels directly from Web Audio AnalyserNodes
        const nextLevels: Record<string, number> = {};
        const nextSpeaking: Record<string, boolean> = {};
        const inspectAnalyser = (peerId: string, node: AnalyserNode | null) => {
          if (!node) return;
          const rBuf = new Uint8Array(node.frequencyBinCount);
          node.getByteTimeDomainData(rBuf);
          let rSum = 0;
          for (let i = 0; i < rBuf.length; i++) {
            const norm = (rBuf[i] - 128) / 128;
            rSum += norm * norm;
          }
          const rLvl = Math.min(1, Math.sqrt(rSum / rBuf.length) * 6.0);
          nextLevels[peerId] = rLvl;
          nextSpeaking[peerId] = rLvl > 0.07;
        };
        for (const [peerId, entry] of peersRef.current.entries()) {
          inspectAnalyser(peerId, entry.analyserNode);
        }
        for (const [peerId, entry] of sfuRemoteEntriesRef.current.entries()) {
          inspectAnalyser(peerId, entry.analyserNode);
        }
        setRemoteLevels(nextLevels);
        setRemoteSpeaking(nextSpeaking);
      }, 85);

      return outgoingDest.stream;
    },
    [micGainPercent, micMuted, noiseGateEnabled, noiseGateThresholdDb, pttEnabled, pttHeld, selectedOutputId]
  );

  // Live microphone switching without disconnecting active calls
  const switchInputDevice = useCallback(
    async (deviceId: string) => {
      setSelectedInputId(deviceId);
      if (!voiceJoined || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        return;
      }
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: deviceId && deviceId !== 'default' ? { exact: deviceId } : undefined,
            echoCancellation: true,
            noiseSuppression: noiseGateNodeRef.current ? false : true,
            autoGainControl: true,
          },
          video: false,
        });
        const mutedNow = micMuted || (pttEnabled && !pttHeld);
        nextStream.getAudioTracks().forEach((t) => {
          t.enabled = !mutedNow;
        });
        const oldStream = rawStreamRef.current;
        rawStreamRef.current = nextStream;

        const ctx = audioCtxRef.current;
        const hp = highpassRef.current;
        if (ctx && hp) {
          rawSourceRef.current?.disconnect();
          const newSrc = ctx.createMediaStreamSource(nextStream);
          newSrc.connect(hp);
          rawSourceRef.current = newSrc;
        } else {
          processedStreamRef.current = nextStream;
          const nextAudioTrack = nextStream.getAudioTracks()[0] || null;
          for (const entry of peersRef.current.values()) {
            const sender = entry.pc.getSenders().find((s) => s.track?.kind === 'audio');
            if (sender) {
              sender.replaceTrack(nextAudioTrack).catch(() => {});
            }
          }
        }
        oldStream?.getTracks().forEach((t) => t.stop());
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Failed to switch microphone input.');
      }
    },
    [micMuted, pttEnabled, pttHeld, voiceJoined]
  );

  const switchOutputDevice = useCallback(async (deviceId: string) => {
    setSelectedOutputId(deviceId);
    const ctx = audioCtxRef.current;
    if (
      ctx &&
      'setSinkId' in ctx &&
      typeof (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId ===
        'function'
    ) {
      try {
        await (ctx as AudioContext & { setSinkId: (id: string) => Promise<void> }).setSinkId(
          deviceId === 'default' ? '' : deviceId
        );
      } catch {
        // Ignore unsupported output device switch
      }
    }
  }, []);

  const connectLiveKitChannel = useCallback(
    async (targetChannel: VoiceChannelId, processedStream: MediaStream): Promise<boolean> => {
      if (!apiHttpOrigin) return false;
      try {
        const lkRes = await fetch(`${apiHttpOrigin}/api/rtc/livekit-token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomId,
            channel: targetChannel,
            peerId: localPeerId,
            name: localPeerName,
          }),
        });
        if (!lkRes.ok) return false;
        const lkData = (await lkRes.json()) as {
          configured?: boolean;
          url?: string;
          token?: string;
        };
        if (!lkData.configured || !lkData.url || !lkData.token) return false;

        const lkRoom = new Room({ adaptiveStream: true, dynacast: true });
        lkRoom
          .on(
            RoomEvent.TrackSubscribed,
            (track: RemoteTrack, _pub, participant: RemoteParticipant) => {
              if (track.kind !== Track.Kind.Audio || !track.mediaStreamTrack) return;
              const stream = new MediaStream([track.mediaStreamTrack]);
              const attached = attachRemoteStreamToMixer(participant.identity, stream);
              if (attached) {
                sfuRemoteEntriesRef.current.set(participant.identity, attached);
              }
              setConnectedPeers((prev) => ({
                ...prev,
                [participant.identity]: 'connected',
              }));
              setPeerTelemetry((prev) => ({
                ...prev,
                [participant.identity]: {
                  connectionState: 'connected',
                  rttMs: null,
                  packetLossPct: 0,
                  bitrateKbps: codecPresetRef.current === 'studio' ? 96 : 32,
                  iceType: 'sfu',
                  distanceFt: null,
                },
              }));
            }
          )
          .on(
            RoomEvent.TrackUnsubscribed,
            (_track: RemoteTrack, _pub, participant: RemoteParticipant) => {
              const entry = sfuRemoteEntriesRef.current.get(participant.identity);
              if (entry) {
                try {
                  entry.sourceNode?.disconnect();
                  entry.pannerNode?.disconnect();
                  entry.gainNode?.disconnect();
                  entry.analyserNode?.disconnect();
                  entry.anchorAudio.pause();
                  entry.anchorAudio.srcObject = null;
                } catch {
                  // Ignore cleanup
                }
                sfuRemoteEntriesRef.current.delete(participant.identity);
              }
              setConnectedPeers((prev) => {
                const next = { ...prev };
                delete next[participant.identity];
                return next;
              });
            }
          );

        await lkRoom.connect(lkData.url, lkData.token);
        const outTrack = processedStream.getAudioTracks()[0];
        if (outTrack) {
          const localAudio = new LocalAudioTrack(outTrack, undefined, false);
          await lkRoom.localParticipant.publishTrack(localAudio);
        }
        livekitRoomRef.current = lkRoom;
        return true;
      } catch {
        return false;
      }
    },
    [apiHttpOrigin, attachRemoteStreamToMixer, localPeerId, localPeerName, roomId]
  );

  // Local Mic Loopback Self-Test (verifies mic + AudioWorklet noise gate even solo)
  const toggleMicTest = useCallback(async () => {
    setVoiceError(null);
    if (testMicActive) {
      if (testMonitorGainRef.current) {
        try {
          testMonitorGainRef.current.disconnect();
        } catch {
          // Ignore disconnect
        }
        testMonitorGainRef.current = null;
      }
      setTestMicActive(false);
      if (!voiceJoinedRef.current) {
        leaveVoice();
      }
      return;
    }

    if (voiceJoinedRef.current) {
      const ctx = audioCtxRef.current;
      const preamp = preampGainRef.current;
      if (ctx && preamp) {
        const monitor = ctx.createGain();
        monitor.gain.setValueAtTime(0.8, ctx.currentTime);
        preamp.connect(monitor);
        monitor.connect(ctx.destination);
        testMonitorGainRef.current = monitor;
        setTestMicActive(true);
      }
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setVoiceError('Microphone capture requires HTTPS or localhost.');
      return;
    }

    try {
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId:
            selectedInputId && selectedInputId !== 'default'
              ? { exact: selectedInputId }
              : undefined,
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
          sampleRate: 48000,
        },
        video: false,
      });
      rawStreamRef.current = rawStream;
      refreshAudioDevices();
      await buildLocalAudioDspGraph(rawStream);
      const ctx = audioCtxRef.current;
      const preamp = preampGainRef.current;
      if (ctx && preamp) {
        const monitor = ctx.createGain();
        monitor.gain.setValueAtTime(0.85, ctx.currentTime);
        preamp.connect(monitor);
        monitor.connect(ctx.destination);
        testMonitorGainRef.current = monitor;
      }
      setTestMicActive(true);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const friendly = /permission|notallowed/i.test(rawMsg)
        ? 'Microphone permission blocked. Allow mic access in browser settings.'
        : /notfound|device/i.test(rawMsg)
        ? 'No microphone input device found.'
        : rawMsg || 'Microphone check failed.';
      setVoiceError(friendly);
      leaveVoice();
    }
  }, [buildLocalAudioDspGraph, leaveVoice, refreshAudioDevices, selectedInputId, testMicActive]);

  const joinVoice = useCallback(async () => {
    setVoiceError(null);
    if (isJoiningRef.current || voiceJoinedRef.current) return;

    // Tear down any pre-join mic loopback cleanly before joining live party voice
    if (testMonitorGainRef.current || testMicActive) {
      leaveVoice();
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setVoiceError('Microphone capture requires HTTPS or localhost.');
      return;
    }

    isJoiningRef.current = true;
    try {
      await fetchDynamicIceServers();

      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId:
            selectedInputId && selectedInputId !== 'default'
              ? { exact: selectedInputId }
              : undefined,
          echoCancellation: true,
          // Disable redundant browser suppressor when custom AudioWorklet gate runs to prevent robotic voice
          noiseSuppression: false,
          autoGainControl: true,
          channelCount: codecPreset === 'studio' ? 2 : 1,
          sampleRate: 48000,
        },
        video: false,
      });
      rawStream.getAudioTracks().forEach((track) => {
        track.enabled = !(micMuted || (pttEnabled && !pttHeld));
      });
      rawStreamRef.current = rawStream;
      refreshAudioDevices();

      const processedStream = await buildLocalAudioDspGraph(rawStream);
      const connectedViaLiveKit = await connectLiveKitChannel(voiceChannel, processedStream);

      if (connectedViaLiveKit) {
        setEngineMode('livekit-sfu');
        setIceProvider('livekit-sfu');
      } else {
        setEngineMode(usingFirestoreSignaling ? 'firestore-mesh' : 'webrtc-mesh');
      }

      // Poll WebRTC peer stats every 2.5s for RTT, Packet Loss, Bitrate & ICE Relay telemetry
      statsTimerRef.current = setInterval(async () => {
        for (const [peerId, entry] of peersRef.current.entries()) {
          if (entry.pc.connectionState !== 'connected') continue;
          try {
            const stats = await entry.pc.getStats();
            let rttMs: number | null = null;
            let iceType: PeerVoiceTelemetry['iceType'] = 'unknown';
            let packetLossPct: number | null = null;
            let bitrateKbps: number | null = null;
            let localCandId: string | null = null;

            stats.forEach((report) => {
              if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
                if (typeof report.currentRoundTripTime === 'number') {
                  rttMs = Math.round(report.currentRoundTripTime * 1000);
                }
                localCandId = report.localCandidateId || null;
              }
              if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                const received = Number(report.packetsReceived || 0);
                const lost = Number(report.packetsLost || 0);
                if (received + lost > 0) {
                  packetLossPct = Math.round((lost / (received + lost)) * 1000) / 10;
                }
                const bytes = Number(report.bytesReceived || 0);
                const now = Date.now();
                if (entry.prevStatsAt > 0 && now > entry.prevStatsAt && bytes >= entry.prevBytesReceived) {
                  const deltaBytes = bytes - entry.prevBytesReceived;
                  const deltaSec = (now - entry.prevStatsAt) / 1000;
                  bitrateKbps = Math.round((deltaBytes * 8) / deltaSec / 1000);
                }
                entry.prevBytesReceived = bytes;
                entry.prevStatsAt = now;
              }
            });

            if (localCandId) {
              const cand = stats.get(localCandId);
              if (cand?.candidateType === 'relay') iceType = 'turn-relay';
              else if (cand?.candidateType === 'srflx' || cand?.candidateType === 'prflx') iceType = 'stun';
              else if (cand?.candidateType === 'host') iceType = 'host';
            }

            const spatial = spatialEnabledRef.current
              ? computeSpatialMix({
                  localPeerId,
                  remotePeerId: peerId,
                  tokens: tokensRef.current,
                  gridSizePx: gridMetaRef.current.gridSizePx,
                  feetPerSquare: gridMetaRef.current.feetPerSquare,
                })
              : { distanceFt: null };

            setPeerTelemetry((prev) => ({
              ...prev,
              [peerId]: {
                connectionState: entry.pc.connectionState,
                rttMs,
                packetLossPct,
                bitrateKbps,
                iceType,
                distanceFt: spatial.distanceFt,
              },
            }));
          } catch {
            // Ignore getStats race on closing peer
          }
        }
      }, 2500);

      isJoiningRef.current = false;
      voiceJoinedRef.current = true;
      setVoiceJoined(true);
    } catch (err) {
      isJoiningRef.current = false;
      const rawMsg = err instanceof Error ? err.message : '';
      const message = /permission|notallowed/i.test(rawMsg)
        ? 'Microphone permission blocked. Allow mic access in browser site settings.'
        : /notfound|device/i.test(rawMsg)
        ? 'No microphone input device detected.'
        : rawMsg || 'Microphone permission denied or no audio input device found.';
      setVoiceError(message);
      leaveVoice();
    }
  }, [
    buildLocalAudioDspGraph,
    codecPreset,
    connectLiveKitChannel,
    fetchDynamicIceServers,
    leaveVoice,
    localPeerId,
    micMuted,
    pttEnabled,
    pttHeld,
    refreshAudioDevices,
    selectedInputId,
    testMicActive,
    usingFirestoreSignaling,
    voiceChannel,
  ]);

  // Seamless live channel switching across Mesh & LiveKit SFU without kicking user out of voice
  const switchVoiceChannel = useCallback(
    async (nextChannel: VoiceChannelId) => {
      if (nextChannel === voiceChannel) return;
      setVoiceChannel(nextChannel);

      if (voiceJoinedRef.current && livekitRoomRef.current) {
        livekitRoomRef.current.disconnect().catch(() => {});
        livekitRoomRef.current = null;
        for (const entry of sfuRemoteEntriesRef.current.values()) {
          try {
            entry.sourceNode?.disconnect();
            entry.pannerNode?.disconnect();
            entry.gainNode?.disconnect();
            entry.analyserNode?.disconnect();
            entry.anchorAudio.pause();
            entry.anchorAudio.srcObject = null;
          } catch {
            // Ignore cleanup
          }
        }
        sfuRemoteEntriesRef.current.clear();
        setConnectedPeers({});

        const stream = processedStreamRef.current || rawStreamRef.current;
        if (stream) {
          const ok = await connectLiveKitChannel(nextChannel, stream);
          if (ok) {
            setEngineMode('livekit-sfu');
            setIceProvider('livekit-sfu');
          } else {
            setEngineMode(usingFirestoreSignaling ? 'firestore-mesh' : 'webrtc-mesh');
          }
        }
      }
    },
    [connectLiveKitChannel, usingFirestoreSignaling, voiceChannel]
  );

  // Sync Firestore voice peer & signaling subscription when using Firestore fallback
  useEffect(() => {
    if (!usingFirestoreSignaling || !firebaseUser) {
      setFirestorePeers([]);
      return;
    }

    const unsub = subscribeFirestoreVoiceRoom({
      roomId,
      uid: firebaseUser.uid,
      onPeers: setFirestorePeers,
      onSignal: (fromPeerId, signal) => {
        incomingSignalRef.current(fromPeerId, signal);
      },
    });

    return () => unsub();
  }, [usingFirestoreSignaling, firebaseUser, roomId]);

  useEffect(() => {
    if (!usingFirestoreSignaling || !firebaseUser) return;
    upsertFirestoreVoicePeer({
      roomId,
      peerId: localPeerId,
      uid: firebaseUser.uid,
      name: localPeerName,
      color: localPeerColor,
      role: localRole,
      voiceJoined,
      micMuted: isEffectivelyMuted,
      isSpeaking,
      voiceChannel,
    }).catch(() => {});
  }, [
    usingFirestoreSignaling,
    firebaseUser,
    roomId,
    localPeerId,
    localPeerName,
    localPeerColor,
    localRole,
    voiceJoined,
    isEffectivelyMuted,
    isSpeaking,
    voiceChannel,
  ]);

  // Dial peers in the SAME voiceChannel cleanly (when not using LiveKit SFU)
  useEffect(() => {
    if (!voiceJoined || livekitRoomRef.current) return;

    const remoteChannelPeers = effectiveVoiceParticipants.filter(
      (p) =>
        p.peerId !== localPeerId &&
        p.voiceJoined &&
        (p.voiceChannel || 'main-hall') === voiceChannel
    );
    const activeIds = new Set(remoteChannelPeers.map((p) => p.peerId));

    const openIds: string[] = Array.from(peersRef.current.keys());
    for (const peerId of openIds) {
      if (!activeIds.has(peerId)) {
        closeMeshPeer(peerId);
      }
    }

    remoteChannelPeers.forEach(async (peer) => {
      if (peersRef.current.has(peer.peerId)) return;
      const entry = getOrCreateMeshPeer(peer.peerId);
      const hasAddedTracks = entry.pc.getSenders().length > 0;
      // Only manually create an initial offer if no tracks triggered onnegotiationneeded
      if (!hasAddedTracks && localPeerId < peer.peerId && entry.pc.signalingState === 'stable') {
        try {
          entry.makingOffer = true;
          const offer = await entry.pc.createOffer();
          const tunedSdp = offer.sdp ? tuneOpusSdp(offer.sdp, codecPresetRef.current) : offer.sdp;
          await entry.pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
          if (entry.pc.localDescription) {
            dispatchSignal(peer.peerId, {
              kind: 'offer',
              sdp: entry.pc.localDescription.toJSON(),
            });
          }
        } catch {
          closeMeshPeer(peer.peerId);
        } finally {
          entry.makingOffer = false;
        }
      }
    });
  }, [
    voiceJoined,
    effectiveVoiceParticipants,
    localPeerId,
    voiceChannel,
    getOrCreateMeshPeer,
    closeMeshPeer,
    dispatchSignal,
  ]);

  // Perfect Negotiation Incoming Signal Handler (with pre-join signal buffer so offers aren't dropped while mic initializes)
  const handleIncomingSignal = useCallback(
    async (fromPeerId: string, signal: WebRtcSignal) => {
      if (livekitRoomRef.current) return;
      if (!voiceJoinedRef.current) {
        if (isJoiningRef.current || pendingIncomingSignalsRef.current.length < 40) {
          const cutoff = Date.now() - 15000;
          pendingIncomingSignalsRef.current = pendingIncomingSignalsRef.current
            .filter((item) => item.at >= cutoff)
            .slice(-39);
          pendingIncomingSignalsRef.current.push({ fromPeerId, signal, at: Date.now() });
        }
        return;
      }

      const entry = getOrCreateMeshPeer(fromPeerId);
      const polite = localPeerId < fromPeerId;

      try {
        if (signal.kind === 'offer' || signal.kind === 'answer') {
          const desc = new RTCSessionDescription(signal.sdp);
          const readyForOffer =
            !entry.makingOffer &&
            (entry.pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
          const offerCollision = desc.type === 'offer' && !readyForOffer;

          entry.ignoreOffer = !polite && offerCollision;
          if (entry.ignoreOffer) return;

          entry.isSettingRemoteAnswerPending = desc.type === 'answer';
          await entry.pc.setRemoteDescription(desc);
          entry.isSettingRemoteAnswerPending = false;

          const buffered = entry.pendingCandidates;
          entry.pendingCandidates = [];
          for (const cand of buffered) {
            try {
              await entry.pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch {
              // Ignore stale queued ICE candidate so SDP answer creation proceeds
            }
          }

          if (desc.type === 'offer') {
            const answer = await entry.pc.createAnswer();
            const tunedSdp = answer.sdp
              ? tuneOpusSdp(answer.sdp, codecPresetRef.current)
              : answer.sdp;
            await entry.pc.setLocalDescription({ type: answer.type, sdp: tunedSdp });
            if (entry.pc.localDescription) {
              dispatchSignal(fromPeerId, {
                kind: 'answer',
                sdp: entry.pc.localDescription.toJSON(),
              });
            }
          }
        } else if (signal.kind === 'ice') {
          try {
            if (entry.pc.remoteDescription) {
              await entry.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } else {
              entry.pendingCandidates.push(signal.candidate);
            }
          } catch (err) {
            if (!entry.ignoreOffer) throw err;
          }
        }
      } catch {
        // Ignore transient signaling race during peer reconnect
      }
    },
    [getOrCreateMeshPeer, localPeerId, dispatchSignal]
  );

  // Flush any WebRTC offers/ICE packets that arrived while microphone setup was in flight
  useEffect(() => {
    if (!voiceJoined || livekitRoomRef.current) return;
    if (pendingIncomingSignalsRef.current.length === 0) return;
    const queued = [...pendingIncomingSignalsRef.current];
    pendingIncomingSignalsRef.current = [];
    const cutoff = Date.now() - 15000;
    (async () => {
      for (const item of queued) {
        if (item.at < cutoff) continue;
        await handleIncomingSignal(item.fromPeerId, item.signal);
      }
    })();
  }, [voiceJoined, handleIncomingSignal]);

  const incomingSignalRef = useRef(handleIncomingSignal);
  incomingSignalRef.current = handleIncomingSignal;

  // Trigger Web Audio Soundboard cue mixed into outgoing WebRTC stream + local monitor
  const triggerSoundboardCue = useCallback(
    (cueId: SoundboardCueMeta['id']) => {
      const ctx = audioCtxRef.current || createAudioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      playSoundboardCue(
        ctx,
        cueId,
        deafenedRef.current ? 0 : 0.34,
        voiceJoined ? outgoingDestRef.current : null
      );
      if (!audioCtxRef.current) {
        setTimeout(() => ctx.close().catch(() => {}), 2200);
      }
      onSoundboardTrigger?.(voiceChannel, cueId);
    },
    [onSoundboardTrigger, voiceChannel, voiceJoined]
  );

  const setPeerVolume = useCallback(
    (peerId: string, volumePercent: number) => {
      const clamped = Math.min(200, Math.max(0, Math.round(volumePercent)));
      setPeerVolumes((prev) => ({ ...prev, [peerId]: clamped }));
      peerVolumesRef.current = { ...peerVolumesRef.current, [peerId]: clamped };
      const meshEntry = peersRef.current.get(peerId);
      if (meshEntry) applyRemoteAudioMix(peerId, meshEntry.gainNode, meshEntry.pannerNode);
      const sfuEntry = sfuRemoteEntriesRef.current.get(peerId);
      if (sfuEntry) applyRemoteAudioMix(peerId, sfuEntry.gainNode, sfuEntry.pannerNode);
    },
    [applyRemoteAudioMix]
  );

  const togglePeerLocalMute = useCallback(
    (peerId: string) => {
      setMutedPeers((prev) => {
        const next = { ...prev, [peerId]: !prev[peerId] };
        mutedPeersRef.current = next;
        const meshEntry = peersRef.current.get(peerId);
        if (meshEntry) applyRemoteAudioMix(peerId, meshEntry.gainNode, meshEntry.pannerNode);
        const sfuEntry = sfuRemoteEntriesRef.current.get(peerId);
        if (sfuEntry) applyRemoteAudioMix(peerId, sfuEntry.gainNode, sfuEntry.pannerNode);
        return next;
      });
    },
    [applyRemoteAudioMix]
  );

  // Ensure AudioContext resumes cleanly whenever user undeafens
  useEffect(() => {
    if (!deafened && audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
  }, [deafened]);

  useEffect(() => {
    return () => {
      leaveVoice();
    };
  }, [roomId, leaveVoice]);

  return {
    voiceJoined,
    testMicActive,
    micMuted: isEffectivelyMuted,
    rawMuted: micMuted,
    deafened,
    pttEnabled,
    pttKey,
    pttHeld,
    voiceChannel,
    codecPreset,
    micGainPercent,
    noiseGateEnabled,
    noiseGateThresholdDb,
    gateOpen,
    spatialAudioEnabled,
    isSpeaking,
    micLevel,
    remoteSpeaking,
    remoteLevels,
    voiceError,
    engineMode,
    iceProvider,
    turnActive,
    peerVolumes,
    mutedPeers,
    connectedPeers,
    peerTelemetry,
    inputDevices,
    outputDevices,
    selectedInputId,
    selectedOutputId,
    firebaseUser,
    firebaseAuthBusy,
    usingFirestoreSignaling,
    effectiveVoiceParticipants,
    setMicMuted,
    setDeafened,
    setPttEnabled,
    setPttKey,
    setPttHeld,
    switchVoiceChannel,
    setCodecPreset,
    setMicGainPercent,
    setNoiseGateEnabled,
    setNoiseGateThresholdDb,
    setSpatialAudioEnabled,
    setPeerVolume,
    togglePeerLocalMute,
    switchInputDevice,
    switchOutputDevice,
    signInCloudVoice,
    signOutCloudVoice,
    triggerSoundboardCue,
    toggleMicTest,
    joinVoice,
    leaveVoice,
    handleIncomingSignal,
  };
}
