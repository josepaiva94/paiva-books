import * as THREE from 'three';
import type { PaperMaterialOptions } from '../types/materials';
import type { PhysicsOptions } from '../types/options';
import {
  computeCurlFromDrag,
  shouldCommitFlip,
  stepSpringDamper,
  type SpringState,
} from './curlMath';
import {
  createPageCurlDepthMaterial,
  createPageCurlMaterial,
  createPageCurlUniforms,
  createSheetUnitGeometry,
  setPageMaps,
  type PageCurlUniforms,
} from './shaders/pageCurl.glsl';

export interface CoverTurnSurface {
  coverFace: -1 | 0 | 1;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  metalness: number;
  specularIntensity: number;
}

export interface ActiveTurnPayload {
  id: number;
  sheet: TurningSheet;
  pageIndex: number;
  fromSpread: number;
  toSpread: number;
  direction: 'forward' | 'backward';
  sideSign: 1 | -1;
  verticalBias: number;
  mode: 'drag' | 'spring';
  targetProgress: 0 | 1;
  spring: SpringState;
  settlePulse: number;
  settleVelocity: number;
  settleTriggered?: boolean;
  stiffnessOverride?: number;
  delayRemaining: number;
  renderMesh: boolean;
  singlePage: boolean;
  coverSurface?: CoverTurnSurface;
  frontPage: number | null;
  backPage: number | null;
  onProgress?: (progress: number, curlAngle: number, velocity: number) => void;
  onComplete?: (completed: boolean) => void;
}

// A single-page reader shows just the near half of the arc. Always use
// logical 0..1 travel for gestures, spring targets and event progress.
function arcProgress(turn: ActiveTurnPayload, progress: number): number {
  if (!turn.singlePage) return progress;
  const forward = turn.direction === 'forward';
  const travel = forward ? progress : 1 - progress;
  // A board projects to cos(angle) page widths. A paper corner folds
  // before the hinge rotates, so ease just the initial lift into the curl.
  const phase = turn.stiffnessOverride === 1
    ? Math.acos(1 - travel) / Math.PI
    : travel * (1 + (1 - travel) ** 3) / 2;
  return forward ? phase : 1 - phase;
}

export class TurningSheet {
  readonly mesh: THREE.Mesh;
  readonly uniforms: PageCurlUniforms;
  private readonly rightGeometry: THREE.PlaneGeometry;
  private readonly leftGeometry: THREE.PlaneGeometry;
  private readonly material: THREE.MeshPhysicalMaterial;
  private readonly depthMaterial: THREE.MeshDepthMaterial;
  private basePaperRoughness = 0.82;

  constructor(
    rightGeometry: THREE.PlaneGeometry,
    leftGeometry: THREE.PlaneGeometry,
    pageWidth: number,
    pageHeight: number,
    paperOptions?: PaperMaterialOptions,
  ) {
    this.rightGeometry = rightGeometry;
    this.leftGeometry = leftGeometry;
    this.uniforms = createPageCurlUniforms(pageWidth, pageHeight);
    this.material = createPageCurlMaterial(this.uniforms, {
      roughness: paperOptions?.roughness ?? 0.82,
    });
    this.depthMaterial = createPageCurlDepthMaterial(this.uniforms);

    this.mesh = new THREE.Mesh(this.rightGeometry, this.material);
    this.mesh.customDepthMaterial = this.depthMaterial;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;

    this.applyPaperOptions(paperOptions);
  }

  setGeometryForSide(sideSign: 1 | -1): void {
    const next = sideSign >= 0 ? this.rightGeometry : this.leftGeometry;
    if (this.mesh.geometry !== next) {
      this.mesh.geometry = next;
    }
  }

  setDimensions(pageWidth: number, pageHeight: number): void {
    this.uniforms.uPageWidth.value = pageWidth;
    this.uniforms.uPageHeight.value = pageHeight;
  }

  setTextures(front: THREE.Texture | null, back: THREE.Texture | null): void {
    setPageMaps(this.uniforms, front, back);
  }

  applyPaperOptions(paperOptions?: PaperMaterialOptions): void {
    this.uniforms.uPaperTint.value.set(paperOptions?.tint ?? '#fcfaf5');
    this.uniforms.uGrainIntensity.value = paperOptions?.grainIntensity ?? 0.15;
    this.uniforms.uGutterAO.value = paperOptions?.gutterAOIntensity ?? 0.35;
    if (paperOptions?.roughness !== undefined) {
      this.basePaperRoughness = paperOptions.roughness;
    } else if (paperOptions?.finish !== undefined) {
      this.basePaperRoughness =
        paperOptions.finish === 'glossy'
          ? 0.28
          : paperOptions.finish === 'satin'
            ? 0.52
            : paperOptions.finish === 'uncoated'
              ? 0.92
              : 0.82;
    } else {
      this.basePaperRoughness = 0.82;
    }
    this.uniforms.uPaperRoughness.value = this.basePaperRoughness;
    if (this.uniforms.uCoverFace.value === 0) {
      this.material.roughness = this.basePaperRoughness;
    }
  }

