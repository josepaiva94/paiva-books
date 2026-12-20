import { createPdfSource } from '@paiva-books/core/pdf';
import { createBrandPresets, installSettingsFallback } from '@paiva-books/example-shared';
import { createSamplePdfBytes } from '../../shared/src/courtyard';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { AudioController } from '@paiva-books/core';

const status = document.querySelector('[role=status]');
const frame = document.querySelector('iframe');
const preview = document.querySelector('canvas');
const checks = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const query = selector => frame.contentDocument.querySelector(selector);
const page = () => Number(query('.pb-page-input')?.value);
const tool = label => query(`.pb-toolbar [aria-label="${label}"]`);
const assert = (ok, message) => { if (!ok) throw new Error(message); };

async function until(test, message) {
  const end = performance.now() + 30000;
  while (!test()) {
    assert(performance.now() < end, message);
    await wait(60);
  }
}

function resize(width, height) {
  const scale = Math.min(1, frame.parentElement.clientWidth / width);
  frame.width = width;
  frame.height = height;
  frame.style.transform = `scale(${scale})`;
  frame.parentElement.style.height = height * scale + 'px';
}

async function turn() {
  const canvas = query('[data-pb-canvas]');
  const win = frame.contentWindow;
  const pointer = (type, x, y) => canvas.dispatchEvent(new win.PointerEvent(type, {
    bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, buttons: 1,
  }));
  const ctx = preview.getContext('2d', { willReadFrequently: true });
  pointer('pointerdown', 1073, 670);
  pointer('pointermove', 980, 660);
  for (let i = 0; i < 12; i++) {
    pointer('pointermove', 940 - i * 22, 645 - i * 3);
    await new Promise(resolve => win.requestAnimationFrame(() => {
      ctx.drawImage(canvas, 0, 0, preview.width, preview.height);
      resolve();
    }));
  }
  const pixels = ctx.getImageData(0, 0, preview.width, preview.height).data;
  const visible = pixels.filter((n, i) => i % 4 === 3 && n > 200).length;
  preview.hidden = false;
  pointer('pointermove', 480, 595);
  pointer('pointerup', 480, 595);
  await until(() => page() === 4, 'Corner drag did not turn the page');
  assert(visible > preview.width * preview.height / 10, 'Midpoint capture is blank');
  checks.push('corner drag and midpoint capture');
}

async function longDocument() {
  const source = createPdfSource({ src: createSamplePdfBytes(120), workerSrc: pdfWorkerUrl });
  try {
    assert(await source.getPageCount() === 120, 'Long document count');
    const page = await source.renderPage(119, { quality: 'preview', scale: 0.5 });
    assert(page.width > 0 && page.height > 0, 'Last page render');
    page.release?.();
    const text = await source.getPageText(119);
    assert(text.blocks.some(b => b.text.includes('Atelier Press')), 'Last page text');
    const hits = await source.searchText('fountain');
    assert(hits.length === 30 && hits.at(-1).pageIndex === 117, 'Long document search');
    checks.push('120-page PDF render, text and search');
  } finally {
    await source.dispose();
  }
}

async function audio() {
  const NativeAudio = window.AudioContext;
  const tails = {};
  try {
    for (const { id, materials } of createBrandPresets()) {
      const ctx = new OfflineAudioContext(1, 16000, 44100);
      window.AudioContext = function () { return ctx; };
      const controller = new AudioController();
      try {
        controller.setMaterials(materials);
        controller.playPageFlip();
        const samples = (await ctx.startRendering()).getChannelData(0);
        assert(samples.every(Number.isFinite) && samples.some(s => Math.abs(s) > 0.001), 'Silent flip ' + id);
        assert(samples.every(s => Math.abs(s) < 1), 'Clipped flip ' + id);
        tails[id] = samples.findLastIndex(s => Math.abs(s) > 0.00001);
      } finally {
        controller.dispose();
      }
    }
    assert(tails['atelier-luxury'] > tails['nordic-minimal'] &&
      tails['nordic-minimal'] > tails['enterprise-secure'] &&
      tails['enterprise-secure'] > tails['vogue-magazine'], 'Paper sounds have the wrong decay');
    checks.push('offline Web Audio for four stocks');
  } finally {
    window.AudioContext = NativeAudio;
  }
}

function fallback() {
  const panel = document.createElement('aside');
  panel.id = 'settings';
  Object.defineProperty(panel, 'showPopover', { value: undefined });
  const button = document.createElement('button');
  button.setAttribute('popovertarget', panel.id);
  document.body.append(button, panel);
  const stop = installSettingsFallback();
  try {
    button.click();
    assert(!panel.hidden && button.getAttribute('aria-expanded') === 'true', 'Fallback settings');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    assert(panel.hidden && document.activeElement === button, 'Fallback dismissal');
    checks.push('settings fallback');
  } finally {
    stop();
    panel.remove();
    button.remove();
  }
}

