import type {
  BookMaterialOptions,
  HtmlPageInput,
  ImagePageInput,
  PaivaBookBranding,
  PaivaBookTheme,
} from '@paiva-books/core';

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

function svgPageDataUrl(svgBody: string): string {
  const full = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1120" viewBox="0 0 800 1120">${svgBody}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(full)}`;
}

export function createEditorialImagePages(): ImagePageInput[] {
  const cover = svgPageDataUrl(`
    <defs>
      <linearGradient id="cov" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1c1917"/>
        <stop offset="100%" stop-color="#442718"/>
      </linearGradient>
    </defs>
    <rect width="800" height="1120" fill="url(#cov)"/>
    <rect x="48" y="48" width="704" height="1024" fill="none" stroke="#d4af37" stroke-width="3"/>
    <circle cx="400" cy="430" r="96" fill="none" stroke="#d4af37" stroke-width="4"/>
    <path d="M350 430 L400 370 L450 430 L400 490 Z" fill="#d4af37" opacity="0.85"/>
    <text x="400" y="620" text-anchor="middle" font-family="Georgia, serif" font-size="56" font-weight="bold" fill="#fafaf9">ARCHITECTURA</text>
    <text x="400" y="675" text-anchor="middle" font-family="system-ui, sans-serif" font-size="22" letter-spacing="6" fill="#d4af37">MONOGRAPH SERIES · VOL. IV</text>
  `);

  const interiorData = [
    { chapter: 'I · Light & Shadow', accent: '#b45309', bg: '#fdfbf7', motif: 'M140 620 L400 360 L660 620 Z' },
    { chapter: 'II · Timber & Stone', accent: '#0f766e', bg: '#f8fafc', motif: 'M180 400 H620 V640 H180 Z' },
    { chapter: 'III · Spatial Rhythm', accent: '#1d4ed8', bg: '#f8fafc', motif: 'M200 520 A200 120 0 1 1 600 520 A200 120 0 1 1 200 520' },
    { chapter: 'IV · Tactile Surfaces', accent: '#be123c', bg: '#fffbfa', motif: 'M160 640 C260 360, 540 360, 640 640 Z' },
    { chapter: 'V · Living Courtyards', accent: '#15803d', bg: '#f9fbf9', motif: 'M220 380 L580 380 L500 650 L300 650 Z' },
    { chapter: 'VI · Archive & Index', accent: '#4338ca', bg: '#fafafe', motif: 'M240 420 H560 M240 500 H560 M240 580 H460' },
  ];

  const interior = interiorData.map((item, idx) => {
    const pageNum = idx + 1;
    return {
      aspectRatio: 800 / 1120,
      full: svgPageDataUrl(`
        <rect width="800" height="1120" fill="${item.bg}"/>
        <rect x="56" y="56" width="688" height="1008" fill="none" stroke="#e2e8f0" stroke-width="2"/>
        <text x="88" y="114" font-family="system-ui, sans-serif" font-size="18" font-weight="700" fill="${item.accent}">${escapeXml(item.chapter.toUpperCase())}</text>
        <text x="88" y="190" font-family="Georgia, serif" font-size="42" font-weight="bold" fill="#0f172a">Plate 0${pageNum} — Material Study</text>
        <rect x="88" y="250" width="624" height="440" rx="14" fill="${item.accent}" fill-opacity="0.1" stroke="${item.accent}" stroke-opacity="0.3"/>
        <path d="${item.motif}" fill="${item.accent}" fill-opacity="0.28" stroke="${item.accent}" stroke-width="4"/>
        <text x="88" y="765" font-family="Georgia, serif" font-size="24" fill="#334155">Conical developable page curl preserves isometric sheet</text>
        <text x="88" y="805" font-family="Georgia, serif" font-size="24" fill="#334155">tension across the spine while dynamic paper stacks shift</text>
        <text x="88" y="845" font-family="Georgia, serif" font-size="24" fill="#334155">proportionally with every spread turn.</text>
        <text x="400" y="1028" text-anchor="middle" font-family="system-ui, sans-serif" font-size="18" fill="#64748b">${pageNum}</text>
      `),
    };
  });

  const backCover = svgPageDataUrl(`
    <rect width="800" height="1120" fill="#1c1917"/>
    <rect x="48" y="48" width="704" height="1024" fill="none" stroke="#d4af37" stroke-width="2"/>
    <text x="400" y="540" text-anchor="middle" font-family="Georgia, serif" font-size="34" fill="#fafaf9">Published by Atelier Press</text>
    <text x="400" y="590" text-anchor="middle" font-family="system-ui, sans-serif" font-size="18" fill="#a8a29e">ISBN 978-0-00-000000-0</text>
  `);

  return [{ aspectRatio: 800 / 1120, full: cover }, ...interior, { aspectRatio: 800 / 1120, full: backCover }];
}

