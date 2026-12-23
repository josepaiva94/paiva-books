import * as THREE from 'three';
import type { ResolvedPaivaBookTheme } from '../types/theme';
import type { BookFramingMetrics } from './BookRig';
import { smoothstep } from './curlMath';
import { createDeskSurfaceTexture, loadTextureInput } from './ProceduralMaps';

// Shadow maps miss very small gaps at the desk. Blend a tight contact line
// and a wider penumbra under each resting board, fading as the hinge lifts.
function createContactShadow() {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      board: { value: new THREE.Vector2() },
      weight: { value: new THREE.Vector2() },
    },
    vertexShader: `
      varying vec2 desk;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        desk = world.xz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      varying vec2 desk;
      uniform vec2 board;
      uniform vec2 weight;
      float shadow(vec2 point) {
        vec2 d = abs(point) - board;
        float contact = length(max(d, 0.0));
        float penumbra = length(max(abs(point - vec2(0.014, 0.028)) - board, 0.0));
        return 0.54 * exp(-contact * 62.0) + 0.38 * exp(-penumbra * 19.0);
      }
      void main() {
        vec2 offset = vec2(board.x, 0.0);
        float alpha = max(weight.x * shadow(desk + offset), weight.y * shadow(desk - offset));
        gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'bookContactShadow';
  mesh.position.y = -0.001;
  return mesh;
}

export class LightingRig {
  readonly group = new THREE.Group();
  private readonly contactShadow = createContactShadow();

  private readonly ambientLight: THREE.AmbientLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly counterFillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;

  private readonly groundGeometry: THREE.PlaneGeometry;
  private readonly shadowMaterial: THREE.ShadowMaterial;
  private readonly deskMaterial: THREE.MeshStandardMaterial;
  private readonly groundMesh: THREE.Mesh;
  private deskTexture: THREE.Texture | null = null;
  private readonly onTextureLoaded?: () => void;

  constructor(resolvedTheme: ResolvedPaivaBookTheme, onTextureLoaded?: () => void) {
    this.onTextureLoaded = onTextureLoaded;
    this.ambientLight = new THREE.AmbientLight('#ffffff', 0.55);

    this.keyLight = new THREE.DirectionalLight('#fffdf8', 1.35);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 14;
    this.keyLight.shadow.camera.left = -2.2;
    this.keyLight.shadow.camera.right = 2.2;
    this.keyLight.shadow.camera.top = 2.2;
    this.keyLight.shadow.camera.bottom = -2.2;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.015;

    this.fillLight = new THREE.DirectionalLight('#dbeafe', 0.45);
    this.fillLight.position.set(-2.8, 3.2, 1.8);

    this.counterFillLight = new THREE.DirectionalLight('#dbeafe', 0.24);
    this.counterFillLight.position.set(2.8, 3.2, 1.8);
    this.counterFillLight.castShadow = false;

    this.rimLight = new THREE.DirectionalLight('#ffffff', 0.35);
    this.rimLight.position.set(0.0, 3.6, -2.8);

    this.groundGeometry = new THREE.PlaneGeometry(24, 24);
    this.groundGeometry.rotateX(-Math.PI / 2);

    this.shadowMaterial = new THREE.ShadowMaterial({ opacity: 0.22 });
    this.deskMaterial = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.78,
      metalness: 0.04,
    });

    this.groundMesh = new THREE.Mesh(this.groundGeometry, this.shadowMaterial);
    this.groundMesh.position.y = -0.002;
    this.groundMesh.receiveShadow = true;

    this.group.add(
      this.ambientLight,
      this.keyLight,
      this.fillLight,
      this.counterFillLight,
      this.rimLight,
      this.groundMesh,
      this.contactShadow,
    );

    this.applyTheme(resolvedTheme);
  }

  applyTheme(theme: ResolvedPaivaBookTheme): void {
    const rig = theme.lighting;

    this.ambientLight.color.set(rig.ambientColor);
    this.ambientLight.intensity = rig.ambientIntensity;

    this.keyLight.color.set(rig.keyLightColor);
    this.keyLight.intensity = rig.keyLightIntensity;
    this.keyLight.position.set(...rig.keyLightPosition);
    this.keyLight.castShadow = rig.castShadows;
    this.contactShadow.visible = rig.castShadows;
    this.keyLight.shadow.radius = 1 + rig.shadowSoftness * 3.5;

    this.fillLight.color.set(rig.fillLightColor);
    this.fillLight.intensity = rig.fillLightIntensity;

    this.counterFillLight.color.set(rig.fillLightColor);
    this.counterFillLight.intensity = rig.fillLightIntensity * 0.52;

    this.rimLight.color.set(rig.rimLightColor);
    this.rimLight.intensity = rig.rimLightIntensity;

    this.deskTexture?.dispose();
    this.deskTexture = null;

    if (theme.backdrop.type === 'desk') {
      const tex = theme.backdrop.texture
        ? loadTextureInput(theme.backdrop.texture, true, () => this.onTextureLoaded?.())
        : createDeskSurfaceTexture(theme.backdrop.surface, theme.backdrop.tint);
      this.deskTexture = tex;
      this.deskMaterial.map = tex;
      this.deskMaterial.color.set(tex ? '#ffffff' : (theme.backdrop.tint ?? '#7c5534'));
      this.deskMaterial.needsUpdate = true;
      this.groundMesh.material = this.deskMaterial;
    } else {
      this.shadowMaterial.opacity = theme.preset === 'dark' ? 0.36 : 0.22;
      this.groundMesh.material = this.shadowMaterial;
    }
  }

  get castShadows(): boolean {
    return this.keyLight.castShadow;
  }

  updateContactShadow(metrics: BookFramingMetrics): void {
    const { pageWidth, pageHeight, boardOverhang, centerX, openFactor } = metrics;
    const width = pageWidth + boardOverhang;
    const height = pageHeight + boardOverhang * 2;
    const { board, weight } = this.contactShadow.material.uniforms;
    board!.value.set(width / 2, height / 2);
    const proximity = smoothstep(0.8, 1, openFactor);
    weight!.value.set(centerX > 0 ? proximity : 1, centerX < 0 ? proximity : 1);
    this.contactShadow.scale.set(width * 2 + 0.6, 1, height + 0.6);
  }

  fitShadowFrustum(pageWidth: number, pageHeight: number): void {
    const halfSpan = Math.max(2.2, Math.max(pageWidth * 1.45, pageHeight * 0.95) + 0.6);
    this.keyLight.shadow.camera.left = -halfSpan;
    this.keyLight.shadow.camera.right = halfSpan;
    this.keyLight.shadow.camera.top = halfSpan;
    this.keyLight.shadow.camera.bottom = -halfSpan;
    this.keyLight.shadow.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.keyLight.shadow.dispose();
    this.contactShadow.geometry.dispose();
    this.contactShadow.material.dispose();
    this.deskTexture?.dispose();
    this.deskTexture = null;
    this.groundGeometry.dispose();
    this.shadowMaterial.dispose();
    this.deskMaterial.dispose();
  }
}
