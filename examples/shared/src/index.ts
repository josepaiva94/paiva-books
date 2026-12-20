import type {
  BookMaterialOptions,
  ImagePageInput,
  PageSource,
  PaivaBookBranding,
  PaivaBookTheme,
  PhysicsOptions,
} from '@paiva-books/core';
import { createImageSource } from '@paiva-books/core/images';
import { createEditorialImagePages } from './architectura';
import magazineFront from './covers/magazine.svg?no-inline';
import magazineBack from './covers/magazine-back.svg?no-inline';
import nordicFront from './covers/nordic.svg?no-inline';
import nordicBack from './covers/nordic-back.svg?no-inline';
import reportFront from './covers/report.svg?no-inline';
import reportBack from './covers/report-back.svg?no-inline';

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

type CoverPair = [front: ImagePageInput, back: ImagePageInput];

export interface BrandShowcasePreset {
  id: string;
  name: string;
  tagline: string;
  theme: PaivaBookTheme;
  materials: BookMaterialOptions;
  physics: PhysicsOptions;
  branding: PaivaBookBranding;
  covers?: CoverPair;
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

export type Edition = 'images' | 'html' | 'pdf';

interface ExampleSource extends PageSource {
  setCovers?(covers?: CoverPair, reader?: { reload(): Promise<void> } | null): void;
}

/** Load optional editions through the reader's existing init, retry and teardown lifecycle. */
export function createExampleSource(kind: Edition, workerSrc: string): ExampleSource {
  if (kind === 'images') {
    // Change the actual pages so thumbnails, phone layouts and 2D use the same print.
    const pages = createEditorialImagePages();
    const last = pages.length - 1;
    const original: CoverPair = [pages[0]!, pages[last]!];
    const source: ExampleSource = createImageSource({ pages });
    source.setCovers = (covers = original, reader) => {
      if (pages[0] === covers[0] && pages[last] === covers[1]) return;
      [pages[0], pages[last]] = covers;
      void reader?.reload();
    };
    return source;
  }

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

function solidEndpapers(color: string): BookMaterialOptions['endpapers'] {
  return { front: { pattern: 'solid', color }, back: { pattern: 'solid', color } };
}

export function createBrandPresets(): BrandShowcasePreset[] {
  return [
    {
      id: 'atelier-luxury',
      name: 'Atelier Luxury',
      tagline: 'Leather · Gold Foil · Gilded Edges',
      physics: { paperStiffness: 0.68, gravitySag: 0.1, springFrequency: 11, damping: 0.88 },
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
        boardOverhang: 0.011,
        boardThickness: 0.014,
        cover: { finish: 'leather', color: '#0d3532', normalScale: 0.28 },
        spine: { color: '#0d3532', rounded: true },
        endpapers: solidEndpapers('#0d3532'),
        paper: { finish: 'satin', tint: '#fcf7eb', grainIntensity: 0.18 },
        pageEdges: { style: 'gilded', color: '#dabb79' },
        ribbonBookmark: { enabled: true, color: '#842639', width: 0.029 },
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
      tagline: 'Linen · Uncoated Paper · Slate Desk',
      physics: { paperStiffness: 0.48, gravitySag: 0.18, springFrequency: 13 },
      covers: [
        { full: nordicFront, alt: 'Architectura, volume IV. A sun rises behind an arch on pale blue linen.' },
        { full: nordicBack, alt: 'Atelier Press. Arch and sun emblem.' },
      ],
      theme: {
        preset: 'light',
        lighting: 'studio',
        backdrop: { type: 'desk', surface: 'slate', tint: '#56636b' },
        tokens: { brandPrimary: '#38586b', radius: '10px' },
      },
      materials: {
        binding: 'hardcover',
        minThickness: 0.027,
        boardOverhang: 0.008,
        boardThickness: 0.01,
        cover: { finish: 'linen', color: '#b3c4c7', normalScale: 0.38 },
        spine: { color: '#a7babe', rounded: false },
        endpapers: solidEndpapers('#b3c4c7'),
        paper: { finish: 'uncoated', tint: '#fcfcf9', grainIntensity: 0.24 },
        pageEdges: { style: 'natural', color: '#fcfcf9' },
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
      tagline: 'Softcover · Glossy White Paper',
      physics: { paperStiffness: 0.25, gravitySag: 0.3, springFrequency: 16, damping: 0.81 },
      covers: [
        { full: magazineFront, alt: 'Architectura, issue 42. Light and Shadow. Six studies in architecture.' },
        { full: magazineBack, alt: 'Architectura, issue 42. Atelier Press.' },
      ],
      theme: {
        preset: 'sepia',
        lighting: 'dramatic',
        backdrop: { type: 'gradient', css: 'radial-gradient(circle at top, #431407, #1c1917)' },
        tokens: { brandPrimary: '#e11d48', radius: '8px' },
      },
      materials: {
        binding: 'softcover',
        boardOverhang: 0,
        boardFlexibility: 0.55,
        cover: { finish: 'glossy', color: '#222629' },
        spine: { rounded: false },
        endpapers: solidEndpapers('#ffffff'),
        paper: { finish: 'glossy', tint: '#ffffff', grainIntensity: 0.05 },
        pageEdges: { style: 'natural', color: '#ffffff' },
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
      tagline: 'Matte Report · Watermark · Print Guard',
      physics: { paperStiffness: 0.39, gravitySag: 0.22, springFrequency: 15, damping: 0.87 },
      covers: [
        { full: reportFront, alt: 'Architectura, volume IV. Confidential board report. Atelier Press.' },
        { full: reportBack, alt: 'Atelier Press. Confidential.' },
      ],
      theme: {
        preset: 'dark',
        lighting: 'studio',
        backdrop: { type: 'solid', color: '#0f172a' },
        tokens: { brandPrimary: '#14b8a6', radius: '6px' },
      },
      materials: {
        binding: 'hardcover',
        boardThickness: 0.006,
        boardOverhang: 0.003,
        cover: { finish: 'matte', color: '#1e3346' },
        spine: { color: '#1e3346', rounded: false },
        endpapers: solidEndpapers('#f8fafc'),
        paper: { finish: 'matte', tint: '#f8fafc', grainIntensity: 0.08 },
        pageEdges: { style: 'natural', color: '#f8fafc' },
        ribbonBookmark: { enabled: false },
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