  applyCurl(
    progress: number,
    verticalBias: number,
    stiffness: number,
    gravitySag: number,
    sideSign: 1 | -1,
    stackLeftY: number,
    stackRightY: number,
    elevationOffset: number,
    settlePulse: number,
    coverSurface?: CoverTurnSurface,
    singlePage = false,
  ): number {
    this.setGeometryForSide(sideSign);
    if (coverSurface && coverSurface.coverFace !== 0) {
      this.uniforms.uCoverFace.value = coverSurface.coverFace;
      this.uniforms.uPaperRoughness.value = this.basePaperRoughness;
      this.material.roughness = coverSurface.roughness;
      this.material.clearcoat = coverSurface.clearcoat;
      this.material.clearcoatRoughness = coverSurface.clearcoatRoughness;
      this.material.metalness = coverSurface.metalness;
      this.material.specularIntensity = coverSurface.specularIntensity;
    } else {
      this.uniforms.uCoverFace.value = 0;
      this.material.roughness = this.basePaperRoughness;
      this.material.clearcoat = 0;
      this.material.clearcoatRoughness = 0.5;
      this.material.metalness = 0.02;
      this.material.specularIntensity = 0.25;
    }
    const pageWidth = this.uniforms.uPageWidth.value;
    const pageHeight = this.uniforms.uPageHeight.value;
    const curl = computeCurlFromDrag(
      progress,
      verticalBias,
      stiffness,
      pageHeight,
      settlePulse,
      pageWidth,
    );

    this.uniforms.uSpineRotation.value = curl.spineRotation;
    this.uniforms.uConeAngle.value = curl.coneAngle;
    this.uniforms.uApexZ.value = curl.apexZ;
    this.uniforms.uStiffness.value = stiffness;
    this.uniforms.uGravitySag.value = gravitySag * 0.15;
    this.uniforms.uGutterHeight.value = singlePage ? (coverSurface ? 0 : 0.006) : 0.015;
    this.uniforms.uSideSign.value = sideSign;
    const stack = Math.max(stackLeftY, stackRightY);
    this.uniforms.uStackLeftY.value = (singlePage ? stack : stackLeftY) + elevationOffset;
    this.uniforms.uStackRightY.value = (singlePage ? stack : stackRightY) + elevationOffset;

    return curl.spineRotation;
  }

  dispose(): void {
    this.material.dispose();
    this.depthMaterial.dispose();
  }
}

export class TurningSheetPool {
  readonly group = new THREE.Group();

  private readonly rightGeometry: THREE.PlaneGeometry;
  private readonly leftGeometry: THREE.PlaneGeometry;
  private readonly sheets: TurningSheet[] = [];
  private readonly activeTurns: ActiveTurnPayload[] = [];
  private hoverState: {
    sheet: TurningSheet;
    direction: 'forward' | 'backward';
    toSpread: number;
    sideSign: 1 | -1;
    verticalBias: number;
    progress: number;
    target: number;
    frontPage: number | null;
    backPage: number | null;
  } | null = null;
  private nextTurnId = 1;

  private pageWidth: number;
  private pageHeight: number;
  private physics: Required<PhysicsOptions>;

  constructor(
    pageWidth: number,
    pageHeight: number,
    physics?: PhysicsOptions,
    paperOptions?: PaperMaterialOptions,
  ) {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.physics = this.resolvePhysics(physics);
    this.rightGeometry = createSheetUnitGeometry(48, 32, false);
    this.leftGeometry = createSheetUnitGeometry(48, 32, true);

    const poolSize = Math.max(1, Math.min(8, this.physics.maxConcurrentFlips));
    for (let i = 0; i < poolSize; i++) {
      const sheet = new TurningSheet(
        this.rightGeometry,
        this.leftGeometry,
        pageWidth,
        pageHeight,
        paperOptions,
      );
      this.sheets.push(sheet);
      this.group.add(sheet.mesh);
    }
  }

