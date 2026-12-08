import type { TableToken, VoiceCodecPreset } from './types';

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
