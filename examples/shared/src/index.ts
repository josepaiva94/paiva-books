import type {
  BookMaterialOptions,
  PageSource,
  PaivaBookBranding,
  PaivaBookTheme,
} from '@paiva-books/core';
import { createImageSource } from '@paiva-books/core/images';
import { createEditorialImagePages } from './architectura';

/** Preserve the settings menu on browsers without native HTML popovers. */
export function installSettingsFallback(): () => void {
  const panel = document.getElementById('settings');
  const trigger = document.querySelector<HTMLButtonElement>('[popovertarget="settings"]');
  if (!panel || !trigger || typeof panel.showPopover === 'function') return () => {};
  const setOpen = (open: boolean) => {
    panel.dispatchEvent(new Event('beforetoggle'));
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
  };
  const toggle = () => setOpen(panel.hidden);
  const dismiss = (event: PointerEvent) => {
    if (!panel.hidden && event.target instanceof Node &&
        !panel.contains(event.target) && !trigger.contains(event.target)) setOpen(false);
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !panel.hidden) {
      setOpen(false);
      trigger.focus();
    }
  };
  trigger.setAttribute('aria-controls', panel.id);
  setOpen(false);
  trigger.addEventListener('click', toggle);
  document.addEventListener('pointerdown', dismiss);
  document.addEventListener('keydown', escape);
  return () => {
    trigger.removeEventListener('click', toggle);
    document.removeEventListener('pointerdown', dismiss);
    document.removeEventListener('keydown', escape);
  };
}

