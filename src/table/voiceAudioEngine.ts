import type { TableSoundscapeMood, TableToken, VoiceCodecPreset } from './types';

export interface SoundboardCueMeta {
  id: 'bell' | 'horn' | 'chime' | 'nat20' | 'thunder';
  label: string;
}

export const VOICE_SOUNDBOARD_CUES: SoundboardCueMeta[] = [
  { id: 'bell', label: 'Tavern Bell' },
  { id: 'horn', label: 'War Horn' },
  { id: 'chime', label: 'Arcane Chime' },
  { id: 'nat20', label: 'Nat 20' },
  { id: 'thunder', label: 'Thunder' },
];

const WORKLET_PROCESSOR_CODE = `
class ArcaneNoiseGateProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'thresholdDb', defaultValue: -48, minValue: -75, maxValue: -12, automationRate: 'k-rate' },
      { name: 'gateEnabled', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.env = 0;
    this.holdFrames = 0;
    this.gateGain = 1;
    this.tick = 0;
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) return true;

    const threshDb = parameters.thresholdDb[0];
    const enabled = parameters.gateEnabled[0] >= 0.5;
    const threshold = Math.pow(10, threshDb / 20);
    const hysteresisFloor = threshold * 0.65;

    const inChan = input[0];
    let sumSq = 0;
    for (let i = 0; i < inChan.length; i++) {
      sumSq += inChan[i] * inChan[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, inChan.length));
    this.env = rms > this.env ? this.env * 0.55 + rms * 0.45 : this.env * 0.92 + rms * 0.08;

    let targetGain = 1;
    if (enabled) {
      if (this.env >= threshold) {
        this.holdFrames = 75; // ~200ms hang time at 48kHz / 128 samples
        targetGain = 1;
      } else if (this.holdFrames > 0) {
        this.holdFrames -= 1;
        targetGain = this.env >= hysteresisFloor ? 1 : 0.72;
      } else {
        targetGain = 0.03; // -30 dB floor prevents jarring dead silence chop
      }
    }

    for (let c = 0; c < output.length; c++) {
      const src = input[c] || input[0];
      const dst = output[c];
      let g = this.gateGain;
      const coeff = targetGain > g ? 0.14 : 0.025;
      for (let i = 0; i < dst.length; i++) {
        g += (targetGain - g) * coeff;
        dst[i] = src[i] * g;
      }
      if (c === 0) this.gateGain = g;
    }

    this.tick += 1;
    if (this.tick % 8 === 0) {
      this.port.postMessage({ rms: this.env, gateOpen: targetGain > 0.5 });
    }
    return true;
  }
}
registerProcessor('arcane-noise-gate', ArcaneNoiseGateProcessor);
`;

export function createAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  return new Ctor({ latencyHint: 'interactive' });
}

export async function attachNoiseGateWorklet(ctx: AudioContext): Promise<AudioWorkletNode | null> {
  if (!ctx.audioWorklet || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  try {
    await ctx.audioWorklet.addModule(blobUrl);
    return new AudioWorkletNode(ctx, 'arcane-noise-gate', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export function playSoundboardCue(
  ctx: AudioContext,
  cueId: SoundboardCueMeta['id'],
  monitorGain = 0.35,
  broadcastDest?: MediaStreamAudioDestinationNode | null
) {
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(monitorGain, now);
  master.connect(ctx.destination);
  if (broadcastDest) {
    const txGain = ctx.createGain();
    txGain.gain.setValueAtTime(0.65, now);
    master.connect(txGain);
    txGain.connect(broadcastDest);
  }

  const cleanup = (ms: number) => {
    setTimeout(() => {
      try {
        master.disconnect();
      } catch {
        // Ignore already disconnected node
      }
    }, ms);
  };

  if (cueId === 'bell') {
    [523.25, 1046.5, 1567.98].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(0.42 / (i + 1), now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 1.45);
      osc.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 1.5);
    });
    cleanup(1650);
    return;
  }

  if (cueId === 'horn') {
    [110, 164.81].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 0.94, now);
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.16);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(320, now);
      filter.frequency.exponentialRampToValueAtTime(980, now + 0.35);
      filter.frequency.exponentialRampToValueAtTime(420, now + 1.4);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.38 : 0.22, now + 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
      osc.connect(filter);
      filter.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 1.6);
    });
    cleanup(1750);
    return;
  }

  if (cueId === 'chime') {
    [587.33, 880, 1174.66, 1760].forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.24, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.95);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 1.0);
    });
    cleanup(1450);
    return;
  }

  if (cueId === 'nat20') {
    [261.63, 329.63, 392.0, 523.25, 659.25].forEach((freq, idx) => {
      const t = now + idx * 0.07;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx < 2 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.28, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 1.3);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 1.35);
    });
    cleanup(1800);
    return;
  }

  // Dungeon thunder: filtered white noise burst + low sub sweep
  const sampleCount = Math.floor(ctx.sampleRate * 1.6);
  const noiseBuf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const chan = noiseBuf.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    chan[i] = Math.random() * 2 - 1;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(420, now);
  lp.frequency.exponentialRampToValueAtTime(85, now + 1.5);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(0.55, now + 0.05);
  g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
  noise.connect(lp);
  lp.connect(g);
  g.connect(master);
  noise.start(now);
  noise.stop(now + 1.6);
  cleanup(1750);
}

