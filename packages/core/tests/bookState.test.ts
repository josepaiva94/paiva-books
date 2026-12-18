import { describe, expect, it } from 'vitest';
import { BookStateModel } from '../src/engine/BookState';
import { EventBus } from '../src/engine/EventBus';

describe('BookStateModel', () => {
  it('handles double-page spreads with cover on even and odd page counts (LTR)', () => {
    const evenBook = new BookStateModel({ pageCount: 6, showCover: true, mode: 'double', direction: 'ltr' });
    expect(evenBook.getTotalSpreads()).toBe(4);

    // Spread 0: closed front cover
    const s0 = evenBook.getSpreadByIndex(0);
    expect(s0.visiblePages).toEqual([0]);
    expect(s0.physicalLeftPage).toBeNull();
    expect(s0.physicalRightPage).toBe(0);
    expect(s0.isClosedFront).toBe(true);
    expect(evenBook.getOpenFactor(0)).toBe(0);

    // Spread 1 & 2: open spreads
    const s1 = evenBook.getSpreadByIndex(1);
    expect(s1.visiblePages).toEqual([1, 2]);
    expect(s1.physicalLeftPage).toBe(1);
    expect(s1.physicalRightPage).toBe(2);
    expect(evenBook.getOpenFactor(1)).toBe(1);

    // Spread 3: closed back cover [5]
    const s3 = evenBook.getSpreadByIndex(3);
    expect(s3.visiblePages).toEqual([5]);
    expect(s3.physicalLeftPage).toBe(5);
    expect(s3.physicalRightPage).toBeNull();
    expect(s3.isClosedBack).toBe(true);
    expect(evenBook.getOpenFactor(3)).toBe(0);

    const oddBook = new BookStateModel({ pageCount: 5, showCover: true, mode: 'double', direction: 'ltr' });
    expect(oddBook.getTotalSpreads()).toBe(3);
    expect(oddBook.getSpreadByIndex(2).visiblePages).toEqual([3, 4]);
    expect(oddBook.getSpreadByIndex(2).isClosedBack).toBe(false);
    expect(oddBook.getOpenFactor(2)).toBe(1);
  });

  it('supports RTL physical page mirroring and sheet distribution', () => {
    const rtlBook = new BookStateModel({ pageCount: 8, showCover: true, mode: 'double', direction: 'rtl' });
    const cover = rtlBook.getSpreadByIndex(0);
    expect(cover.physicalLeftPage).toBe(0);
    expect(cover.physicalRightPage).toBeNull();

    const firstOpen = rtlBook.getSpreadByIndex(1);
    expect(firstOpen.visiblePages).toEqual([1, 2]);
    expect(firstOpen.physicalLeftPage).toBe(2);
    expect(firstOpen.physicalRightPage).toBe(1);

    // At spread 1 in RTL, all interior sheets sit on the left stack
    const distStart = rtlBook.getSheetDistribution(1);
    expect(distStart.totalSheets).toBe(3);
    expect(distStart.leftSheets).toBe(3);
    expect(distStart.rightSheets).toBe(0);

    // Stepping forward moves sheets to the right stack
    const distEnd = rtlBook.getSheetDistribution(4);
    expect(distEnd.leftSheets).toBe(0);
    expect(distEnd.rightSheets).toBe(3);
  });

  it('handles showCover: false and single-page stepping', () => {
    const noCover = new BookStateModel({ pageCount: 5, showCover: false, mode: 'double' });
    expect(noCover.getTotalSpreads()).toBe(3);
    expect(noCover.getSpreadByIndex(0).visiblePages).toEqual([0, 1]);
    expect(noCover.getOpenFactor(0)).toBe(1);

    expect(noCover.getNextPage()).toBe(2);
    noCover.setCurrentPage(3);
    expect(noCover.getCurrentPage()).toBe(2);
    expect(noCover.getPrevPage()).toBe(0);

    noCover.setMode('single');
    expect(noCover.getTotalSpreads()).toBe(5);
    noCover.setCurrentPage(4);
    expect(noCover.getSpreadInfo().visiblePages).toEqual([4]);
  });

  it('empties the departing paper stack by the last open spread before closing the back cover', () => {
    const fourPage = new BookStateModel({ pageCount: 4, showCover: true, mode: 'double' });
    expect(fourPage.getInteriorSheetCount()).toBe(0);
    expect(fourPage.getSheetDistribution(1)).toEqual({
      totalSheets: 0,
      leftSheets: 0,
      rightSheets: 0,
    });

    for (const pageCount of [6, 8]) {
      for (const direction of ['ltr', 'rtl'] as const) {
        const model = new BookStateModel({ pageCount, showCover: true, mode: 'double', direction });
        const lastSpread = model.getTotalSpreads() - 1;
        const lastOpenSpread = lastSpread - 1;

        for (const s of [lastOpenSpread, (lastOpenSpread + lastSpread) / 2, lastSpread]) {
          const dist = model.getSheetDistribution(s);
          if (direction === 'ltr') {
            expect(dist.rightSheets).toBe(0);
            expect(dist.leftSheets).toBe(dist.totalSheets);
          } else {
            expect(dist.leftSheets).toBe(0);
            expect(dist.rightSheets).toBe(dist.totalSheets);
          }
        }
      }
    }
  });
});

describe('EventBus', () => {
  it('supports on, once, off, and clear cleanly', () => {
    const bus = new EventBus<{ ping: number }>();
    const received: number[] = [];
    const unsub = bus.on('ping', (n) => received.push(n));
    bus.once('ping', (n) => received.push(n * 10));

    bus.emit('ping', 2);
    bus.emit('ping', 3);
    unsub();
    bus.emit('ping', 4);

    expect(received).toEqual([2, 20, 3]);
    bus.clear();
  });
});
