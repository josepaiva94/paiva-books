import * as THREE from 'three';
import type { BookStateModel, SpreadInfo } from '../engine/BookState';
import type { BookplateOptions } from '../types/branding';
import type { CornerId, FlipDirection } from '../types/events';
import type { BookMaterialOptions } from '../types/materials';
import type { PhysicsOptions } from '../types/options';
import { CoverMesh } from './CoverMesh';
import { computeStackHeights } from './curlMath';
import { PageStackMesh } from './PageStackMesh';
import { RibbonMesh } from './RibbonMesh';
import { TurningSheetPool, type ActiveTurnPayload, type CoverTurnSurface } from './TurningSheet';

export interface BookFramingMetrics {
  pageWidth: number;
  pageHeight: number;
  totalWidth: number;
  centerX: number;
  bookThickness: number;
  boardOverhang: number;
  openFactor: number;
}

export interface SideOverlayMetrics {
  y: number;
  minX: number;
  maxX: number;
  halfH: number;
}

export interface BookRigTurnEvents {
  onFlipStart?: (info: {
    pageIndex: number;
    fromPage: number;
    toPage: number;
    direction: FlipDirection;
    corner: CornerId | 'programmatic';
  }) => void;
  onFlipProgress?: (info: {
    pageIndex: number;
    direction: FlipDirection;
    progress: number;
    curlAngle: number;
    velocity: number;
  }) => void;
  onFlipEnd?: (info: {
    pageIndex: number;
    direction: FlipDirection;
    completed: boolean;
    currentPage: number;
  }) => void;
  onSpreadSettled?: (spread: SpreadInfo) => void;
  onNeedsRender?: () => void;
}

export class BookRig {
  readonly group = new THREE.Group();

  private readonly stateModel: BookStateModel;
  private readonly coverMesh: CoverMesh;
  private readonly stackMesh: PageStackMesh;
  private readonly ribbonMesh: RibbonMesh;
  private readonly sheetPool: TurningSheetPool;
  private readonly textures = new Map<number, THREE.Texture>();
  private readonly events: BookRigTurnEvents;

  private pageWidth = 1;
  private pageHeight = 1.4;
  private materialsOptions: BookMaterialOptions;
  private physicsOptions: PhysicsOptions | undefined;
  private continuousSpread: number;
  private targetSpreadIndex: number;
  private activeDragTurnId: number | null = null;
  private pendingFlipCount = 0;
  private bookmarkedPage: number | null = null;

  constructor(
    stateModel: BookStateModel,
    aspectRatio = 1 / 1.4,
    materials?: BookMaterialOptions,
    physics?: PhysicsOptions,
    events: BookRigTurnEvents = {},
  ) {
    this.stateModel = stateModel;
    this.materialsOptions = materials ?? {};
    this.physicsOptions = physics;
    this.events = events;

    this.pageWidth = 1;
    this.pageHeight = 1 / Math.max(0.35, Math.min(2.5, aspectRatio));
    this.continuousSpread = this.stateModel.getSpreadInfo().spreadIndex;
    this.targetSpreadIndex = this.continuousSpread;

    this.coverMesh = new CoverMesh(this.pageWidth, this.pageHeight, materials, () =>
      this.events.onNeedsRender?.(),
    );
    this.coverMesh.setDirection(this.stateModel.getDirection());

    this.stackMesh = new PageStackMesh(
      this.pageWidth,
      this.pageHeight,
      materials?.paper,
      materials?.pageEdges,
      this.coverMesh.getBoardThickness(),
    );

    this.ribbonMesh = new RibbonMesh(
      this.pageWidth,
      this.pageHeight,
      materials?.ribbonBookmark,
      () => this.events.onNeedsRender?.(),
    );

    this.sheetPool = new TurningSheetPool(
      this.pageWidth,
      this.pageHeight,
      physics,
      materials?.paper,
    );

    this.group.add(
      this.coverMesh.group,
      this.stackMesh.group,
      this.sheetPool.group,
      this.ribbonMesh.group,
    );

    this.syncBookGeometry();
  }

  setAspectRatio(aspectRatio: number): void {
    this.pageWidth = 1;
    this.pageHeight = 1 / Math.max(0.35, Math.min(2.5, aspectRatio));
    this.coverMesh.setDimensions(this.pageWidth, this.pageHeight);
    this.stackMesh.setDimensions(
      this.pageWidth,
      this.pageHeight,
      this.coverMesh.getBoardThickness(),
    );
    this.ribbonMesh.setDimensions(this.pageWidth, this.pageHeight);
    this.sheetPool.setDimensions(this.pageWidth, this.pageHeight);
    this.syncBookGeometry();
  }