/**
 * Computes spatial stereo pan (-0.85..+0.85) and smooth distance gain (0.18..1.0)
 * between the local player's token and a remote speaker's token on Arcane Table.
 */
export function computeSpatialMix(params: {
  localPeerId: string;
  remotePeerId: string;
  tokens: TableToken[];
  gridSizePx: number;
  feetPerSquare: number;
}): { pan: number; attenuation: number; distanceFt: number | null } {
  const { localPeerId, remotePeerId, tokens, gridSizePx, feetPerSquare } = params;
  const myTok = tokens.find((t) => t.ownerPeerId === localPeerId);
  const theirTok = tokens.find((t) => t.ownerPeerId === remotePeerId);
  if (!myTok || !theirTok) {
    return { pan: 0, attenuation: 1, distanceFt: null };
  }

  const dxPx = theirTok.x - myTok.x;
  const dyPx = theirTok.y - myTok.y;
  const sq = Math.max(16, gridSizePx || 70);
  const distSq = Math.hypot(dxPx, dyPx) / sq;
  const distFt = Math.round(distSq * Math.max(1, feetPerSquare || 5));

  const pan = Math.max(-0.85, Math.min(0.85, dxPx / (sq * 7)));
  // Full clarity up to 35ft, smooth logarithmic attenuation beyond that down to 0.18
  const attenuation =
    distFt <= 35 ? 1 : Math.max(0.18, 1 - ((distFt - 35) / 110) * 0.82);

  return { pan, attenuation, distanceFt: distFt };
}

/**
 * Tunes Opus SDP fmtp line for either ultra-efficient DTX speech (32kbps)
 * or rich studio/music mode (96kbps stereo FEC), inspired by LiveKit & Semaphore Chat.
 */
export function tuneOpusSdp(sdp: string, preset: VoiceCodecPreset): string {
  const lines = sdp.split('\r\n');
  let opusPayload: string | null = null;
  for (const line of lines) {
    const m = /^a=rtpmap:(\d+)\s+opus\/48000\/2/i.exec(line);
    if (m) {
      opusPayload = m[1];
      break;
    }
  }
  if (!opusPayload) return sdp;

  const targetParams =
    preset === 'studio'
      ? 'minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=96000;cbr=0'
      : 'minptime=10;useinbandfec=1;usedtx=1;stereo=0;maxaveragebitrate=32000';

  const fmtpPrefix = `a=fmtp:${opusPayload} `;
  let patched = false;
  const nextLines = lines.map((line) => {
    if (line.startsWith(fmtpPrefix)) {
      patched = true;
      return `${fmtpPrefix}${targetParams}`;
    }
    return line;
  });

  if (!patched) {
    const rtpmapIdx = nextLines.findIndex((l) => l.startsWith(`a=rtpmap:${opusPayload} `));
    if (rtpmapIdx >= 0) {
      nextLines.splice(rtpmapIdx + 1, 0, `${fmtpPrefix}${targetParams}`);
    }
  }

  return nextLines.join('\r\n');
}

