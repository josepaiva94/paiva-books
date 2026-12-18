import type { PageSource, PdfSourceOptions } from '../../types/source';

export type { PageSource, PdfSourceOptions };

export function createPdfSource(_options: PdfSourceOptions): PageSource {
  throw new Error('createPdfSource is not implemented yet (scheduled for Phase 3).');
}