  updateMaterials(materials?: BookMaterialOptions): void {
    this.sheetPool.clearHoverPeel();
    this.materialsOptions = materials ?? {};
    this.coverMesh.applyMaterials(materials);
    this.stackMesh.setDimensions(
      this.pageWidth,
      this.pageHeight,
      this.coverMesh.getBoardThickness(),
    );
    this.stackMesh.applyPaperOptions(materials?.paper);
    this.stackMesh.applyEdgeOptions(materials?.pageEdges);
    this.ribbonMesh.applyOptions(materials?.ribbonBookmark);
    this.sheetPool.applyPaperOptions(materials?.paper);

    if (this.stateModel.getShowCover()) {
      const frontTex = this.textures.get(0) ?? null;
      if (frontTex) {
        this.coverMesh.setCoverArtworkTexture('front', frontTex);
      }
      const frontInnerTex = this.textures.get(1) ?? null;
      if (frontInnerTex) {
        this.coverMesh.setInnerPageTexture('front', frontInnerTex);
      }
      const totalPages = this.stateModel.getPageCount();
      if (totalPages >= 2 && totalPages % 2 === 0) {
        const backTex = this.textures.get(totalPages - 1) ?? null;
        if (backTex) {
          this.coverMesh.setCoverArtworkTexture('back', backTex);
        }
        if (totalPages >= 4) {
          const backInnerTex = this.textures.get(totalPages - 2) ?? null;
          if (backInnerTex) {
            this.coverMesh.setInnerPageTexture('back', backInnerTex);
          }
        }
      }
    }

    this.syncBookGeometry();
  }

  updatePhysics(physics?: PhysicsOptions): void {
    this.physicsOptions = physics;
    this.sheetPool.setPhysics(physics);
  }

  setBookplate(bookplate?: BookplateOptions): void {
    this.coverMesh.setBookplate(bookplate);
  }

  setBookmarkedPage(page: number | null): void {
    const prev = this.bookmarkedPage;
    this.bookmarkedPage = page;
    const spread = this.stateModel.getSpreadInfo();
    const isClosedCover =
      this.stateModel.getShowCover() && (spread.isClosedFront || spread.isClosedBack);
    this.ribbonMesh.setBookmarkState(page, spread.visiblePages, isClosedCover);
    if (page !== null && page !== prev) {
      this.ribbonMesh.triggerImpulse(this.stateModel.getDirection() === 'rtl' ? -0.8 : 0.8);
    }
  }

  isAnimating(): boolean {
    return this.sheetPool.isAnimating() || this.ribbonMesh.isAnimating();
  }

  setHoverPeel(direction: FlipDirection | null, corner?: CornerId): void {
    if (!direction || this.activeDragTurnId !== null || this.sheetPool.hasActiveTurns()) {
      this.sheetPool.setHoverPeel(null);
      return;
    }

    const current = this.stateModel.getSpreadInfo();
    const targetSpread =
      direction === 'forward' ? current.spreadIndex + 1 : current.spreadIndex - 1;
    if (targetSpread < 0 || targetSpread >= current.totalSpreads) {
      this.sheetPool.setHoverPeel(null);
      return;
    }

    const coverTurnSide = this.getCoverTurnSide(current.spreadIndex, targetSpread);
    if (coverTurnSide !== null || current.isClosedFront || current.isClosedBack) {
      this.sheetPool.setHoverPeel(null);
      return;
    }

    const isRtl = this.stateModel.getDirection() === 'rtl';
    const frontPage =
      direction === 'forward'
        ? isRtl
          ? current.physicalLeftPage
          : current.physicalRightPage
        : isRtl
          ? current.physicalRightPage
          : current.physicalLeftPage;

    if (frontPage === null) {
      this.sheetPool.setHoverPeel(null);
      return;
    }
    const frontTex = this.getTexture(frontPage);
    if (!frontTex) {
      this.sheetPool.setHoverPeel(null);
      return;
    }

    const targetInfo = this.stateModel.getSpreadByIndex(targetSpread);
    const backPage =
      direction === 'forward'
        ? isRtl
          ? targetInfo.physicalRightPage
          : targetInfo.physicalLeftPage
        : isRtl
          ? targetInfo.physicalLeftPage
          : targetInfo.physicalRightPage;

    const verticalBias =
      corner === 'top-left' || corner === 'top-right'
        ? -0.9
        : corner === 'bottom-left' || corner === 'bottom-right'
          ? 0.9
          : 0.55;

    this.sheetPool.setHoverPeel({
      direction,
      toSpread: targetSpread,
      sideSign: this.getTurningSideSign(direction),
      verticalBias,
      frontPage,
      backPage,
      frontTex,
      backTex: this.getTexture(backPage),
    });
  }

  syncStateConfiguration(): void {
    this.cancelTurns();
    this.coverMesh.setDirection(this.stateModel.getDirection());
    this.continuousSpread = this.stateModel.getSpreadInfo().spreadIndex;
    this.targetSpreadIndex = this.continuousSpread;
    this.syncBookGeometry();
  }

  getTargetSpreadIndex(): number {
    return this.targetSpreadIndex;
  }

