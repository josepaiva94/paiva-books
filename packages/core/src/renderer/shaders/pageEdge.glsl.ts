import * as THREE from 'three';
import type { PageEdgeOptions } from '../../types/materials';
import { GUTTER_GLSL } from './pageCurl.glsl';

export interface PageEdgeUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uSheetCount: THREE.IUniform<number>;
  uStriationIntensity: THREE.IUniform<number>;
  uEdgeMode: THREE.IUniform<number>; // 0 = natural, 1 = sprayed, 2 = gilded
  uEdgeColor: THREE.IUniform<THREE.Color>;
  uGutterHeight: THREE.IUniform<number>;
  uSideSign: THREE.IUniform<number>;
  uBlockHeight: THREE.IUniform<number>;
  uFan: THREE.IUniform<THREE.Vector2>;
}

export interface PageEdgeMaterialHandle {
  material: THREE.MeshStandardMaterial;
  uniforms: PageEdgeUniforms;
  update(options?: PageEdgeOptions, sheetCount?: number): void;
}

export function createPageEdgeMaterial(
  options?: PageEdgeOptions,
  initialSheetCount = 24,
  sideSign: 1 | -1 = 1,
): PageEdgeMaterialHandle {
  const style = options?.style ?? 'natural';
  const edgeMode = style === 'gilded' ? 2 : style === 'sprayed' ? 1 : 0;
  const defaultColor =
    style === 'gilded' ? '#d4af37' : style === 'sprayed' ? '#3b82f6' : '#f2ede2';

  const uniforms: PageEdgeUniforms = {
    uSheetCount: { value: Math.max(1, initialSheetCount) },
    uStriationIntensity: { value: options?.striationIntensity ?? 0.45 },
    uEdgeMode: { value: edgeMode },
    uEdgeColor: { value: new THREE.Color(options?.color ?? defaultColor) },
    uGutterHeight: { value: 0 },
    uSideSign: { value: sideSign },
    uBlockHeight: { value: 0.04 },
    uFan: { value: new THREE.Vector2() },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: options?.roughness ?? (style === 'gilded' ? 0.24 : 0.85),
    metalness: options?.metalness ?? (style === 'gilded' ? 0.88 : 0.03),
  });

  material.customProgramCacheKey = () => 'paiva-page-edge-v4';

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        ${GUTTER_GLSL}
        uniform float uGutterHeight;
        uniform float uSideSign;
        uniform float uBlockHeight;
        uniform vec2 uFan;
        varying vec2 vEdgeUv;
        `,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        #include <beginnormal_vertex>
        objectNormal.y += dot(abs(normal.xz), uFan);
        `,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vEdgeUv = uv;
        float edgeU = clamp(position.x * uSideSign + 0.5, 0.0, 1.0);
        if (position.y < 0.0) {
          transformed.xz += vec2(uSideSign * edgeU, sign(position.z)) * uFan;
        }
        if (position.y > 0.0 && uGutterHeight > 0.0) {
          float yGutter = paivaGutter(edgeU, uGutterHeight);
          transformed.y += yGutter / max(uBlockHeight, 0.001);
        }
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uSheetCount;
        uniform float uStriationIntensity;
        uniform float uEdgeMode;
        uniform vec3 uEdgeColor;
        varying vec2 vEdgeUv;
        `,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float layer = vEdgeUv.y * max(uSheetCount, 2.0);
        float detail = 1.0 - smoothstep(0.35, 0.85, fwidth(layer));
        float striation = 0.5 + 0.5 * detail * sin(layer * 6.2831853);
        float microJitter = detail * fract(sin(floor(layer) * 91.7) * 43758.5453);
        float bevel = smoothstep(0.0, 0.08, vEdgeUv.y) * (1.0 - smoothstep(0.92, 1.0, vEdgeUv.y));
        float edgeShade = 1.0 - uStriationIntensity * (0.14 * striation + 0.08 * microJitter) - (1.0 - bevel) * 0.14;
        if (uEdgeMode > 1.5) {
          // Gilded foil edge with subtle metallic sheen variation across layers
          diffuseColor.rgb *= uEdgeColor * edgeShade * (0.84 + 0.32 * striation);
        } else {
          // Natural paper or sprayed pigment
          diffuseColor.rgb *= uEdgeColor * edgeShade;
        }
        `,
      );
  };

  return {
    material,
    uniforms,
    update(nextOptions?: PageEdgeOptions, nextSheetCount?: number) {
      if (nextSheetCount !== undefined) {
        uniforms.uSheetCount.value = Math.max(1, nextSheetCount);
      }
      if (!nextOptions) return;
      const nextStyle = nextOptions.style ?? 'natural';
      uniforms.uEdgeMode.value = nextStyle === 'gilded' ? 2 : nextStyle === 'sprayed' ? 1 : 0;
      const fallbackHex =
        nextStyle === 'gilded' ? '#d4af37' : nextStyle === 'sprayed' ? '#3b82f6' : '#f2ede2';
      uniforms.uEdgeColor.value.set(nextOptions.color ?? fallbackHex);
      if (nextOptions.striationIntensity !== undefined) {
        uniforms.uStriationIntensity.value = nextOptions.striationIntensity;
      }
      material.roughness =
        nextOptions.roughness ?? (nextStyle === 'gilded' ? 0.24 : 0.85);
      material.metalness =
        nextOptions.metalness ?? (nextStyle === 'gilded' ? 0.88 : 0.03);
      material.needsUpdate = true;
    },
  };
}
