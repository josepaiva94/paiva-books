import { PaivaBook } from './engine/PaivaBook';
import type { PaivaBookBranding } from './types/branding';
import type { BookViewMode, PaivaBookEvents, ReadingDirection } from './types/events';
import type { PaivaBookLocale } from './types/locale';
import type { BindingPreset, BookMaterialOptions } from './types/materials';
import type {
  InteractionOptions,
  PaivaBookInstance,
  PaivaBookOptions,
  PaivaBookState,
  PhysicsOptions,
  SoundOptions,
} from './types/options';
import type { PageSource } from './types/source';
import type { LightingPreset, PaivaBookTheme, ThemePreset } from './types/theme';
import type { PaivaBookUIController, PaivaBookUIOptions, PaivaBookUISlots } from './types/ui';
import { createDefaultUI } from './ui/index';
import themeCss from './ui/styles/theme.css?inline';

const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined' ? HTMLElement : (class {} as typeof HTMLElement);

const SLOT_MAPPINGS: Array<[attrName: string, slotKey: keyof PaivaBookUISlots]> = [
  ['toolbar', 'toolbar'],
  ['loading', 'loading'],
  ['toc', 'toc'],
  ['thumbnails', 'thumbnails'],
  ['empty-state', 'emptyState'],
  ['error-state', 'errorState'],
  ['bookplate', 'bookplate'],
];

const EVENT_NAME_MAP: { [K in keyof PaivaBookEvents]: string } = {
  ready: 'pb-ready',
  pageChange: 'pb-page-change',
  flipStart: 'pb-flip-start',
  flipProgress: 'pb-flip-progress',
  flipEnd: 'pb-flip-end',
  zoomChange: 'pb-zoom-change',
  themeChange: 'pb-theme-change',
  modeChange: 'pb-mode-change',
  bookmarkChange: 'pb-bookmark-change',
  sourceError: 'pb-source-error',
};

function isUIController(value: unknown): value is PaivaBookUIController {
  return (
    typeof value === 'object' &&
    value !== null &&
    'mount' in value &&
    typeof (value as PaivaBookUIController).mount === 'function'
  );
}

export class PaivaBookElement extends BaseHTMLElement {
  static observedAttributes = [
    'theme',
    'mode',
    'direction',
    'page',
    'show-cover',
    'sound-enabled',
    'volume',
    'headless',
    'binding',
    'lighting',
    'book-title',
    'title',
  ];

  private _source: PageSource | null = null;
  private _sourceFactory: (() => PageSource) | null = null;
  private _options: Omit<PaivaBookOptions, 'source'> = {};
  private _theme: PaivaBookTheme | undefined;
  private _branding: PaivaBookBranding | undefined;
  private _materials: BookMaterialOptions | undefined;
  private _ui: boolean | PaivaBookUIOptions | PaivaBookUIController | undefined;
  private _instance: PaivaBook | null = null;
  private _stageEl: HTMLDivElement | null = null;
  private _shadowReady = false;
  private _slotObserver: MutationObserver | null = null;
  private _lastSlotSignature = '';
  private readonly _unsubs: Array<() => void> = [];

  get source(): PageSource | null {
    return this._source;
  }

  set source(value: PageSource | null) {
    this._sourceFactory = null;
    if (this._source === value && this._instance) return;
    this._source = value;
    if (this.isConnected) {
      this.remountInstance();
    }
  }

  /** Create a fresh source on each connection. Assigning a direct source clears the factory. */
  get sourceFactory(): (() => PageSource) | null {
    return this._sourceFactory;
  }

  set sourceFactory(value: (() => PageSource) | null) {
    if (value === this._sourceFactory) return;
    const source = this.isConnected && value ? value() : null;
    this._sourceFactory = value;
    this._source = source;
    if (this.isConnected) this.remountInstance();
  }

  get options(): Omit<PaivaBookOptions, 'source'> {
    return this._options;
  }

  set options(value: Omit<PaivaBookOptions, 'source'>) {
    this._options = value ?? {};
    if (this.isConnected && this._source) {
      this.remountInstance();
    }
  }

  get theme(): PaivaBookTheme | undefined {
    return this._theme;
  }

