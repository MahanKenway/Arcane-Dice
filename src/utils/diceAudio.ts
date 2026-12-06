// Web Audio API Synthesizer for realistic dice rolls, clatters, chimes, and haptics
// No external MP3 files needed - 100% reliable, zero latency, runs offline.

class DiceAudioEngine {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private volume: number = 0.7;

  constructor() {
    // AudioContext will be initialized on first user interaction
    const savedMute = localStorage.getItem('arcane_dice_muted');
    if (savedMute !== null) {
      this.isMuted = savedMute === 'true';
    }
  }

  private initCtx() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public toggleMute(): boolean {
    this.isMuted = !this.isMuted;
    localStorage.setItem('arcane_dice_muted', String(this.isMuted));
    if (!this.isMuted) {
      this.playTick();
    }
    return this.isMuted;
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
  }

  public getVolume(): number {
    return this.volume;
  }

  // Soft tactile tick for UI clicks
  public playTick() {
    if (this.isMuted) return;
    try {
      this.initCtx();
      if (!this.ctx) return;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const now = this.ctx.currentTime;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, now);
      osc.frequency.exponentialRampToValueAtTime(300, now + 0.04);

      gain.gain.setValueAtTime(0.12 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.05);
    } catch {
      // Audio fallback silent
    }
  }

  // Realistic rolling tumbling clatter (multiple polyhedral impacts)
  public playRoll(count: number = 1) {
    if (this.isMuted) return;
    try {
      this.initCtx();
      if (!this.ctx) return;

      const impacts = Math.min(10, 4 + count * 2);
      const totalDuration = 0.5 + Math.random() * 0.2;

      for (let i = 0; i < impacts; i++) {
        const delay = (i / impacts) * totalDuration + Math.random() * 0.04;
        const decay = 0.04 + Math.random() * 0.06;
        const baseFreq = 220 + Math.random() * 380;

        setTimeout(() => {
          if (!this.ctx || this.isMuted) return;
          const now = this.ctx.currentTime;

          // Impact noise burst (wood/felt impact)
          const bufferSize = this.ctx.sampleRate * 0.04;
          const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
          const data = buffer.getChannelData(0);
          for (let j = 0; j < bufferSize; j++) {
            data[j] = (Math.random() * 2 - 1) * Math.exp(-j / (bufferSize * 0.3));
          }

          const noise = this.ctx.createBufferSource();
          noise.buffer = buffer;

          const filter = this.ctx.createBiquadFilter();
          filter.type = 'bandpass';
          filter.frequency.setValueAtTime(baseFreq * 1.5, now);
          filter.Q.setValueAtTime(3, now);

          const noiseGain = this.ctx.createGain();
          const impactVol = (0.25 * (1 - i / (impacts * 1.3))) * this.volume;
          noiseGain.gain.setValueAtTime(impactVol, now);
          noiseGain.gain.exponentialRampToValueAtTime(0.001, now + decay);

          noise.connect(filter);
          filter.connect(noiseGain);
          noiseGain.connect(this.ctx.destination);

          noise.start(now);
          noise.stop(now + decay);

          // Tonal polyhedral body resonance
          const osc = this.ctx.createOscillator();
          const oscGain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(baseFreq, now);
          osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.7, now + decay);

          oscGain.gain.setValueAtTime(0.15 * this.volume, now);
          oscGain.gain.exponentialRampToValueAtTime(0.001, now + decay);

          osc.connect(oscGain);
          oscGain.connect(this.ctx.destination);

          osc.start(now);
          osc.stop(now + decay);
        }, delay * 1000);
      }
    } catch {
      // Audio fallback
    }
  }

  // Critical Success (Nat 20) angelic / arcane chime arpeggio
  public playCriticalSuccess() {
    if (this.isMuted) return;
    try {
      this.initCtx();
      if (!this.ctx) return;

      const notes = [523.25, 659.25, 783.99, 1046.50, 1318.51]; // C5, E5, G5, C6, E6
      notes.forEach((freq, idx) => {
        setTimeout(() => {
          if (!this.ctx || this.isMuted) return;
          const now = this.ctx.currentTime;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);

          gain.gain.setValueAtTime(0.22 * this.volume, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);

          osc.connect(gain);
          gain.connect(this.ctx.destination);

          osc.start(now);
          osc.stop(now + 0.85);
        }, idx * 90);
      });
    } catch {
      // Silent fallback
    }
  }

  // Critical Failure (Nat 1) low ominous heavy bass thud
  public playCriticalFailure() {
    if (this.isMuted) return;
    try {
      this.initCtx();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(90, now);
      osc.frequency.exponentialRampToValueAtTime(35, now + 0.6);

      // Low pass filter for heavy muffled dungeon thud
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(180, now);

      gain.gain.setValueAtTime(0.3 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.65);
    } catch {
      // Silent fallback
    }
  }
}

export const diceAudio = new DiceAudioEngine();
