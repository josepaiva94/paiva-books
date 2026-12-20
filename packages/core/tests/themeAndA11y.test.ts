import { PerspectiveCamera } from 'three';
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

  it('supports arrow-key panning when zoomed, Escape precedence via onEscape, and keyboard disable toggle', () => {
    const container = document.createElement('div');
    const onNext = vi.fn();
    const onPrev = vi.fn();
    const onResetView = vi.fn();
    const onPanDelta = vi.fn();
    let zoomed = true;
    let escapeHandled = true;

    const a11y = new KeyboardA11y({
      container,
      locale: mergeLocale(),
      direction: 'ltr',
      isZoomed: () => zoomed,
      onNext,
      onPrev,
      onFirstPage: vi.fn(),
      onLastPage: vi.fn(),
      onZoomDelta: vi.fn(),
      onPanDelta,
      onEscape: () => escapeHandled,
      onResetView,
    });

    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    container.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }),
    );
    expect(onPanDelta).toHaveBeenNthCalledWith(1, 0, -0.14);
    expect(onPanDelta).toHaveBeenNthCalledWith(2, 0, 0.14);
    expect(onPanDelta).toHaveBeenNthCalledWith(3, 0.14, 0);
    expect(onNext).not.toHaveBeenCalled();

    // When onEscape returns true (e.g. closing an open drawer), Escape does NOT reset view
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onResetView).not.toHaveBeenCalled();

    escapeHandled = false;
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onResetView).toHaveBeenCalledTimes(1);

    // Disabling keyboard shortcuts suppresses arrow navigation
    zoomed = false;
    a11y.setKeyboardEnabled(false);
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(onNext).not.toHaveBeenCalled();

    a11y.dispose();
  });
});

