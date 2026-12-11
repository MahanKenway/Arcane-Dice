import React, { useId, useState } from 'react';
import {
  Broadcast,
  CaretDown,
  CaretUp,
  CloudCheck,
  Headphones,
  Microphone,
  MicrophoneSlash,
  MusicNotes,
  PhoneCall,
  PhoneDisconnect,
  SignIn,
  SignOut,
  SlidersHorizontal,
  SpeakerHigh,
  SpeakerSlash,
  Waveform,
} from '@phosphor-icons/react';
import { cn } from '../utils';
import type { TableParticipant, VoiceChannelId, VoiceCodecPreset } from '../table/types';
import type { PeerVoiceTelemetry, VoiceEngineMode } from '../table/useWebRTCVoice';
import { VOICE_SOUNDBOARD_CUES, type SoundboardCueMeta } from '../table/voiceAudioEngine';

interface VoiceStudioPanelProps {
  localPeerId: string;
  participants: TableParticipant[];
  voiceJoined: boolean;
  testMicActive: boolean;
  micMuted: boolean;
  rawMuted: boolean;
  deafened: boolean;
  pttEnabled: boolean;
  pttKey: string;
  pttHeld: boolean;
  voiceChannel: VoiceChannelId;
  codecPreset: VoiceCodecPreset;
  micGainPercent: number;
  noiseGateEnabled: boolean;
  noiseGateThresholdDb: number;
  gateOpen: boolean;
  spatialAudioEnabled: boolean;
  isSpeaking: boolean;
  micLevel: number;
  remoteSpeaking: Record<string, boolean>;
  voiceError: string | null;
  engineMode: VoiceEngineMode;
  iceProvider: string;
  turnActive: boolean;
  syncRuntime: 'cloudflare-workers' | 'node-express' | 'static-offline';
  cloudflareActors: boolean;
  peerVolumes: Record<string, number>;
  mutedPeers: Record<string, boolean>;
  peerTelemetry: Record<string, PeerVoiceTelemetry>;
  inputDevices: MediaDeviceInfo[];
  outputDevices: MediaDeviceInfo[];
  selectedInputId: string;
  selectedOutputId: string;
  firebaseUser: { displayName: string | null; email: string | null } | null;
  firebaseAuthBusy: boolean;
  usingFirestoreSignaling: boolean;
  lastSoundboardBanner: string | null;
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleMicTest: () => void;
  onToggleMicMute: () => void;
  onToggleDeafen: () => void;
  onTogglePtt: () => void;
  onChangePttKey: (key: string) => void;
  onPttHoldChange: (held: boolean) => void;
  onSwitchChannel: (channel: VoiceChannelId) => void;
  onChangeCodecPreset: (preset: VoiceCodecPreset) => void;
  onChangeMicGain: (percent: number) => void;
  onToggleNoiseGate: () => void;
  onChangeNoiseGateThreshold: (db: number) => void;
  onToggleSpatialAudio: () => void;
  onSetPeerVolume: (peerId: string, volume: number) => void;
  onTogglePeerMute: (peerId: string) => void;
  onSelectInputDevice: (deviceId: string) => void;
  onSelectOutputDevice: (deviceId: string) => void;
  onTriggerSoundboard: (cueId: SoundboardCueMeta['id']) => void;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
}

const CHANNEL_LIST: { id: VoiceChannelId; label: string }[] = [
  { id: 'main-hall', label: 'Main Hall' },
  { id: 'whisper-sanctum', label: 'Whisper' },
  { id: 'tavern-lounge', label: 'Tavern' },
];