export function createInteractiveHtmlPages(): HtmlPageInput[] {
  return [
    `<div style="height:100%;padding:56px;background:linear-gradient(155deg,#0f172a,#1e293b);color:#f8fafc;font-family:system-ui,sans-serif;display:flex;flex-direction:column;justify-content:space-between;box-sizing:border-box;">
      <div>
        <span style="letter-spacing:0.15em;font-size:14px;color:#38bdf8;font-weight:700;">INTERACTIVE HTML EDITION</span>
        <h1 style="font-size:48px;margin:18px 0 12px;line-height:1.1;">Live Resting DOM Overlay</h1>
        <p style="font-size:20px;color:#cbd5e1;line-height:1.5;">Turn to pages 2 and 3 to click real buttons, select text, and follow hyperlinks projected accurately onto the 3D spread.</p>
      </div>
      <div style="border-top:1px solid rgba(255,255,255,0.18);padding-top:20px;font-size:16px;color:#94a3b8;">Swipe corner or press ArrowRight →</div>
    </div>`,
    ({ pageIndex }) => {
      const card = document.createElement('div');
      card.style.cssText =
        'height:100%;padding:56px;background:#ffffff;color:#0f172a;font-family:system-ui,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;gap:20px;';
      card.innerHTML = `
        <span style="color:#2563eb;font-weight:700;font-size:14px;">SPREAD ${pageIndex} · LIVE CONTROLS</span>
        <h2 style="margin:0;font-size:36px;">Interactive Poll Widget</h2>
        <p style="margin:0;font-size:18px;color:#475569;line-height:1.6;">Because this page renders through <code>RestingOverlayManager</code>, standard DOM controls stay live when resting and hide cleanly during a curl.</p>
        <div style="display:flex;gap:12px;align-items:center;margin-top:8px;">
          <button data-vote-btn style="padding:12px 20px;border-radius:8px;border:0;background:#2563eb;color:#fff;font-size:16px;font-weight:600;cursor:pointer;">Endorse Design (0)</button>
          <a href="https://threejs.org" target="_blank" rel="noopener noreferrer" style="color:#2563eb;font-weight:600;font-size:16px;">Open Three.js Docs ↗</a>
        </div>
      `;
      let votes = 0;
      const btn = card.querySelector<HTMLButtonElement>('[data-vote-btn]');
      btn?.addEventListener('click', () => {
        votes += 1;
        btn.textContent = `Endorse Design (${votes})`;
      });
      return card;
    },
    `<div style="height:100%;padding:56px;background:#fafaf9;color:#1c1917;font-family:Georgia,serif;box-sizing:border-box;">
      <h2 style="font-size:36px;margin-top:0;">Selectable Editorial Copy</h2>
      <p style="font-size:20px;line-height:1.7;color:#44403c;">Every paragraph inside this HTML layout can be highlighted natively in the browser while resting flat, then immediately hands off to WebGL2 shaders the instant you grab a corner to curl.</p>
      <label style="display:block;margin-top:24px;font-family:system-ui,sans-serif;font-size:15px;font-weight:600;">
        Reader Note:
        <input id="pb-demo-reader-note" name="reader-note" type="text" placeholder="Type directly on the 3D page..." style="display:block;width:100%;margin-top:8px;padding:12px;border:1px solid #cbd5e1;border-radius:8px;font-size:16px;box-sizing:border-box;" />
      </label>
    </div>`,
    `<div style="height:100%;padding:56px;background:#0f172a;color:#f8fafc;font-family:system-ui,sans-serif;box-sizing:border-box;">
      <h2 style="font-size:36px;margin-top:0;">Back Cover Colophon</h2>
      <p style="font-size:19px;color:#94a3b8;line-height:1.6;">Built with @paiva-books/core/html and perspective CSS matrix3d projection.</p>
    </div>`,
  ];
}

export function createSamplePdfBytes(pageCount = 6): Uint8Array {
  const objects: string[] = [];
  const pageIds: number[] = [];

  // 1: Catalog, 2: Pages, 3: Helvetica Font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(''); // placeholder for 2 0 obj (Pages)
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  let nextId = 4;
  for (let i = 0; i < pageCount; i++) {
    const pageObjId = nextId++;
    const contentObjId = nextId++;
    pageIds.push(pageObjId);

    const title = i === 0 ? 'PaivaBooks Sample PDF' : i === pageCount - 1 ? 'Back Cover' : `PDF Chapter ${i}`;
    const subtitle = `Rendered live via pdfjs-dist & LRU TextureCache (Page ${i + 1} of ${pageCount})`;
    const bodyLine =
      i === 1
        ? 'Features isometric conical page-curl physics and dynamic shadows.'
        : i === 2
          ? 'Supports white-label theming, gilded edges, and full-text search.'
          : 'Supports progressive scaling, outline extraction, and abort-on-scrub.';
    const stream = [
      '0.98 0.97 0.95 rg 0 0 595 842 re f',
      '0.15 0.39 0.92 RG 3 w 36 36 523 770 re S',
      'BT /F1 28 Tf 0.06 0.09 0.16 rg 64 720 Td (' + title + ') Tj ET',
      'BT /F1 14 Tf 0.28 0.33 0.41 rg 64 680 Td (' + subtitle + ') Tj ET',
      'BT /F1 12 Tf 0.35 0.40 0.48 rg 64 630 Td (' + bodyLine + ') Tj ET',
    ].join('\n');

    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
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
        backdrop: { type: 'desk', surface: 'wood', tint: '#5a3a22' },
        tokens: { brandPrimary: '#d4af37', radius: '12px' },
      },
      materials: {
        binding: 'hardcover',
        cover: {
          finish: 'leather',
          color: '#2c1810',
          foilMaskMap: foilMask,
          foilColor: '#d4af37',
        },
        spine: { color: '#2c1810', rounded: true, foilColor: '#d4af37' },
        endpapers: {
          front: { pattern: 'marbled', color: '#f3ead8', accentColor: '#7c2d12' },
          back: { pattern: 'marbled', color: '#f3ead8', accentColor: '#7c2d12' },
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
          darkSrc: createBrandLogoDataUrl('ATELIER', '#2c1810', '#d4af37'),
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
