import { mergeLocale } from '../branding/localeDefaults';
import { resolveTheme } from '../branding/themeDefaults';
import type { PaivaBookBranding } from '../types/branding';
import type {
  BookViewMode,
  PaivaBookEventHandler,
  PaivaBookEvents,
} from '../types/events';
import type { PaivaBookLocale } from '../types/locale';
import type {
  PaivaBookInstance,
  PaivaBookOptions,
  PaivaBookState,
  SoundOptions,
} from '../types/options';
import type { PaivaBookPlugin } from '../types/plugin';
import type { PaivaBookTheme, ResolvedPaivaBookTheme } from '../types/theme';

type EventListenerMap = {
  [K in keyof PaivaBookEvents]?: Set<PaivaBookEventHandler<K>>;
};

export class PaivaBook implements PaivaBookInstance {
  private readonly container: HTMLElement;
  private options: PaivaBookOptions;
  private state: PaivaBookState;
  private resolvedTheme: ResolvedPaivaBookTheme;
  private branding: PaivaBookBranding;
  private locale: PaivaBookLocale;
  private readonly plugins = new Map<string, PaivaBookPlugin>();
  private readonly listeners: EventListenerMap = {};
  private destroyed = false;

  constructor(container: HTMLElement, options: PaivaBookOptions) {
    if (!container) {
      throw new Error('PaivaBook: container HTMLElement is required.');
    }
    if (!options?.source) {
      throw new Error('PaivaBook: options.source (PageSource) is required.');
    }
    this.container = container;
    this.options = options;
    this.resolvedTheme = resolveTheme(options.theme, this.detectPrefersDark());
    this.branding = { ...(options.branding ?? {}) };
    this.locale = mergeLocale(options.locale);

    const requestedMode = options.interaction?.mode ?? 'auto';
    const initialMode: 'single' | 'double' = requestedMode === 'single' ? 'single' : 'double';

    this.state = {
      ready: false,
      currentPage: Math.max(0, options.initialPage ?? 0),
      pageCount: 0,
      visiblePages: [],
      mode: initialMode,
      direction: options.interaction?.direction ?? 'ltr',
      zoom: 1,
      panX: 0,
      panY: 0,
      soundEnabled: options.sound?.enabled ?? true,
      volume: options.sound?.volume ?? 0.65,
      isFlipping: false,
    };

    if (options.plugins) {
      for (const plugin of options.plugins) {
        this.registerPlugin(plugin);
      }
    }
  }