export default function VoiceStudioPanel(props: VoiceStudioPanelProps) {
  const [studioOpen, setStudioOpen] = useState(false);
  const [capturingPttKey, setCapturingPttKey] = useState(false);
  const idPrefix = useId();

  const channelCounts = CHANNEL_LIST.reduce<Record<VoiceChannelId, number>>(
    (acc, ch) => {
      acc[ch.id] = props.participants.filter(
        (p) => p.voiceJoined && (p.voiceChannel || 'main-hall') === ch.id
      ).length;
      return acc;
    },
    { 'main-hall': 0, 'whisper-sanctum': 0, 'tavern-lounge': 0 }
  );

  const engineLabel =
    props.engineMode === 'livekit-sfu'
      ? 'LiveKit SFU'
      : props.engineMode === 'firestore-mesh'
      ? 'Firestore Relay'
      : props.cloudflareActors
      ? 'Actors P2P'
      : 'WebRTC P2P';

  return (
    <section className="space-y-3.5" aria-label="Party voice studio">
      {/* Studio Header */}
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6] flex items-center gap-2">
          <Microphone weight="duotone" className="w-4 h-4 text-[#dfc088] shrink-0" />
          <span>Voice Console</span>
        </h3>
        <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
          {props.voiceJoined
            ? `${engineLabel} · ${props.turnActive ? 'TURN' : 'STUN'}`
            : props.testMicActive
            ? 'Mic Test'
            : props.cloudflareActors
            ? 'Actors Ready'
            : props.syncRuntime === 'node-express'
            ? 'WS Ready'
            : 'Standby'}
        </span>
      </div>

      {/* Multi-Room Channel Selector (Underline Tab Ledger) */}
      <div className="grid grid-cols-3 border-b border-white/10 text-xs font-sans">
        {CHANNEL_LIST.map((ch) => {
          const active = props.voiceChannel === ch.id;
          const count = channelCounts[ch.id];
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => props.onSwitchChannel(ch.id)}
              className={cn(
                'py-2 px-1.5 border-b-2 -mb-px cursor-pointer transition-colors whitespace-nowrap truncate flex items-center justify-center gap-1.5',
                active
                  ? 'border-[#dfc088] text-[#faf0d7] font-medium'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              )}
            >
              <span className="truncate">{ch.label}</span>
              {count > 0 && (
                <span className="font-mono text-[10px] text-[#dfc088] tabular-nums">
                  ({count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {props.voiceError && (
        <div
          role="alert"
          className="border-s-2 border-rose-400 bg-rose-950/35 px-3 py-2 text-xs text-rose-200"
        >
          {props.voiceError}
        </div>
      )}

      {props.lastSoundboardBanner && (
        <div className="border-s-2 border-[#dfc088] bg-white/[0.04] px-3 py-1.5 text-[11px] text-[#f5e3be] flex items-center gap-2">
          <MusicNotes weight="duotone" className="w-3.5 h-3.5 text-[#dfc088] shrink-0" />
          <span className="truncate">{props.lastSoundboardBanner}</span>
        </div>
      )}

      {!props.voiceJoined ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={props.onJoinVoice}
              className="flex-1 py-2.5 px-3 rounded-md bg-emerald-700/35 hover:bg-emerald-700/50 border border-emerald-400/50 text-emerald-50 text-xs font-sans font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5 shrink-0" />
              <span>Join Voice Channel</span>
            </button>
            <button
              type="button"
              onClick={props.onToggleMicTest}
              className={cn(
                'py-2.5 px-3 rounded-md border text-xs font-sans font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0',
                props.testMicActive
                  ? 'bg-[#dfc088]/22 border-[#dfc088]/70 text-[#faf0d7]'
                  : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/15 text-slate-200'
              )}
              title="Hear your own processed microphone & noise gate locally"
            >
              {props.testMicActive ? 'Stop Test' : 'Test Mic'}
            </button>
          </div>

          {props.testMicActive && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>
                  Loopback · {props.noiseGateEnabled ? (props.gateOpen ? 'Gate Open' : 'Noise Gated') : 'Direct'}
                </span>
                <span className="font-mono tabular-nums text-slate-300">
                  {props.isSpeaking ? 'Audible' : 'Quiet'}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-xs bg-white/10 overflow-hidden">
                <div
                  className={cn(
                    'w-full h-full origin-left transition-transform duration-75',
                    props.isSpeaking ? 'bg-emerald-400' : 'bg-[#dfc088]/70'
                  )}
                  style={{ transform: `scaleX(${Math.max(0, Math.min(1, props.micLevel))})` }}
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Primary Active Controls */}
          <div className="grid grid-cols-4 gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={props.onToggleMicMute}
              className={cn(
                'py-1.5 px-1.5 rounded-md flex items-center justify-center gap-1 cursor-pointer border whitespace-nowrap transition-colors',
                props.rawMuted
                  ? 'bg-rose-900/40 border-rose-400/60 text-rose-100'
                  : 'bg-white/[0.06] hover:bg-white/[0.1] border-white/15 text-slate-100'
              )}
            >
              {props.rawMuted ? <MicrophoneSlash className="w-3.5 h-3.5" /> : <Microphone className="w-3.5 h-3.5" />}
              <span>{props.rawMuted ? 'Muted' : 'Mic'}</span>
            </button>

            <button
              type="button"
              onClick={props.onToggleDeafen}
              className={cn(
                'py-1.5 px-1.5 rounded-md flex items-center justify-center gap-1 cursor-pointer border whitespace-nowrap transition-colors',
                props.deafened
                  ? 'bg-rose-900/40 border-rose-400/60 text-rose-100'
                  : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/12 text-slate-200'
              )}
              title="Mute all incoming party audio"
            >
              {props.deafened ? (
                <SpeakerSlash className="w-3.5 h-3.5" />
              ) : (
                <Headphones className="w-3.5 h-3.5" />
              )}
              <span>{props.deafened ? 'Deaf' : 'Audio'}</span>
            </button>

            <button
              type="button"
              onClick={props.onTogglePtt}
              className={cn(
                'py-1.5 px-1.5 rounded-md cursor-pointer border font-medium whitespace-nowrap transition-colors',
                props.pttEnabled
                  ? 'bg-[#dfc088]/20 border-[#dfc088]/65 text-[#faf0d7]'
                  : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/12 text-slate-300'
              )}
              title={`Push to Talk (${props.pttKey.toUpperCase()})`}
            >
              PTT [{props.pttKey.toUpperCase()}]
            </button>

            <button
              type="button"
              onClick={props.onLeaveVoice}
              className="py-1.5 px-1.5 rounded-md bg-rose-950/50 hover:bg-rose-900/65 border border-rose-400/40 text-rose-200 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
            >
              <PhoneDisconnect className="w-3.5 h-3.5" />
              <span>Leave</span>
            </button>
          </div>

          {props.pttEnabled && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onMouseDown={() => props.onPttHoldChange(true)}
                onMouseUp={() => props.onPttHoldChange(false)}
                onMouseLeave={() => props.onPttHoldChange(false)}
                onTouchStart={() => props.onPttHoldChange(true)}
                onTouchEnd={() => props.onPttHoldChange(false)}
                className={cn(
                  'flex-1 py-1.5 rounded-md text-xs font-medium border cursor-pointer transition-colors whitespace-nowrap',
                  props.pttHeld
                    ? 'bg-emerald-800/45 border-emerald-400 text-emerald-100'
                    : 'bg-white/[0.04] border-white/15 text-slate-200'
                )}
              >
                {props.pttHeld
                  ? 'Transmitting (Release to Mute)'
                  : `Hold to Talk (${props.pttKey.toUpperCase()})`}
              </button>
              <button
                type="button"
                onClick={() => setCapturingPttKey(true)}
                onKeyDown={(e) => {
                  if (!capturingPttKey) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const key = e.key === ' ' ? 'space' : e.key.toLowerCase().slice(0, 10);
                  if (key && key !== 'escape') {
                    props.onChangePttKey(key);
                  }
                  setCapturingPttKey(false);
                }}
                onBlur={() => setCapturingPttKey(false)}
                className="px-2.5 py-1.5 rounded-md text-[11px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-slate-200 cursor-pointer whitespace-nowrap transition-colors"
              >
                {capturingPttKey ? 'Press key...' : 'Rebind'}
              </button>
            </div>
          )}

          {/* Live Mic Meter + Gate State */}
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>
                Input · {props.noiseGateEnabled ? (props.gateOpen ? 'Gate Open' : 'Noise Gated') : 'Direct'}
              </span>
              <span className="font-mono tabular-nums text-slate-300">
                {props.isSpeaking ? 'Speaking' : props.micMuted ? 'Muted' : 'Idle'}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-xs bg-white/10 overflow-hidden">
              <div
                className={cn(
                  'w-full h-full origin-left transition-transform duration-75',
                  props.isSpeaking ? 'bg-emerald-400' : 'bg-[#dfc088]/70'
                )}
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, props.micLevel))})` }}
              />
            </div>
          </div>

          {/* Soundboard Cues */}
          <div className="space-y-1.5 pt-2.5 border-t border-white/[0.08]">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <Broadcast weight="duotone" className="w-3 h-3 text-[#dfc088]" />
                <span>Table Soundboard</span>
              </span>
              <span className="font-mono">Mixed Live</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {VOICE_SOUNDBOARD_CUES.map((cue) => (
                <button
                  key={cue.id}
                  type="button"
                  onClick={() => props.onTriggerSoundboard(cue.id)}
                  className="px-2 py-1.5 rounded-md bg-white/[0.04] hover:bg-[#dfc088]/18 border border-white/10 hover:border-[#dfc088]/45 text-[11px] text-slate-200 cursor-pointer transition-colors whitespace-nowrap truncate"
                >
                  {cue.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Audio DSP & Device Controls */}
      <div className="pt-2.5 border-t border-white/[0.08]">
        <button
          type="button"
          onClick={() => setStudioOpen((v) => !v)}
          className="w-full flex items-center justify-between py-1 text-xs text-slate-200 hover:text-white cursor-pointer"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <SlidersHorizontal weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
            <span>Audio Engine &amp; Devices</span>
          </span>
          <span className="text-[11px] text-slate-400 flex items-center gap-1">
            <span>{studioOpen ? 'Hide' : 'Configure'}</span>
            {studioOpen ? <CaretUp className="w-3.5 h-3.5" /> : <CaretDown className="w-3.5 h-3.5" />}
          </span>
        </button>

        {studioOpen && (
          <div className="mt-2.5 pt-2.5 border-t border-white/[0.06] space-y-3 text-[11px]">
            <div className="space-y-1">
              <div className="flex justify-between text-slate-300">
                <label htmlFor={`${idPrefix}-mic-gain`}>Mic Pre-Amp Gain</label>
                <span className="font-mono text-[#dfc088] tabular-nums">{props.micGainPercent}%</span>
              </div>
              <input
                id={`${idPrefix}-mic-gain`}
                type="range"
                min={20}
                max={200}
                step={5}
                value={props.micGainPercent}
                onChange={(e) => props.onChangeMicGain(Number(e.target.value))}
                className="w-full accent-[#dfc088] cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-slate-300">
                <button
                  type="button"
                  onClick={props.onToggleNoiseGate}
                  className="flex items-center gap-1.5 cursor-pointer hover:text-white"
                >
                  <Waveform weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                  <span>Noise Gate: {props.noiseGateEnabled ? 'Active' : 'Bypassed'}</span>
                </button>
                <span className="font-mono text-slate-400 tabular-nums">
                  {props.noiseGateThresholdDb} dB
                </span>
              </div>
              {props.noiseGateEnabled && (
                <input
                  id={`${idPrefix}-gate-thresh`}
                  aria-label="Noise gate threshold in decibels"
                  type="range"
                  min={-70}
                  max={-20}
                  step={1}
                  value={props.noiseGateThresholdDb}
                  onChange={(e) => props.onChangeNoiseGateThreshold(Number(e.target.value))}
                  className="w-full accent-[#dfc088] cursor-pointer"
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={props.onToggleSpatialAudio}
                className={cn(
                  'py-1.5 px-2 rounded-md border cursor-pointer whitespace-nowrap truncate transition-colors',
                  props.spatialAudioEnabled
                    ? 'bg-[#dfc088]/18 border-[#dfc088]/55 text-[#faf0d7]'
                    : 'bg-white/[0.03] border-white/12 text-slate-300 hover:text-white'
                )}
                title="Pan voices Left/Right and fade by token distance on battlemap"
              >
                Spatial Map: {props.spatialAudioEnabled ? 'On' : 'Off'}
              </button>

              <select
                id={`${idPrefix}-codec`}
                aria-label="Opus Audio Codec Profile"
                value={props.codecPreset}
                onChange={(e) =>
                  props.onChangeCodecPreset(e.target.value === 'studio' ? 'studio' : 'speech')
                }
                className="bg-[#12101c] border border-white/15 rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
              >
                <option value="speech">Opus Speech (32k)</option>
                <option value="studio">Opus Studio (96k)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <div>
                <label htmlFor={`${idPrefix}-input-dev`} className="block text-[11px] text-slate-400 mb-1">
                  Input Microphone
                </label>
                <select
                  id={`${idPrefix}-input-dev`}
                  value={props.selectedInputId}
                  onChange={(e) => props.onSelectInputDevice(e.target.value)}
                  className="w-full bg-[#12101c] border border-white/15 rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
                >
                  <option value="default">System Default</option>
                  {props.inputDevices.map((dev, idx) => (
                    <option key={dev.deviceId || idx} value={dev.deviceId}>
                      {dev.label || `Input ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>

              {props.outputDevices.length > 0 && (
                <div>
                  <label htmlFor={`${idPrefix}-output-dev`} className="block text-[11px] text-slate-400 mb-1">
                    Output Speaker
                  </label>
                  <select
                    id={`${idPrefix}-output-dev`}
                    value={props.selectedOutputId}
                    onChange={(e) => props.onSelectOutputDevice(e.target.value)}
                    className="w-full bg-[#12101c] border border-white/15 rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
                  >
                    <option value="default">System Default</option>
                    {props.outputDevices.map((dev, idx) => (
                      <option key={dev.deviceId || idx} value={dev.deviceId}>
                        {dev.label || `Speaker ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Party Ledger Rows (Flat Single-Elevation Rows with Hairline Dividers) */}
      <div className="pt-2.5 border-t border-white/[0.08]">
        <div className="text-xs font-medium text-slate-300 mb-1.5">
          Party Channel ({props.participants.length})
        </div>
        <div className="divide-y divide-white/[0.06]">
          {props.participants.map((peer) => {
            const isSelf = peer.peerId === props.localPeerId;
            const peerChannel = peer.voiceChannel || 'main-hall';
            const speakingNow = isSelf
              ? props.isSpeaking
              : Boolean(props.remoteSpeaking[peer.peerId] ?? peer.isSpeaking);
            const peerVol = props.peerVolumes[peer.peerId] ?? 100;
            const isPeerMuted = Boolean(props.mutedPeers[peer.peerId]);
            const telemetry = props.peerTelemetry[peer.peerId];
            const sameChannel = peerChannel === props.voiceChannel;

            return (
              <div key={peer.peerId} className="py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-1 h-4 rounded-xs shrink-0"
                      style={{ backgroundColor: peer.color }}
                    />
                    <span className="font-medium text-slate-100 truncate">
                      {peer.name}
                      {isSelf ? ' (You)' : ''}
                    </span>
                    {speakingNow && (
                      <span className="text-[10px] font-mono text-emerald-300 shrink-0">
                        Speaking
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-sans text-slate-400 shrink-0 whitespace-nowrap">
                    {peer.role === 'gm' ? 'GM' : 'Player'}
                    {peer.voiceJoined
                      ? ` · ${CHANNEL_LIST.find((c) => c.id === peerChannel)?.label || 'Main'}${
                          peer.micMuted ? ' · Muted' : ''
                        }`
                      : ''}
                  </span>
                </div>

                {!isSelf && telemetry && sameChannel && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-400 tabular-nums ps-3">
                    <span>{telemetry.iceType}</span>
                    {telemetry.rttMs !== null && <span>· {telemetry.rttMs}ms</span>}
                    {telemetry.bitrateKbps !== null && <span>· {telemetry.bitrateKbps}kbps</span>}
                    {telemetry.packetLossPct !== null && telemetry.packetLossPct > 0 && (
                      <span>· {telemetry.packetLossPct}% loss</span>
                    )}
                    {telemetry.distanceFt !== null && <span>· {telemetry.distanceFt}ft</span>}
                  </div>
                )}

                {!isSelf && peer.voiceJoined && props.voiceJoined && sameChannel && (
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 ps-3">
                    <button
                      type="button"
                      onClick={() => props.onTogglePeerMute(peer.peerId)}
                      className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer shrink-0"
                      title={isPeerMuted ? 'Unmute player locally' : 'Mute player locally'}
                      aria-label={isPeerMuted ? `Unmute ${peer.name}` : `Mute ${peer.name}`}
                    >
                      {isPeerMuted ? (
                        <SpeakerSlash className="w-3.5 h-3.5 text-rose-400" />
                      ) : (
                        <SpeakerHigh className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      step={5}
                      value={isPeerMuted ? 0 : peerVol}
                      onChange={(e) => props.onSetPeerVolume(peer.peerId, Number(e.target.value))}
                      className="flex-1 accent-[#dfc088] cursor-pointer"
                      aria-label={`Volume for ${peer.name}`}
                    />
                    <span className="font-mono w-9 text-right tabular-nums">
                      {isPeerMuted ? '0%' : `${peerVol}%`}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Cloud Sync & Static Relay Strip */}
      <div className="pt-2.5 border-t border-white/[0.08] flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0 text-slate-400">
          <CloudCheck weight="duotone" className="w-3.5 h-3.5 text-[#dfc088] shrink-0" />
          <span className="truncate">
            {props.firebaseUser
              ? `${props.firebaseUser.displayName || props.firebaseUser.email || 'Synced'}${
                  props.usingFirestoreSignaling ? ' · Relay' : ' · Cloud Prefs'
                }`
              : 'Cloud Sync & Static Relay'}
          </span>
        </div>
        {props.firebaseUser ? (
          <button
            type="button"
            disabled={props.firebaseAuthBusy}
            onClick={props.onSignOutGoogle}
            className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
          >
            <SignOut className="w-3 h-3" />
            <span>Sign Out</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={props.firebaseAuthBusy}
            onClick={props.onSignInGoogle}
            className="px-2.5 py-1 rounded-md bg-[#dfc088]/20 hover:bg-[#dfc088]/30 text-[#f5e3be] flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
          >
            <SignIn className="w-3 h-3" />
            <span>Google Sync</span>
          </button>
        )}
      </div>
    </section>
  );
}