  private resolvePhysics(physics?: PhysicsOptions): Required<PhysicsOptions> {
    const flipDurationMs = physics?.flipDurationMs ?? 650;
    const derivedFrequency =
      physics?.springFrequency ??
      (physics?.flipDurationMs !== undefined
        ? Math.min(24, Math.max(5, 7500 / Math.max(150, flipDurationMs)))
        : 11.5);
    return {
      paperStiffness: physics?.paperStiffness ?? 0.45,
      damping: physics?.damping ?? 0.84,
      springFrequency: derivedFrequency,
      gravitySag: physics?.gravitySag ?? 0.2,
      flickVelocityThreshold: physics?.flickVelocityThreshold ?? 1.4,
      maxConcurrentFlips: physics?.maxConcurrentFlips ?? 5,
      flipDurationMs,
    };
  }

  setPhysics(physics?: PhysicsOptions): void {
    this.physics = this.resolvePhysics(physics);
  }

  setDimensions(pageWidth: number, pageHeight: number): void {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    for (const sheet of this.sheets) {
      sheet.setDimensions(pageWidth, pageHeight);
    }
  }

  applyPaperOptions(paperOptions?: PaperMaterialOptions): void {
    for (const sheet of this.sheets) {
      sheet.applyPaperOptions(paperOptions);
    }
  }

  getActiveTurns(): readonly ActiveTurnPayload[] {
    return this.activeTurns;
  }

  hasActiveTurns(): boolean {
    return this.activeTurns.length > 0;
  }

  isAnimating(): boolean {
    if (this.activeTurns.length > 0) return true;
    if (this.hoverState) {
      return Math.abs(this.hoverState.target - this.hoverState.progress) > 1e-4;
    }
    return false;
  }

  getVisibleHoverPeel(): { direction: 'forward' | 'backward'; toSpread: number } | null {
    if (this.activeTurns.length === 0 && this.hoverState && this.hoverState.progress > 0.0015) {
      return {
        direction: this.hoverState.direction,
        toSpread: this.hoverState.toSpread,
      };
    }
    return null;
  }

  setHoverPeel(
    params: {
      direction: 'forward' | 'backward';
      toSpread: number;
      sideSign: 1 | -1;
      verticalBias: number;
      frontPage: number | null;
      backPage: number | null;
      frontTex: THREE.Texture | null;
      backTex: THREE.Texture | null;
    } | null,
  ): void {
    if (this.activeTurns.length > 0) {
      this.clearHoverPeel();
      return;
    }
    if (!params) {
      if (this.hoverState) {
        this.hoverState.target = 0;
      }
      return;
    }
    if (!this.hoverState) {
      const sheet = this.acquireSheet();
      if (!sheet) return;
      sheet.setTextures(params.frontTex, params.backTex);
      this.hoverState = {
        sheet,
        direction: params.direction,
        toSpread: params.toSpread,
        sideSign: params.sideSign,
        verticalBias: params.verticalBias,
        progress: 0,
        target: 0.015,
        frontPage: params.frontPage,
        backPage: params.backPage,
      };
    } else {
      this.hoverState.direction = params.direction;
      this.hoverState.toSpread = params.toSpread;
      this.hoverState.sideSign = params.sideSign;
      this.hoverState.verticalBias = params.verticalBias;
      this.hoverState.frontPage = params.frontPage;
      this.hoverState.backPage = params.backPage;
      this.hoverState.target = 0.015;
      this.hoverState.sheet.setTextures(params.frontTex, params.backTex);
    }
  }

  clearHoverPeel(): void {
    if (!this.hoverState) return;
    this.hoverState.sheet.mesh.visible = false;
    this.hoverState = null;
  }

  private acquireSheet(): TurningSheet | null {
    const used = new Set(this.activeTurns.map((t) => t.sheet));
    for (const sheet of this.sheets) {
      if (!used.has(sheet)) return sheet;
    }
    return null;
  }