export interface AmbientMoodMeta {
  id: TableSoundscapeMood;
  label: string;
  caption: string;
}

export const AMBIENT_MOOD_PRESETS: AmbientMoodMeta[] = [
  { id: 'silence', label: 'Silence', caption: 'No ambient loop' },
  { id: 'tavern', label: 'Tavern Hearth', caption: 'Warm embers & lute drone' },
  { id: 'rain', label: 'Storm Rain', caption: 'Steady rainfall & distant wind' },
  { id: 'dungeon', label: 'Crypt Hollow', caption: 'Deep cavern resonance & drips' },
  { id: 'combat', label: 'War Drums', caption: 'Low pulse & tense brass' },
  { id: 'arcane', label: 'Arcane Sanctum', caption: 'Ethereal crystal harmonics' },
];

/**
 * Procedural Web Audio ambient soundscape generator for tabletop sessions.
 * Synthesizes looping atmosphere locally from synced `TableSoundscapeState` without external MP3 dependencies.
 */
export class SyncedAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private currentMood: TableSoundscapeMood = 'silence';
  private isPlaying = false;
  private targetGain = 0;

  private ensureContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    this.ctx = createAudioContext();
    if (!this.ctx) return null;
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  private clearActiveNodes() {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
      } catch {
        // Ignore already stopped source
      }
      try {
        node.disconnect();
      } catch {
        // Ignore already disconnected node
      }
    }
    this.activeNodes = [];
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Soft pink-ish filtered noise approximation
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2) * 0.8));
    }
    return buf;
  }

  private startMoodGraph(mood: TableSoundscapeMood) {
    this.clearActiveNodes();
    if (mood === 'silence') return;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const bus = this.masterGain;

    if (mood === 'tavern') {
      // Warm crackle noise + soft fifth chord drone
      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(ctx, 4);
      noise.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 650;
      bp.Q.value = 0.8;
      const nGain = ctx.createGain();
      nGain.gain.value = 0.18;
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(bus);
      noise.start();
      this.activeNodes.push(noise, bp, nGain);

      [130.81, 196.0, 261.63].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        lp.type = 'lowpass';
        lp.frequency.value = 420;
        g.gain.value = idx === 0 ? 0.09 : 0.045;
        osc.connect(lp);
        lp.connect(g);
        g.connect(bus);
        osc.start();
        this.activeNodes.push(osc, lp, g);
      });

      const crackleTimer = setInterval(() => {
        if (!this.isPlaying || ctx.state !== 'running' || !this.masterGain) return;
        const now = ctx.currentTime;
        const pop = ctx.createOscillator();
        const pg = ctx.createGain();
        pop.type = 'triangle';
        pop.frequency.setValueAtTime(900 + Math.random() * 1400, now);
        pg.gain.setValueAtTime(0.0005, now);
        pg.gain.exponentialRampToValueAtTime(0.05, now + 0.008);
        pg.gain.exponentialRampToValueAtTime(0.0005, now + 0.045);
        pop.connect(pg);
        pg.connect(this.masterGain);
        pop.start(now);
        pop.stop(now + 0.05);
      }, 650);
      this.timers.push(crackleTimer);
      return;
    }

    if (mood === 'rain') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(ctx, 4);
      noise.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1850;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 260;
      const g = ctx.createGain();
      g.gain.value = 0.42;
      noise.connect(hp);
      hp.connect(lp);
      lp.connect(g);
      g.connect(bus);
      noise.start();
      this.activeNodes.push(noise, hp, lp, g);

      // Slow LFO modulating wind sweep
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 550;
      lfo.connect(lfoGain);
      lfoGain.connect(lp.frequency);
      lfo.start();
      this.activeNodes.push(lfo, lfoGain);
      return;
    }

    if (mood === 'dungeon') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(ctx, 4);
      noise.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;
      const ng = ctx.createGain();
      ng.gain.value = 0.28;
      noise.connect(lp);
      lp.connect(ng);
      ng.connect(bus);
      noise.start();
      this.activeNodes.push(noise, lp, ng);

      [55, 82.41].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.value = 0.09;
        osc.connect(g);
        g.connect(bus);
        osc.start();
        this.activeNodes.push(osc, g);
      });

      const dripTimer = setInterval(() => {
        if (!this.isPlaying || ctx.state !== 'running' || !this.masterGain) return;
        if (Math.random() > 0.55) return;
        const now = ctx.currentTime;
        const drip = ctx.createOscillator();
        const dg = ctx.createGain();
        const baseF = 820 + Math.random() * 520;
        drip.type = 'sine';
        drip.frequency.setValueAtTime(baseF, now);
        drip.frequency.exponentialRampToValueAtTime(baseF * 1.45, now + 0.09);
        dg.gain.setValueAtTime(0.001, now);
        dg.gain.exponentialRampToValueAtTime(0.06, now + 0.012);
        dg.gain.exponentialRampToValueAtTime(0.0005, now + 0.24);
        drip.connect(dg);
        dg.connect(this.masterGain);
        drip.start(now);
        drip.stop(now + 0.26);
      }, 1900);
      this.timers.push(dripTimer);
      return;
    }

    if (mood === 'combat') {
      // Deep string tension drone + rhythmic war drum pulse
      [73.42, 110, 146.83].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.value = freq;
        lp.type = 'lowpass';
        lp.frequency.value = 260;
        g.gain.value = i === 0 ? 0.08 : 0.05;
        osc.connect(lp);
        lp.connect(g);
        g.connect(bus);
        osc.start();
        this.activeNodes.push(osc, lp, g);
      });

      let beat = 0;
      const drumTimer = setInterval(() => {
        if (!this.isPlaying || ctx.state !== 'running' || !this.masterGain) return;
        const now = ctx.currentTime;
        const accent = beat % 4 === 0;
        beat += 1;
        const drum = ctx.createOscillator();
        const dg = ctx.createGain();
        drum.type = 'sine';
        drum.frequency.setValueAtTime(accent ? 98 : 78, now);
        drum.frequency.exponentialRampToValueAtTime(36, now + 0.22);
        dg.gain.setValueAtTime(0.001, now);
        dg.gain.linearRampToValueAtTime(accent ? 0.28 : 0.16, now + 0.015);
        dg.gain.exponentialRampToValueAtTime(0.0008, now + 0.34);
        drum.connect(dg);
        dg.connect(this.masterGain);
        drum.start(now);
        drum.stop(now + 0.36);
      }, 480);
      this.timers.push(drumTimer);
      return;
    }

    if (mood === 'arcane') {
      [220, 329.63, 440, 659.25].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.value = 0.04 / (idx + 0.7);
        osc.connect(g);
        g.connect(bus);
        osc.start();
        this.activeNodes.push(osc, g);
      });

      const chimeTimer = setInterval(() => {
        if (!this.isPlaying || ctx.state !== 'running' || !this.masterGain) return;
        const notes = [880, 987.77, 1174.66, 1318.51, 1760];
        const freq = notes[Math.floor(Math.random() * notes.length)];
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.0008, now);
        g.gain.exponentialRampToValueAtTime(0.045, now + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0005, now + 1.4);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 1.45);
      }, 2100);
      this.timers.push(chimeTimer);
    }
  }

  public sync(opts: { mood: TableSoundscapeMood; playing: boolean; volume: number; localMuted: boolean }) {
    const shouldPlay = opts.playing && opts.mood !== 'silence' && !opts.localMuted && opts.volume > 0.01;
    this.targetGain = shouldPlay ? Math.max(0.0001, Math.min(1, opts.volume)) * 0.45 : 0.0001;

    if (!shouldPlay) {
      this.isPlaying = false;
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.2);
      }
      if (!opts.playing || opts.mood === 'silence') {
        this.clearActiveNodes();
        this.currentMood = 'silence';
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (this.currentMood !== opts.mood || this.activeNodes.length === 0) {
      this.currentMood = opts.mood;
      this.isPlaying = true;
      this.startMoodGraph(opts.mood);
    } else {
      this.isPlaying = true;
    }
    this.masterGain.gain.setTargetAtTime(this.targetGain, ctx.currentTime, 0.25);
  }

  public unlock() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public dispose() {
    this.isPlaying = false;
    this.clearActiveNodes();
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
  }
}
