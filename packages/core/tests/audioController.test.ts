import { describe, expect, it, vi } from 'vitest';
import { AudioController } from '../src/audio/AudioController';

describe('AudioController', () => {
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
      createBiquadFilter = () => ({
        type: 'bandpass',
        Q: { value: 1, setValueAtTime: vi.fn() },
        frequency: {
          value: 1000,
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      });
      createOscillator = () => ({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      });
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

      audio.dispose();
      expect(closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      window.AudioContext = prevAudioCtx;
    }
  });
});
