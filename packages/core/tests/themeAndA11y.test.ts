import { describe, expect, it, vi } from 'vitest';
import { mergeLocale } from '../src/branding/localeDefaults';
import { ThemeManager } from '../src/branding/ThemeManager';
import { BookStateModel } from '../src/engine/BookState';
import { GestureController } from '../src/input/GestureController';
import { KeyboardA11y } from '../src/input/KeyboardA11y';
import type { BookRig } from '../src/renderer/BookRig';
import type { CameraRig } from '../src/renderer/CameraRig';

function mockMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<(e: MediaQueryListEvent) => void>();

  const mql = {
    get matches() {
      return matches;
    },
    media: '',
    addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
    removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb),
    dispatch(nextMatches: boolean) {
      matches = nextMatches;
      for (const cb of listeners) {
        cb({ matches: nextMatches } as MediaQueryListEvent);
      }
    },
  };

  return mql;
}

describe('ThemeManager', () => {
  it('applies custom CSS tokens, reacts to OS system theme changes, and cleans up on dispose', () => {
    const mql = mockMatchMedia(false);
    const prevMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList);

    try {
      const container = document.createElement('div');
      const onSystemChange = vi.fn();
      const mgr = new ThemeManager(
        container,
        {
          preset: 'system',
          tokens: { brandPrimary: '#e11d48', radius: '14px' },
        },
        onSystemChange,
      );

      expect(container.getAttribute('data-pb-theme')).toBe('light');
      expect(container.style.getPropertyValue('--pb-brand-primary')).toBe('#e11d48');
      expect(container.style.getPropertyValue('--pb-radius')).toBe('14px');

      mql.dispatch(true);
      expect(container.getAttribute('data-pb-theme')).toBe('dark');
      expect(onSystemChange).toHaveBeenCalledTimes(1);

      mgr.dispose();
      expect(container.style.getPropertyValue('--pb-brand-primary')).toBe('');
    } finally {
      window.matchMedia = prevMatchMedia;
    }
  });
});

describe('KeyboardA11y', () => {
  it('handles LTR/RTL keyboard navigation, ignores editable inputs, and announces 1-based pages', async () => {
    const container = document.createElement('div');
    const input = document.createElement('input');
    container.appendChild(input);

    const onNext = vi.fn();
    const onPrev = vi.fn();
    const onFirstPage = vi.fn();
    const onLastPage = vi.fn();
    const onZoomDelta = vi.fn();
    const onResetView = vi.fn();

    const a11y = new KeyboardA11y({
      container,
      locale: mergeLocale(),
      direction: 'ltr',
      reducedMotion: 'always',
      onNext,
      onPrev,
      onFirstPage,
      onLastPage,
      onZoomDelta,
      onResetView,
    });

    expect(container.getAttribute('role')).toBe('region');
    expect(container.getAttribute('aria-roledescription')).toBe('book');
    expect(a11y.prefersReducedMotion()).toBe(true);

    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(onNext).toHaveBeenCalledTimes(1);

    a11y.setDirection('rtl');
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(onPrev).toHaveBeenCalledTimes(1);

    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    container.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onFirstPage).toHaveBeenCalledTimes(1);
    expect(onLastPage).toHaveBeenCalledTimes(1);
    expect(onZoomDelta).toHaveBeenCalledWith(0.35);
    expect(onResetView).toHaveBeenCalledTimes(1);

    // Events coming from an <input> must not trigger page turns
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(onNext).toHaveBeenCalledTimes(1);

    a11y.announceSpread([1, 2], 10);
    await new Promise((r) => setTimeout(r, 150));
    const live = container.querySelector('[data-pb-live-region]');
    expect(live?.textContent).toBe('Pages 2 to 3 of 10');

    a11y.dispose();
    expect(container.querySelector('[data-pb-live-region]')).toBeNull();
  });
});

describe('GestureController', () => {
  it('supports horizontal swipe (LTR & RTL), two-finger pinch-zoom, and double-tap zoom', () => {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 600,
      right: 800,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const stateModel = new BookStateModel({ pageCount: 8, direction: 'ltr' });
    let zoom = 1;
    let pan = { panX: 0, panY: 0 };

    const cameraRig = {
      getZoom: () => zoom,
      setZoom: (z: number) => {
        zoom = Math.min(3.5, Math.max(1, z));
        return zoom;
      },
      getPan: () => pan,
      setPan: (x: number, y: number) => {
        pan = { panX: x, panY: y };
        return pan;
      },
      screenToBookPlane: () => null,
    } as unknown as CameraRig;

    const bookRig = {
      getPageDimensions: () => ({ width: 1, height: 1.4 }),
      getActiveStackPlaneY: () => 0.05,
      beginDrag: vi.fn(() => false),
      updateDrag: vi.fn(),
      releaseDrag: vi.fn(),
    } as unknown as BookRig;

    const onNext = vi.fn();
    const onPrev = vi.fn();
    const onZoomChange = vi.fn();
    const onToggleZoom = vi.fn();

    const controller = new GestureController({
      canvas,
      bookRig,
      cameraRig,
      stateModel,
      onNext,
      onPrev,
      onZoomChange,
      onToggleZoom,
    });

    expect(canvas.style.touchAction).toBe('none');

    const pointer = (type: string, pointerId: number, clientX: number, clientY: number) =>
      new PointerEvent(type, { pointerId, clientX, clientY, pointerType: 'touch', button: 0 });

    // Swipe left in LTR => next
    canvas.dispatchEvent(pointer('pointerdown', 1, 500, 300));
    canvas.dispatchEvent(pointer('pointermove', 1, 380, 302));
    canvas.dispatchEvent(pointer('pointerup', 1, 380, 302));
    expect(onNext).toHaveBeenCalledTimes(1);

    // Swipe left in RTL => prev
    stateModel.setDirection('rtl');
    canvas.dispatchEvent(pointer('pointerdown', 2, 500, 300));
    canvas.dispatchEvent(pointer('pointermove', 2, 380, 302));
    canvas.dispatchEvent(pointer('pointerup', 2, 380, 302));
    expect(onPrev).toHaveBeenCalledTimes(1);

    // Two-finger pinch-zoom out (fingers move from 100px apart to 200px apart => 2x)
    canvas.dispatchEvent(pointer('pointerdown', 3, 350, 300));
    canvas.dispatchEvent(pointer('pointerdown', 4, 450, 300));
    canvas.dispatchEvent(pointer('pointermove', 3, 300, 300));
    canvas.dispatchEvent(pointer('pointermove', 4, 500, 300));
    expect(onZoomChange).toHaveBeenCalled();
    expect(zoom).toBeCloseTo(2, 1);
    canvas.dispatchEvent(pointer('pointerup', 3, 300, 300));
    canvas.dispatchEvent(pointer('pointerup', 4, 500, 300));

    // Double-tap in center toggles zoom
    canvas.dispatchEvent(pointer('pointerdown', 5, 400, 300));
    canvas.dispatchEvent(pointer('pointerup', 5, 400, 300));
    canvas.dispatchEvent(pointer('pointerdown', 6, 402, 301));
    canvas.dispatchEvent(pointer('pointerup', 6, 402, 301));
    expect(onToggleZoom).toHaveBeenCalledTimes(1);

    controller.dispose();
  });
});
