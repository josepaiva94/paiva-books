import { createPdfSource } from '@paiva-books/core/pdf';
import { installSettingsFallback } from '@paiva-books/example-shared';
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
  // Render the actual synth without a device, speakers or autoplay permission.
  const NativeAudio = window.AudioContext;
  const ctx = new OfflineAudioContext(1, 12000, 44100);
  const controller = new AudioController();
  try {
    window.AudioContext = function () { return ctx; };
    controller.playPageFlip();
    const samples = (await ctx.startRendering()).getChannelData(0);
    assert(samples.every(Number.isFinite) && samples.some(s => Math.abs(s) > 0.001), 'Silent flip');
    checks.push('offline Web Audio');
  } finally {
    window.AudioContext = NativeAudio;
    controller.dispose();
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
  query('[data-preset-id="vogue-magazine"]').click();
  const magazine = query('paiva-book').materials;
  assert(magazine.cover.finish === 'glossy' && magazine.boardOverhang === 0, 'Magazine trim');
  assert(magazine.pageEdges.style === 'natural' && magazine.pageEdges.color === magazine.paper.tint &&
    magazine.endpapers.front.color === magazine.paper.tint && magazine.endpapers.back.color === magazine.paper.tint,
    'Magazine edges should match the paper');
  checks.push('flush magazine edges');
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