  setPageTexture(pageIndex: number, texture: THREE.Texture | null): void {
    if (texture) {
      this.textures.set(pageIndex, texture);
    } else {
      this.textures.delete(pageIndex);
    }

    const totalPages = this.stateModel.getPageCount();
    if (this.stateModel.getShowCover()) {
      if (pageIndex === 0) {
        this.coverMesh.setCoverArtworkTexture('front', texture);
      } else if (pageIndex === 1 && totalPages > 2) {
        this.coverMesh.setInnerPageTexture('front', texture);
      }
      if (totalPages >= 2 && totalPages % 2 === 0 && pageIndex === totalPages - 1) {
        this.coverMesh.setCoverArtworkTexture('back', texture);
      } else if (totalPages >= 4 && totalPages % 2 === 0 && pageIndex === totalPages - 2) {
        this.coverMesh.setInnerPageTexture('back', texture);
      }
    }

    this.sheetPool.refreshTextures((idx) => (idx !== null ? (this.textures.get(idx) ?? null) : null));
    this.syncRestingSpreadTextures();
  }

  clearTextures(): void {
    this.textures.clear();
    this.sheetPool.refreshTextures(() => null);
    this.coverMesh.setCoverArtworkTexture('front', null);
    this.coverMesh.setCoverArtworkTexture('back', null);
    this.coverMesh.setInnerPageTexture('front', null);
    this.coverMesh.setInnerPageTexture('back', null);
    this.syncRestingSpreadTextures();
  }

  private getTexture(pageIndex: number | null): THREE.Texture | null {
    if (pageIndex === null) return null;
    return this.textures.get(pageIndex) ?? null;
  }

  getRestingPageImage(side: 'left' | 'right'): CanvasImageSource | null {
    const spread = this.stateModel.getSpreadInfo();
    const index = side === 'left' ? spread.physicalLeftPage : spread.physicalRightPage;
    return this.getTexture(index)?.image ?? null;
  }

  private getTurningSideSign(direction: FlipDirection): 1 | -1 {
    const isRtl = this.stateModel.getDirection() === 'rtl';
    if (!isRtl) {
      return direction === 'forward' ? 1 : -1;
    }
    return direction === 'forward' ? -1 : 1;
  }

  beginDrag(direction: FlipDirection, corner: CornerId, initialProgress = 0.02): boolean {
    if (this.activeDragTurnId !== null || this.sheetPool.hasActiveTurns()) return false;
    const current = this.stateModel.getSpreadInfo();
    const targetSpreadIndex =
      direction === 'forward' ? current.spreadIndex + 1 : current.spreadIndex - 1;
    if (targetSpreadIndex < 0 || targetSpreadIndex >= current.totalSpreads) {
      return false;
    }

    const verticalBias =
      corner === 'top-left' || corner === 'top-right'
        ? -0.82
        : corner === 'bottom-left' || corner === 'bottom-right'
          ? 0.82
          : 0;

    const turn = this.spawnTurn({
      fromSpread: current.spreadIndex,
      toSpread: targetSpreadIndex,
      direction,
      corner,
      verticalBias,
      mode: 'drag',
      initialProgress: Math.min(0.95, Math.max(0.01, initialProgress)),
      targetProgress: 1,
    });

    if (!turn) return false;
    this.activeDragTurnId = turn.id;
    this.targetSpreadIndex = targetSpreadIndex;
    return true;
  }

  updateDrag(progress: number, verticalBias: number, velocity: number): void {
    if (this.activeDragTurnId === null) return;
    this.sheetPool.updateDrag(this.activeDragTurnId, progress, verticalBias, velocity);
  }

  releaseDrag(velocityOverride?: number): void {
    if (this.activeDragTurnId === null) return;
    const turnId = this.activeDragTurnId;
    const commit = this.sheetPool.releaseDrag(turnId, velocityOverride);
    const turn = this.sheetPool.getActiveTurns().find((t) => t.id === turnId);
    if (turn) {
      this.targetSpreadIndex = commit ? turn.toSpread : turn.fromSpread;
    }
    this.activeDragTurnId = null;
  }

  isDragging(): boolean {
    return this.activeDragTurnId !== null;
  }

  isFlipping(): boolean {
    return this.pendingFlipCount > 0;
  }

  private cancelTurns(): void {
    // The old spread indices may no longer exist after a layout change.
    // End each turn without settling the book on a stale page.
    this.activeDragTurnId = null;
    const cancelled = this.sheetPool.cancelAll();
    this.pendingFlipCount = 0;
    for (const turn of cancelled) {
      this.events.onFlipEnd?.({
        pageIndex: turn.pageIndex,
        direction: turn.direction,
        completed: false,
        currentPage: this.stateModel.getCurrentPage(),
      });
    }
  }

  cancelDrag(): void {
    if (this.activeDragTurnId === null) return;
    this.sheetPool.reverseTurn(this.activeDragTurnId, 0);
    this.targetSpreadIndex = this.stateModel.getSpreadInfo().spreadIndex;
    this.activeDragTurnId = null;
  }

