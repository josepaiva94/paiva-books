import type { SoundOptions } from '../types/options';

type SoundPackKey = keyof NonNullable<SoundOptions['pack']>;

export class AudioController {
  private enabled: boolean;
  private muted: boolean;
  private volume: number;
  private pack: SoundOptions['pack'];

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly decodedBuffers = new Map<SoundPackKey, AudioBuffer>();
  private readonly pendingLoads = new Set<SoundPackKey>();
  private lastDragRustleMs = 0;
  private unlockListenersAttached = false;
  private disposed = false;

  private readonly handleUnlockGesture = () => {
    this.unlock();
  };

  constructor(options?: SoundOptions) {
    this.enabled = options?.enabled ?? true;
    this.muted = options?.muted ?? false;
    this.volume = Math.min(1, Math.max(0, options?.volume ?? 0.65));
    this.pack = options?.pack;

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.handleUnlockGesture, { passive: true });
      window.addEventListener('keydown', this.handleUnlockGesture, { passive: true });
      this.unlockListenersAttached = true;
    }
  }

  isEnabled(): boolean {
    return this.enabled && !this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  setOptions(options: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>> & { pack?: SoundOptions['pack'] }): void {
    if (this.disposed) return;
    if (options.enabled !== undefined) this.enabled = options.enabled;
    if (options.muted !== undefined) this.muted = options.muted;
    if (options.volume !== undefined) {
      this.volume = Math.min(1, Math.max(0, options.volume));
    }
    if (options.pack !== undefined) {
      this.pack = options.pack;
      this.decodedBuffers.clear();
    }
    this.syncMasterGain();
  }

  private detachUnlockListeners(): void {
    if (!this.unlockListenersAttached || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this.handleUnlockGesture);
    window.removeEventListener('keydown', this.handleUnlockGesture);
    this.unlockListenersAttached = false;
  }

  unlock(): boolean {
    if (this.disposed) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'running') {
      this.detachUnlockListeners();
    } else if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (!this.disposed && this.ctx?.state === 'running') {
            this.detachUnlockListeners();
          }
        })
        .catch(() => {});
    }
    return true;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      gain.gain.value = this.isEnabled() ? this.volume : 0;
      gain.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = gain;
      this.noiseBuffer = this.createNoiseBuffer(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  private syncMasterGain(): void {
    if (!this.masterGain || !this.ctx) return;
    const target = this.isEnabled() ? this.volume : 0;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.8);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Slight pink-ish weighting for warmer paper texture
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buffer;
  }

  private tryPlayCustomSample(key: SoundPackKey, gainScale = 1): boolean {
    if (!this.pack || !this.pack[key] || !this.ctx || !this.masterGain) return false;
    const entry = this.pack[key];

    if (typeof AudioBuffer !== 'undefined' && entry instanceof AudioBuffer) {
      this.playBuffer(entry, gainScale);
      return true;
    }

    const cached = this.decodedBuffers.get(key);
    if (cached) {
      this.playBuffer(cached, gainScale);
      return true;
    }

    if (typeof entry === 'string' && !this.pendingLoads.has(key)) {
      this.pendingLoads.add(key);
      void this.loadCustomBuffer(key, entry);
    }
    return false;
  }

  private async loadCustomBuffer(key: SoundPackKey, url: string): Promise<void> {
    try {
      if (typeof fetch !== 'function' || !this.ctx) return;
      const res = await fetch(url);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      if (this.disposed || !this.ctx) return;
      const decoded = await this.ctx.decodeAudioData(arr);
      this.decodedBuffers.set(key, decoded);
    } catch {
      // Fall back silently to procedural Web Audio synthesis
    } finally {
      this.pendingLoads.delete(key);
    }
  }

  private playBuffer(buffer: AudioBuffer, gainScale: number): void {
    if (!this.ctx || !this.masterGain) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = Math.max(0.05, Math.min(1.5, gainScale));
    source.connect(gain);
    gain.connect(this.masterGain);
    source.start();
  }

  playPageFlip(intensity = 1): void {
    if (!this.isEnabled() || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (this.tryPlayCustomSample('pageFlip', intensity)) return;

    const now = ctx.currentTime;
    const dur = 0.19;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.6, now);
    filter.frequency.setValueAtTime(920, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.065);
    filter.frequency.exponentialRampToValueAtTime(740, now + dur);

    const env = ctx.createGain();
    const peak = 0.24 * Math.max(0.25, Math.min(1.3, intensity));
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    src.start(now, Math.random() * 0.25, dur);
  }

  playPageSettle(impact = 1): void {
    if (!this.isEnabled() || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const dur = 0.09;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(320, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.14 * Math.max(0.3, Math.min(1.2, impact)), now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    src.connect(lowpass);
    lowpass.connect(env);
    env.connect(this.masterGain);
    src.start(now, 0.05, dur);
  }

  playHardcoverOpen(): void {
    if (!this.isEnabled() || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.tryPlayCustomSample('hardcoverOpen', 1)) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.18, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);

    this.playPageFlip(0.85);
  }

  playHardcoverClose(): void {
    if (!this.isEnabled() || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.tryPlayCustomSample('hardcoverClose', 1)) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.28, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);

    this.playPageSettle(1.1);
  }

  playBookmark(): void {
    if (!this.isEnabled() || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.tryPlayCustomSample('bookmark', 1)) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.8, now);
    filter.frequency.setValueAtTime(1700, now);
    filter.frequency.exponentialRampToValueAtTime(2900, now + 0.11);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.11, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(now, 0.1, 0.12);
  }

  modulateDragRustle(velocity: number): void {
    if (!this.isEnabled() || this.disposed) return;
    const speed = Math.abs(velocity);
    if (speed < 0.75) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastDragRustleMs < 65) return;
    this.lastDragRustleMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const dur = 0.055;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.0;
    filter.frequency.value = Math.min(3200, 1100 + speed * 420);

    const env = ctx.createGain();
    const level = Math.min(0.1, 0.025 * speed);
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(level, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(now, Math.random() * 0.4, dur);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.detachUnlockListeners();

    this.decodedBuffers.clear();
    this.pendingLoads.clear();

    if (this.ctx && typeof this.ctx.close === 'function') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
  }
}
