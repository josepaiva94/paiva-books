import * as THREE from 'three';
import type { BookplateOptions, PaivaBookBranding } from '../types/branding';
import type {
  CoverFinishPreset,
  EndpaperConfig,
  TextureInput,
} from '../types/materials';
import type { PageSource } from '../types/source';

function createCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export interface CoverFinishTextures {
  roughnessMap: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  specularIntensity: number;
  dispose: () => void;
}

const cachedFinishMaps = new Map<
  'linen' | 'leather',
  { normalData: Uint8Array; roughData: Uint8Array }
>();

function getOrBuildFinishBuffers(
  finish: 'linen' | 'leather',
  size: number,
): { normalData: Uint8Array; roughData: Uint8Array } {
  const existing = cachedFinishMaps.get(finish);
  if (existing) return existing;

  const heightField = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let h = 0.5;
      if (finish === 'linen') {
        const warp = Math.sin(x * 0.75) * 0.22;
        const weft = Math.sin(y * 0.75 + (x % 4 > 1 ? 1.4 : 0)) * 0.22;
        const fiber = (hash2d(x, y) - 0.5) * 0.12;
        h = 0.5 + warp + weft + fiber;
      } else {
        // leather pebble grain
        const cellX = Math.floor(x / 10);
        const cellY = Math.floor(y / 10);
        let minDist = 10;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const cx = cellX + ox;
            const cy = cellY + oy;
            const px = (cx + 0.2 + 0.6 * hash2d(cx, cy)) * 10;
            const py = (cy + 0.2 + 0.6 * hash2d(cx + 17, cy + 31)) * 10;
            minDist = Math.min(minDist, Math.hypot(x - px, y - py));
          }
        }
        const grain = Math.max(0, 1 - minDist / 7.5);
        h = 0.35 + grain * 0.55 + (hash2d(x, y) - 0.5) * 0.05;
      }
      heightField[y * size + x] = Math.min(1, Math.max(0, h));
    }
  }

  const normalData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const strength = finish === 'linen' ? 2.4 : 3.2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dx = ((heightField[y * size + xp] ?? 0.5) - (heightField[y * size + xm] ?? 0.5)) * strength;
      const dy = ((heightField[yp * size + x] ?? 0.5) - (heightField[ym * size + x] ?? 0.5)) * strength;
      const len = Math.hypot(-dx, -dy, 1);

      const idx = (y * size + x) * 4;
      normalData[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;

      const hVal = heightField[y * size + x] ?? 0.5;
      const rByte = Math.round((finish === 'linen' ? 165 + hVal * 70 : 120 + (1 - hVal) * 95));
      roughData[idx] = rByte;
      roughData[idx + 1] = rByte;
      roughData[idx + 2] = rByte;
      roughData[idx + 3] = 255;
    }
  }

  const result = { normalData, roughData };
  cachedFinishMaps.set(finish, result);
  return result;
}

export function createCoverFinishTextures(
  finish: CoverFinishPreset = 'matte',
): CoverFinishTextures {
  const size = 256;
  const disposables: THREE.Texture[] = [];

  if (finish === 'glossy') {
    return {
      roughnessMap: null,
      normalMap: null,
      roughness: 0.42,
      metalness: 0.04,
      clearcoat: 0.28,
      clearcoatRoughness: 0.44,
      specularIntensity: 0.4,
      dispose: () => {},
    };
  }

  if (finish === 'matte' || finish === 'custom') {
    const isMatte = finish === 'matte';
    return {
      roughnessMap: null,
      normalMap: null,
      roughness: isMatte ? 0.82 : 0.68,
      metalness: 0.03,
      clearcoat: 0,
      clearcoatRoughness: isMatte ? 0.6 : 0.5,
      specularIntensity: isMatte ? 0.25 : 0.35,
      dispose: () => {},
    };
  }

  const { normalData, roughData } = getOrBuildFinishBuffers(finish, size);

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(3, 4);
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 4);
  roughnessMap.needsUpdate = true;

  disposables.push(normalMap, roughnessMap);

  return {
    roughnessMap,
    normalMap,
    roughness: finish === 'linen' ? 0.88 : 0.72,
    metalness: 0.04,
    clearcoat: finish === 'leather' ? 0.06 : 0,
    clearcoatRoughness: finish === 'linen' ? 0.6 : 0.55,
    specularIntensity: finish === 'linen' ? 0.25 : 0.35,
    dispose: () => {
      for (const tex of disposables) tex.dispose();
    },
  };
}

