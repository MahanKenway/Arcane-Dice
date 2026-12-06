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
