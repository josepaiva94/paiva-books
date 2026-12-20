import type { PaivaBookLocale } from '../types/locale';
import type { PageLinkAnnotation, PageSource, PageText } from '../types/source';
import type { StageInset } from './CameraRig';

/** One semantic copy per visible page, also used for the scrollable reading view. */
export class PageTextLayer {
  readonly root = document.createElement('section');
  private readonly articles = new Map<number, HTMLElement>();
  private readonly linkLists = new Map<number, HTMLElement>();
  private inset: StageInset = {};
  private zoom = 1;
  private active = false;

  constructor(
    container: HTMLElement,
    private locale: PaivaBookLocale,
    private readonly navigate: (page: number) => void,
    readonly required: boolean,
  ) {
    this.root.setAttribute('data-pb-text', '');
    this.setLocale(locale);
    container.appendChild(this.root);
    this.setVisible(required);
  }

  get visible(): boolean { return this.active; }

  setVisible(enabled: boolean): void {
    this.active = enabled || this.required;
    const root = this.root;
    root.tabIndex = this.active ? 0 : -1;
    root.toggleAttribute('data-pb-reflow', this.active);
    // Headless readers also work without theme.css.
    root.style.cssText = this.active
      ? 'position:absolute;inset:0;z-index:3;box-sizing:border-box;overflow:auto;overscroll-behavior:contain;touch-action:pan-y pinch-zoom;background-color:var(--pb-surface,var(--_pb-surface,Canvas));color:var(--pb-text,var(--_pb-text,CanvasText));color-scheme:inherit;font-family:Georgia,serif;line-height:1.6;overflow-wrap:anywhere;'
      : 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);pointer-events:none;';
    for (const list of this.linkLists.values()) list.hidden = !this.active;
    this.layout(this.inset, this.zoom);
  }

  layout(inset = this.inset, zoom = this.zoom): void {
    this.inset = inset;
    this.zoom = zoom;
    if (!this.active) return;
    this.root.style.fontSize = `${1.125 * zoom}rem`;
    // A solid frame keeps scrolled lines from peeking out beneath floating controls.
    this.root.style.padding = '22px';
    this.root.style.borderStyle = 'solid';
    this.root.style.borderColor = 'var(--pb-surface,var(--_pb-surface,Canvas))';
    this.root.style.borderWidth = [inset.top, inset.right, inset.bottom, inset.left]
      .map(value => `${Math.max(0, value ?? 0)}px`).join(' ');
  }

  setLocale(locale: PaivaBookLocale): void {
    this.locale = locale;
    this.root.setAttribute('aria-label', locale.textView ?? 'Text view');
    for (const [index, article] of this.articles) this.label(article, index);
  }

  private label(article: HTMLElement, index: number): void {
    const label = this.locale.pageLabel(index + 1);
    article.setAttribute('aria-label', label);
    const caption = article.querySelector('header');
    if (caption) caption.textContent = label;
    const empty = article.querySelector('[data-pb-no-text]');
    if (empty) empty.textContent = this.locale.noPageText ?? 'No text is available for this page.';
  }

  sync(indices: number[], source: PageSource): void {
    this.articles.clear();
    this.linkLists.clear();
    this.root.replaceChildren();
    this.root.scrollTop = 0;
    for (const index of indices) {
      const article = document.createElement('article');
      article.style.cssText = 'max-width:65ch;margin:0 auto 2em;';
      const header = document.createElement('header');
      header.setAttribute('aria-hidden', 'true');
      header.style.cssText = 'font:600 0.875rem system-ui;letter-spacing:0.03em;';
      const body = document.createElement('div');
      const links = document.createElement('div');
      links.hidden = !this.active;
      this.linkLists.set(index, links);
      article.append(header, body, links);
      this.articles.set(index, article);
      this.root.appendChild(article);
      this.label(article, index);
      article.setAttribute('aria-busy', 'true');
      body.textContent = this.locale.loading;
      void this.populate(index, article, body, source);
    }
  }

  private async populate(index: number, article: HTMLElement, body: HTMLElement, source: PageSource) {
    let page: PageText | undefined;
    try {
      page = await source.getPageText?.(index);
    } catch {
      // Extraction can fail for a single page without preventing navigation.
    }
    if (this.articles.get(index) !== article) return;
    body.replaceChildren();
    if (page?.lang) article.lang = page.lang;
    for (const block of page?.blocks ?? []) {
      const level = block.headingLevel ?? 0;
      const tag = Number.isInteger(level) && level >= 1 && level <= 6 ? `h${level}` : 'p';
      const node = document.createElement(tag);
      if (block.figure) {
        node.setAttribute('role', 'img');
        node.setAttribute('aria-label', block.text);
        node.style.fontStyle = 'italic';
      }
      node.dir = 'auto';
      node.textContent = block.text;
      body.appendChild(node);
    }
    if (!body.childElementCount) {
      const alt = source.getPageAlt?.(index);
      if (alt) body.textContent = alt;
      else body.setAttribute('data-pb-no-text', '');
      this.label(article, index);
    }
    article.removeAttribute('aria-busy');
  }

  addLinks(index: number, links: PageLinkAnnotation[]): void {
    const list = this.linkLists.get(index);
    if (!list) return;
    for (const link of links) {
      const target = link.targetPage;
      if (link.href) {
        const a = document.createElement('a');
        a.href = link.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = link.title ?? link.href;
        list.appendChild(a);
      } else if (target !== undefined) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = link.title ?? this.locale.goToPageLabel(target + 1);
        button.onclick = () => this.navigate(target);
        list.appendChild(button);
      }
    }
  }

  dispose(): void {
    this.articles.clear();
    this.linkLists.clear();
    this.root.remove();
  }
}