  set theme(value: PaivaBookTheme | undefined) {
    this._theme = value;
    if (value && this._instance) {
      this._instance.setTheme(value);
    }
  }

  get branding(): PaivaBookBranding | undefined {
    return this._branding;
  }

  set branding(value: PaivaBookBranding | undefined) {
    this._branding = value;
    if (value && this._instance) {
      this._instance.setBranding(value);
    }
  }

  get materials(): BookMaterialOptions | undefined {
    return this._materials;
  }

  set materials(value: BookMaterialOptions | undefined) {
    this._materials = value;
    if (value && this._instance) {
      this._instance.setMaterials(value);
    }
  }

  get ui(): boolean | PaivaBookUIOptions | PaivaBookUIController | undefined {
    return this._ui;
  }

  set ui(value: boolean | PaivaBookUIOptions | PaivaBookUIController | undefined) {
    this._ui = value;
    if (this.isConnected && this._instance) {
      this._instance.setUI(this.resolveUIController());
    } else if (this.isConnected && this._source) {
      this.remountInstance();
    }
  }

  get instance(): PaivaBookInstance | null {
    return this._instance;
  }

  connectedCallback(): void {
    this.ensureShadowDom();
    this.startSlotObserver();
    if (!this._source && this._sourceFactory) this._source = this._sourceFactory();
    if (this._source && !this._instance) {
      this.remountInstance();
    }
  }

  connectedMoveCallback(): void {
    // A state-preserving DOM move only changes the available space.
    this.resize();
  }

  disconnectedCallback(): void {
    this.stopSlotObserver();
    this.teardownInstance();
  }

  attributeChangedCallback(
    name: string,
    oldValue: string | null,
    newValue: string | null,
  ): void {
    if (oldValue === newValue || !this._instance) return;

    switch (name) {
      case 'theme':
      case 'lighting':
        this._instance.setTheme(this.resolveThemeConfig());
        break;
      case 'mode':
        if (newValue === 'single' || newValue === 'double' || newValue === 'auto') {
          this._instance.setMode(newValue);
        }
        break;
      case 'page': {
        const parsed = Number(newValue);
        if (Number.isFinite(parsed) && parsed >= 0) {
          const idx = Math.floor(parsed);
          if (idx !== this._instance.getState().currentPage) {
            void this._instance.goToPage(idx, { animate: true });
          }
        }
        break;
      }
      case 'sound-enabled':
        this._instance.setSound({ enabled: newValue !== 'false' });
        break;
      case 'volume': {
        const vol = Number(newValue);
        if (Number.isFinite(vol)) {
          this._instance.setSound({ volume: vol });
        }
        break;
      }
      case 'binding':
        this._instance.setMaterials(this.resolveMaterialsConfig());
        break;
      case 'book-title':
      case 'title':
        this._instance.setBranding({ title: this.resolveBrandingConfig().title });
        break;
      case 'headless':
        this._instance.setUI(this.resolveUIController());
        break;
      case 'direction':
        if (newValue === 'ltr' || newValue === 'rtl') {
          this._instance.setInteraction({ direction: newValue });
        }
        break;
      case 'show-cover':
        if (this.isConnected && this._source) {
          this.remountInstance();
        }
        break;
      default:
        break;
    }
  }

  next(): Promise<void> {
    return this._instance ? this._instance.next() : Promise.resolve();
  }

  prev(): Promise<void> {
    return this._instance ? this._instance.prev() : Promise.resolve();
  }

  goToPage(page: number, options?: { animate?: boolean }): Promise<void> {
    return this._instance ? this._instance.goToPage(page, options) : Promise.resolve();
  }

  reload(): Promise<void> {
    return this._instance ? this._instance.reload() : Promise.resolve();
  }

  setZoom(level: number, origin?: { x: number; y: number }): void {
    this._instance?.setZoom(level, origin);
  }

  resetView(): void {
    this._instance?.resetView();
  }

  setMode(mode: BookViewMode): void {
    this._instance?.setMode(mode);
  }

  setSound(options: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>): void {
    this._instance?.setSound(options);
  }

  setTheme(theme: PaivaBookTheme): void {
    this._theme = theme;
    this._instance?.setTheme(theme);
  }

