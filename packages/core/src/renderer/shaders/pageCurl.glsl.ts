import * as THREE from 'three';

export interface PageCurlUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uPageWidth: THREE.IUniform<number>;
  uPageHeight: THREE.IUniform<number>;
  uSpineRotation: THREE.IUniform<number>;
  uConeAngle: THREE.IUniform<number>;
  uApexZ: THREE.IUniform<number>;
  uGutterHeight: THREE.IUniform<number>;
  uGravitySag: THREE.IUniform<number>;
  uStiffness: THREE.IUniform<number>;
  uSideSign: THREE.IUniform<number>;
  uStackLeftY: THREE.IUniform<number>;
  uStackRightY: THREE.IUniform<number>;
  uMapFront: THREE.IUniform<THREE.Texture>;
  uMapBack: THREE.IUniform<THREE.Texture>;
  uFrontTransform: THREE.IUniform<THREE.Matrix3>;
  uBackTransform: THREE.IUniform<THREE.Matrix3>;
  uPaperTint: THREE.IUniform<THREE.Color>;
  uGrainIntensity: THREE.IUniform<number>;
  uGutterAO: THREE.IUniform<number>;
  uCoverFace: THREE.IUniform<number>;
  uPaperRoughness: THREE.IUniform<number>;
}

let fallbackWhiteTexture: THREE.DataTexture | null = null;

export function getFallbackPageTexture(): THREE.DataTexture {
  if (!fallbackWhiteTexture) {
    const data = new Uint8Array([252, 250, 245, 255]);
    fallbackWhiteTexture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    fallbackWhiteTexture.colorSpace = THREE.SRGBColorSpace;
    fallbackWhiteTexture.needsUpdate = true;
  }
  return fallbackWhiteTexture;
}

/** Match the texture transforms Three.js applies to the covers' built-in maps. */
export function setPageMaps(
  uniforms: PageCurlUniforms,
  front: THREE.Texture | null,
  back: THREE.Texture | null = null,
): void {
  uniforms.uMapFront.value = front ?? getFallbackPageTexture();
  uniforms.uMapBack.value = back ?? getFallbackPageTexture();
  uniforms.uFrontTransform.value = uniforms.uMapFront.value.matrix;
  uniforms.uBackTransform.value = uniforms.uMapBack.value.matrix;
}

export function createSheetUnitGeometry(
  segX = 24,
  segZ = 8,
  flipWinding = false,
): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(1, 1, segX, segZ);
  geom.rotateX(-Math.PI / 2);
  geom.translate(0.5, 0, 0);
  if (flipWinding && geom.index) {
    const arr = geom.index.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1]!;
      arr[i + 1] = arr[i + 2]!;
      arr[i + 2] = tmp;
    }
    geom.index.needsUpdate = true;
  }
  return geom;
}

export function createPageCurlUniforms(
  pageWidth: number,
  pageHeight: number,
): PageCurlUniforms {
  const fallback = getFallbackPageTexture();
  return {
    uPageWidth: { value: pageWidth },
    uPageHeight: { value: pageHeight },
    uSpineRotation: { value: 0 },
    uConeAngle: { value: Math.PI / 2 },
    uApexZ: { value: -25 * pageHeight },
    uGutterHeight: { value: 0.015 },
    uGravitySag: { value: 0.025 },
    uStiffness: { value: 0.45 },
    uSideSign: { value: 1 },
    uStackLeftY: { value: 0 },
    uStackRightY: { value: 0 },
    uMapFront: { value: fallback },
    uMapBack: { value: fallback },
    uFrontTransform: { value: fallback.matrix },
    uBackTransform: { value: fallback.matrix },
    uPaperTint: { value: new THREE.Color('#fcfaf5') },
    uGrainIntensity: { value: 0.15 },
    uGutterAO: { value: 0.35 },
    uCoverFace: { value: 0 },
    uPaperRoughness: { value: 0.82 },
  };
}

