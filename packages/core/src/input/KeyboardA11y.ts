import type { ReadingDirection } from '../types/events';
import type { PaivaBookLocale } from '../types/locale';

export interface KeyboardA11yOptions {
  container: HTMLElement;
  locale: PaivaBookLocale;
  direction: ReadingDirection;
  keyboardEnabled?: boolean;
  reducedMotion?: 'auto' | 'always' | 'never';
  onNext: () => void;
  onPrev: () => void;
  onFirstPage: () => void;
  onLastPage: () => void;
  onZoomDelta: (delta: number) => void;
  onResetView: () => void;
  onPanDelta?: (dx: number, dy: number) => void;
  isZoomed?: () => boolean;
  onEscape?: () => boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

export class KeyboardA11y {
  private readonly container: HTMLElement;
  private readonly liveRegion: HTMLDivElement;
  private readonly options: KeyboardA11yOptions;

  private locale: PaivaBookLocale;
  private direction: ReadingDirection;
  private keyboardEnabled: boolean;
  private reducedMotionSetting: 'auto' | 'always' | 'never';
  private motionMediaQuery: MediaQueryList | null = null;
  private osPrefersReducedMotion = false;
  private announceTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  private readonly handleMotionChange = (e: MediaQueryListEvent) => {
    this.osPrefersReducedMotion = e.matches;
  };

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (!this.keyboardEnabled || this.disposed) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isEditableTarget(e.target)) return;
    if (e.target instanceof Element && e.target.closest('[data-pb-text]') &&
        ['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;

    const isRtl = this.direction === 'rtl';

    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        if (e.shiftKey && this.options.isZoomed?.()) {
          this.options.onPanDelta?.(0.14, 0);
        } else if (isRtl) {
          this.options.onPrev();
        } else {
          this.options.onNext();
        }
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (e.shiftKey && this.options.isZoomed?.()) {
          this.options.onPanDelta?.(-0.14, 0);
        } else if (isRtl) {
          this.options.onNext();
        } else {
          this.options.onPrev();
        }
        break;
      case 'ArrowUp':
        if (this.options.isZoomed?.()) {
          e.preventDefault();
          this.options.onPanDelta?.(0, -0.14);
        }
        break;
      case 'ArrowDown':
        if (this.options.isZoomed?.()) {
          e.preventDefault();
          this.options.onPanDelta?.(0, 0.14);
        }
        break;
      case 'PageDown':
        e.preventDefault();
        this.options.onNext();
        break;
      case 'PageUp':
        e.preventDefault();
        this.options.onPrev();
        break;
      case 'Home':
        e.preventDefault();
        this.options.onFirstPage();
        break;
      case 'End':
        e.preventDefault();
        this.options.onLastPage();
        break;
      case '+':
      case '=':
        e.preventDefault();
        this.options.onZoomDelta(0.35);
        break;
      case '-':
      case '_':
        e.preventDefault();
        this.options.onZoomDelta(-0.35);
        break;
      case '0':
        e.preventDefault();
        this.options.onResetView();
        break;
      case 'Escape': {
        const handled = this.options.onEscape?.() ?? false;
        if (!handled) {
          this.options.onResetView();
        }
        break;
      }
      default:
        break;
    }
  };

  constructor(options: KeyboardA11yOptions) {
    this.container = options.container;
    this.options = options;
    this.locale = options.locale;
    this.direction = options.direction;
    this.keyboardEnabled = options.keyboardEnabled ?? true;
    this.reducedMotionSetting = options.reducedMotion ?? 'auto';

    if (!this.container.getAttribute('role')) {
      this.container.setAttribute('role', 'region');
    }
    this.container.setAttribute('aria-roledescription', 'book');
    this.container.setAttribute('aria-label', this.locale.bookRegionLabel);
    this.container.setAttribute('dir', this.direction);
    if (this.container.getAttribute('tabindex') === null) {
      this.container.setAttribute('tabindex', '0');
    }

    this.liveRegion = document.createElement('div');
    this.liveRegion.setAttribute('data-pb-live-region', '');
    this.liveRegion.setAttribute('aria-live', 'polite');
    this.liveRegion.setAttribute('aria-atomic', 'true');
    Object.assign(this.liveRegion.style, {
      position: 'absolute',
      clipPath: 'inset(50%)',
      overflow: 'hidden',
      width: '1px',
      height: '1px',
      margin: '-1px',
      padding: '0',
      border: '0',
      whiteSpace: 'nowrap',
    });
    this.container.appendChild(this.liveRegion);

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.motionMediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.osPrefersReducedMotion = this.motionMediaQuery.matches;
      this.motionMediaQuery.addEventListener('change', this.handleMotionChange);
    }

    this.container.addEventListener('keydown', this.handleKeyDown);
  }

  setLocale(locale: PaivaBookLocale): void {
    this.locale = locale;
    if (!this.disposed) {
      this.container.setAttribute('aria-label', locale.bookRegionLabel);
    }
  }

  setDirection(direction: ReadingDirection): void {
    this.direction = direction;
    if (!this.disposed) {
      this.container.setAttribute('dir', direction);
    }
  }

  setReducedMotion(mode: 'auto' | 'always' | 'never'): void {
    this.reducedMotionSetting = mode;
  }

  setKeyboardEnabled(enabled: boolean): void {
    this.keyboardEnabled = enabled;
  }

  prefersReducedMotion(): boolean {
    if (this.reducedMotionSetting === 'always') return true;
    if (this.reducedMotionSetting === 'never') return false;
    return this.osPrefersReducedMotion;
  }

  /** Accepts 0-based visible page indices and announces 1-based page numbers */
  announceSpread(visiblePages: number[], totalPages: number): void {
    if (this.disposed) return;
    if (this.announceTimer !== null) {
      clearTimeout(this.announceTimer);
    }
    const oneBased = visiblePages.map((p) => p + 1);
    this.announceTimer = setTimeout(() => {
      if (this.disposed) return;
      this.liveRegion.textContent = this.locale.pageAnnouncement(oneBased, totalPages);
    }, 120);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.announceTimer !== null) {
      clearTimeout(this.announceTimer);
      this.announceTimer = null;
    }
    this.container.removeEventListener('keydown', this.handleKeyDown);
    if (this.motionMediaQuery) {
      this.motionMediaQuery.removeEventListener('change', this.handleMotionChange);
      this.motionMediaQuery = null;
    }
    this.liveRegion.remove();
  }
}
