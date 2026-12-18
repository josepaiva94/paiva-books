import type { ImagePageInput, ImageSourceOptions, PageSource } from '../../types/source';

export type { ImagePageInput, ImageSourceOptions, PageSource };

export function createImageSource(_options: ImageSourceOptions): PageSource {
  throw new Error('createImageSource is not implemented yet (scheduled for Phase 3).');
}
