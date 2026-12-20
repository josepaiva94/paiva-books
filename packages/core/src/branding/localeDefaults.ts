import type { PaivaBookLocale } from '../types/locale';

export const DEFAULT_LOCALE: PaivaBookLocale = {
  bookRegionLabel: 'Interactive 3D book viewer',
  moreControls: 'More controls',
  textView: 'Text view',
  noPageText: 'No text is available for this page.',
  previousPage: 'Previous page',
  nextPage: 'Next page',
  pageCounter: (current, total) => `${current} / ${total}`,
  pageAnnouncement: (visiblePages, total) => {
    if (visiblePages.length === 0) {
      return `Closed cover of ${total} pages`;
    }
    if (visiblePages.length === 1) {
      return `Page ${visiblePages[0]} of ${total}`;
    }
    const first = visiblePages[0];
    const last = visiblePages[visiblePages.length - 1];
    return `Pages ${first} to ${last} of ${total}`;
  },
  jumpToPage: 'Jump to page',
  tableOfContents: 'Table of contents',
  thumbnails: 'Page thumbnails',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  resetZoom: 'Reset zoom',
  singlePageMode: 'Single page view',
  doublePageMode: 'Double page spread',
  muteSound: 'Mute page turn sound',
  unmuteSound: 'Unmute page turn sound',
  enterFullscreen: 'Enter fullscreen',
  exitFullscreen: 'Exit fullscreen',
  download: 'Download',
  share: 'Share',
  print: 'Print',
  loading: 'Loading book...',
  errorLoadingPage: 'Failed to load page',
  retry: 'Retry',
  close: 'Close',
  noTocAvailable: 'No table of contents available.',
  pageLabel: (page) => `Page ${page}`,
  dismissBookplate: 'Dismiss bookplate',
  emptyState: 'No pages to display.',
  search: 'Search book',
  searchPlaceholder: 'Search text...',
  noSearchResults: 'No matching passages found.',
  searching: 'Searching...',
  bookmark: 'Bookmark this spread',
  removeBookmark: 'Remove bookmark',
  goToPageLabel: (page) => `Go to page ${page}`,
};

export function mergeLocale(override?: Partial<PaivaBookLocale>): PaivaBookLocale {
  if (!override) {
    return { ...DEFAULT_LOCALE };
  }
  const cleanOverride: Partial<PaivaBookLocale> = {};
  for (const key of Object.keys(override) as Array<keyof PaivaBookLocale>) {
    const value = override[key];
    if (value !== undefined) {
      (cleanOverride as Record<keyof PaivaBookLocale, unknown>)[key] = value;
    }
  }
  return {
    ...DEFAULT_LOCALE,
    ...cleanOverride,
  };
}
