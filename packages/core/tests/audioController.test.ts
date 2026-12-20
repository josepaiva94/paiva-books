import { describe, expect, it, vi } from 'vitest';
import { AudioController } from '../src/audio/AudioController';

describe('AudioController', () => {
  it('plays one stroke per moving leaf, stops rustling on hold and lands on contact', () => {
    const audio = new AudioController();
    const flip = vi.spyOn(audio, 'playPageFlip').mockImplementation(() => {});
    const land = vi.spyOn(audio, 'playPageSettle').mockImplementation(() => {});
    const rustle = vi.spyOn(audio, 'modulateDragRustle').mockImplementation(() => {});
    const turn = audio.trackTurn();
    turn(0.08, 0.6, null);
    expect(flip).not.toHaveBeenCalled();
    turn(0.3, 1.1, null);
    for (let frame = 0; frame < 60; frame++) turn(0.3, 1.1, null);
    expect(rustle).toHaveBeenCalledTimes(2);
    expect(flip).toHaveBeenCalledTimes(1);
    turn(0.92, 0.7, 1);
    expect(land).not.toHaveBeenCalled();
    turn(0.98, 0.4, 1);
    turn(1, 0, 1);
    expect(land).toHaveBeenCalledExactlyOnceWith(1);
    const cancelled = audio.trackTurn();
    cancelled(0.23, 0.5, null);
    cancelled(0.01, -0.02, 0);
    expect(land).toHaveBeenLastCalledWith(0.38);
    expect(flip.mock.calls[1]![0]).toBeLessThan(flip.mock.calls[0]![0]!);
    audio.dispose();
  });

  it('keeps a board closure silent until it actually lands', () => {
    const audio = new AudioController();
    const close = vi.spyOn(audio, 'playHardcoverClose').mockImplementation(() => {});
    const flip = vi.spyOn(audio, 'playPageFlip');
    const cancelled = audio.trackTurn('close');
    cancelled(0.9, 0, null);
    cancelled(0, 0, 0);
    const closing = audio.trackTurn('close');
    closing(0.99, 0, null);
    expect(close).not.toHaveBeenCalled();
    closing(0.99, 0, 1);
    closing(1, 0, 1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(flip).not.toHaveBeenCalled();
    audio.dispose();
  });

  it('handles missing Web Audio gracefully and clamps volume/mute options', () => {
    const audio = new AudioController({ enabled: true, volume: 1.5 });
    expect(audio.isEnabled()).toBe(true);
    expect(audio.getVolume()).toBe(1);

    // Calling sound triggers without window.AudioContext should never throw
    expect(() => {
      audio.playPageFlip();
      audio.playPageSettle();
      audio.playHardcoverOpen();
      audio.playHardcoverClose();
      audio.playBookmark();
      audio.modulateDragRustle(2.5);
    }).not.toThrow();

    audio.setOptions({ muted: true, volume: -0.2 });
    expect(audio.isEnabled()).toBe(false);
    expect(audio.getVolume()).toBe(0);

    audio.setOptions({ muted: false, enabled: true, volume: 0.4 });
    expect(audio.isEnabled()).toBe(true);
    expect(audio.getVolume()).toBe(0.4);

    audio.dispose();
    audio.dispose();
  });

  it('unlocks and synthesizes via AudioContext when available and closes on dispose', () => {
    const closeSpy = vi.fn(async () => {});
    const resumeSpy = vi.fn(async () => {});
    const startSpy = vi.fn();
    const filters: Array<{ frequency: { value: number } }> = [];

    class MockAudioContext {
      state = 'suspended';
      sampleRate = 44100;
      currentTime = 0;
      destination = {};
      resume = resumeSpy;
      close = closeSpy;
      createGain = () => ({
        gain: {
          value: 1,
          setTargetAtTime: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      });
      createBuffer = (_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      });
      createBufferSource = () => ({
        buffer: null,
        connect: vi.fn(),
        start: startSpy,
      });
      createBiquadFilter = () => {
        const filter = {
          type: 'bandpass',
          Q: { value: 1 },
          frequency: { value: 1000 },
          connect: vi.fn(),
        };
        filters.push(filter);
        return filter;
      };
    }

    const prevAudioCtx = window.AudioContext;
    window.AudioContext = MockAudioContext as unknown as typeof AudioContext;

    try {
      const audio = new AudioController({ enabled: true, volume: 0.7 });
      expect(audio.unlock()).toBe(true);
      expect(resumeSpy).toHaveBeenCalledTimes(1);

      audio.playPageFlip(1);
      audio.playPageSettle(1);
      expect(startSpy).toHaveBeenCalled();

      const bands = (['satin', 'uncoated', 'matte', 'glossy'] as const).map(finish => {
        filters.length = 0;
        audio.setMaterials({ paper: { finish } });
        audio.playPageFlip();
        return Math.max(...filters.map(filter => filter.frequency.value));
      });
      expect(bands[0]).toBeLessThan(bands[1]!);
      expect(bands[1]).toBeLessThan(bands[2]!);
      expect(bands[2]).toBeLessThan(bands[3]!);
      audio.setOptions({ muted: true });
      startSpy.mockClear();
      audio.playPageFlip();
      audio.playPageSettle();
      audio.playHardcoverClose();
      expect(startSpy).not.toHaveBeenCalled();
      audio.dispose();
      expect(closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      window.AudioContext = prevAudioCtx;
    }
  });

  it('detaches window unlock listeners once AudioContext transitions to running', async () => {
    const resumeSpy = vi.fn(async function (this: { state: string }) {
      this.state = 'running';
    });
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    let active: ResumingAudioContext;

    class ResumingAudioContext {
      constructor() { active = this; }
      onstatechange: (() => void) | null = null;
      state = 'suspended';
      sampleRate = 44100;
      currentTime = 0;
      destination = {};
      resume = resumeSpy;
      close = vi.fn(async () => {});
      createGain = () => ({
        gain: { value: 1, setTargetAtTime: vi.fn() },
        connect: vi.fn(),
      });
      createBuffer = (_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      });
    }

    const prevAudioCtx = window.AudioContext;
    window.AudioContext = ResumingAudioContext as unknown as typeof AudioContext;

    try {
      const audio = new AudioController({ enabled: true });
      window.dispatchEvent(new Event('pointerdown'));
      await new Promise((r) => setTimeout(r, 10));

      expect(resumeSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy).toHaveBeenCalledWith('pointerdown', expect.any(Function));
      expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function));

      window.dispatchEvent(new Event('pointerdown'));
      expect(resumeSpy).toHaveBeenCalledTimes(1);

      active!.state = 'interrupted';
      active!.onstatechange?.();
      window.dispatchEvent(new Event('touchend'));
      expect(resumeSpy).toHaveBeenCalledTimes(2);
      expect(active!.state).toBe('running');
      audio.dispose();
      expect(active!.onstatechange).toBeNull();
      window.dispatchEvent(new Event('touchend'));
      expect(resumeSpy).toHaveBeenCalledTimes(2);
    } finally {
      removeSpy.mockRestore();
      window.AudioContext = prevAudioCtx;
    }
  });
});
