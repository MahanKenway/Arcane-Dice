let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.06,
  delay = 0,
  freqEnd?: number
) {
  try {
    const ctx = getAudioContext();
    if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore browser audio context blocks or hardware limits
  }
}

function playNoiseBurst(
  duration: number,
  filterFreq = 1200,
  filterType: BiquadFilterType = 'bandpass',
  gainPeak = 0.055,
  delay = 0
) {
  try {
    const ctx = getAudioContext();
    if (!ctx || ctx.state === 'closed') return;
    const sampleCount = Math.max(128, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.6;

    const now = ctx.currentTime + delay;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(now);
    source.stop(now + duration + 0.02);
  } catch {
    // Ignore browser audio errors
  }
}

export const soundFx = {
  click(enabled = true) {
    if (!enabled) return;
    playTone(540, 0.06, 'triangle', 0.045, 0, 320);
  },
  rollStart(enabled = true) {
    if (!enabled) return;
    playTone(190, 0.11, 'triangle', 0.05, 0, 120);
    playTone(310, 0.09, 'sine', 0.035, 0.05, 220);
  },
  diceTableTap(enabled = true) {
    if (!enabled) return;
    playTone(260, 0.05, 'triangle', 0.04, 0, 150);
    playNoiseBurst(0.045, 900, 'lowpass', 0.03, 0);
  },
  swordSlash(enabled = true) {
    if (!enabled) return;
    playNoiseBurst(0.14, 2400, 'bandpass', 0.075, 0);
    playTone(460, 0.13, 'sawtooth', 0.032, 0.01, 140);
  },
  spellCast(enabled = true) {
    if (!enabled) return;
    playTone(587.33, 0.24, 'sine', 0.05, 0, 880);
    playTone(880, 0.34, 'triangle', 0.045, 0.06, 1174.66);
    playNoiseBurst(0.2, 3200, 'highpass', 0.028, 0.04);
  },
  hitImpact(enabled = true, isCrit = false) {
    if (!enabled) return;
    playTone(isCrit ? 110 : 140, 0.19, 'triangle', isCrit ? 0.095 : 0.075, 0, 48);
    playNoiseBurst(0.14, isCrit ? 1500 : 1100, 'lowpass', isCrit ? 0.09 : 0.065, 0);
    if (isCrit) {
      playTone(659.25, 0.35, 'triangle', 0.05, 0.05, 987.77);
    }
  },
  missWhoosh(enabled = true) {
    if (!enabled) return;
    playNoiseBurst(0.16, 1200, 'bandpass', 0.048, 0);
    playTone(260, 0.14, 'sine', 0.025, 0, 135);
  },
  healChime(enabled = true) {
    if (!enabled) return;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      playTone(freq, 0.42, 'sine', 0.048, idx * 0.065);
    });
  },
  success(enabled = true) {
    if (!enabled) return;
    playTone(440, 0.35, 'triangle', 0.055, 0);
    playTone(554.37, 0.4, 'triangle', 0.05, 0.08);
    playTone(659.25, 0.55, 'sine', 0.06, 0.16);
  },
  failure(enabled = true) {
    if (!enabled) return;
    playTone(220, 0.32, 'triangle', 0.055, 0, 175);
    playTone(164.81, 0.48, 'sine', 0.06, 0.12, 130);
  },
  criticalSuccess(enabled = true) {
    if (!enabled) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((note, idx) => {
      playTone(note, 0.65, idx % 2 === 0 ? 'triangle' : 'sine', 0.06, idx * 0.07);
    });
  },
  criticalFailure(enabled = true) {
    if (!enabled) return;
    playTone(130.81, 0.45, 'sawtooth', 0.04, 0, 92.5);
    playTone(98, 0.6, 'triangle', 0.07, 0.08, 65.41);
  },
};