  jumpToSpread(targetSpread: number, animate = true): void {
    const current = this.stateModel.getSpreadInfo();
    const totalSpreads = current.totalSpreads;
    if (totalSpreads === 0) return;

    const clampedTarget = Math.min(totalSpreads - 1, Math.max(0, Math.round(targetSpread)));

    if (!animate) {
      this.cancelTurns();
      const targetInfo = this.stateModel.getSpreadByIndex(clampedTarget);
      this.stateModel.setCurrentPage(targetInfo.canonicalPage);
      this.continuousSpread = clampedTarget;
      this.targetSpreadIndex = clampedTarget;
      this.syncBookGeometry();
      this.events.onSpreadSettled?.(targetInfo);
      return;
    }

    if (clampedTarget === this.targetSpreadIndex) {
      return;
    }

    const active = this.sheetPool.getActiveTurns();
    if (active.length === 1 && active[0]!.mode === 'spring') {
      const single = active[0]!;
      if (single.fromSpread === clampedTarget) {
        this.sheetPool.reverseTurn(single.id, 0);
        this.targetSpreadIndex = clampedTarget;
        return;
      }
      if (single.toSpread === clampedTarget) {
        this.sheetPool.reverseTurn(single.id, 1);
        this.targetSpreadIndex = clampedTarget;
        return;
      }
    }

    const desiredDirection: FlipDirection =
      clampedTarget > this.targetSpreadIndex ? 'forward' : 'backward';
    const hasOpposingOrDrag =
      this.activeDragTurnId !== null ||
      (active.length > 0 && active[0]!.direction !== desiredDirection);

    if (hasOpposingOrDrag) {
      this.activeDragTurnId = null;
      this.sheetPool.completeAllImmediately();
    }

    const remainingActive = this.sheetPool.getActiveTurns();
    const startSpread =
      remainingActive.length > 0
        ? this.targetSpreadIndex
        : this.stateModel.getSpreadInfo().spreadIndex;
    const diff = clampedTarget - startSpread;
    if (diff === 0) {
      this.targetSpreadIndex = startSpread;
      return;
    }

    const direction: FlipDirection = diff > 0 ? 'forward' : 'backward';
    const step = direction === 'forward' ? 1 : -1;
    const distance = Math.abs(diff);

    const latestActive = remainingActive[remainingActive.length - 1];
    const baseDelay = latestActive
      ? Math.max(0, 0.09 * (1 - Math.min(1, Math.max(0, latestActive.spring.position) / 0.22)))
      : 0;

    this.targetSpreadIndex = clampedTarget;

    // If flipping many spreads at once, fan up to 4 sheets cleanly onto the target spread
    const maxFan = Math.min(4, distance);
    if (distance <= maxFan) {
      for (let i = 0; i < distance; i++) {
        const fromIdx = startSpread + i * step;
        const toIdx = fromIdx + step;
        this.spawnTurn({
          fromSpread: fromIdx,
          toSpread: toIdx,
          direction,
          corner: 'programmatic',
          verticalBias: i % 2 === 0 ? 0.35 : -0.25,
          mode: 'spring',
          initialProgress: 0,
          targetProgress: 1,
          delaySeconds: baseDelay + i * 0.08,
        });
      }
    } else {
      for (let i = 0; i < maxFan; i++) {
        const isLast = i === maxFan - 1;
        const sampleSpread = isLast
          ? clampedTarget - step
          : startSpread + Math.round((i / maxFan) * (distance - 1)) * step;
        const toIdx = isLast ? clampedTarget : sampleSpread + step;
        this.spawnTurn({
          fromSpread: sampleSpread,
          toSpread: toIdx,
          direction,
          corner: 'programmatic',
          verticalBias: (i - 1.5) * 0.28,
          mode: 'spring',
          initialProgress: 0,
          targetProgress: 1,
          delaySeconds: baseDelay + i * 0.075,
        });
      }
    }
  }