  startTurn(params: {
    pageIndex: number;
    fromSpread: number;
    toSpread: number;
    direction: 'forward' | 'backward';
    sideSign: 1 | -1;
    verticalBias: number;
    mode: 'drag' | 'spring';
    initialProgress?: number;
    targetProgress?: 0 | 1;
    delaySeconds?: number;
    renderMesh?: boolean;
    singlePage?: boolean;
    coverSurface?: CoverTurnSurface;
    stiffnessOverride?: number;
    frontPage: number | null;
    backPage: number | null;
    frontTex: THREE.Texture | null;
    backTex: THREE.Texture | null;
    onProgress?: (progress: number, curlAngle: number, velocity: number) => void;
    onComplete?: (completed: boolean) => void;
  }): ActiveTurnPayload | null {
    this.clearHoverPeel();
    let sheet = this.acquireSheet();
    if (!sheet && this.activeTurns.length > 0) {
      // Recycle the oldest completed-near or earliest turn when queue overflows
      const oldest = this.activeTurns.shift();
      if (oldest) {
        oldest.sheet.mesh.visible = false;
        oldest.onComplete?.(oldest.targetProgress === 1);
        sheet = oldest.sheet;
      }
    }
    if (!sheet) return null;

    const progress = params.initialProgress ?? 0;
    const renderMesh = params.renderMesh ?? true;
    sheet.setTextures(params.frontTex, params.backTex);
    // Keep mesh hidden until syncVisuals initializes frame-0 uniforms cleanly
    sheet.mesh.visible = false;

    const payload: ActiveTurnPayload = {
      id: this.nextTurnId++,
      sheet,
      pageIndex: params.pageIndex,
      fromSpread: params.fromSpread,
      toSpread: params.toSpread,
      direction: params.direction,
      sideSign: params.sideSign,
      verticalBias: params.verticalBias,
      mode: params.mode,
      targetProgress: params.targetProgress ?? 1,
      spring: { position: progress, velocity: 0 },
      settlePulse: 0,
      settleVelocity: 0,
      settleTriggered: false,
      stiffnessOverride: params.stiffnessOverride,
      delayRemaining: params.delaySeconds ?? 0,
      renderMesh,
      singlePage: params.singlePage ?? false,
      coverSurface: params.coverSurface,
      frontPage: params.frontPage,
      backPage: params.backPage,
      onProgress: params.onProgress,
      onComplete: params.onComplete,
    };

    this.activeTurns.push(payload);
    return payload;
  }

  updateDrag(
    turnId: number,
    progress: number,
    verticalBias: number,
    velocity: number,
  ): void {
    const turn = this.activeTurns.find((t) => t.id === turnId);
    if (!turn) return;
    turn.mode = 'drag';
    turn.spring.position = Math.min(1, Math.max(0, progress));
    turn.spring.velocity = Math.max(-5, Math.min(5, velocity));
    turn.verticalBias = verticalBias;
  }

  releaseDrag(turnId: number, velocityOverride?: number): boolean {
    const turn = this.activeTurns.find((t) => t.id === turnId);
    if (!turn) return false;
    const velocity = velocityOverride ?? turn.spring.velocity;
    const commit = shouldCommitFlip(
      turn.spring.position,
      velocity,
      this.physics.flickVelocityThreshold,
    );
    turn.mode = 'spring';
    turn.spring.velocity = Math.max(-5, Math.min(5, velocity));
    turn.targetProgress = commit ? 1 : 0;
    return commit;
  }

  reverseTurn(turnId: number, targetProgress: 0 | 1): boolean {
    const turn = this.activeTurns.find((t) => t.id === turnId);
    if (!turn) return false;
    turn.mode = 'spring';
    turn.targetProgress = targetProgress;
    return true;
  }

  completeAllImmediately(): void {
    while (this.activeTurns.length > 0) {
      const turn = this.activeTurns.shift();
      if (!turn) continue;
      turn.sheet.mesh.visible = false;
      turn.onComplete?.(turn.targetProgress === 1);
    }
  }

  cancelAll(): ActiveTurnPayload[] {
    this.clearHoverPeel();
    const cancelled = this.activeTurns.splice(0);
    for (const turn of cancelled) turn.sheet.mesh.visible = false;
    return cancelled;
  }

  refreshTextures(lookup: (pageIndex: number | null) => THREE.Texture | null): void {
    for (const turn of this.activeTurns) {
      turn.sheet.setTextures(lookup(turn.frontPage), lookup(turn.backPage));
    }
    if (this.hoverState) {
      this.hoverState.sheet.setTextures(
        lookup(this.hoverState.frontPage),
        lookup(this.hoverState.backPage),
      );
    }
  }

  stepPhysics(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);

    if (this.activeTurns.length === 0 && this.hoverState) {
      const diff = this.hoverState.target - this.hoverState.progress;
      if (Math.abs(diff) <= 1e-4) {
        this.hoverState.progress = this.hoverState.target;
        if (this.hoverState.target === 0) {
          this.clearHoverPeel();
        }
      } else {
        const factor = 1 - Math.exp(-14 * safeDt);
        this.hoverState.progress += diff * factor;
        if (this.hoverState.target === 0 && this.hoverState.progress < 0.0015) {
          this.clearHoverPeel();
        } else if (Math.abs(this.hoverState.target - this.hoverState.progress) <= 1e-4) {
          this.hoverState.progress = this.hoverState.target;
        }
      }
    } else if (this.activeTurns.length > 0 && this.hoverState) {
      this.clearHoverPeel();
    }