describe('GestureController', () => {
  it.each(['ltr', 'rtl'] as const)('uses the visible cover edge on a wide stage in %s, including with reduced motion', (direction) => {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1600, 600));
    const stateModel = new BookStateModel({ pageCount: 6, direction });
    const sign = direction === 'ltr' ? 1 : -1;
    const cameraRig = {
      getZoom: () => 1,
      screenToBookPlane: (x: number) => ({ x: (x - 800) / 400 + sign * 0.5, z: 0 }),
    } as unknown as CameraRig;
    const beginDrag = vi.fn();
    const bookRig = {
      getPageDimensions: () => ({ width: 1, height: 1.4 }),
      getActiveStackPlaneY: () => 0.05,
      beginDrag,
    } as unknown as BookRig;
    const onNext = vi.fn();
    const onHoverPeel = vi.fn();
    const controller = new GestureController({
      canvas, bookRig, cameraRig, stateModel, onNext, onHoverPeel,
      doubleTapZoom: false,
      prefersReducedMotion: () => true,
    });
    const pointer = (type: string, delta: number) => canvas.dispatchEvent(
      new PointerEvent(type, { pointerType: 'mouse', pointerId: 1, clientX: 800 + sign * delta, clientY: 300 }),
    );
    pointer('pointerdown', 750);
    pointer('pointerup', 750);
    expect(onNext).not.toHaveBeenCalled();
    pointer('pointermove', 160);
    expect(canvas.style.cursor).toBe('pointer');
    pointer('pointerdown', 160);
    pointer('pointerup', 160);
    expect(onNext).toHaveBeenCalledTimes(1);
    pointer('pointerdown', 160);
    pointer('pointermove', 20);
    pointer('pointerup', 20);
    expect(onNext).toHaveBeenCalledTimes(2);
    expect(onHoverPeel).not.toHaveBeenCalled();
    expect(beginDrag).not.toHaveBeenCalled();
    controller.dispose();
  });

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

  it('handles deferred curl deadzone, single-page backward initialProgress, Ctrl+wheel zoom, UI pass-through, and double-tap edge cancellation', async () => {
    const container = document.createElement('div');
    const canvas = document.createElement('canvas');
    const uiLayer = document.createElement('div');
    uiLayer.setAttribute('data-pb-ui', '');
    const uiBtn = document.createElement('button');
    uiLayer.appendChild(uiBtn);

    const overlayLayer = document.createElement('div');
    overlayLayer.setAttribute('data-pb-resting-overlay', '');
    const overlayLink = document.createElement('a');
    overlayLink.href = '#section';
    overlayLayer.appendChild(overlayLink);

    container.append(canvas, overlayLayer, uiLayer);

    const rect = {
      left: 0,
      top: 0,
      width: 800,
      height: 600,
      right: 800,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect);

    const stateModel = new BookStateModel({ pageCount: 6, mode: 'single', direction: 'ltr' });
    stateModel.setCurrentPage(2);

    let zoom = 1;
    let pan = { panX: 0, panY: 0 };
    const camera = new PerspectiveCamera(45, 800 / 600, 0.1, 100);
    camera.position.set(0, 2.2, 0.6);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const setZoomSpy = vi.fn((z: number) => {
      zoom = Math.min(3.5, Math.max(1, z));
      return zoom;
    });
    const cameraRig = {
      camera,
      getZoom: () => zoom,
      setZoom: setZoomSpy,
      getPan: () => pan,
      setPan: (x: number, y: number) => {
        pan = { panX: x, panY: y };
        return pan;
      },
      screenToBookPlane: vi.fn((clientX: number) => ({
        x: clientX < 400 ? 0.08 : 0.92,
        y: 0.05,
        z: 0.1,
      })),
    } as unknown as CameraRig;

    const beginDrag = vi.fn(() => true);
    const updateDrag = vi.fn();
    const releaseDrag = vi.fn();
    const bookRig = {
      getPageDimensions: () => ({ width: 1, height: 1.4 }),
      getActiveStackPlaneY: () => 0.05,
      getFramingMetrics: () => ({
        pageWidth: 1,
        pageHeight: 1.4,
        totalWidth: 1.05,
        centerX: 0.5,
        bookThickness: 0.08,
      }),
      beginDrag,
      updateDrag,
      releaseDrag,
    } as unknown as BookRig;

    const onNext = vi.fn();
    const onZoomChange = vi.fn();
    const onToggleZoom = vi.fn();

    const controller = new GestureController({
      canvas,
      eventTarget: container,
      bookRig,
      cameraRig,
      stateModel,
      onNext,
      onZoomChange,
      onToggleZoom,
    });

    const ptr = (type: string, pointerId: number, clientX: number, clientY: number) =>
      new PointerEvent(type, {
        pointerId,
        clientX,
        clientY,
        pointerType: 'touch',
        button: 0,
        bubbles: true,
      });

    // Pointer events inside [data-pb-ui] or interactive overlay controls are ignored
    uiBtn.dispatchEvent(ptr('pointerdown', 1, 700, 300));
    overlayLink.dispatchEvent(ptr('pointerdown', 2, 100, 300));
    expect(beginDrag).not.toHaveBeenCalled();

    // Deferred 6px drag deadzone: small jitter must not beginDrag until > 6px
    canvas.dispatchEvent(ptr('pointerdown', 3, 120, 300));
    canvas.dispatchEvent(ptr('pointermove', 3, 122, 301));
    expect(beginDrag).not.toHaveBeenCalled();

    // A small pull from the spine must still be short of the commitment threshold.
    canvas.dispatchEvent(ptr('pointermove', 3, 150, 300));
    expect(beginDrag).toHaveBeenCalledWith('backward', expect.any(String), 0.02);
    expect(updateDrag).toHaveBeenCalled();
    expect(updateDrag.mock.calls[0]![0]).toBeLessThan(0.2);
    canvas.dispatchEvent(ptr('pointerup', 3, 150, 300));
    expect(releaseDrag).toHaveBeenCalled();

    // Ctrl + wheel zooms and emits onZoomChange
    const wheelEvent = new WheelEvent('wheel', {
      deltaY: -120,
      clientX: 450,
      clientY: 300,
      bubbles: true,
    });
    Object.defineProperty(wheelEvent, 'ctrlKey', { value: true });
    canvas.dispatchEvent(wheelEvent);
    expect(setZoomSpy).toHaveBeenCalled();
    expect(onZoomChange).toHaveBeenCalled();

    // Double-tap near right edge triggers zoom and cancels pending edge-tap page turn
    zoom = 1;
    canvas.dispatchEvent(ptr('pointerdown', 4, 720, 300));
    canvas.dispatchEvent(ptr('pointerup', 4, 720, 300));
    canvas.dispatchEvent(ptr('pointerdown', 5, 722, 300));
    canvas.dispatchEvent(ptr('pointerup', 5, 722, 300));
    expect(onToggleZoom).toHaveBeenCalledTimes(1);

    await new Promise((r) => setTimeout(r, 240));
    expect(onNext).not.toHaveBeenCalled();

    controller.dispose();
  });

  it('clears active hover peel on right-click pointerdown and contextmenu', () => {
    const container = document.createElement('div');
    const canvas = document.createElement('canvas');
    container.appendChild(canvas);

    const rect = {
      left: 0,
      top: 0,
      width: 800,
      height: 600,
      right: 800,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(rect);

    const stateModel = new BookStateModel({ pageCount: 6, direction: 'ltr' });
    stateModel.setCurrentPage(1);

    const camera = new PerspectiveCamera(45, 800 / 600, 0.1, 100);
    camera.position.set(0, 2.2, 0.6);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const cameraRig = {
      camera,
      getZoom: () => 1,
      setZoom: () => 1,
      getPan: () => ({ panX: 0, panY: 0 }),
      setPan: () => ({ panX: 0, panY: 0 }),
      screenToBookPlane: () => ({ x: 0.9, y: 0.05, z: -0.4 }),
    } as unknown as CameraRig;

    const bookRig = {
      getPageDimensions: () => ({ width: 1, height: 1.4 }),
      getActiveStackPlaneY: () => 0.05,
      beginDrag: vi.fn(() => false),
      updateDrag: vi.fn(),
      releaseDrag: vi.fn(),
    } as unknown as BookRig;

    const onHoverPeel = vi.fn();
    const controller = new GestureController({
      canvas,
      eventTarget: container,
      bookRig,
      cameraRig,
      stateModel,
      onHoverPeel,
    });

    canvas.dispatchEvent(
      new PointerEvent('pointermove', {
        pointerId: 1,
        clientX: 720,
        clientY: 160,
        pointerType: 'mouse',
        bubbles: true,
      }),
    );
    expect(onHoverPeel).toHaveBeenLastCalledWith('forward', 'top-right');

    // Right-click pointerdown clears hover peel
    canvas.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 1,
        clientX: 720,
        clientY: 160,
        pointerType: 'mouse',
        button: 2,
        bubbles: true,
      }),
    );
    expect(onHoverPeel).toHaveBeenLastCalledWith(null);

    // Move back over edge, then trigger contextmenu event
    canvas.dispatchEvent(
      new PointerEvent('pointermove', {
        pointerId: 1,
        clientX: 720,
        clientY: 160,
        pointerType: 'mouse',
        bubbles: true,
      }),
    );
    expect(onHoverPeel).toHaveBeenLastCalledWith('forward', 'top-right');

    container.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(onHoverPeel).toHaveBeenLastCalledWith(null);

    controller.dispose();
  });

  it('invokes onBookmarkTailClick instead of edge-flipping when clicking the peeking ribbon tail', () => {
    const container = document.createElement('div');
    const canvas = document.createElement('canvas');
    container.appendChild(canvas);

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

    const stateModel = new BookStateModel({ pageCount: 6, direction: 'ltr' });
    const camera = new PerspectiveCamera(45, 800 / 600, 0.1, 100);
    const cameraRig = {
      camera,
      getZoom: () => 1,
      setZoom: () => 1,
      getPan: () => ({ panX: 0, panY: 0 }),
      setPan: () => ({ panX: 0, panY: 0 }),
      screenToBookPlane: () => null,
      getRaycasterFromScreen: () => ({}) as unknown,
    } as unknown as CameraRig;

    const hitTestPeekingRibbon = vi.fn(() => true);
    const bookRig = {
      getPageDimensions: () => ({ width: 1, height: 1.4 }),
      getActiveStackPlaneY: () => 0.05,
      beginDrag: vi.fn(() => false),
      updateDrag: vi.fn(),
      releaseDrag: vi.fn(),
      hitTestPeekingRibbon,
    } as unknown as BookRig;

    const onBookmarkTailClick = vi.fn();
    const onNext = vi.fn();
    const controller = new GestureController({
      canvas,
      eventTarget: container,
      bookRig,
      cameraRig,
      stateModel,
      onNext,
      onBookmarkTailClick,
    });

    canvas.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 1,
        clientX: 700,
        clientY: 560,
        pointerType: 'mouse',
        button: 0,
        bubbles: true,
      }),
    );
    canvas.dispatchEvent(
      new PointerEvent('pointerup', {
        pointerId: 1,
        clientX: 700,
        clientY: 560,
        pointerType: 'mouse',
        button: 0,
        bubbles: true,
      }),
    );

    expect(hitTestPeekingRibbon).toHaveBeenCalled();
    expect(onBookmarkTailClick).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();

    controller.dispose();
  });
});