  setBranding(branding: Partial<PaivaBookBranding>): void {
    this._branding = { ...(this._branding ?? {}), ...branding };
    this._instance?.setBranding(branding);
  }

  setMaterials(materials: BookMaterialOptions): void {
    this._materials = materials;
    this._instance?.setMaterials(materials);
  }

  setPhysics(physics: PhysicsOptions): void {
    this._instance?.setPhysics(physics);
  }

  setInteraction(interaction: Partial<InteractionOptions>): void {
    this._instance?.setInteraction(interaction);
  }

  setUI(ui: false | PaivaBookUIController): void {
    this._ui = ui;
    this._instance?.setUI(ui);
  }

  setBookmark(page: number | null): void {
    this._instance?.setBookmark(page);
  }

  toggleBookmark(): void {
    this._instance?.toggleBookmark();
  }

  search(query: string): Promise<Array<{ pageIndex: number; snippet: string }>> {
    return this._instance ? this._instance.search(query) : Promise.resolve([]);
  }

  setLocale(messages: Partial<PaivaBookLocale>): void {
    this._instance?.setLocale(messages);
  }

  getState(): Readonly<PaivaBookState> | null {
    return this._instance?.getState() ?? null;
  }

  resize(): void {
    this._instance?.resize();
  }

  destroy(): void {
    this.stopSlotObserver();
    this.teardownInstance();
  }

  private getSlotSignature(): string {
    return SLOT_MAPPINGS.filter(([slotName]) => Boolean(this.querySelector(`[slot="${slotName}"]`)))
      .map(([slotName]) => slotName)
      .join(',');
  }

  private startSlotObserver(): void {
    if (this._slotObserver || typeof MutationObserver === 'undefined') return;
    this._lastSlotSignature = this.getSlotSignature();
    this._slotObserver = new MutationObserver(() => {
      const next = this.getSlotSignature();
      if (next !== this._lastSlotSignature) {
        this._lastSlotSignature = next;
        if (this._instance) {
          this._instance.setUI(this.resolveUIController());
        }
      }
    });
    this._slotObserver.observe(this, {
      childList: true,
      attributes: true,
      attributeFilter: ['slot'],
    });
  }

  private stopSlotObserver(): void {
    this._slotObserver?.disconnect();
    this._slotObserver = null;
  }

