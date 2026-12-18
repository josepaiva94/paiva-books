import * as THREE from 'three';
import type { BookStateModel, SpreadInfo } from '../engine/BookState';
import type { CornerId, FlipDirection } from '../types/events';
import type { BookMaterialOptions } from '../types/materials';
import type { PhysicsOptions } from '../types/options';
import { CoverMesh } from './CoverMesh';
import { computeStackHeights } from './curlMath';
import { PageStackMesh } from './PageStackMesh';
import { RibbonMesh } from './RibbonMesh';
import { TurningSheetPool, type ActiveTurnPayload } from './TurningSheet';

export interface BookFramingMetrics {
  pageWidth: number;
  pageHeight: number;
  totalWidth: number;
  centerX: number;
  bookThickness: number;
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
  private continuousSpread: number;
  private activeDragTurnId: number | null = null;
  private pendingFlipCount = 0;

  constructor(
    stateModel: BookStateModel,
    aspectRatio = 1 / 1.4,
    materials?: BookMaterialOptions,
    physics?: PhysicsOptions,
    events: BookRigTurnEvents = {},
  ) {
    this.stateModel = stateModel;
    this.materialsOptions = materials ?? {};
    this.events = events;

    this.pageWidth = 1;
    this.pageHeight = 1 / Math.max(0.35, Math.min(2.5, aspectRatio));
    this.continuousSpread = this.stateModel.getSpreadInfo().spreadIndex;

    this.coverMesh = new CoverMesh(this.pageWidth, this.pageHeight, materials);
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
      const totalPages = this.stateModel.getPageCount();
      if (totalPages >= 2 && totalPages % 2 === 0) {
        const backTex = this.textures.get(totalPages - 1) ?? null;
        if (backTex) {
          this.coverMesh.setCoverArtworkTexture('back', backTex);
        }
      }
    }