  private spawnTurn(params: {
    fromSpread: number;
    toSpread: number;
    direction: FlipDirection;
    corner: CornerId | 'programmatic';
    verticalBias: number;
    mode: 'drag' | 'spring';
    initialProgress: number;
    targetProgress: 0 | 1;
    delaySeconds?: number;
  }): ActiveTurnPayload | null {
    const fromInfo = this.stateModel.getSpreadByIndex(params.fromSpread);
    const toInfo = this.stateModel.getSpreadByIndex(params.toSpread);
    const isRtl = this.stateModel.getDirection() === 'rtl';

    let frontPage: number | null;
    let backPage: number | null;
    if (params.direction === 'forward') {
      frontPage = isRtl ? fromInfo.physicalLeftPage : fromInfo.physicalRightPage;
      backPage = isRtl ? toInfo.physicalRightPage : toInfo.physicalLeftPage;
    } else {
      frontPage = isRtl ? fromInfo.physicalRightPage : fromInfo.physicalLeftPage;
      backPage = isRtl ? toInfo.physicalLeftPage : toInfo.physicalRightPage;
    }

    const pageIndex = frontPage ?? backPage ?? fromInfo.canonicalPage;
    const sideSign = this.getTurningSideSign(params.direction);
    const singlePage = this.stateModel.getMode() === 'single';
    // In single view the front cover rotates at the spine and the back
    // cover is revealed under the last leaf. Only the moving face gets a finish.
    const coverTurnSide = singlePage && (fromInfo.isClosedFront || toInfo.isClosedFront)
      ? 'front'
      : this.getCoverTurnSide(params.fromSpread, params.toSpread);
    const isHardcover = (this.materialsOptions.binding ?? 'hardcover') === 'hardcover';
    const rigid = coverTurnSide !== null && isHardcover;
    const coverSurface: CoverTurnSurface | undefined =
      coverTurnSide !== null && (singlePage || !rigid)
        ? {
            coverFace: fromInfo.isClosedFront || fromInfo.isClosedBack ? 1 : -1,
            ...this.coverMesh.getOuterCoverSurface(),
          }
        : undefined;

    const coverFlex = this.materialsOptions.boardFlexibility;
    let stiffnessOverride: number | undefined;
    if (rigid) stiffnessOverride = 1;
    else if (coverSurface && coverFlex !== undefined) {
      stiffnessOverride = Math.min(0.95, Math.max(0.08, 1 - coverFlex));
    }

    this.pendingFlipCount += 1;
    this.ribbonMesh.triggerImpulse(sideSign);

    this.events.onFlipStart?.({
      pageIndex,
      fromPage: fromInfo.canonicalPage,
      toPage: toInfo.canonicalPage,
      direction: params.direction,
      corner: params.corner,
    });

    const turn = this.sheetPool.startTurn({
      pageIndex,
      fromSpread: params.fromSpread,
      toSpread: params.toSpread,
      direction: params.direction,
      sideSign,
      verticalBias: params.verticalBias,
      mode: params.mode,
      initialProgress: params.initialProgress,
      targetProgress: params.targetProgress,
      delaySeconds: params.delaySeconds,
      renderMesh: singlePage || !rigid,
      singlePage,
      coverSurface,
      stiffnessOverride,
      frontPage,
      backPage,
      frontTex: this.getTexture(frontPage),
      backTex: this.getTexture(backPage),
      onProgress: (progress, curlAngle, velocity) => {
        this.events.onFlipProgress?.({
          pageIndex,
          direction: params.direction,
          progress,
          curlAngle,
          velocity,
        });
      },
      onComplete: (completed) => {
        this.pendingFlipCount = Math.max(0, this.pendingFlipCount - 1);
        const settledInfo = completed ? toInfo : fromInfo;
        this.stateModel.setCurrentPage(settledInfo.canonicalPage);
        this.recomputeContinuousSpread();
        if (!this.sheetPool.hasActiveTurns()) {
          this.targetSpreadIndex = settledInfo.spreadIndex;
        }
        this.syncBookGeometry();

        this.events.onFlipEnd?.({
          pageIndex,
          direction: params.direction,
          completed,
          currentPage: settledInfo.canonicalPage,
        });

        if (this.pendingFlipCount === 0 && !this.sheetPool.hasActiveTurns()) {
          this.events.onSpreadSettled?.(settledInfo);
        }
      },
    });

    if (!turn) {
      this.pendingFlipCount = Math.max(0, this.pendingFlipCount - 1);
      return null;
    }

    this.recomputeContinuousSpread();
    this.syncBookGeometry();
    this.sheetPool.syncVisuals(
      this.stackMesh.getLeftTopY(),
      this.stackMesh.getRightTopY(),
    );
    return turn;
  }

  private recomputeContinuousSpread(): void {
    const active = this.sheetPool.getActiveTurns();
    if (active.length === 0) {
      this.continuousSpread = this.stateModel.getSpreadInfo().spreadIndex;
      return;
    }

    let isContiguous = true;
    for (let i = 1; i < active.length; i++) {
      if (active[i]!.fromSpread !== active[i - 1]!.toSpread) {
        isContiguous = false;
        break;
      }
    }

    if (isContiguous) {
      let cs = active[0]!.fromSpread;
      for (const turn of active) {
        const p = Math.min(1, Math.max(0, turn.spring.position));
        cs += (turn.toSpread - turn.fromSpread) * p;
      }
      this.continuousSpread = cs;
    } else {
      let avgProgress = 0;
      for (const turn of active) {
        avgProgress += Math.min(1, Math.max(0, turn.spring.position));
      }
      avgProgress /= active.length;
      const firstFrom = active[0]!.fromSpread;
      const lastTo = active[active.length - 1]!.toSpread;
      this.continuousSpread = firstFrom + (lastTo - firstFrom) * avgProgress;
    }
  }