  private detectPrefersDark(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  private assertNotDestroyed(): void {
    if (this.destroyed) {
      throw new Error('PaivaBook instance has been destroyed.');
    }
  }

  private emit<K extends keyof PaivaBookEvents>(event: K, payload: PaivaBookEvents[K]): void {
    const handlers = this.listeners[event];
    if (!handlers) return;
    for (const handler of [...handlers]) {
      handler(payload);
    }
  }

  async next(): Promise<void> {
    this.assertNotDestroyed();
    const step = this.state.mode === 'double' && this.state.currentPage > 0 ? 2 : 1;
    await this.goToPage(this.state.currentPage + step, { animate: true });
  }

  async prev(): Promise<void> {
    this.assertNotDestroyed();
    const step = this.state.mode === 'double' && this.state.currentPage > 1 ? 2 : 1;
    await this.goToPage(Math.max(0, this.state.currentPage - step), { animate: true });
  }

  async goToPage(page: number, _options?: { animate?: boolean }): Promise<void> {
    this.assertNotDestroyed();
    const previousPage = this.state.currentPage;
    const clamped = Math.max(0, Math.floor(page));
    this.state = {
      ...this.state,
      currentPage: clamped,
    };
    if (clamped !== previousPage) {
      this.emit('pageChange', {
        page: clamped,
        previousPage,
        visiblePages: this.state.visiblePages,
        spreadIndex: this.state.mode === 'double' ? Math.ceil(clamped / 2) : clamped,
        totalPages: this.state.pageCount,
      });
    }
  }

  setZoom(level: number, _origin?: { x: number; y: number }): void {
    this.assertNotDestroyed();
    const previousZoom = this.state.zoom;
    const minZoom = this.options.interaction?.minZoom ?? 1;
    const maxZoom = this.options.interaction?.maxZoom ?? 3.5;
    const clamped = Math.min(maxZoom, Math.max(minZoom, level));
    this.state = { ...this.state, zoom: clamped };
    this.emit('zoomChange', {
      zoom: clamped,
      previousZoom,
      panX: this.state.panX,
      panY: this.state.panY,
    });
  }

  resetView(): void {
    this.assertNotDestroyed();
    const previousZoom = this.state.zoom;
    this.state = { ...this.state, zoom: 1, panX: 0, panY: 0 };
    this.emit('zoomChange', {
      zoom: 1,
      previousZoom,
      panX: 0,
      panY: 0,
    });
  }

  setMode(mode: BookViewMode): void {
    this.assertNotDestroyed();
    const resolved: 'single' | 'double' =
      mode === 'single'
        ? 'single'
        : mode === 'double'
          ? 'double'
          : this.container.clientWidth > 0 &&
              this.container.clientWidth < (this.options.interaction?.singlePageBreakpoint ?? 768)
            ? 'single'
            : 'double';
    if (resolved !== this.state.mode) {
      this.state = { ...this.state, mode: resolved };
      this.emit('modeChange', { mode: resolved });
    }
  }

  setSound(options: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>): void {
    this.assertNotDestroyed();
    const soundEnabled =
      options.muted !== undefined
        ? !options.muted
        : (options.enabled ?? this.state.soundEnabled);
    const volume =
      options.volume !== undefined
        ? Math.min(1, Math.max(0, options.volume))
        : this.state.volume;
    this.state = { ...this.state, soundEnabled, volume };
  }

  setTheme(theme: PaivaBookTheme): void {
    this.assertNotDestroyed();
    this.resolvedTheme = resolveTheme(theme, this.detectPrefersDark());
    this.emit('themeChange', { theme: this.resolvedTheme });
  }

  setBranding(branding: Partial<PaivaBookBranding>): void {
    this.assertNotDestroyed();
    this.branding = { ...this.branding, ...branding };
  }

  setLocale(messages: Partial<PaivaBookLocale>): void {
    this.assertNotDestroyed();
    this.locale = mergeLocale({ ...this.locale, ...messages });
  }

  registerPlugin(plugin: PaivaBookPlugin): void {
    this.assertNotDestroyed();
    this.plugins.set(plugin.name, plugin);
    void plugin.onInit?.(this);
  }

  unregisterPlugin(name: string): void {
    const existing = this.plugins.get(name);
    if (existing) {
      this.plugins.delete(name);
      void existing.onDestroy?.(this);
    }
  }

  getState(): Readonly<PaivaBookState> {
    return { ...this.state };
  }

  resize(): void {
    this.assertNotDestroyed();
  }

  on<K extends keyof PaivaBookEvents>(event: K, handler: PaivaBookEventHandler<K>): () => void {
    let set = this.listeners[event] as Set<PaivaBookEventHandler<K>> | undefined;
    if (!set) {
      set = new Set<PaivaBookEventHandler<K>>();
      (this.listeners as Record<keyof PaivaBookEvents, Set<unknown>>)[event] =
        set as Set<unknown>;
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  off<K extends keyof PaivaBookEvents>(event: K, handler: PaivaBookEventHandler<K>): void {
    const set = this.listeners[event] as Set<PaivaBookEventHandler<K>> | undefined;
    set?.delete(handler);
  }

  once<K extends keyof PaivaBookEvents>(event: K, handler: PaivaBookEventHandler<K>): () => void {
    const wrapper: PaivaBookEventHandler<K> = (payload) => {
      this.off(event, wrapper);
      handler(payload);
    };
    return this.on(event, wrapper);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const plugin of this.plugins.values()) {
      void plugin.onDestroy?.(this);
    }
    this.plugins.clear();
    for (const key of Object.keys(this.listeners) as Array<keyof PaivaBookEvents>) {
      this.listeners[key]?.clear();
    }
    this.options.ui && this.options.ui.destroy();
  }
}