export function createFoilAlbedoTexture(
  baseColor: string,
  foilColor: string,
  foilMask: TextureInput,
  onReady?: () => void,
): THREE.Texture | null {
  const canvas = createCanvas(256, 360);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const baseSrgb = new THREE.Color(baseColor).convertLinearToSRGB();
  const foilSrgb = new THREE.Color(foilColor).convertLinearToSRGB();
  const baseR = Math.round(baseSrgb.r * 255);
  const baseG = Math.round(baseSrgb.g * 255);
  const baseB = Math.round(baseSrgb.b * 255);
  const foilR = Math.round(foilSrgb.r * 255);
  const foilG = Math.round(foilSrgb.g * 255);
  const foilB = Math.round(foilSrgb.b * 255);

  const applyMaskSource = (src: CanvasImageSource, srcW: number, srcH: number) => {
    const w = Math.max(1, Math.min(1024, Math.round(srcW) || 256));
    const h = Math.max(1, Math.min(1024, Math.round(srcH) || 360));
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, w, h);

    const tempCanvas = createCanvas(w, h);
    const tempCtx = tempCanvas?.getContext('2d');
    if (!tempCanvas || !tempCtx) return;

    try {
      tempCtx.drawImage(src, 0, 0, w, h);
      const maskPixels = tempCtx.getImageData(0, 0, w, h).data;
      const out = ctx.createImageData(w, h);
      const outData = out.data;
      for (let i = 0; i < maskPixels.length; i += 4) {
        const lum =
          ((maskPixels[i] ?? 0) * 0.299 +
            (maskPixels[i + 1] ?? 0) * 0.587 +
            (maskPixels[i + 2] ?? 0) * 0.114) /
          255;
        const alpha = (maskPixels[i + 3] ?? 255) / 255;
        const t = Math.min(1, Math.max(0, lum * alpha));
        outData[i] = Math.round(baseR + (foilR - baseR) * t);
        outData[i + 1] = Math.round(baseG + (foilG - baseG) * t);
        outData[i + 2] = Math.round(baseB + (foilB - baseB) * t);
        outData[i + 3] = 255;
      }
      ctx.putImageData(out, 0, 0);
      texture.needsUpdate = true;
      onReady?.();
    } catch {
      // Leave baseColor if mask source is cross-origin tainted
    }
  };

  if (typeof foilMask === 'string') {
    if (typeof Image !== 'undefined') {
      const img = new Image();
      if (!foilMask.startsWith('data:') && !foilMask.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => applyMaskSource(img, img.naturalWidth || 256, img.naturalHeight || 360);
      img.src = foilMask;
    }
  } else if (typeof ImageBitmap !== 'undefined' && foilMask instanceof ImageBitmap) {
    applyMaskSource(foilMask, foilMask.width, foilMask.height);
  } else if (typeof HTMLImageElement !== 'undefined' && foilMask instanceof HTMLImageElement) {
    if (foilMask.complete && foilMask.naturalWidth > 0) {
      applyMaskSource(foilMask, foilMask.naturalWidth, foilMask.naturalHeight);
    } else {
      foilMask.addEventListener(
        'load',
        () =>
          applyMaskSource(
            foilMask,
            foilMask.naturalWidth || 256,
            foilMask.naturalHeight || 360,
          ),
        { once: true },
      );
    }
  } else {
    const c = foilMask as HTMLCanvasElement;
    applyMaskSource(c, c.width, c.height);
  }

  return texture;
}