  update(dt: number): void {
    this.sheetPool.stepPhysics(dt);
    this.recomputeContinuousSpread();
    this.syncBookGeometry();

    const leftY = this.stackMesh.getLeftTopY();
    const rightY = this.stackMesh.getRightTopY();
    this.sheetPool.syncVisuals(leftY, rightY);

    const openFactor = this.stateModel.getOpenFactor(this.continuousSpread);
    const topY = Math.max(leftY, rightY);
    const isSingle = this.stateModel.getMode() === 'single';
    const isRtl = this.stateModel.getDirection() === 'rtl';
    const spreadInfo = this.stateModel.getSpreadInfo();
    const boardThickness = this.coverMesh.getBoardThickness();
    const leftStackH = Math.max(0, leftY - boardThickness);
    const rightStackH = Math.max(0, rightY - boardThickness);
    const placedOffsetX = isSingle
      ? (isRtl ? -1 : 1) * (this.ribbonMesh.getWorldWidth() * 0.5 + 0.012)
      : 0;

    let peekPosition: { x: number; y: number } | undefined;
    if (this.bookmarkedPage !== null) {
      let sideSign: 1 | -1;
      if (isSingle || spreadInfo.isClosedFront) {
        sideSign = isRtl ? -1 : 1;
      } else if (spreadInfo.isClosedBack) {
        sideSign = isRtl ? 1 : -1;
      } else {
        const bookmarkedSpread = this.stateModel.getSpreadIndexForPage(this.bookmarkedPage);
        if (bookmarkedSpread < spreadInfo.spreadIndex) {
          sideSign = isRtl ? 1 : -1;
        } else {
          sideSign = isRtl ? -1 : 1;
        }
      }
      const stackH = sideSign < 0 ? leftStackH : rightStackH;
      peekPosition = {
        x: sideSign * (this.ribbonMesh.getWorldWidth() * 0.5 + (isSingle ? 0.012 : 0.045)),
        y: boardThickness + Math.max(0.002, stackH * 0.45),
      };
    }

    this.ribbonMesh.update(dt, topY, openFactor, placedOffsetX, peekPosition);
  }

  private getCoverTurnSide(fromSpread: number, toSpread: number): 'front' | 'back' | null {
    if (!this.stateModel.getShowCover() || this.stateModel.getMode() === 'single') {
      return null;
    }
    if ((fromSpread === 0 && toSpread === 1) || (fromSpread === 1 && toSpread === 0)) {
      return 'front';
    }
    const totalPages = this.stateModel.getPageCount();
    const totalSpreads = this.stateModel.getTotalSpreads();
    const hasClosedBack = totalPages >= 2 && totalPages % 2 === 0;
    if (
      hasClosedBack &&
      totalSpreads >= 2 &&
      ((fromSpread === totalSpreads - 2 && toSpread === totalSpreads - 1) ||
        (fromSpread === totalSpreads - 1 && toSpread === totalSpreads - 2))
    ) {
      return 'back';
    }
    return null;
  }

  private resolveRestingPages(): { leftPage: number | null; rightPage: number | null } {
    const activeTurns = this.sheetPool.getActiveTurns();
    const spread = this.stateModel.getSpreadInfo();

    let leftPage = spread.physicalLeftPage;
    let rightPage = spread.physicalRightPage;

    if (activeTurns.length > 0) {
      // While flipping forward (LTR), the oldest turn's fromSpread holds left page
      // and the newest active (non-delayed) turn's toSpread holds the revealed right page underneath.
      const oldest = activeTurns[0]!;
      let newest = oldest;
      for (let i = activeTurns.length - 1; i >= 0; i--) {
        if (activeTurns[i]!.delayRemaining <= 0) {
          newest = activeTurns[i]!;
          break;
        }
      }
      const oldestFrom = this.stateModel.getSpreadByIndex(oldest.fromSpread);
      const newestTo = this.stateModel.getSpreadByIndex(newest.toSpread);
      const isLtr = this.stateModel.getDirection() === 'ltr';
      if (newest.direction === 'forward') {
        leftPage = isLtr ? oldestFrom.physicalLeftPage : newestTo.physicalLeftPage;
        rightPage = isLtr ? newestTo.physicalRightPage : oldestFrom.physicalRightPage;
      } else {
        leftPage = isLtr ? newestTo.physicalLeftPage : oldestFrom.physicalLeftPage;
        rightPage = isLtr ? oldestFrom.physicalRightPage : newestTo.physicalRightPage;
      }
    } else {
      const hover = this.sheetPool.getVisibleHoverPeel();
      if (hover) {
        const hoverTo = this.stateModel.getSpreadByIndex(hover.toSpread);
        const isLtr = this.stateModel.getDirection() === 'ltr';
        if (hover.direction === 'forward') {
          if (isLtr) rightPage = hoverTo.physicalRightPage;
          else leftPage = hoverTo.physicalLeftPage;
        } else {
          if (isLtr) leftPage = hoverTo.physicalLeftPage;
          else rightPage = hoverTo.physicalRightPage;
        }
      }
    }

    return { leftPage, rightPage };
  }

