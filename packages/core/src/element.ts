import type { PaivaBookInstance, PaivaBookOptions } from './types/options';
import type { PageSource } from './types/source';

const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined' ? HTMLElement : (class {} as typeof HTMLElement);

export class PaivaBookElement extends BaseHTMLElement {
  static observedAttributes = [
    'theme',
    'mode',
    'direction',
    'page',
    'show-cover',
    'sound-enabled',
    'volume',
  ];

  private _source: PageSource | null = null;
  private _options: Omit<PaivaBookOptions, 'source'> = {};
  private _instance: PaivaBookInstance | null = null;

  get source(): PageSource | null {
    return this._source;
  }

  set source(value: PageSource | null) {
    this._source = value;
  }

  get options(): Omit<PaivaBookOptions, 'source'> {
    return this._options;
  }

  set options(value: Omit<PaivaBookOptions, 'source'>) {
    this._options = value;
  }

  get instance(): PaivaBookInstance | null {
    return this._instance;
  }

  connectedCallback(): void {
    // Full Shadow DOM & PaivaBook lifecycle wiring completes in Phase 4 / Phase 5
  }

  disconnectedCallback(): void {
    this._instance?.destroy();
    this._instance = null;
  }

  attributeChangedCallback(
    _name: string,
    _oldValue: string | null,
    _newValue: string | null,
  ): void {
    // Synced with PaivaBook instance in Phase 4 / Phase 5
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
