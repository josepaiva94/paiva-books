import { describe, expect, it, vi } from 'vitest';
import { ContentGuard } from '../src/branding/ContentGuard';
import { WatermarkCompositor } from '../src/branding/WatermarkCompositor';
import { PluginManager } from '../src/engine/PluginManager';
import type { PaivaBookInstance } from '../src/types/options';

const fakeBook = {} as PaivaBookInstance;

describe('PluginManager', () => {
  it('supports registration, DRM cancellation in onBeforePageRender, and onAfterPageRender order', async () => {
    const manager = new PluginManager();
    const order: string[] = [];

    const initSpy = vi.fn();
    const destroySpy = vi.fn();

    manager.register(
      {
        name: 'logger',
        onInit: initSpy,
        onBeforePageRender: async () => {
          order.push('before-1');
        },
        onAfterPageRender: async () => {
          order.push('after-1');
        },
        onDestroy: destroySpy,
      },
      fakeBook,
    );

    manager.register(
      {
        name: 'drm',
        onBeforePageRender: async (ctx) => {
          order.push('before-2');
          if (ctx.pageIndex === 5) ctx.cancel = true;
        },
      },
      fakeBook,
    );

    expect(initSpy).toHaveBeenCalledWith(fakeBook);
    expect(manager.hasAfterRenderHooks()).toBe(true);

    const allowed = await manager.runBeforePageRender({
      pageIndex: 2,
      options: { scale: 1, quality: 'full' },
      cancel: false,
    });
    expect(allowed).toBe(true);
    expect(order).toEqual(['before-1', 'before-2']);

    const blocked = await manager.runBeforePageRender({
      pageIndex: 5,
      options: { scale: 1, quality: 'full' },
      cancel: false,
    });
    expect(blocked).toBe(false);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    await manager.runAfterPageRender({
      pageIndex: 2,
      canvas,
      ctx,
      scale: 1,
      quality: 'full',
    });
    expect(order).toContain('after-1');

    manager.unregister('logger', fakeBook);
    expect(destroySpy).toHaveBeenCalledWith(fakeBook);
    expect(manager.hasAfterRenderHooks()).toBe(false);
    manager.clear(fakeBook);
  });
});

function createStubCanvasContext(): CanvasRenderingContext2D {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    globalAlpha: 1,
    font: '',
    fillStyle: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
}

describe('WatermarkCompositor', () => {
  it('excludes front and back covers by default and evaluates dynamic per-page watermarks', async () => {
    const contentFn = vi.fn((idx: number) => `user@acme.com #${idx}`);
    const compositor = new WatermarkCompositor({
      enabled: true,
      type: 'text',
      content: contentFn,
      excludeCovers: true,
    });

    expect(compositor.isActiveForPage(0, 8)).toBe(false);
    expect(compositor.isActiveForPage(7, 8)).toBe(false);
    expect(compositor.isActiveForPage(3, 8)).toBe(true);

    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 600;
    const ctx = canvas.getContext('2d') ?? createStubCanvasContext();
    await compositor.apply(canvas, ctx, 3, 8);
    expect(contentFn).toHaveBeenCalledWith(3);
    expect((ctx as unknown as { fillText: ReturnType<typeof vi.fn> }).fillText).toHaveBeenCalled();

    compositor.dispose();
  });
});

describe('ContentGuard', () => {
  it('enforces contextmenu, selection, save, and print protection and cleans up on dispose', () => {
    const el = document.createElement('div');
    el.tabIndex = 0;
    document.body.appendChild(el);

    const guard = new ContentGuard(el, {
      disableContextMenu: true,
      disableTextSelection: true,
      disableSave: true,
      disablePrint: true,
    });

    expect(el.style.userSelect).toBe('none');
    expect(el.getAttribute('data-pb-print-blocked')).toBe('true');

    const ctxEvt = new MouseEvent('contextmenu', { cancelable: true });
    el.dispatchEvent(ctxEvt);
    expect(ctxEvt.defaultPrevented).toBe(true);

    el.focus();
    const saveEvt = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
    window.dispatchEvent(saveEvt);
    expect(saveEvt.defaultPrevented).toBe(true);

    guard.dispose();
    expect(el.getAttribute('data-pb-print-blocked')).toBeNull();
    expect(el.style.userSelect).toBe('');

    const afterEvt = new MouseEvent('contextmenu', { cancelable: true });
    el.dispatchEvent(afterEvt);
    expect(afterEvt.defaultPrevented).toBe(false);
    el.remove();
  });
});