export const GUTTER_GLSL = /* glsl */ `
float paivaGutter(float u, float height) {
  float outer = 1.0 - u;
  float arch = sin(3.14159265 * outer * outer * outer * outer);
  return height * arch * arch * arch * arch;
}
`;

const CURL_VERTEX_COMMON = /* glsl */ `
${GUTTER_GLSL}
uniform float uPageWidth;
uniform float uPageHeight;
uniform float uSpineRotation;
uniform float uConeAngle;
uniform float uApexZ;
uniform float uGutterHeight;
uniform float uGravitySag;
uniform float uStiffness;
uniform float uSideSign;
uniform float uStackLeftY;
uniform float uStackRightY;
varying vec2 vCurlUv;

vec3 paivaEvaluateCurl(float u, float v) {
  float uc = clamp(u, 0.0, 1.0);
  float vc = clamp(v, 0.0, 1.0);
  float xFlat = uc * uPageWidth;
  float zFlat = (0.5 - vc) * uPageHeight;

  float minApex = 0.65 * uPageHeight;
  float maxApex = 25.0 * uPageHeight;
  float apexSign = uApexZ < 0.0 ? -1.0 : 1.0;
  float apexZ = apexSign * clamp(abs(uApexZ), minApex, maxApex);

  float s = apexZ < 0.0 ? 1.0 : -1.0;
  float dz = zFlat - apexZ;
  float R = length(vec2(xFlat, dz));
  float beta = atan(xFlat, s * dz);

  float sinT = max(sin(uConeAngle), 0.008);
  float cosT = cos(uConeAngle);
  float r = R * sinT;
  float alpha = beta / sinT;

  float xc = r * sin(alpha);
  float yc = r * cosT * (1.0 - cos(alpha));
  float zc = apexZ + s * R * (cosT * cosT + sinT * sinT * cos(alpha));

  float yGutter = paivaGutter(uc, uGutterHeight);

  float rho = clamp(uSpineRotation, 0.0, 3.14159265);
  float cosR = cos(rho);
  float sinR = sin(rho);

  float xr = xc * cosR - yc * sinR;
  float yr = xc * sinR + yc * cosR + yGutter * abs(cosR);

  float sag = (1.0 - clamp(uStiffness, 0.0, 1.0)) * uGravitySag * uc * uc * sinR;
  float startY = uSideSign > 0.0 ? uStackRightY : uStackLeftY;
  float endY = uSideSign > 0.0 ? uStackLeftY : uStackRightY;
  float spineY = max(uStackLeftY, uStackRightY);
  float t = rho / 3.14159265;
  float outerY = mix(startY, endY, t) + 0.5 * abs(startY - endY) * sin(3.14159265 * t);
  float uBlend = smoothstep(0.0, 0.55, uc);
  float yBase = mix(spineY, outerY, uBlend);
  float yLocal = max(0.0, yr - sag);

  return vec3(uSideSign * xr, yBase + yLocal, zc);
}
`;

