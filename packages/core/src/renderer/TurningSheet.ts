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
  getFallbackPageTexture,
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
  delayRemaining: number;
  renderMesh: boolean;
  coverSurface?: CoverTurnSurface;
  frontPage: number | null;
  backPage: number | null;
  onProgress?: (progress: number, curlAngle: number, velocity: number) => void;
  onComplete?: (completed: boolean) => void;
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
    const fallback = getFallbackPageTexture();
    this.uniforms.uMapFront.value = front ?? fallback;
    this.uniforms.uMapBack.value = back ?? fallback;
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
    this.uniforms.uSideSign.value = sideSign;
    this.uniforms.uStackLeftY.value = stackLeftY + elevationOffset;
    this.uniforms.uStackRightY.value = stackRightY + elevationOffset;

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
    return {
      paperStiffness: physics?.paperStiffness ?? 0.45,
      damping: physics?.damping ?? 0.84,
      springFrequency: physics?.springFrequency ?? 11.5,
      gravitySag: physics?.gravitySag ?? 0.2,
      flickVelocityThreshold: physics?.flickVelocityThreshold ?? 1.4,
      maxConcurrentFlips: physics?.maxConcurrentFlips ?? 5,
      flipDurationMs: physics?.flipDurationMs ?? 650,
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
    coverSurface?: CoverTurnSurface;
    frontPage: number | null;
    backPage: number | null;
    frontTex: THREE.Texture | null;
    backTex: THREE.Texture | null;
    onProgress?: (progress: number, curlAngle: number, velocity: number) => void;
    onComplete?: (completed: boolean) => void;
  }): ActiveTurnPayload | null {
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
      delayRemaining: params.delaySeconds ?? 0,
      renderMesh,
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
    turn.spring.velocity = velocity;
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
    turn.spring.velocity = velocity;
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

  cancelAll(): void {
    while (this.activeTurns.length > 0) {
      const turn = this.activeTurns.pop();
      if (!turn) continue;
      turn.sheet.mesh.visible = false;
      turn.onComplete?.(false);
    }
  }

  refreshTextures(lookup: (pageIndex: number | null) => THREE.Texture | null): void {
    for (const turn of this.activeTurns) {
      turn.sheet.setTextures(lookup(turn.frontPage), lookup(turn.backPage));
    }
  }

  stepPhysics(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 1 / 30);

    for (let i = 0; i < this.activeTurns.length; ) {
      const turn = this.activeTurns[i];
      if (!turn) {
        i++;
        continue;
      }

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
          safeDt,
          this.physics.springFrequency,
          this.physics.damping,
        );
        turn.spring = res.state;
        finished = res.settled;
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
      const curlAngle = computeCurlFromDrag(
        clampedProgress,
        turn.verticalBias,
        this.physics.paperStiffness,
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
    for (let visIdx = 0; visIdx < visCount; visIdx++) {
      const turn = visibleTurns[visIdx]!;
      turn.sheet.mesh.visible = true;
      const clampedProgress = Math.min(1, Math.max(0, turn.spring.position));
      const layerOrder =
        (visCount - 1 - visIdx) * (1 - clampedProgress) + visIdx * clampedProgress;
      const elevationOffset = 0.0048 + layerOrder * 0.0025;
      turn.sheet.applyCurl(
        clampedProgress,
        turn.verticalBias,
        this.physics.paperStiffness,
        this.physics.gravitySag,
        turn.sideSign,
        stackLeftY,
        stackRightY,
        elevationOffset,
        turn.settlePulse,
        turn.coverSurface,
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
