import type {
  BookMaterialOptions,
  HtmlPageInput,
  PaivaBookBranding,
  PaivaBookTheme,
} from '@paiva-books/core';
import { plate } from './architectura';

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

export { createEditorialImagePages } from './architectura';

export function createInteractiveHtmlPages(): HtmlPageInput[] {
  const page = 'padding:72px 76px;height:100%;display:flex;flex-direction:column;box-sizing:border-box;font:36px/1.45 Georgia,serif;color-scheme:light;';
  const paper = page + 'background:#f8eed9;color:#29241d;';
  const label = 'font:500 22px/1.4 system-ui,sans-serif;letter-spacing:4px;text-transform:uppercase;';
  const rule = label + 'border-bottom:2px solid #b69a72;padding-bottom:22px;';
  const illustration = (index: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 640 440" style="width:100%;display:block;overflow:hidden;">${plate(index)}</svg>`;
  const cover = (front: boolean) => `
    <div style="${page}background:#743e2e;color:#ffe2af;text-align:center;justify-content:space-between;">
      <span style="${rule}">Architectura &nbsp; / &nbsp; Interactive edition</span>
      <h2 style="margin:0;font:normal 98px/1.1 Georgia,serif;">Field Notes</h2>
      ${illustration(front ? 2 : 0)}
      <p style="font-style:italic;margin:0;">${front ? 'A walk through the arcade' : 'Atelier Press'}</p>
    </div>`;
  let votes = 0;
  let note = '';
  return [
    cover(true),
    () => {
      const leaf = document.createElement('div');
      leaf.style.cssText = paper;
      leaf.innerHTML = `
        <span style="${rule}">Field Notes &nbsp; / &nbsp; 01</span>
        <h2 style="font:normal 64px Georgia,serif;margin:46px 0;">A view in shade</h2>
        ${illustration(0)}
        <p>Three arches frame the same hillside. Each offers a different view.</p>
        <button data-vote-btn style="background:#123b38;color:#fff4db;font:500 31px system-ui,sans-serif;padding:24px;border:0;border-radius:8px;cursor:pointer;">Like this plate (${votes})</button>
        <a href="https://threejs.org" target="_blank" rel="noopener noreferrer" style="color:#18534c;font:28px system-ui,sans-serif;margin-top:auto;">Explore Three.js ↗</a>`;
      const button = leaf.querySelector<HTMLButtonElement>('[data-vote-btn]')!;
      button.addEventListener('click', () => {
        button.textContent = `Like this plate (${++votes})`;
      });
      return leaf;
    },
    () => {
      const leaf = document.createElement('div');
      leaf.style.cssText = paper;
      leaf.innerHTML = `
        <span style="${rule}">Field Notes &nbsp; / &nbsp; 02</span>
        <h2 style="font:normal 64px Georgia,serif;margin:46px 0;">In the margin</h2>
        <p style="margin:0;">By late afternoon the steps have lost their heat. A strip of sun still catches the edge of the stone.</p>
        <blockquote style="margin:60px 0;padding:0 40px;border-left:4px solid #b69a72;color:#743e2e;font:italic 48px/1.35 Georgia,serif;">Which detail would you sketch first?</blockquote>
        <label style="${label}margin-top:auto;">Your note
          <input id="pb-demo-reader-note" name="reader-note" type="text" placeholder="Write in the margin…" style="display:block;width:100%;margin:12px 0 24px;padding:24px 0;border:0;border-bottom:2px solid #b69a72;font:italic 36px Georgia,serif;background:transparent;color:#123b38;" />
        </label>
        <small style="font:26px/1.4 system-ui,sans-serif;color:#635642;">Select the text or type a note. Notes last until you switch editions or reload.</small>`;
      const input = leaf.querySelector('input')!;
      input.value = note;
      input.addEventListener('input', () => { note = input.value; });
      return leaf;
    },
    cover(false),
  ];
}

export function createSamplePdfBytes(pageCount = 6): Uint8Array {
  const objects: string[] = [];
  const pageIds: number[] = [];

  // Keep the PDF streams ASCII so byte offsets and text lengths agree.
  const studies = [
    ['The Gate', 'One step takes us from the street', 'into the courtyard. Traffic fades.', 'The fountain comes into earshot.'],
    ['The Arcade', 'At noon the arches cut the sun', 'into bright rectangles. A cool path', 'runs along the inner wall.'],
    ['The Garden', 'A single tree fills the courtyard.', 'From the gallery we can see the wind', 'move through its upper branches.'],
    ['The Gallery', 'Before dusk the stone glows red.', 'From one end of the gallery we watch', 'the last light leave the garden.'],
  ] as const;
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(''); // placeholder for 2 0 obj (Pages)
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>\nendobj\n');

  let nextId = 4;
  for (let i = 0; i < pageCount; i++) {
    const pageObjId = nextId++;
    const contentObjId = nextId++;
    pageIds.push(pageObjId);

    const cover = i === 0 || i === pageCount - 1;
    const [title, ...lines] = cover
      ? [i === 0 ? 'The Courtyard' : 'Atelier Press', 'Architectura    /    A study in four parts']
      : studies[(i - 1) % studies.length]!;
    const ink = cover ? '0.99 0.88 0.68' : '0.13 0.20 0.18';
    const bays = cover ? 3 : 2 + (i - 1) % studies.length;
    const width = 450 / bays;
    const arches = Array.from({ length: bays }, (_, b) => {
      const x = 73 + b * width;
      const r = width * 0.41;
      return `q ${r} 0 0 ${r} ${x + width / 2} 450 cm
        -1 -4 m -1 0 l -1 0.552 -0.552 1 0 1 c 0.552 1 1 0.552 1 0 c 1 -4 l f Q`;
    });
    const stream = [
      `${cover ? '0.10 0.25 0.23' : '1 0.99 0.96'} rg 0 0 595 842 re f`,
      '0.71 0.55 0.32 RG 1.5 w 38 38 519 766 re S 73 718 m 523 718 l S',
      `BT /F1 17 Tf ${ink} rg 73 744 Td (ATELIER     /     PDF EDITION) Tj ET`,
      `BT /F1 54 Tf 73 627 Td (${title}) Tj ET`,
      'q 73 300 450 260 re W n 0.54 0.29 0.21 rg 73 300 450 260 re f',
      '0.95 0.74 0.47 rg',
      ...arches,
      '0.18 0.33 0.29 rg 73 346 m 190 400 380 295 523 389 c 523 300 l 73 300 l f',
      '0.77 0.49 0.30 rg 73 323 450 23 re f Q',
      ...lines.map((line, n) => `BT /F1 25 Tf ${ink} rg 73 ${232 - 38 * n} Td (${line}) Tj ET`),
      `BT /F1 18 Tf 73 77 Td (${i + 1}    /    ${pageCount}) Tj ET`,
    ].join('\n');

    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  }

  if (pageCount > 2) {
    const root = nextId++;
    objects[0] = `1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Outlines ${root} 0 R >>\nendobj\n`;
    const inner = pageIds.slice(1, -1);
    objects.push(`${root} 0 obj\n<< /Type /Outlines /Count ${inner.length} /First ${nextId} 0 R /Last ${root + inner.length} 0 R >>\nendobj\n`);
    inner.forEach((pageId, i) => {
      const id = nextId++;
      const prev = i > 0 ? `/Prev ${id - 1} 0 R` : '';
      const next = i < inner.length - 1 ? `/Next ${id + 1} 0 R` : '';
      const title = studies[i % studies.length]![0];
      objects.push(`${id} 0 obj\n<< /Title (${title}) /Parent ${root} 0 R ${prev} ${next} /Dest [${pageId} 0 R /Fit] >>\nendobj\n`);
    });
  }

  const kids = pageIds.map((id) => `${id} 0 R`).join(' ');
  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageIds.length} >>\nendobj\n`;

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const header = encoder.encode('%PDF-1.4\n');
  chunks.push(header);

  let offset = header.length;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(offset);
    const bytes = encoder.encode(obj);
    chunks.push(bytes);
    offset += bytes.length;
  }

  const xrefStart = offset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(encoder.encode(xrefLines.join('') + trailer));

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    result.set(c, pos);
    pos += c.length;
  }
  return result;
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
