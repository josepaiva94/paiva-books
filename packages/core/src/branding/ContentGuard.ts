import type { ContentProtectionOptions } from '../types/branding';

let printGuardStyleRefCount = 0;
let printGuardStyleEl: HTMLStyleElement | null = null;

function retainPrintGuardStyle(): void {
  if (typeof document === 'undefined') return;
  printGuardStyleRefCount += 1;
  if (!printGuardStyleEl) {
    printGuardStyleEl = document.createElement('style');
    printGuardStyleEl.setAttribute('data-pb-print-guard', '');
    printGuardStyleEl.textContent =
      '@media print { [data-pb-print-blocked="true"] { display: none !important; } }';
    document.head?.appendChild(printGuardStyleEl);
  }
}

function releasePrintGuardStyle(): void {
  printGuardStyleRefCount = Math.max(0, printGuardStyleRefCount - 1);
  if (printGuardStyleRefCount === 0 && printGuardStyleEl) {
    printGuardStyleEl.remove();
    printGuardStyleEl = null;
  }
}

export class ContentGuard {
  private readonly container: HTMLElement;
  private options: ContentProtectionOptions = {};
  private previousUserSelect: string | null = null;
  private printStyleRetained = false;
  private pointerInside = false;
  private disposed = false;

  private readonly handleContextMenu = (e: Event) => {
    if (this.options.disableContextMenu) {
      e.preventDefault();
    }
  };

  private readonly handlePointerEnter = () => {
    this.pointerInside = true;
  };

  private readonly handlePointerLeave = () => {
    this.pointerInside = false;
  };

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const key = e.key.toLowerCase();

    const activeInside =
      typeof document !== 'undefined' &&
      (this.container === document.activeElement ||
        this.container.contains(document.activeElement));

    if (!activeInside && !this.pointerInside) return;

    if (this.options.disableSave && key === 's') {
      e.preventDefault();
    }
    if (this.options.disablePrint && key === 'p') {
      e.preventDefault();
    }
  };

  constructor(container: HTMLElement, options?: ContentProtectionOptions) {
    this.container = container;
    this.container.addEventListener('contextmenu', this.handleContextMenu);
    this.container.addEventListener('pointerenter', this.handlePointerEnter);
    this.container.addEventListener('pointerleave', this.handlePointerLeave);
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleKeyDown);
    }
    this.update(options);
  }

  update(options?: ContentProtectionOptions): void {
    if (this.disposed) return;
    this.options = { ...(options ?? {}) };

    if (this.options.disableTextSelection) {
      if (this.previousUserSelect === null) {
        this.previousUserSelect = this.container.style.userSelect;
      }
      this.container.style.userSelect = 'none';
      this.container.style.setProperty('-webkit-user-select', 'none');
    } else if (this.previousUserSelect !== null) {
      this.container.style.userSelect = this.previousUserSelect;
      this.container.style.removeProperty('-webkit-user-select');
      this.previousUserSelect = null;
    }

    if (this.options.disablePrint) {
      this.container.setAttribute('data-pb-print-blocked', 'true');
      if (!this.printStyleRetained) {
        retainPrintGuardStyle();
        this.printStyleRetained = true;
      }
    } else {
      this.container.removeAttribute('data-pb-print-blocked');
      if (this.printStyleRetained) {
        releasePrintGuardStyle();
        this.printStyleRetained = false;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.container.removeEventListener('contextmenu', this.handleContextMenu);
    this.container.removeEventListener('pointerenter', this.handlePointerEnter);
    this.container.removeEventListener('pointerleave', this.handlePointerLeave);
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleKeyDown);
    }

    if (this.previousUserSelect !== null) {
      this.container.style.userSelect = this.previousUserSelect;
      this.container.style.removeProperty('-webkit-user-select');
      this.previousUserSelect = null;
    }
    this.container.removeAttribute('data-pb-print-blocked');
    if (this.printStyleRetained) {
      releasePrintGuardStyle();
      this.printStyleRetained = false;
    }
  }
}
