export interface PaivaBookLocale {
  bookRegionLabel: string;
  previousPage: string;
  nextPage: string;
  pageCounter: (current: string, total: number) => string;
  pageAnnouncement: (visiblePages: number[], total: number) => string;
  jumpToPage: string;
  tableOfContents: string;
  thumbnails: string;
  zoomIn: string;
  zoomOut: string;
  resetZoom: string;
  singlePageMode: string;
  doublePageMode: string;
  muteSound: string;
  unmuteSound: string;
  enterFullscreen: string;
  exitFullscreen: string;
  download: string;
  share: string;
  print: string;
  loading: string;
  errorLoadingPage: string;
  retry: string;
}