export function createEndpaperTexture(
  config?: EndpaperConfig,
  bookplate?: BookplateOptions,
): THREE.Texture | null {
  const hasBookplate = Boolean(bookplate?.enabled);
  const size = hasBookplate ? 512 : 256;
  const height = hasBookplate ? 680 : 256;
  const canvas = createCanvas(size, height);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const bg = config?.color ?? '#efe9dc';
  const accent = config?.accentColor ?? '#8b5e3c';
  const pattern = config?.pattern ?? 'marbled';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, height);

  if (pattern === 'dots') {
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.28;
    for (let y = 16; y < height; y += 32) {
      for (let x = 16; x < size; x += 32) {
        ctx.beginPath();
        ctx.arc(x + ((y / 32) % 2 === 0 ? 0 : 16), y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 'grid') {
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = 1;
    for (let i = 0; i <= size; i += 24) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, height);
      ctx.stroke();
    }
    for (let j = 0; j <= height; j += 24) {
      ctx.beginPath();
      ctx.moveTo(0, j);
      ctx.lineTo(size, j);
      ctx.stroke();
    }
  } else if (pattern === 'linen') {
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.12;
    for (let i = 0; i < size; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, height);
      ctx.stroke();
    }
    for (let j = 0; j < height; j += 4) {
      ctx.beginPath();
      ctx.moveTo(0, j);
      ctx.lineTo(size, j);
      ctx.stroke();
    }
  } else if (pattern === 'marbled') {
    ctx.strokeStyle = accent;
    const rows = Math.round((height / 256) * 28);
    for (let row = 0; row < rows; row++) {
      ctx.globalAlpha = 0.1 + (row % 3) * 0.06;
      ctx.lineWidth = 1.5 + (row % 4);
      ctx.beginPath();
      const baseY = (row / rows) * height;
      for (let x = 0; x <= size; x += 8) {
        const y =
          baseY +
          Math.sin(x * 0.045 + row * 0.7) * 16 +
          Math.cos(x * 0.09 - row * 0.4) * 7;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 1;

  if (bookplate?.enabled) {
    const cardW = Math.round(size * 0.64);
    const cardH = Math.round(height * 0.42);
    const cardX = Math.round((size - cardW) / 2);
    const cardY = Math.round((height - cardH) / 2);

    ctx.fillStyle = '#fcfaf4';
    ctx.fillRect(cardX, cardY, cardW, cardH);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(cardX + 8, cardY + 8, cardW - 16, cardH - 16);
    ctx.lineWidth = 1;
    ctx.strokeRect(cardX + 14, cardY + 14, cardW - 28, cardH - 28);

    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText('EX LIBRIS', size / 2, cardY + 52);

    if (bookplate.title) {
      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 22px Georgia, serif';
      ctx.fillText(bookplate.title.slice(0, 26), size / 2, cardY + cardH * 0.46, cardW - 48);
    }
    if (bookplate.subtitle) {
      ctx.fillStyle = '#475569';
      ctx.font = 'italic 16px Georgia, serif';
      ctx.fillText(bookplate.subtitle.slice(0, 32), size / 2, cardY + cardH * 0.64, cardW - 48);
    }
    if (bookplate.publisher) {
      ctx.fillStyle = '#64748b';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText(bookplate.publisher.slice(0, 32), size / 2, cardY + cardH - 34, cardW - 48);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if (config?.repeat && !hasBookplate) {
    texture.repeat.set(config.repeat[0], config.repeat[1]);
  }
  texture.needsUpdate = true;
  return texture;
}

export function createDeskSurfaceTexture(
  surface: 'wood' | 'slate' | 'linen' | 'custom',
  tint?: string,
): THREE.Texture | null {
  const size = 512;
  const canvas = createCanvas(size, size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const baseColor =
    tint ?? (surface === 'slate' ? '#1e293b' : surface === 'linen' ? '#e5e0d8' : '#7c5534');
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  if (surface === 'wood') {
    // Periodic growth rings and fine pores. Vary the grain along the board
    // without introducing a hard seam where the desk texture repeats.
    const pixels = ctx.getImageData(0, 0, size, size);
    const tau = Math.PI * 2;
    for (let y = 0; y < size; y++) {
      const v = tau * y / size;
      for (let x = 0; x < size; x++) {
        const u = tau * x / size;
        const wave = v + 0.052 * Math.sin(u + 3 * v) + 0.016 * Math.sin(2 * u - 5 * v);
        const ring = 12 * wave + 0.5 * Math.sin(8 * wave + u);
        const fiber = Math.sin(137 * wave + 2 * Math.sin(3 * u + 8 * wave));
        const grain = 1 + 0.05 * Math.sin(ring) + 0.035 * Math.cos(3 * ring)
          + 0.046 * fiber + 0.12 * (hash2d(x, y) - 0.5) + 0.065 * Math.cos(4 * v + Math.sin(u));
        const offset = (y * size + x) * 4;
        for (let channel = offset; channel < offset + 3; channel++) {
          pixels.data[channel] = pixels.data[channel]! * grain;
        }
      }
    }
    ctx.putImageData(pixels, 0, 0);
  } else if (surface === 'slate') {
    for (let i = 0; i < 750; i++) {
      const x = hash2d(i, 1) * size;
      const y = hash2d(i, 2) * size;
      const r = 3 + hash2d(i, 3) * 18;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.065)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = 'rgba(0,0,0,0.05)';
    for (let i = 0; i < size; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(8, 8);
  texture.needsUpdate = true;
  return texture;
}

export function loadTextureInput(
  input: TextureInput,
  isColor = true,
  onReady?: (tex: THREE.Texture) => void,
): THREE.Texture {
  const applyConfig = (tex: THREE.Texture): THREE.Texture => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  if (typeof input === 'string') {
    const loader = new THREE.TextureLoader();
    const tex = loader.load(input, (loaded) => {
      applyConfig(loaded);
      onReady?.(loaded);
    });
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return tex;
  }

  if (typeof ImageBitmap !== 'undefined' && input instanceof ImageBitmap) {
    const tex = new THREE.Texture(input);
    return applyConfig(tex);
  }

  const tex = new THREE.Texture(input);
  return applyConfig(tex);
}

export function createPlaceholderPageCanvas(
  pageIndex: number,
  totalPages: number,
  width = 800,
  height = 1120,
  branding?: PaivaBookBranding,
): HTMLCanvasElement {
  const canvas = createCanvas(width, height);
  if (!canvas) {
    throw new Error('Canvas 2D is unavailable in this environment.');
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context could not be created.');
  }

  const isFrontCover = pageIndex === 0;
  const isBackCover = totalPages >= 2 && totalPages % 2 === 0 && pageIndex === totalPages - 1;

  if (isFrontCover || isBackCover) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#1e293b');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 4;
    ctx.strokeRect(44, 44, width - 88, height - 88);

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.font = 'bold 54px Georgia, serif';
    ctx.fillText(
      isFrontCover ? (branding?.title ?? 'PaivaBooks') : 'Back Cover',
      width / 2,
      height * 0.42,
    );

    ctx.fillStyle = '#d4af37';
    ctx.font = '26px system-ui, sans-serif';
    ctx.fillText(
      isFrontCover ? (branding?.author ?? 'Interactive 3D Edition') : `${totalPages} Pages`,
      width / 2,
      height * 0.5,
    );
    return canvas;
  }

  ctx.fillStyle = '#fcfaf4';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.textAlign = pageIndex % 2 === 1 ? 'left' : 'right';
  const headerX = pageIndex % 2 === 1 ? 68 : width - 68;
  ctx.fillText(branding?.title ?? 'PaivaBooks Edition', headerX, 74);

  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.font = 'bold 38px Georgia, serif';
  ctx.fillText(`Chapter ${Math.ceil(pageIndex / 2)} — Page ${pageIndex}`, 68, 160);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(68, 188);
  ctx.lineTo(width - 68, 188);
  ctx.stroke();

  // Editorial text blocks & illustration card
  ctx.fillStyle = '#334155';
  ctx.font = '22px Georgia, serif';
  const lines = [
    'Interactive 3D page-curl physics keeps every sheet anchored',
    'strictly to the book spine via developable conical mapping.',
    'Dynamic left and right paper stacks adjust their height and',
    'page-edge striations continuously as pages turn across spreads.',
  ];
  lines.forEach((line, idx) => {
    ctx.fillText(line, 68, 250 + idx * 40);
  });

  const hue = (pageIndex * 47) % 360;
  ctx.fillStyle = `hsl(${hue}, 55%, 90%)`;
  ctx.fillRect(68, 440, width - 136, 320);
  ctx.strokeStyle = `hsl(${hue}, 45%, 65%)`;
  ctx.lineWidth = 2;
  ctx.strokeRect(68, 440, width - 136, 320);

  ctx.fillStyle = `hsl(${hue}, 45%, 30%)`;
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`Figure ${pageIndex}.1`, width / 2, 610);

  ctx.fillStyle = '#64748b';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText(`${pageIndex} / ${totalPages - 1}`, width / 2, height - 56);

  return canvas;
}

export interface PlaceholderSourceOptions {
  pageCount?: number;
  aspectRatio?: number;
  branding?: PaivaBookBranding;
}

export function createPlaceholderSource(
  options: PlaceholderSourceOptions = {},
): PageSource {
  const pageCount = Math.max(1, options.pageCount ?? 12);
  const aspectRatio = options.aspectRatio ?? 800 / 1120;

  return {
    id: 'paiva-placeholder',
    getPageCount: () => pageCount,
    getPageAspectRatio: () => aspectRatio,
    async renderPage(index, renderOptions) {
      const width = Math.round(720 * Math.min(2, Math.max(0.5, renderOptions.scale)));
      const height = Math.round(width / aspectRatio);
      const canvas = createPlaceholderPageCanvas(
        index,
        pageCount,
        width,
        height,
        options.branding,
      );
      return {
        surface: canvas,
        width,
        height,
        scale: renderOptions.scale,
        quality: renderOptions.quality,
      };
    },
    dispose() {},
  };
}