  private ensureShadowDom(): void {
    if (this._shadowReady || typeof this.attachShadow !== 'function') return;
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });

    const hostCss = `:host { display: block; position: relative; inline-size: 100%; block-size: 100%; min-block-size: 320px; } .pb-element-stage { position: absolute; inset: 0; }`;
    const combinedCss = `${hostCss}\n${themeCss}`;

    let adopted = false;
    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in shadow) {
      try {
        const sheet = new CSSStyleSheet();
        if (typeof sheet.replaceSync === 'function') {
          sheet.replaceSync(combinedCss);
          shadow.adoptedStyleSheets = [sheet];
          adopted = true;
        }
      } catch {
        adopted = false;
      }
    }

    if (!adopted && typeof document !== 'undefined') {
      const style = document.createElement('style');
      style.textContent = combinedCss;
      shadow.appendChild(style);
    }

    const stage = document.createElement('div');
    stage.className = 'pb-element-stage';
    stage.setAttribute('part', 'stage');
    shadow.appendChild(stage);

    this._stageEl = stage;
    this._shadowReady = true;
  }

  private resolveThemeConfig(): PaivaBookTheme {
    const base = this._theme ?? this._options.theme ?? {};
    const presetAttr = this.getAttribute('theme') as ThemePreset | null;
    const lightingAttr = this.getAttribute('lighting') as LightingPreset | null;
    return {
      ...base,
      ...(presetAttr ? { preset: presetAttr } : {}),
      ...(lightingAttr ? { lighting: lightingAttr } : {}),
    };
  }

  private resolveMaterialsConfig(): BookMaterialOptions {
    const base = this._materials ?? this._options.materials ?? {};
    const bindingAttr = this.getAttribute('binding') as BindingPreset | null;
    return {
      ...base,
      ...(bindingAttr ? { binding: bindingAttr } : {}),
    };
  }

  private resolveBrandingConfig(): PaivaBookBranding {
    const base = this._branding ?? this._options.branding ?? {};
    const titleAttr = this.getAttribute('book-title') ?? this.getAttribute('title');
    return {
      ...base,
      ...(titleAttr !== null ? { title: titleAttr } : {}),
    };
  }

  private resolveUIController(): false | PaivaBookUIController {
    if (this.hasAttribute('headless') && this.getAttribute('headless') !== 'false') {
      return false;
    }
    const uiPref = this._ui ?? this._options.ui;
    if (uiPref === false) return false;
    if (isUIController(uiPref)) return uiPref;

    const uiOpts: PaivaBookUIOptions =
      typeof uiPref === 'object' && uiPref !== null ? { ...uiPref } : {};

    const projectedSlots: PaivaBookUISlots = { ...(uiOpts.slots ?? {}) };
    for (const [slotName, slotKey] of SLOT_MAPPINGS) {
      if (this.querySelector(`[slot="${slotName}"]`)) {
        projectedSlots[slotKey] = (container: HTMLElement) => {
          const slotEl = document.createElement('slot');
          slotEl.name = slotName;
          container.appendChild(slotEl);
          return () => slotEl.remove();
        };
      }
    }
    this._lastSlotSignature = this.getSlotSignature();

    return createDefaultUI({
      ...uiOpts,
      slots: projectedSlots,
    });
  }

  private remountInstance(): void {
    this.ensureShadowDom();
    this.teardownInstance(this._source);
    if (!this._source || !this._stageEl) return;

    const pageAttr = this.getAttribute('page');
    const initialPage =
      pageAttr !== null && Number.isFinite(Number(pageAttr))
        ? Math.max(0, Math.floor(Number(pageAttr)))
        : (this._options.initialPage ?? 0);

    const showCoverAttr = this.getAttribute('show-cover');
    const showCover =
      showCoverAttr !== null ? showCoverAttr !== 'false' : this._options.showCover;

    const modeAttr = this.getAttribute('mode') as BookViewMode | null;
    const dirAttr = this.getAttribute('direction') as ReadingDirection | null;
    const soundEnabledAttr = this.getAttribute('sound-enabled');
    const volumeAttr = this.getAttribute('volume');

    const book = new PaivaBook(this._stageEl, {
      ...this._options,
      source: this._source,
      initialPage,
      showCover,
      materials: this.resolveMaterialsConfig(),
      theme: this.resolveThemeConfig(),
      branding: this.resolveBrandingConfig(),
      ui: this.resolveUIController(),
      interaction: {
        ...(this._options.interaction ?? {}),
        ...(modeAttr ? { mode: modeAttr } : {}),
        ...(dirAttr ? { direction: dirAttr } : {}),
      },
      sound: {
        ...(this._options.sound ?? {}),
        ...(soundEnabledAttr !== null ? { enabled: soundEnabledAttr !== 'false' } : {}),
        ...(volumeAttr !== null && Number.isFinite(Number(volumeAttr))
          ? { volume: Number(volumeAttr) }
          : {}),
      },
    });

    this._instance = book;

    for (const key of Object.keys(EVENT_NAME_MAP) as Array<keyof PaivaBookEvents>) {
      const domEventName = EVENT_NAME_MAP[key];
      this._unsubs.push(
        book.on(key, (detail) => {
          this.dispatchEvent(
            new CustomEvent(domEventName, {
              detail,
              bubbles: true,
              composed: true,
            }),
          );
        }),
      );
    }
  }

  private teardownInstance(nextSource: PageSource | null = null): void {
    while (this._unsubs.length > 0) {
      this._unsubs.pop()?.();
    }
    if (this._instance && this._instance.getSource() === nextSource) {
      this._instance.detachForRemount();
    } else if (this._instance) {
      if (this._source === this._instance.getSource()) this._source = null;
      this._instance.destroy();
    }
    this._instance = null;
  }
}

export function definePaivaBookElement(tagName = 'paiva-book'): void {
  if (typeof customElements === 'undefined') {
    return;
  }
  if (!customElements.get(tagName)) {
    customElements.define(tagName, PaivaBookElement);
  }
}

if (typeof customElements !== 'undefined') {
  definePaivaBookElement();
}