  private syncBookGeometry(): void {
    const dist = this.stateModel.getSheetDistribution(this.continuousSpread);
    const heights = computeStackHeights(dist.totalSheets, dist.leftSheets, {
      minThickness: this.materialsOptions.minThickness,
      maxThickness: this.materialsOptions.maxThickness,
    });

    const isSingle = this.stateModel.getMode() === 'single';
    const isRtl = this.stateModel.getDirection() === 'rtl';
    this.coverMesh.setSinglePageMode(isSingle);

    const openFactor = this.stateModel.getOpenFactor(this.continuousSpread);
    const totalSpreads = this.stateModel.getTotalSpreads();

    const closedSide: 'front' | 'back' | 'none' =
      !this.stateModel.getShowCover() || isSingle
        ? 'none'
        : this.continuousSpread < 1
          ? 'front'
          : this.stateModel.getPageCount() >= 2 &&
              this.stateModel.getPageCount() % 2 === 0 &&
              this.continuousSpread > Math.max(0, totalSpreads - 2)
            ? 'back'
            : 'none';

    const { leftPage, rightPage } = this.resolveRestingPages();
    const showLeftTop = openFactor > 0.02 && leftPage !== null;
    const showRightTop = openFactor > 0.02 && rightPage !== null;

    const stackLeftH = isSingle ? (isRtl ? heights.blockThickness : 0) : heights.leftHeight;
    const stackRightH = isSingle ? (isRtl ? 0 : heights.blockThickness) : heights.rightHeight;
    const stackLeftSheets = isSingle ? (isRtl ? Math.max(1, dist.totalSheets) : 0) : dist.leftSheets;
    const stackRightSheets = isSingle ? (isRtl ? 0 : Math.max(1, dist.totalSheets)) : dist.rightSheets;

    this.stackMesh.updateStacks(
      stackLeftH,
      stackRightH,
      stackLeftSheets,
      stackRightSheets,
      showLeftTop,
      showRightTop,
    );

    const isHardcover = (this.materialsOptions.binding ?? 'hardcover') === 'hardcover';
    const activeTurns = this.sheetPool.getActiveTurns();
    const hasSoftcoverFrontCurl =
      !isHardcover &&
      activeTurns.some(
        (t) =>
          t.renderMesh &&
          t.delayRemaining <= 0 &&
          this.getCoverTurnSide(t.fromSpread, t.toSpread) === 'front',
      );
    const hasSoftcoverBackCurl =
      !isHardcover &&
      activeTurns.some(
        (t) =>
          t.renderMesh &&
          t.delayRemaining <= 0 &&
          this.getCoverTurnSide(t.fromSpread, t.toSpread) === 'back',
      );
    this.coverMesh.setBoardVisibility(!hasSoftcoverFrontCurl, !hasSoftcoverBackCurl);

    const hasHardcoverFrontTurn =
      isHardcover &&
      activeTurns.some(
        (t) =>
          t.delayRemaining <= 0 &&
          this.getCoverTurnSide(t.fromSpread, t.toSpread) === 'front',
      );
    const hasHardcoverBackTurn =
      isHardcover &&
      activeTurns.some(
        (t) =>
          t.delayRemaining <= 0 &&
          this.getCoverTurnSide(t.fromSpread, t.toSpread) === 'back',
      );
    const showFrontInner = hasHardcoverFrontTurn && openFactor > 0.2;
    const showBackInner = hasHardcoverBackTurn && openFactor > 0.2;
    this.coverMesh.setInnerPageVisibility(showFrontInner, showBackInner);

    const spreadInfo = this.stateModel.getSpreadInfo();
    const isClosedCover =
      this.stateModel.getShowCover() && (spreadInfo.isClosedFront || spreadInfo.isClosedBack);
    const singleOnClosedCover = isSingle && isClosedCover;
    this.coverMesh.setSinglePageCoverMode(singleOnClosedCover);
    this.ribbonMesh.setBookmarkState(this.bookmarkedPage, spreadInfo.visiblePages, isClosedCover);

    // Single-page layout keeps the stack flat, even when showing a cover.
    // Only the interior leaves should fan out past the printed surface.
    this.stackMesh.setOpenFactor(singleOnClosedCover ? 0 : openFactor, isSingle, this.coverMesh.getBoardOverhang());
    this.coverMesh.updateKinematics(openFactor, closedSide, heights.blockThickness);
    this.stackMesh.setTopPageTextures(this.getTexture(leftPage), this.getTexture(rightPage));
  }

  private syncRestingSpreadTextures(): void {
    const { leftPage, rightPage } = this.resolveRestingPages();
    this.stackMesh.setTopPageTextures(this.getTexture(leftPage), this.getTexture(rightPage));
  }