    this.syncBookGeometry();
  }

  updatePhysics(physics?: PhysicsOptions): void {
    this.sheetPool.setPhysics(physics);
  }

  syncStateConfiguration(): void {
    this.coverMesh.setDirection(this.stateModel.getDirection());
    this.continuousSpread = this.stateModel.getSpreadInfo().spreadIndex;
    this.syncBookGeometry();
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
      } else if (totalPages >= 2 && totalPages % 2 === 0 && pageIndex === totalPages - 1) {
        this.coverMesh.setCoverArtworkTexture('back', texture);
      }
    }

    this.sheetPool.refreshTextures((idx) => (idx !== null ? (this.textures.get(idx) ?? null) : null));
    this.syncRestingSpreadTextures();
  }

  clearTextures(): void {
    this.textures.clear();
    this.syncRestingSpreadTextures();
  }

  private getTexture(pageIndex: number | null): THREE.Texture | null {
    if (pageIndex === null) return null;
    return this.textures.get(pageIndex) ?? null;
  }

  private getTurningSideSign(direction: FlipDirection): 1 | -1 {
    const isRtl = this.stateModel.getDirection() === 'rtl';
    if (!isRtl) {
      return direction === 'forward' ? 1 : -1;
    }
    return direction === 'forward' ? -1 : 1;
  }

  beginDrag(direction: FlipDirection, corner: CornerId): boolean {
    if (this.activeDragTurnId !== null) return false;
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
      initialProgress: 0.02,
      targetProgress: 1,
    });

    if (!turn) return false;
    this.activeDragTurnId = turn.id;
    return true;
  }

  updateDrag(progress: number, verticalBias: number, velocity: number): void {
    if (this.activeDragTurnId === null) return;
    this.sheetPool.updateDrag(this.activeDragTurnId, progress, verticalBias, velocity);
  }

  releaseDrag(velocityOverride?: number): void {
    if (this.activeDragTurnId === null) return;
    this.sheetPool.releaseDrag(this.activeDragTurnId, velocityOverride);
    this.activeDragTurnId = null;
  }

  isDragging(): boolean {
    return this.activeDragTurnId !== null;
  }

  jumpToSpread(targetSpread: number, animate = true): void {
    const current = this.stateModel.getSpreadInfo();
    const totalSpreads = current.totalSpreads;
    if (totalSpreads === 0) return;

    const clampedTarget = Math.min(totalSpreads - 1, Math.max(0, Math.round(targetSpread)));
    if (clampedTarget === current.spreadIndex && !this.sheetPool.hasActiveTurns()) {
      return;
    }

    if (!animate) {
      this.sheetPool.cancelAll();
      this.activeDragTurnId = null;
      const targetInfo = this.stateModel.getSpreadByIndex(clampedTarget);
      this.stateModel.setCurrentPage(targetInfo.canonicalPage);
      this.continuousSpread = clampedTarget;
      this.syncBookGeometry();
      this.events.onSpreadSettled?.(targetInfo);
      return;
    }

    const diff = clampedTarget - current.spreadIndex;
    if (diff === 0) return;

    const direction: FlipDirection = diff > 0 ? 'forward' : 'backward';
    const step = direction === 'forward' ? 1 : -1;
    const distance = Math.abs(diff);

    // If flipping many spreads at once, fan up to 4 sheets cleanly onto the target spread
    const maxFan = Math.min(4, distance);
    if (distance <= maxFan) {
      for (let i = 0; i < distance; i++) {
        const fromIdx = current.spreadIndex + i * step;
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
          delaySeconds: i * 0.08,
        });
      }
    } else {
      for (let i = 0; i < maxFan; i++) {
        const isLast = i === maxFan - 1;
        const sampleSpread = isLast
          ? clampedTarget - step
          : current.spreadIndex + Math.round((i / maxFan) * (distance - 1)) * step;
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
          delaySeconds: i * 0.075,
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
    const coverTurnSide = this.getCoverTurnSide(params.fromSpread, params.toSpread);
    const isHardcover = (this.materialsOptions.binding ?? 'hardcover') === 'hardcover';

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
      renderMesh: !(coverTurnSide !== null && isHardcover),
      frontPage,
      backPage,
      frontTex: this.getTexture(frontPage),
      backTex: this.getTexture(backPage),
      onProgress: (progress, curlAngle, velocity) => {
        if (!this.sheetPool.getActiveTurns().length) return;
        this.continuousSpread =
          params.fromSpread + (params.toSpread - params.fromSpread) * progress;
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
        this.continuousSpread = settledInfo.spreadIndex;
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

    this.syncRestingSpreadTextures();
    return turn;
  }

  update(dt: number): void {
    const leftY = this.stackMesh.getLeftTopY();
    const rightY = this.stackMesh.getRightTopY();

    this.sheetPool.update(dt, leftY, rightY);
    this.syncBookGeometry();

    const openFactor = this.stateModel.getOpenFactor(this.continuousSpread);
    const topY = Math.max(leftY, rightY);
    this.ribbonMesh.update(dt, topY, openFactor);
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
      // While flipping forward (LTR), the destination spread's right page sits underneath the curling sheet
      const latest = activeTurns[activeTurns.length - 1];
      if (latest) {
        const fromInfo = this.stateModel.getSpreadByIndex(latest.fromSpread);
        const toInfo = this.stateModel.getSpreadByIndex(latest.toSpread);
        if (latest.direction === 'forward') {
          leftPage =
            this.stateModel.getDirection() === 'ltr'
              ? fromInfo.physicalLeftPage
              : toInfo.physicalLeftPage;
          rightPage =
            this.stateModel.getDirection() === 'ltr'
              ? toInfo.physicalRightPage
              : fromInfo.physicalRightPage;
        } else {
          leftPage =
            this.stateModel.getDirection() === 'ltr'
              ? toInfo.physicalLeftPage
              : fromInfo.physicalLeftPage;
          rightPage =
            this.stateModel.getDirection() === 'ltr'
              ? fromInfo.physicalRightPage
              : toInfo.physicalRightPage;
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

    const openFactor = this.stateModel.getOpenFactor(this.continuousSpread);
    const totalSpreads = this.stateModel.getTotalSpreads();

    const closedSide: 'front' | 'back' | 'none' =
      !this.stateModel.getShowCover() || this.stateModel.getMode() === 'single'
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

    this.stackMesh.updateStacks(
      heights.leftHeight,
      heights.rightHeight,
      dist.leftSheets,
      dist.rightSheets,
      showLeftTop,
      showRightTop,
    );

    const isHardcover = (this.materialsOptions.binding ?? 'hardcover') === 'hardcover';
    const activeTurns = this.sheetPool.getActiveTurns();
    const hasSoftcoverFrontCurl =
      !isHardcover &&
      openFactor > 0.002 &&
      openFactor < 0.998 &&
      activeTurns.some(
        (t) => t.renderMesh && this.getCoverTurnSide(t.fromSpread, t.toSpread) === 'front',
      );
    const hasSoftcoverBackCurl =
      !isHardcover &&
      openFactor > 0.002 &&
      openFactor < 0.998 &&
      activeTurns.some(
        (t) => t.renderMesh && this.getCoverTurnSide(t.fromSpread, t.toSpread) === 'back',
      );
    this.coverMesh.setBoardVisibility(!hasSoftcoverFrontCurl, !hasSoftcoverBackCurl);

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

    const closedShift = (1 - openFactor) * (this.pageWidth * 0.5);
    let centerX = 0;

    if (mode === 'single') {
      centerX = isRtl ? -this.pageWidth * 0.5 : this.pageWidth * 0.5;
    } else if (this.stateModel.getShowCover()) {
      if (spread.isClosedFront || this.continuousSpread < 0.5) {
        centerX = (isRtl ? -1 : 1) * closedShift;
      } else if (spread.isClosedBack || this.continuousSpread > Math.max(0, spread.totalSpreads - 1.5)) {
        centerX = (isRtl ? 1 : -1) * closedShift;
      }
    }

    const overhang = this.coverMesh.getBoardOverhang();
    const totalWidth =
      mode === 'single'
        ? this.pageWidth + overhang * 2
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
      bookThickness: heights.blockThickness + this.coverMesh.getBoardThickness() * 2,
    };
  }

  getPageDimensions(): { width: number; height: number } {
    return { width: this.pageWidth, height: this.pageHeight };
  }

  getActiveStackPlaneY(): number {
    return Math.max(this.stackMesh.getLeftTopY(), this.stackMesh.getRightTopY());
  }

  dispose(): void {
    this.sheetPool.dispose();
    this.stackMesh.dispose();
    this.coverMesh.dispose();
    this.ribbonMesh.dispose();
    this.textures.clear();
  }
}
