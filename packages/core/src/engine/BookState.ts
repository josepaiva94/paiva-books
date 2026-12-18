import type { ReadingDirection } from '../types/events';

export interface BookStateConfig {
  pageCount: number;
  showCover?: boolean;
  mode?: 'single' | 'double';
  direction?: ReadingDirection;
  initialPage?: number;
}

export interface SpreadInfo {
  spreadIndex: number;
  totalSpreads: number;
  /** Canonical 0-based page index for this spread */
  canonicalPage: number;
  /** 0-based visible page indices in reading order */
  visiblePages: number[];
  physicalLeftPage: number | null;
  physicalRightPage: number | null;
  isClosedFront: boolean;
  isClosedBack: boolean;
}

export interface SheetDistribution {
  totalSheets: number;
  leftSheets: number;
  rightSheets: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class BookStateModel {
  private pageCount: number;
  private showCover: boolean;
  private mode: 'single' | 'double';
  private direction: ReadingDirection;
  private currentPage: number;

  constructor(config: BookStateConfig) {
    this.pageCount = Math.max(0, Math.floor(config.pageCount));
    this.showCover = config.showCover ?? true;
    this.mode = config.mode ?? 'double';
    this.direction = config.direction ?? 'ltr';
    this.currentPage = this.clampPage(config.initialPage ?? 0);
  }

  private clampPage(page: number): number {
    if (this.pageCount <= 0) return 0;
    return clamp(Math.floor(page), 0, this.pageCount - 1);
  }

  getPageCount(): number {
    return this.pageCount;
  }

  setPageCount(count: number): void {
    this.pageCount = Math.max(0, Math.floor(count));
    this.currentPage = this.clampPage(this.currentPage);
  }

  getShowCover(): boolean {
    return this.showCover;
  }

  setShowCover(showCover: boolean): void {
    this.showCover = showCover;
  }

  getMode(): 'single' | 'double' {
    return this.mode;
  }

  setMode(mode: 'single' | 'double'): void {
    this.mode = mode;
    this.currentPage = this.getSpreadInfo(this.currentPage).canonicalPage;
  }

  getDirection(): ReadingDirection {
    return this.direction;
  }

  setDirection(direction: ReadingDirection): void {
    this.direction = direction;
  }

  getCurrentPage(): number {
    return this.currentPage;
  }

  setCurrentPage(page: number): SpreadInfo {
    const info = this.getSpreadInfo(page);
    this.currentPage = info.canonicalPage;
    return info;
  }

  getTotalSpreads(): number {
    if (this.pageCount <= 0) return 0;
    if (this.mode === 'single') return this.pageCount;
    if (this.showCover) {
      return 1 + Math.ceil((this.pageCount - 1) / 2);
    }
    return Math.ceil(this.pageCount / 2);
  }

  getSpreadIndexForPage(page: number): number {
    const totalSpreads = this.getTotalSpreads();
    if (totalSpreads === 0) return 0;
    const clamped = this.clampPage(page);
    if (this.mode === 'single') return clamped;
    if (this.showCover) {
      return clamped === 0 ? 0 : Math.floor((clamped + 1) / 2);
    }
    return Math.floor(clamped / 2);
  }

  getSpreadByIndex(spreadIndex: number): SpreadInfo {
    const totalSpreads = this.getTotalSpreads();
    if (totalSpreads === 0) {
      return {
        spreadIndex: 0,
        totalSpreads: 0,
        canonicalPage: 0,
        visiblePages: [],
        physicalLeftPage: null,
        physicalRightPage: null,
        isClosedFront: false,
        isClosedBack: false,
      };
    }

    const s = clamp(Math.round(spreadIndex), 0, totalSpreads - 1);
    const isRtl = this.direction === 'rtl';

    if (this.mode === 'single') {
      const p = s;
      return {
        spreadIndex: s,
        totalSpreads,
        canonicalPage: p,
        visiblePages: [p],
        physicalLeftPage: isRtl ? p : null,
        physicalRightPage: isRtl ? null : p,
        isClosedFront: this.showCover && p === 0,
        isClosedBack: this.showCover && this.pageCount >= 2 && this.pageCount % 2 === 0 && p === this.pageCount - 1,
      };
    }

    if (this.showCover) {
      if (s === 0) {
        return {
          spreadIndex: 0,
          totalSpreads,
          canonicalPage: 0,
          visiblePages: [0],
          physicalLeftPage: isRtl ? 0 : null,
          physicalRightPage: isRtl ? null : 0,
          isClosedFront: true,
          isClosedBack: false,
        };
      }

      const first = 2 * s - 1;
      const second = first + 1;
      const visiblePages = second < this.pageCount ? [first, second] : [first];
      const isClosedBack = visiblePages.length === 1 && first === this.pageCount - 1;

      if (isClosedBack) {
        return {
          spreadIndex: s,
          totalSpreads,
          canonicalPage: first,
          visiblePages,
          physicalLeftPage: isRtl ? null : first,
          physicalRightPage: isRtl ? first : null,
          isClosedFront: false,
          isClosedBack: true,
        };
      }

      return {
        spreadIndex: s,
        totalSpreads,
        canonicalPage: first,
        visiblePages,
        physicalLeftPage: isRtl ? (visiblePages[1] ?? null) : (visiblePages[0] ?? null),
        physicalRightPage: isRtl ? (visiblePages[0] ?? null) : (visiblePages[1] ?? null),
        isClosedFront: false,
        isClosedBack: false,
      };
    }

    const first = 2 * s;
    const second = first + 1;
    const visiblePages = second < this.pageCount ? [first, second] : [first];

    return {
      spreadIndex: s,
      totalSpreads,
      canonicalPage: first,
      visiblePages,
      physicalLeftPage: isRtl ? (visiblePages[1] ?? null) : (visiblePages[0] ?? null),
      physicalRightPage: isRtl ? (visiblePages[0] ?? null) : (visiblePages[1] ?? null),
      isClosedFront: false,
      isClosedBack: false,
    };
  }

  getSpreadInfo(page = this.currentPage): SpreadInfo {
    return this.getSpreadByIndex(this.getSpreadIndexForPage(page));
  }

  getNextPage(): number | null {
    const info = this.getSpreadInfo(this.currentPage);
    if (info.spreadIndex + 1 >= info.totalSpreads) return null;
    return this.getSpreadByIndex(info.spreadIndex + 1).canonicalPage;
  }

  getPrevPage(): number | null {
    const info = this.getSpreadInfo(this.currentPage);
    if (info.spreadIndex <= 0) return null;
    return this.getSpreadByIndex(info.spreadIndex - 1).canonicalPage;
  }

  getOpenFactor(continuousSpread: number): number {
    if (this.pageCount <= 0) return 0;
    if (this.mode === 'single' || !this.showCover) return 1;
    const totalSpreads = this.getTotalSpreads();
    if (totalSpreads <= 1) return 0;

    const lastSpread = totalSpreads - 1;
    const hasClosedBack = this.pageCount >= 2 && this.pageCount % 2 === 0;
    const cs = clamp(continuousSpread, 0, lastSpread);

    if (lastSpread === 1 && hasClosedBack) {
      return clamp(Math.min(cs, 1 - cs) * 2, 0, 1);
    }

    const openFromFront = clamp(cs, 0, 1);
    const closeToBack = hasClosedBack ? clamp(lastSpread - cs, 0, 1) : 1;
    return Math.min(openFromFront, closeToBack);
  }

  getInteriorSheetCount(): number {
    if (this.pageCount <= 0) return 0;
    if (!this.showCover) {
      return Math.ceil(this.pageCount / 2);
    }
    const hasBackCover = this.pageCount >= 2 && this.pageCount % 2 === 0;
    if (hasBackCover && this.pageCount <= 4) {
      return 0;
    }
    const interiorPages = Math.max(0, this.pageCount - (hasBackCover ? 2 : 1));
    return Math.ceil(interiorPages / 2);
  }

  getSheetDistribution(continuousSpread: number): SheetDistribution {
    const totalSheets = this.getInteriorSheetCount();
    if (totalSheets === 0) {
      return { totalSheets: 0, leftSheets: 0, rightSheets: 0 };
    }

    let progressed: number;
    if (this.mode === 'single') {
      const offset = this.showCover ? 1 : 0;
      progressed = clamp((continuousSpread - offset) / 2, 0, totalSheets);
    } else if (this.showCover) {
      const totalSpreads = this.getTotalSpreads();
      const hasBackCover = this.pageCount >= 2 && this.pageCount % 2 === 0;
      const lastOpenSpread = hasBackCover
        ? Math.max(1, totalSpreads - 2)
        : Math.max(1, totalSpreads - 1);
      const interiorSpan = Math.max(1, lastOpenSpread - 1);
      progressed = clamp((continuousSpread - 1) / interiorSpan, 0, 1) * totalSheets;
    } else {
      const totalSpreads = this.getTotalSpreads();
      const span = Math.max(1, totalSpreads - 1);
      progressed = clamp(continuousSpread / span, 0, 1) * totalSheets;
    }

    if (this.direction === 'rtl') {
      return {
        totalSheets,
        leftSheets: totalSheets - progressed,
        rightSheets: progressed,
      };
    }

    return {
      totalSheets,
      leftSheets: progressed,
      rightSheets: totalSheets - progressed,
    };
  }
}