    for (let i = 0; i < this.activeTurns.length; ) {
      const turn = this.activeTurns[i];
      if (!turn) {
        i++;
        continue;
      }

      const elapsed = safeDt - turn.delayRemaining;
      if (turn.delayRemaining > 0) {
        turn.delayRemaining = Math.max(0, turn.delayRemaining - safeDt);
        if (turn.delayRemaining > 0) {
          i++;
          continue;
        }
      }

      let finished = false;
      if (turn.mode === 'spring') {
        const res = stepSpringDamper(
          turn.spring,
          turn.targetProgress,
          elapsed,
          this.physics.springFrequency,
          this.physics.damping,
        );
        turn.spring = res.state;
        finished = res.settled || (turn.targetProgress === 1 ? res.state.position >= 1 : res.state.position <= 0);
        if (!turn.settleTriggered && turn.targetProgress === 1 && turn.spring.position >= 0.9) {
          turn.settleTriggered = true;
          turn.settleVelocity = Math.min(0.42, Math.abs(turn.spring.velocity) * 0.08);
        }
      }

      // Micro-settle pulse decays naturally when approaching target
      if (turn.settlePulse !== 0 || turn.settleVelocity !== 0) {
        const settleRes = stepSpringDamper(
          { position: turn.settlePulse, velocity: turn.settleVelocity },
          0,
          safeDt,
          18,
          0.75,
        );
        turn.settlePulse = settleRes.state.position;
        turn.settleVelocity = settleRes.state.velocity;
      }

      const clampedProgress = Math.min(1, Math.max(0, turn.spring.position));
      const stiffness = turn.stiffnessOverride ?? this.physics.paperStiffness;
      const curlAngle = computeCurlFromDrag(
        arcProgress(turn, clampedProgress),
        turn.verticalBias,
        stiffness,
        this.pageHeight,
        turn.settlePulse,
        this.pageWidth,
      ).spineRotation;

      turn.onProgress?.(clampedProgress, curlAngle, turn.spring.velocity);

      if (finished) {
        this.activeTurns.splice(i, 1);
        turn.sheet.mesh.visible = false;
        turn.onComplete?.(turn.targetProgress === 1);
      } else {
        i++;
      }
    }
  }

  syncVisuals(stackLeftY: number, stackRightY: number): void {
    const visibleTurns: ActiveTurnPayload[] = [];
    for (const turn of this.activeTurns) {
      if (!turn.renderMesh || turn.delayRemaining > 0) {
        turn.sheet.mesh.visible = false;
      } else {
        visibleTurns.push(turn);
      }
    }

    const visCount = visibleTurns.length;
    if (visCount === 0 && this.hoverState && this.hoverState.progress > 0.0015) {
      this.hoverState.sheet.mesh.visible = true;
      this.hoverState.sheet.applyCurl(
        this.hoverState.progress,
        this.hoverState.verticalBias,
        this.physics.paperStiffness,
        0,
        this.hoverState.sideSign,
        stackLeftY,
        stackRightY,
        0.0028,
        0,
      );
      return;
    }

    for (let visIdx = 0; visIdx < visCount; visIdx++) {
      const turn = visibleTurns[visIdx]!;
      turn.sheet.mesh.visible = true;
      const clampedProgress = Math.min(1, Math.max(0, turn.spring.position));
      const layerOrder =
        (visCount - 1 - visIdx) * (1 - clampedProgress) + visIdx * clampedProgress;
      const elevationOffset = 0.0048 + layerOrder * 0.0025;
      turn.sheet.applyCurl(
        arcProgress(turn, clampedProgress),
        turn.verticalBias,
        turn.stiffnessOverride ?? this.physics.paperStiffness,
        this.physics.gravitySag,
        turn.sideSign,
        stackLeftY,
        stackRightY,
        elevationOffset,
        turn.settlePulse,
        turn.coverSurface,
        turn.singlePage,
      );
    }
  }

  update(dt: number, stackLeftY: number, stackRightY: number): void {
    this.stepPhysics(dt);
    this.syncVisuals(stackLeftY, stackRightY);
  }

  dispose(): void {
    this.cancelAll();
    for (const sheet of this.sheets) {
      sheet.dispose();
    }
    this.rightGeometry.dispose();
    this.leftGeometry.dispose();
  }
}
