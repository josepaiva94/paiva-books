import '@paiva-books/core/theme.css';
import { PaivaBook, type PageSource, type ReadingDirection } from '@paiva-books/core';
import { PaivaBookElement, definePaivaBookElement } from '@paiva-books/core/element';
import { createHtmlSource } from '@paiva-books/core/html';
import { createImageSource } from '@paiva-books/core/images';
import { createPdfSource } from '@paiva-books/core/pdf';
import { createDefaultUI } from '@paiva-books/core/ui';
import {
  createBrandPresets,
  createEditorialImagePages,
  createInteractiveHtmlPages,
  createSamplePdfBytes,
} from '@paiva-books/example-shared';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './styles.css';

definePaivaBookElement();

const presets = createBrandPresets();
let activePreset = presets[0]!;
let runtimeTarget: 'imperative' | 'element' = 'imperative';
let sourceKind: 'images' | 'html' | 'pdf' = 'images';
let direction: ReadingDirection = 'ltr';
let soundEnabled = true;

let activeBook: PaivaBook | null = null;
let activeElement: PaivaBookElement | null = null;

const stage = document.getElementById('stage')!;
const presetList = document.getElementById('preset-list')!;

function buildSource(): PageSource {
  if (sourceKind === 'html') {
    return createHtmlSource({ pages: createInteractiveHtmlPages() });
  }
  if (sourceKind === 'pdf') {
    return createPdfSource({
      src: createSamplePdfBytes(6),
      workerSrc: pdfWorkerUrl,
    });
  }
  return createImageSource({ pages: createEditorialImagePages() });
}

function mountViewer() {
  activeBook?.destroy();
  activeBook = null;
  activeElement?.remove();
  activeElement = null;
  stage.replaceChildren();

  const source = buildSource();

  if (runtimeTarget === 'imperative') {
    activeBook = new PaivaBook(stage, {
      source,
      theme: activePreset.theme,
      materials: activePreset.materials,
      branding: activePreset.branding,
      interaction: { direction, mode: 'auto' },
      sound: { enabled: soundEnabled },
      ui: createDefaultUI({
        toolbar: {
          position: 'bottom',
          variant: 'floating',
        },
        actions: {
          onShare: (book) => {
            alert(`Sharing "${book.getBranding().title ?? 'Book'}" at page ${book.getState().currentPage + 1}`);
          },
        },
      }),
    });
  } else {
    const el = document.createElement('paiva-book') as PaivaBookElement;
    el.setAttribute('direction', direction);
    el.setAttribute('sound-enabled', String(soundEnabled));
    el.options = {
      theme: activePreset.theme,
      materials: activePreset.materials,
      branding: activePreset.branding,
    };
    el.source = source;
    stage.appendChild(el);
    activeElement = el;
  }
}

for (const preset of presets) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `preset-card${preset.id === activePreset.id ? ' active' : ''}`;
  btn.dataset.presetId = preset.id;
  btn.innerHTML = `<strong>${preset.name}</strong><small>${preset.tagline}</small>`;
  btn.addEventListener('click', () => {
    activePreset = preset;
    for (const card of presetList.querySelectorAll('.preset-card')) {
      card.classList.toggle('active', (card as HTMLElement).dataset.presetId === preset.id);
    }
    if (activeBook) {
      activeBook.setTheme(preset.theme);
      activeBook.setMaterials(preset.materials);
      activeBook.setBranding(preset.branding);
    } else if (activeElement) {
      activeElement.setTheme(preset.theme);
      activeElement.setMaterials(preset.materials);
      activeElement.setBranding(preset.branding);
    }
  });
  presetList.appendChild(btn);
}

const impBtn = document.getElementById('mode-imperative')!;
const elBtn = document.getElementById('mode-element')!;
impBtn.addEventListener('click', () => {
  runtimeTarget = 'imperative';
  impBtn.classList.add('active');
  elBtn.classList.remove('active');
  mountViewer();
});
elBtn.addEventListener('click', () => {
  runtimeTarget = 'element';
  elBtn.classList.add('active');
  impBtn.classList.remove('active');
  mountViewer();
});

const sourceButtons: Array<[string, 'images' | 'html' | 'pdf']> = [
  ['src-images', 'images'],
  ['src-html', 'html'],
  ['src-pdf', 'pdf'],
];
for (const [id, kind] of sourceButtons) {
  const btn = document.getElementById(id)!;
  btn.addEventListener('click', () => {
    sourceKind = kind;
    for (const [otherId] of sourceButtons) {
      document.getElementById(otherId)!.classList.toggle('active', otherId === id);
    }
    mountViewer();
  });
}

const rtlBtn = document.getElementById('toggle-rtl')!;
rtlBtn.addEventListener('click', () => {
  direction = direction === 'ltr' ? 'rtl' : 'ltr';
  rtlBtn.textContent = `Direction: ${direction.toUpperCase()}`;
  rtlBtn.classList.toggle('active', direction === 'rtl');
  mountViewer();
});

const soundBtn = document.getElementById('toggle-sound')!;
soundBtn.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  soundBtn.textContent = `Sound: ${soundEnabled ? 'On' : 'Muted'}`;
  soundBtn.classList.toggle('active', soundEnabled);
  activeBook?.setSound({ enabled: soundEnabled });
  activeElement?.setSound({ enabled: soundEnabled });
});

mountViewer();
