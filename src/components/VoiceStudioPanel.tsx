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
import { L, translateSoundboardCue, useAppLanguage } from '../i18n';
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

const CHANNEL_LIST: { id: VoiceChannelId; label: string; faLabel: string }[] = [
  { id: 'main-hall', label: 'Main Hall', faLabel: 'سالن اصلی' },
  { id: 'whisper-sanctum', label: 'Whisper', faLabel: 'پچ‌پچ مخفی' },
  { id: 'tavern-lounge', label: 'Tavern', faLabel: 'گوشه میخانه' },
];

export default function VoiceStudioPanel(props: VoiceStudioPanelProps) {
  const { lang, isFa } = useAppLanguage();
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
    <section
      dir={isFa ? 'rtl' : 'ltr'}
      className="space-y-3.5"
      aria-label={L(lang, 'Party voice studio', 'بخش ویس و صدای گروه')}
    >
      {/* Studio Header */}
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6] flex items-center gap-2">
          <Microphone weight="duotone" className="w-4 h-4 text-[#dfc088] shrink-0" />
          <span>{L(lang, 'Voice Console', 'کنسول ویس')}</span>
        </h3>
        <span
          dir="ltr"
          className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0 tabular-nums"
        >
          {props.voiceJoined
            ? `${engineLabel} · ${props.turnActive ? 'TURN' : 'STUN'}`
            : props.testMicActive
            ? L(lang, 'Mic Test', 'تست میکروفون')
            : props.cloudflareActors
            ? L(lang, 'Actors Ready', 'آماده اتصال')
            : props.syncRuntime === 'node-express'
            ? L(lang, 'WS Ready', 'سرور آماده')
            : L(lang, 'Standby', 'آماده‌باش')}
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
              <span className="truncate">{L(lang, ch.label, ch.faLabel)}</span>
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
              <span>{L(lang, 'Join Voice Channel', 'ورود به ویس')}</span>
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
              title={L(
                lang,
                'Hear your own processed microphone & noise gate locally',
                'صدای خودت رو چک کن که ببینی میکروفون چطور می‌گیره'
              )}
            >
              {props.testMicActive ? L(lang, 'Stop Test', 'توقف تست') : L(lang, 'Test Mic', 'تست صدا')}
            </button>
          </div>

          {props.testMicActive && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>
                  {L(lang, 'Loopback', 'پخش زنده')} ·{' '}
                  {props.noiseGateEnabled
                    ? props.gateOpen
                      ? L(lang, 'Gate Open', 'صدا بازه')
                      : L(lang, 'Noise Gated', 'نویزگیر بسته')
                    : L(lang, 'Direct', 'مستقیم')}
                </span>
                <span className="font-mono tabular-nums text-slate-300">
                  {props.isSpeaking ? L(lang, 'Audible', 'صدا میاد') : L(lang, 'Quiet', 'آرام')}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-xs bg-white/10 overflow-hidden" dir="ltr">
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
              <span>{props.rawMuted ? L(lang, 'Muted', 'میوت') : L(lang, 'Mic', 'میک')}</span>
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
              title={L(lang, 'Mute all incoming party audio', 'بستن صدای همه بازیکن‌ها')}
            >
              {props.deafened ? (
                <SpeakerSlash className="w-3.5 h-3.5" />
              ) : (
                <Headphones className="w-3.5 h-3.5" />
              )}
              <span>{props.deafened ? L(lang, 'Deaf', 'بی‌صدا') : L(lang, 'Audio', 'هدفون')}</span>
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
              title={L(
                lang,
                `Push to Talk (${props.pttKey.toUpperCase()})`,
                `نگه دار تا حرف بزنی (${props.pttKey.toUpperCase()})`
              )}
            >
              PTT [{props.pttKey.toUpperCase()}]
            </button>

            <button
              type="button"
              onClick={props.onLeaveVoice}
              className="py-1.5 px-1.5 rounded-md bg-rose-950/50 hover:bg-rose-900/65 border border-rose-400/40 text-rose-200 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
            >
              <PhoneDisconnect className="w-3.5 h-3.5" />
              <span>{L(lang, 'Leave', 'خروج')}</span>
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
                  ? L(lang, 'Transmitting (Release to Mute)', 'داره میره (ول کنی قطع میشه)')
                  : L(
                      lang,
                      `Hold to Talk (${props.pttKey.toUpperCase()})`,
                      `نگه دار تا حرف بزنی (${props.pttKey.toUpperCase()})`
                    )}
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
                {capturingPttKey ? L(lang, 'Press key...', 'یک دکمه بزن...') : L(lang, 'Rebind', 'عوض کردن دکمه')}
              </button>
            </div>
          )}

          {/* Live Mic Meter + Gate State */}
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>
                {L(lang, 'Input', 'ورودی')} ·{' '}
                {props.noiseGateEnabled
                  ? props.gateOpen
                    ? L(lang, 'Gate Open', 'صدا بازه')
                    : L(lang, 'Noise Gated', 'نویزگیر بسته')
                  : L(lang, 'Direct', 'مستقیم')}
              </span>
              <span className="font-mono tabular-nums text-slate-300">
                {props.isSpeaking
                  ? L(lang, 'Speaking', 'در حال صحبت')
                  : props.micMuted
                  ? L(lang, 'Muted', 'میوت')
                  : L(lang, 'Idle', 'ساکت')}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-xs bg-white/10 overflow-hidden" dir="ltr">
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
                <span>{L(lang, 'Table Soundboard', 'افکت‌های صوتی میز')}</span>
              </span>
              <span className="font-mono">{L(lang, 'Mixed Live', 'پخش همگانی')}</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {VOICE_SOUNDBOARD_CUES.map((cue) => (
                <button
                  key={cue.id}
                  type="button"
                  onClick={() => props.onTriggerSoundboard(cue.id)}
                  className="px-2 py-1.5 rounded-md bg-white/[0.04] hover:bg-[#dfc088]/18 border border-white/10 hover:border-[#dfc088]/45 text-[11px] text-slate-200 cursor-pointer transition-colors whitespace-nowrap truncate"
                >
                  {translateSoundboardCue(cue.id, cue.label, lang)}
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
            <span>{L(lang, 'Audio Engine & Devices', 'تنظیمات صدا و میکروفون')}</span>
          </span>
          <span className="text-[11px] text-slate-400 flex items-center gap-1">
            <span>{studioOpen ? L(lang, 'Hide', 'بستن') : L(lang, 'Configure', 'تنظیم')}</span>
            {studioOpen ? <CaretUp className="w-3.5 h-3.5" /> : <CaretDown className="w-3.5 h-3.5" />}
          </span>
        </button>

        {studioOpen && (
          <div className="mt-2.5 pt-2.5 border-t border-white/[0.06] space-y-3 text-[11px]">
            <div className="space-y-1">
              <div className="flex justify-between text-slate-300">
                <label htmlFor={`${idPrefix}-mic-gain`}>
                  {L(lang, 'Mic Pre-Amp Gain', 'قدرت میکروفون')}
                </label>
                <span className="font-mono text-[#dfc088] tabular-nums" dir="ltr">
                  {props.micGainPercent}%
                </span>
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
                  <span>
                    {L(lang, 'Noise Gate:', 'نویزگیر:')}{' '}
                    {props.noiseGateEnabled ? L(lang, 'Active', 'روشن') : L(lang, 'Bypassed', 'خاموش')}
                  </span>
                </button>
                <span className="font-mono text-slate-400 tabular-nums" dir="ltr">
                  {props.noiseGateThresholdDb} dB
                </span>
              </div>
              {props.noiseGateEnabled && (
                <input
                  id={`${idPrefix}-gate-thresh`}
                  aria-label={L(lang, 'Noise gate threshold in decibels', 'آستانه نویزگیر (دسی‌بل)')}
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
                title={L(
                  lang,
                  'Pan voices Left/Right and fade by token distance on battlemap',
                  'صداها بر اساس فاصله و جهت مهره‌ها روی نقشه پخش بشن'
                )}
              >
                {L(lang, 'Spatial Map:', 'صدای سه‌بعدی:')}{' '}
                {props.spatialAudioEnabled ? L(lang, 'On', 'روشن') : L(lang, 'Off', 'خاموش')}
              </button>

              <select
                id={`${idPrefix}-codec`}
                aria-label={L(lang, 'Opus Audio Codec Profile', 'کیفیت کدک صدا')}
                value={props.codecPreset}
                onChange={(e) =>
                  props.onChangeCodecPreset(e.target.value === 'studio' ? 'studio' : 'speech')
                }
                className="bg-[#12101c] border border-white/15 rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
              >
                <option value="speech">{L(lang, 'Opus Speech (32k)', 'مکالمه سبک (32k)')}</option>
                <option value="studio">{L(lang, 'Opus Studio (96k)', 'استودیویی شفاف (96k)')}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <div>
                <label htmlFor={`${idPrefix}-input-dev`} className="block text-[11px] text-slate-400 mb-1">
                  {L(lang, 'Input Microphone', 'میکروفون ورودی')}
                </label>
                <select
                  id={`${idPrefix}-input-dev`}
                  value={props.selectedInputId}
                  onChange={(e) => props.onSelectInputDevice(e.target.value)}
                  className="w-full bg-[#12101c] border border-white/15 rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
                >
                  <option value="default">{L(lang, 'System Default', 'پیش‌فرض سیستم')}</option>
                  {props.inputDevices.map((dev, idx) => (
                    <option key={dev.deviceId || idx} value={dev.deviceId}>
                      {dev.label || L(lang, `Input ${idx + 1}`, `میکروفون ${idx + 1}`)}
                    </option>
                  ))}
                </select>
              </div>

              {props.outputDevices.length > 0 && (
                <div>
                  <label htmlFor={`${idPrefix}-output-dev`} className="block text-[11px] text-slate-400 mb-1">
                    {L(lang, 'Output Speaker', 'اسپیکر یا هدفون خروجی')}
                  </label>
                  <select
                    id={`${idPrefix}-output-dev`}
                    value={props.selectedOutputId}
                    onChange={(e) => props.onSelectOutputDevice(e.target.value)}
                    className="w-full bg-[#12101c] border border-white/15 rounded-md px-2 py-1.5 text-slate-200 cursor-pointer"
                  >
                    <option value="default">{L(lang, 'System Default', 'پیش‌فرض سیستم')}</option>
                    {props.outputDevices.map((dev, idx) => (
                      <option key={dev.deviceId || idx} value={dev.deviceId}>
                        {dev.label || L(lang, `Speaker ${idx + 1}`, `خروجی ${idx + 1}`)}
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
          {L(lang, `Party Channel (${props.participants.length})`, `افراد توی کانال (${props.participants.length})`)}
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
            const chMeta = CHANNEL_LIST.find((c) => c.id === peerChannel);
            const chLabel = chMeta ? L(lang, chMeta.label, chMeta.faLabel) : L(lang, 'Main', 'اصلی');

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
                      {isSelf ? L(lang, ' (You)', ' (خودت)') : ''}
                    </span>
                    {speakingNow && (
                      <span className="text-[10px] font-mono text-emerald-300 shrink-0">
                        {L(lang, 'Speaking', 'حرف می‌زنه')}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-sans text-slate-400 shrink-0 whitespace-nowrap">
                    {peer.role === 'gm' ? L(lang, 'GM', 'دی‌ام') : L(lang, 'Player', 'بازیکن')}
                    {peer.voiceJoined
                      ? ` · ${chLabel}${peer.micMuted ? L(lang, ' · Muted', ' · میوت') : ''}`
                      : ''}
                  </span>
                </div>

                {!isSelf && telemetry && sameChannel && (
                  <div dir="ltr" className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-400 tabular-nums ps-3">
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
                      title={
                        isPeerMuted
                          ? L(lang, 'Unmute player locally', 'باز کردن صدای این بازیکن برای خودت')
                          : L(lang, 'Mute player locally', 'بستن صدای این بازیکن برای خودت')
                      }
                      aria-label={
                        isPeerMuted
                          ? L(lang, `Unmute ${peer.name}`, `باز کردن صدای ${peer.name}`)
                          : L(lang, `Mute ${peer.name}`, `میوت کردن ${peer.name}`)
                      }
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
                      aria-label={L(lang, `Volume for ${peer.name}`, `ولوم صدای ${peer.name}`)}
                    />
                    <span className="font-mono w-9 text-right tabular-nums" dir="ltr">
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
              ? `${props.firebaseUser.displayName || props.firebaseUser.email || L(lang, 'Synced', 'سینک شد')}${
                  props.usingFirestoreSignaling
                    ? L(lang, ' · Relay', ' · رله آنلاین')
                    : L(lang, ' · Cloud Prefs', ' · تنظیمات ابری')
                }`
              : L(lang, 'Cloud Sync & Static Relay', 'همگام‌سازی ابری و ویس')}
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
            <span>{L(lang, 'Sign Out', 'خروج')}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={props.firebaseAuthBusy}
            onClick={props.onSignInGoogle}
            className="px-2.5 py-1 rounded-md bg-[#dfc088]/20 hover:bg-[#dfc088]/30 text-[#f5e3be] flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
          >
            <SignIn className="w-3 h-3" />
            <span>{L(lang, 'Google Sync', 'اتصال گوگل')}</span>
          </button>
        )}
      </div>
    </section>
  );
}