async function checkBindings(book, animated) {
  const stiffness = Object.fromEntries(createBrandPresets().map(p => [p.id, p.physics.paperStiffness]));
  assert(stiffness['atelier-luxury'] > stiffness['nordic-minimal'] &&
    stiffness['nordic-minimal'] > stiffness['enterprise-secure'] &&
    stiffness['enterprise-secure'] > stiffness['vogue-magazine'], 'Paper weights');
  const stage = book.shadowRoot.querySelector('[data-pb-root]');
  const label = () => stage.querySelector('[data-pb-canvas]')?.getAttribute('aria-label');
  const source = book.source;
  const checkTurn = async () => {
    if (!animated) return;
    const angles = [];
    const stop = book.instance.on('flipProgress', ({ curlAngle }) => angles.push(curlAngle));
    try {
      await book.instance.next();
      await until(() => book.getState().currentPage === 1, 'Single-page cover did not open');
      assert(angles.some(a => a > 0.2 && a < 1.4) && Math.max(...angles) <= Math.PI / 2,
        'Cover rotated beyond the visible spine');
      angles.length = 0;
      await book.instance.prev();
      await until(() => book.getState().currentPage === 0, 'Single-page cover did not close');
      assert(angles.some(a => a > 1.75 && a < 2.95) && Math.min(...angles) >= Math.PI / 2,
        'Reverse turn started on the hidden side');
    } finally {
      stop();
    }
  };
  const select = id => {
    query(`[data-preset-id="${id}"]`).click();
    assert(book.source === source, 'Changing bindings replaced the book');
    return book.materials;
  };
  const lined = (materials, color) => ['front', 'back'].every(side =>
    materials.endpapers[side].pattern === 'solid' && materials.endpapers[side].color === color);
  const checkPrint = async (front, back) => {
    await until(() => label()?.includes(front), 'Missing front cover ' + front);
    assert(source.getPageAlt(7).includes(back), 'Missing back cover ' + back);
    for (const index of [0, 7]) {
      const print = await book.instance.renderPagePreview(index);
      try {
        assert(print?.width > 0 && print.width / print.height === 5 / 7, 'Cover preview aspect ratio');
        const pixel = print.surface.getContext('2d').getImageData(1, 1, 1, 1).data;
        assert(pixel[3] === 255, 'Cover artwork does not reach the trim');
      } finally {
        print?.release?.();
      }
    }
  };
  const original = label();
  await checkTurn();
  const nordic = select('nordic-minimal');
  await checkPrint('pale blue linen', 'Arch and sun');
  await checkTurn();
  assert(nordic.cover.finish === 'linen' && nordic.paper.finish === 'uncoated' &&
    nordic.boardOverhang < 0.01 && lined(nordic, nordic.cover.color) &&
    nordic.pageEdges.color === nordic.paper.tint, 'Nordic trim and stock');

  const report = select('enterprise-secure');
  await checkPrint('Confidential board report', 'Confidential');
  await checkTurn();
  assert(report.cover.finish === 'matte' && !report.spine.rounded &&
    report.boardOverhang < nordic.boardOverhang && lined(report, report.paper.tint) &&
    report.pageEdges.style === 'natural' && report.pageEdges.color === report.paper.tint,
    'Report trim and stock');
  assert(book.branding.watermark.enabled && book.branding.watermark.excludeCovers &&
    stage.dataset.pbPrintBlocked === 'true', 'Report markings and print guard');

  await book.instance.goToPage(1, { animate: false });
  let reloaded = false;
  book.addEventListener('pb-ready', () => { reloaded = true; }, { once: true });
  const atelier = select('atelier-luxury');
  assert(atelier.cover.finish === 'leather' && atelier.spine.rounded &&
    atelier.boardOverhang > nordic.boardOverhang && atelier.boardOverhang < 0.015 &&
    lined(atelier, atelier.cover.color) && atelier.pageEdges.style === 'gilded',
    'Atelier board and gilding');
  assert(!book.branding.watermark.enabled && !stage.hasAttribute('data-pb-print-blocked'),
    'Report markings remained active');
  await until(() => reloaded && label()?.includes('Light & Shadow'), 'Lost the open spread during a binding change');
  await book.instance.goToPage(0, { animate: false });
  await until(() => label() === original, 'Original cover was not restored');
  checks.push('hardcover trim, cover labels, print guard and reading position');
  const magazine = select('vogue-magazine');
  await checkPrint('Light and Shadow', 'issue 42');
  await checkTurn();
  if (animated) checks.push('four phone covers in both directions');
  assert(magazine.cover.finish === 'glossy' && magazine.boardOverhang === 0, 'Magazine trim');
  assert(magazine.pageEdges.style === 'natural' && magazine.pageEdges.color === magazine.paper.tint &&
    magazine.endpapers.front.color === magazine.paper.tint && magazine.endpapers.back.color === magazine.paper.tint,
    'Magazine edges should match the paper');
  checks.push('flush magazine edges');
}

