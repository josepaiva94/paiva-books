import type { BookMaterialOptions } from '../types/materials';
import type { SoundOptions } from '../types/options';

type SoundPackKey = keyof NonNullable<SoundOptions['pack']>;

// Center frequencies in Hz and the duration in seconds of a freely moving leaf.
const STOCK = {
  satin: { air: 2050, body: 405, duration: 0.27 },
  uncoated: { air: 3100, body: 590, duration: 0.235 },
  glossy: { air: 5100, body: 970, duration: 0.155 },
  matte: { air: 3700, body: 740, duration: 0.19 },
};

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
  private nextRustle = 0;
  private paper = STOCK.matte;
  private boardHz = 310;
  private unlockListenersAttached = false;
  private disposed = false;

  private readonly handleUnlockGesture = () => {
    if (this.isEnabled()) this.unlock();
  };

  constructor(options?: SoundOptions) {
    this.enabled = options?.enabled ?? true;
    this.muted = options?.muted ?? false;
    this.volume = Math.min(1, Math.max(0, options?.volume ?? 0.65));
    this.pack = options?.pack;

    this.listenForGesture(true);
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

  private listenForGesture(listen: boolean): void {
    if (listen === this.unlockListenersAttached || typeof window === 'undefined') return;
    for (const event of ['pointerdown', 'touchend', 'keydown']) {
      if (listen) window.addEventListener(event, this.handleUnlockGesture, { passive: true });
      else window.removeEventListener(event, this.handleUnlockGesture);
    }
    this.unlockListenersAttached = listen;
  }

  private readonly syncUnlock = () => {
    this.listenForGesture(!this.disposed && this.ctx?.state !== 'running');
  };

  unlock(): boolean {
    if (this.disposed) return false;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return false;
    if (ctx.state === 'running') this.listenForGesture(false);
    else void ctx.resume().then(this.syncUnlock).catch(() => {});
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
      // Mobile audio can be interrupted again after a successful unlock.
      ctx.onstatechange = this.syncUnlock;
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
    // Pink-weighted body with short, irregular high-frequency creases.
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let crease = 0;
    const decay = Math.exp(-650 / ctx.sampleRate);
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      crease = Math.random() < 105 / ctx.sampleRate ? Math.random() : crease * decay;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, b0 + b1 + b2 + white * (0.18 + 0.74 * crease)));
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

  /** Sound follows the stock even when a host swaps materials at runtime. */
  setMaterials(materials?: BookMaterialOptions): void {
    const finish = materials?.paper?.finish;
    this.paper = STOCK[finish === 'glossy' || finish === 'satin' || finish === 'uncoated' ? finish : 'matte'];
    const cover = materials?.cover?.finish;
    this.boardHz = cover === 'leather' ? 145 : cover === 'linen' ? 215 : 310;
  }

  /** One observer per sheet. A null target means the reader still holds it. */
  trackTurn(board?: 'open' | 'close') {
    let last = 0;
    let lifted = false;
    let landed = false;
    return (progress: number, velocity: number, target: 0 | 1 | null) => {
      if (target === null && progress !== last && !board) {
        this.modulateDragRustle(velocity);
      }
      last = progress;
      if (!lifted && progress >= (board === 'open' ? 0.045 : 0.14)) {
        lifted = true;
        if (board === 'open') this.playHardcoverOpen();
        else if (!board) this.playPageFlip(Math.min(1, 0.35 + Math.abs(velocity) * 0.2));
      }
      if (!lifted || landed || target === null || Math.abs(target - progress) > 0.025) return;
      landed = true;
      if (target && board === 'close') this.playHardcoverClose();
      else this.playPageSettle(target ? 1 : 0.38);
    };
  }

  // Each stroke draws from a different part of the shared noise buffer.
  // Overlapping attacks reproduce flex, friction and contact without a pitched tone.
  private stroke(hz: number, duration: number, level: number, delay = 0, attack = 0.004, q = 0.85): void {
    const ctx = this.ctx!;
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.value = hz * (0.93 + 0.14 * Math.random());
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(level, start + attack);
    env.gain.exponentialRampToValueAtTime(level * 0.12, start + attack + (duration - attack) * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain!);
    source.start(start, Math.random() * 0.48, duration);
  }

  private ready(key?: SoundPackKey, gain = 1): boolean {
    return this.isEnabled() && !this.disposed && !!this.ensureContext()
      && !(key && this.tryPlayCustomSample(key, gain));
  }

  playPageFlip(intensity = 1): void {
    if (!this.ready('pageFlip', intensity)) return;
    const { air, body, duration } = this.paper;
    const level = Math.min(1.2, Math.max(0.2, intensity));
    const time = duration * (1.25 - level * 0.25);
    this.stroke(air * 0.65, time * 0.6, 0.27 * level, 0, 0.012);
    this.stroke(body, time * 0.75, 0.25 * level, time * 0.09, time * 0.14);
    this.stroke(air, time * 0.65, 0.39 * level, time * 0.25, time * 0.12);
    this.stroke(air * 1.3, time * 0.45, 0.22 * level, time * 0.54);
  }

  playPageSettle(impact = 1): void {
    if (!this.ready()) return;
    const { air, body, duration } = this.paper;
    const level = Math.max(0.1, Math.min(1.2, impact));
    this.stroke(body * 0.6, duration * 0.62, 0.31 * level);
    this.stroke(air, 0.085, 0.19 * level, 0.012, 0.002);
  }

  playHardcoverOpen(): void {
    if (!this.ready('hardcoverOpen')) return;
    this.stroke(this.boardHz * 1.8, 0.23, 0.26, 0, 0.024, 1.6);
    this.stroke(this.paper.air, 0.18, 0.19, 0.026, 0.042);
    this.stroke(this.boardHz * 3, 0.14, 0.16, 0.094);
  }

  playHardcoverClose(): void {
    if (!this.ready('hardcoverClose')) return;
    this.stroke(this.boardHz, 0.23, 0.48, 0, 0.003, 1.6);
    this.stroke(this.boardHz * 3, 0.115, 0.36, 0.002);
    this.stroke(this.paper.air, 0.08, 0.22, 0.012);
  }

  playBookmark(): void {
    if (this.ready('bookmark')) this.stroke(2200, 0.12, 0.13, 0, 0.02, 2.8);
  }

  modulateDragRustle(velocity: number): void {
    const speed = Math.abs(velocity);
    if (speed < 0.12 || !this.ready()) return;
    const now = this.ctx!.currentTime;
    if (now < this.nextRustle) return;
    this.nextRustle = now + 0.045 + 0.04 * Math.random();
    this.stroke(this.paper.air * 0.8, 0.12, Math.min(0.12, 0.035 + 0.035 * speed), 0, 0.02);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.listenForGesture(false);

    this.decodedBuffers.clear();
    this.pendingLoads.clear();

    if (this.ctx) {
      this.ctx.onstatechange = null;
      if (typeof this.ctx.close === 'function') void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
  }
}