export interface BrandShowcasePreset {
  id: string;
  name: string;
  tagline: string;
  theme: PaivaBookTheme;
  materials: BookMaterialOptions;
  branding: PaivaBookBranding;
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function createBrandLogoDataUrl(
  label: string,
  bgColor: string,
  textColor: string,
): string {
  const safeLabel = escapeXml(label);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="36" viewBox="0 0 160 36">
    <rect x="1" y="1" width="158" height="34" rx="8" fill="${bgColor}" stroke="${textColor}" stroke-opacity="0.25"/>
    <circle cx="18" cy="18" r="6" fill="${textColor}"/>
    <text x="32" y="23" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="700" fill="${textColor}">${safeLabel}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createFoilMaskCanvas(): HTMLCanvasElement | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(42, 42, canvas.width - 84, canvas.height - 84);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 46px Georgia, serif';
  ctx.fillText('ATELIER', canvas.width / 2, 260);
  ctx.font = '24px Georgia, serif';
  ctx.fillText('EDITION IV', canvas.width / 2, 315);

  ctx.beginPath();
  ctx.arc(canvas.width / 2, 420, 44, 0, Math.PI * 2);
  ctx.lineWidth = 6;
  ctx.stroke();

  return canvas;
}

export type Edition = 'images' | 'html' | 'pdf';

/** Load optional editions through the reader's existing init, retry and teardown lifecycle. */
export function createExampleSource(kind: Edition, workerSrc: string): PageSource {
  if (kind === 'images') return createImageSource({ pages: createEditorialImagePages() });

  let source: PageSource | undefined;
  let disposed = false;
  let loading: Promise<PageSource> | undefined;
  const load = async () => {
    const create = kind === 'pdf'
      ? (await import('./courtyard')).createCourtyard
      : (await import('./fieldNotes')).createFieldNotes;
    if (disposed) throw new DOMException('Edition replaced', 'AbortError');
    source = create(workerSrc);
    return source;
  };
  const get = () => {
    if (disposed) return Promise.reject<PageSource>(new DOMException('Edition replaced', 'AbortError'));
    return loading ??= load().catch(error => {
      loading = undefined;
      throw error;
    });
  };

  return {
    async init() { await (await get()).init?.(); },
    async getPageCount() { return (await get()).getPageCount(); },
    async getPageAspectRatio(i) { return (await get()).getPageAspectRatio(i); },
    async renderPage(i, options) { return (await get()).renderPage(i, options); },
    async getInteractiveOverlay(i) { return (await get()).getInteractiveOverlay!(i); },
    ...(kind === 'pdf' && {
      async getPageText(i: number) { return (await get()).getPageText!(i); },
      async getOutline() { return (await get()).getOutline!(); },
      async searchText(query: string) { return (await get()).searchText!(query); },
    }),
    dispose() {
      disposed = true;
      return source?.dispose();
    },
  };
}

export function createBrandPresets(): BrandShowcasePreset[] {
  const foilMask = createFoilMaskCanvas();

  return [
    {
      id: 'atelier-luxury',
      name: 'Atelier Luxury',
      tagline: 'Leather · Gold Foil · Gilded Edges',
      theme: {
        preset: 'dark',
        lighting: 'warm',
        backdrop: { type: 'desk', surface: 'wood', tint: '#694d39' },
        tokens: {
          brandPrimary: '#efcc8d', brandOnPrimary: '#172d29', radius: '12px',
          surface: '#172d29', surfaceGlass: 'rgba(17, 35, 32, 0.96)',
          text: '#fffbef', textMuted: '#c4ccc5', border: 'rgba(234, 212, 169, 0.2)',
        },
      },
      materials: {
        binding: 'hardcover',
        minThickness: 0.044,
        boardOverhang: 0.022,
        cover: {
          finish: 'leather',
          color: '#0d3532',
          foilMaskMap: foilMask,
          foilColor: '#d4af37',
        },
        spine: { color: '#0d3532', rounded: true, foilColor: '#d4af37' },
        endpapers: {
          front: { pattern: 'marbled', color: '#123b38', accentColor: '#dea85c' },
          back: { pattern: 'marbled', color: '#123b38', accentColor: '#dea85c' },
        },
        paper: { finish: 'satin', tint: '#fcf7eb', grainIntensity: 0.18 },
        pageEdges: { style: 'gilded', color: '#d4af37' },
        ribbonBookmark: { enabled: true, color: '#991b1b' },
      },
      branding: {
        title: 'Atelier Monograph',
        author: 'Atelier Press',
        logo: {
          src: createBrandLogoDataUrl('ATELIER', '#f3ead8', '#2c1810'),
          darkSrc: createBrandLogoDataUrl('ATELIER', '#0d3532', '#efcc8d'),
          alt: 'Atelier Press',
          placement: 'toolbar-start',
        },
        watermark: { enabled: false, content: '' },
        protection: { disableContextMenu: false, disablePrint: false, disableSave: false },
      },
    },
    {
      id: 'nordic-minimal',
      name: 'Nordic Minimal',
      tagline: 'Linen Board · Slate Desk',
      theme: {
        preset: 'light',
        lighting: 'studio',
        backdrop: { type: 'desk', surface: 'slate', tint: '#334155' },
        tokens: { brandPrimary: '#0284c7', radius: '10px' },
      },
      materials: {
        binding: 'hardcover',
        cover: { finish: 'linen', color: '#475569' },
        spine: { color: '#334155', rounded: true },
        endpapers: {
          front: { pattern: 'grid', color: '#f1f5f9', accentColor: '#64748b' },
          back: { pattern: 'grid', color: '#f1f5f9', accentColor: '#64748b' },
        },
        paper: { finish: 'uncoated', tint: '#fcfcf9', grainIntensity: 0.2 },
        pageEdges: { style: 'natural' },
        ribbonBookmark: { enabled: false },
      },
      branding: {
        title: 'Nordic Journal',
        logo: {
          src: createBrandLogoDataUrl('NORDIC', '#ffffff', '#0f172a'),
          darkSrc: createBrandLogoDataUrl('NORDIC', '#0f172a', '#38bdf8'),
          alt: 'Nordic Press',
          placement: 'toolbar-start',
        },
        watermark: { enabled: false, content: '' },
        protection: { disableContextMenu: false, disablePrint: false, disableSave: false },
      },
    },
    {
      id: 'vogue-magazine',
      name: 'Glossy Magazine',
      tagline: 'Softcover · Sprayed Crimson Edges',
      theme: {
        preset: 'sepia',
        lighting: 'dramatic',
        backdrop: { type: 'gradient', css: 'radial-gradient(circle at top, #431407, #1c1917)' },
        tokens: { brandPrimary: '#e11d48', radius: '8px' },
      },
      materials: {
        binding: 'softcover',
        cover: { finish: 'glossy', color: '#9f1239' },
        spine: { color: '#881337', rounded: false },
        endpapers: {
          front: { pattern: 'dots', color: '#fff1f2', accentColor: '#be123c' },
          back: { pattern: 'dots', color: '#fff1f2', accentColor: '#be123c' },
        },
        paper: { finish: 'glossy', tint: '#ffffff', grainIntensity: 0.05 },
        pageEdges: { style: 'sprayed', color: '#e11d48' },
        ribbonBookmark: { enabled: false },
      },
      branding: {
        title: 'Issue No. 42',
        logo: {
          src: createBrandLogoDataUrl('STUDIO', '#9f1239', '#ffffff'),
          darkSrc: createBrandLogoDataUrl('STUDIO', '#111827', '#fb7185'),
          alt: 'Studio Magazine',
          placement: 'toolbar-start',
        },
        watermark: { enabled: false, content: '' },
        protection: { disableContextMenu: false, disablePrint: false, disableSave: false },
      },
    },
    {
      id: 'enterprise-secure',
      name: 'Enterprise DRM',
      tagline: 'Dynamic Watermark · Print Guard',
      theme: {
        preset: 'dark',
        lighting: 'studio',
        backdrop: { type: 'solid', color: '#0f172a' },
        tokens: { brandPrimary: '#14b8a6', radius: '6px' },
      },
      materials: {
        binding: 'hardcover',
        cover: { finish: 'matte', color: '#0f766e' },
        spine: { color: '#115e59', rounded: true },
        paper: { finish: 'matte', tint: '#f8fafc', grainIntensity: 0.1 },
        pageEdges: { style: 'sprayed', color: '#0f766e' },
        ribbonBookmark: { enabled: true, color: '#14b8a6' },
      },
      branding: {
        title: 'Confidential Board Deck',
        logo: {
          src: createBrandLogoDataUrl('ACME SEC', '#ecfeff', '#0f766e'),
          darkSrc: createBrandLogoDataUrl('ACME SEC', '#042f2e', '#5eead4'),
          alt: 'Acme Security',
          placement: 'toolbar-start',
        },
        watermark: {
          enabled: true,
          type: 'text',
          content: (pageIndex) => `CONFIDENTIAL · auditor@acme.corp · p.${pageIndex + 1}`,
          opacity: 0.14,
          tiled: true,
          excludeCovers: true,
        },
        protection: {
          disableContextMenu: true,
          disableSave: true,
          disablePrint: true,
          disableTextSelection: true,
        },
      },
    },
  ];
}