async function run() {
  resize(1360, 850);
  await until(() => page() === 1 && query('canvas[aria-label*="Architectura"]'), 'Image cover');
  frame.contentWindow.addEventListener('error', event => checks.push('Error ' + event.message));
  frame.contentWindow.addEventListener('unhandledrejection', event => checks.push('Rejected ' + event.reason));
  const renderer = query('[data-pb-canvas]').dataset.pbRenderer ?? 'WebGL2';
  checks.push(renderer);
  await until(() => !tool('Next page').disabled && !document.hidden, 'Next button unavailable');
  await wait(400);
  tool('Next page').click();
  await until(() => page() === 2, 'First spread');
  await wait(800);
  if (renderer === 'WebGL2' && !matchMedia('(prefers-reduced-motion: reduce)').matches) await turn();
  query('#toggle-rtl').click();
  query('[data-pb-root]').dispatchEvent(new frame.contentWindow.KeyboardEvent('keydown', {
    key: 'ArrowLeft', bubbles: true,
  }));
  const expected = preview.hidden ? 4 : 6;
  await until(() => page() === expected, 'RTL arrow');
  checks.push('RTL keyboard');
  status.textContent = 'Checking phone layouts and PDF text…';
  resize(320, 568);
  // Change editions before the first lazy source resolves.
  query('#src-html').click();
  query('#src-pdf').click();
  await until(() => query('article')?.textContent.includes('The Courtyard'), 'PDF cover text');
  assert(query('article h1')?.textContent === 'The Courtyard', 'PDF heading structure');
  assert(query('article')?.lang === 'en-US', 'PDF language');
  assert(query('article [role="img"]')?.getAttribute('aria-label')?.includes('3 arches'), 'PDF figure description');
  assert(!query('article')?.textContent.includes('PDF EDITION'), 'Running header read twice');
  tool('More controls').click();
  await until(() => tool('Text view')?.offsetWidth, 'Text view control');
  const rect = query('.pb-tools').getBoundingClientRect();
  assert(rect.left >= 0 && rect.right <= 320 && rect.top >= 0, 'Phone menu clipped');
  assert(tool('Next page').offsetHeight >= 44 && query('.pb-page-input').offsetHeight >= 44, 'Touch targets');
  tool('Text view').click();
  assert(tool('Text view').parentElement === query('.pb-toolbar') && tool('Text view').offsetWidth,
    'Text view exit hidden on phone');
  tool('Next page').click();
  await until(() => query('[data-pb-reflow]')?.textContent.includes('fountain'), 'Page two reflow');
  assert(query('article h2')?.textContent === 'The Gate', 'Chapter heading');
  resize(844, 390);
  await until(() => query('[data-pb-reflow]')?.offsetWidth === 844, 'Landscape resize');
  tool('More controls').click();
  await wait(300);
  assert(query('.pb-tools').getBoundingClientRect().top >= 0, 'Landscape menu clipped');
  checks.push('phone, PDF text and landscape');
  query('#src-images').click();
  query('#mode-element').click();
  await until(() => query('paiva-book')?.shadowRoot?.querySelector('canvas[aria-label*="Architectura"]'),
    'Deferred element');
  const toolbar = query('paiva-book').shadowRoot.querySelector('.pb-toolbar');
  assert(frame.contentWindow.getComputedStyle(toolbar).position === 'absolute' &&
    toolbar.querySelector('.pb-more').offsetWidth > 0, 'Shadow styles unavailable');
  checks.push('edition switching and element styles');
  resize(390, 844);
  await until(() => query('paiva-book').getState().mode === 'single', 'Single-page layout');
  await checkBindings(query('paiva-book'), !preview.hidden);
  frame.parentElement.remove();
  status.textContent = 'Checking a 120-page document and synthesizing a page turn…';
  await longDocument();
  await audio();
  fallback();
}

let result = 'PASS';
try {
  await run();
} catch (error) {
  result = 'FAIL ' + error.message;
  if (frame.isConnected) {
    const text = query('[data-pb-text]');
    checks.push(JSON.stringify({
      page: page(), nextDisabled: tool('Next page')?.disabled, visible: document.visibilityState,
      width: frame.contentWindow.innerWidth, textWidth: text?.offsetWidth, contentWidth: text?.clientWidth,
      label: query('canvas')?.getAttribute('aria-label')?.slice(0, 40),
    }));
  }
  console.error(error);
}
status.textContent = [result, ...checks].join(' · ');
await fetch('/report', { method: 'POST', body: navigator.userAgent + ' | ' + status.textContent });