  getFramingMetrics(): BookFramingMetrics {
    const openFactor = this.stateModel.getOpenFactor(this.continuousSpread);
    const isRtl = this.stateModel.getDirection() === 'rtl';
    const spread = this.stateModel.getSpreadInfo();
    const mode = this.stateModel.getMode();

    const overhang = this.coverMesh.getBoardOverhang();
    const closedShift = (1 - openFactor) * ((this.pageWidth + overhang) * 0.5);
    let centerX = 0;

    if (mode === 'single') {
      centerX = isRtl ? -(this.pageWidth + overhang) * 0.5 : (this.pageWidth + overhang) * 0.5;
    } else if (this.stateModel.getShowCover()) {
      if (this.continuousSpread < 1 && (spread.totalSpreads !== 2 || this.continuousSpread < 0.5)) {
        centerX = (isRtl ? -1 : 1) * closedShift;
      } else {
        centerX = (isRtl ? 1 : -1) * closedShift;
      }
    }

    const totalWidth =
      mode === 'single'
        ? this.pageWidth + overhang * 1.5
        : (this.pageWidth + overhang) * (1 + openFactor);

    const dist = this.stateModel.getSheetDistribution(this.continuousSpread);
    const heights = computeStackHeights(dist.totalSheets, dist.leftSheets, {
      minThickness: this.materialsOptions.minThickness,
      maxThickness: this.materialsOptions.maxThickness,
    });

    return {
      pageWidth: this.pageWidth,
      pageHeight: this.pageHeight,
      totalWidth,
      centerX,
      boardOverhang: overhang,
      openFactor: mode === 'single' ? 0 : openFactor,
      bookThickness: heights.blockThickness + this.coverMesh.getBoardThickness() * 2,
    };
  }

  getPageDimensions(): { width: number; height: number } {
    return { width: this.pageWidth, height: this.pageHeight };
  }

  getSideOverlayMetrics(side: 'left' | 'right'): SideOverlayMetrics {
    const halfH = this.pageHeight * 0.5;
    const openFactor = this.stateModel.getOpenFactor(this.continuousSpread);
    const dist = this.stateModel.getSheetDistribution(this.continuousSpread);
    const heights = computeStackHeights(dist.totalSheets, dist.leftSheets, {
      minThickness: this.materialsOptions.minThickness,
      maxThickness: this.materialsOptions.maxThickness,
    });
    const mode = this.stateModel.getMode();

    if (this.stateModel.getShowCover() && mode !== 'single' && openFactor < 0.05) {
      const y = this.coverMesh.getClosedSurfaceY(heights.blockThickness);
      const overhang = this.coverMesh.getBoardOverhang();
      if (side === 'left') {
        return {
          y,
          minX: -(this.pageWidth + overhang + 0.001),
          maxX: -0.001,
          halfH: halfH + overhang,
        };
      }
      return {
        y,
        minX: 0.001,
        maxX: this.pageWidth + overhang + 0.001,
        halfH: halfH + overhang,
      };
    }

    if (mode === 'single') {
      const y = this.coverMesh.getBoardThickness() + heights.blockThickness + 0.0015;
      return side === 'left'
        ? { y, minX: -this.pageWidth, maxX: 0, halfH }
        : { y, minX: 0, maxX: this.pageWidth, halfH };
    }

    const y = (side === 'left' ? this.stackMesh.getLeftTopY() : this.stackMesh.getRightTopY()) + 0.0012;
    return side === 'left'
      ? { y, minX: -this.pageWidth, maxX: 0, halfH }
      : { y, minX: 0, maxX: this.pageWidth, halfH };
  }

  getActiveStackPlaneY(): number {
    if (
      this.stateModel.getShowCover() &&
      this.stateModel.getMode() !== 'single' &&
      this.stateModel.getOpenFactor(this.continuousSpread) < 0.05
    ) {
      const dist = this.stateModel.getSheetDistribution(this.continuousSpread);
      const heights = computeStackHeights(dist.totalSheets, dist.leftSheets, {
        minThickness: this.materialsOptions.minThickness,
        maxThickness: this.materialsOptions.maxThickness,
      });
      return this.coverMesh.getClosedSurfaceY(heights.blockThickness);
    }
    return Math.max(this.stackMesh.getLeftTopY(), this.stackMesh.getRightTopY());
  }

  hitTestPeekingRibbon(raycaster: THREE.Raycaster): boolean {
    if (!this.ribbonMesh.isPeeking()) return false;
    this.group.updateMatrixWorld(true);
    return raycaster.intersectObject(this.ribbonMesh.getHitTargetMesh(), false).length > 0;
  }

  dispose(): void {
    this.sheetPool.dispose();
    this.stackMesh.dispose();
    this.coverMesh.dispose();
    this.ribbonMesh.dispose();
    this.textures.clear();
  }
}
