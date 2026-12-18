import type { HtmlPageInput, HtmlRasterizer, HtmlSourceOptions, PageSource } from '../../types/source';

export type { HtmlPageInput, HtmlRasterizer, HtmlSourceOptions, PageSource };

export function createHtmlSource(_options: HtmlSourceOptions): PageSource {
  throw new Error('createHtmlSource is not implemented yet (scheduled for Phase 3).');
}