export function createPageCurlMaterial(
  uniforms: PageCurlUniforms,
  options?: { roughness?: number },
): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: options?.roughness ?? 0.82,
    metalness: 0.02,
    clearcoat: 0,
    clearcoatRoughness: 0.5,
    specularIntensity: 0.25,
    side: THREE.DoubleSide,
  });

  material.customProgramCacheKey = () => 'paiva-page-curl-physical-v7';

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CURL_VERTEX_COMMON}`)
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        float baseU = clamp(position.x, 0.0, 1.0);
        float baseV = clamp(0.5 - position.z, 0.0, 1.0);
        vCurlUv = vec2(baseU, baseV);
        float eps = 0.001;
        vec3 pu0 = paivaEvaluateCurl(max(0.0, baseU - eps), baseV);
        vec3 pu1 = paivaEvaluateCurl(min(1.0, baseU + eps), baseV);
        vec3 pv0 = paivaEvaluateCurl(baseU, max(0.0, baseV - eps));
        vec3 pv1 = paivaEvaluateCurl(baseU, min(1.0, baseV + eps));
        vec3 objectNormal = normalize(cross(pu1 - pu0, pv1 - pv0));
        if (uSideSign < 0.0) {
          objectNormal = -objectNormal;
        }
        if (length(objectNormal) < 0.0001) {
          objectNormal = vec3(0.0, 1.0, 0.0);
        }
        `,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = paivaEvaluateCurl(clamp(position.x, 0.0, 1.0), clamp(0.5 - position.z, 0.0, 1.0));`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uMapFront;
        uniform sampler2D uMapBack;
        uniform mat3 uFrontTransform;
        uniform mat3 uBackTransform;
        uniform vec3 uPaperTint;
        uniform float uGrainIntensity;
        uniform float uGutterAO;
        uniform float uSpineRotation;
        uniform float uSideSign;
        uniform float uCoverFace;
        uniform float uPaperRoughness;
        varying vec2 vCurlUv;

        float paivaPaperNoise(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float paivaSmoothNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = paivaPaperNoise(i);
          float b = paivaPaperNoise(i + vec2(1.0, 0.0));
          float c = paivaPaperNoise(i + vec2(0.0, 1.0));
          float d = paivaPaperNoise(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }
        `,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        bool isRecto = gl_FrontFacing;
        vec2 sampleUv = vCurlUv;
        vec3 printUv = vec3(sampleUv, 1.0);
        if (isRecto != (uSideSign > 0.0)) printUv.x = 1.0 - printUv.x;
        vec4 pageTexel = isRecto
          ? texture2D(uMapFront, (uFrontTransform * printUv).xy)
          : texture2D(uMapBack, (uBackTransform * printUv).xy);
        bool isCoverSide = (uCoverFace > 0.5 && isRecto) || (uCoverFace < -0.5 && !isRecto);
        if (isCoverSide) {
          diffuseColor.rgb *= pageTexel.rgb;
        } else {
          float n1 = paivaSmoothNoise(sampleUv * vec2(150.0, 210.0));
          float n2 = paivaSmoothNoise(sampleUv * vec2(320.0, 440.0));
          float grain = ((n1 * 0.65 + n2 * 0.35) - 0.5) * 0.16 * uGrainIntensity;
          float u = sampleUv.x;
          float fold = exp(-u / 0.012) + 1.32 * exp(-u / 0.081);
          float lift = sin(clamp(uSpineRotation, 0.0, 3.14159265));
          float aoFactor = 1.0 - min(0.91, uGutterAO * fold) * (1.0 - 0.85 * lift);
          diffuseColor.rgb *= pageTexel.rgb * uPaperTint * aoFactor * (1.0 + grain);
        }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        if (abs(uCoverFace) > 0.5 && !isCoverSide) {
          roughnessFactor = uPaperRoughness;
        }
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        /* glsl */ `
        #include <metalnessmap_fragment>
        if (abs(uCoverFace) > 0.5 && !isCoverSide) {
          metalnessFactor = 0.02;
        }
        `,
      )
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `
        #include <lights_physical_fragment>
        if (abs(uCoverFace) > 0.5 && !isCoverSide) {
          #ifdef USE_CLEARCOAT
          material.clearcoat = 0.0;
          #endif
          material.specularF90 = 0.25;
          material.specularColor = mix(vec3(0.04 * 0.25), diffuseColor.rgb, 0.02);
        }
        `,
      );
  };

  return material;
}

export function createPageCurlDepthMaterial(
  uniforms: PageCurlUniforms,
): THREE.MeshDepthMaterial {
  const depthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });

  depthMaterial.customProgramCacheKey = () => 'paiva-page-curl-depth-v3';

  depthMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CURL_VERTEX_COMMON}`)
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = paivaEvaluateCurl(clamp(position.x, 0.0, 1.0), clamp(0.5 - position.z, 0.0, 1.0));`,
      );
  };

  return depthMaterial;
}
