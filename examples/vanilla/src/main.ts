import '@paiva-books/core/theme.css';
import { PaivaBook, type ReadingDirection } from '@paiva-books/core';
import type { PaivaBookElement } from '@paiva-books/core/element';
import { createDefaultUI } from '@paiva-books/core/ui';
import {
  createBrandPresets,
  installSettingsFallback,
  createExampleSource,
  type Edition,
} from '@paiva-books/example-shared';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './styles.css';

const cleanupSettings = installSettingsFallback();
import.meta.hot?.dispose(cleanupSettings);

const presets = createBrandPresets();
let activePreset = presets[0]!;
let runtimeTarget: 'imperative' | 'element' = 'imperative';
let sourceKind: Edition = 'images';
let direction: ReadingDirection = 'ltr';
let soundEnabled = true;

let activeBook: PaivaBook | null = null;
let activeElement: PaivaBookElement | null = null;
let activeSource: ReturnType<typeof createExampleSource> | undefined;

const stage = document.getElementById('stage')!;
const presetList = document.getElementById('preset-list')!;
const presetLabel = document.getElementById('preset-label')!;
const settings = document.getElementById('settings')!;
presetLabel.textContent = activePreset.name;

let mountRequest = 0;
async function mountViewer() {
  const request = ++mountRequest;
  if (runtimeTarget === 'element') {
    await import('@paiva-books/core/element');
    if (request !== mountRequest) return;
  }
  soundEnabled = (activeBook ?? activeElement)?.getState()?.soundEnabled ?? soundEnabled;
  activeBook?.destroy();
  activeBook = null;
  activeElement?.remove();
  activeElement = null;
  stage.replaceChildren();

  const source = createExampleSource(sourceKind, pdfWorkerUrl);
  activeSource = source;
  source.setCovers?.(activePreset.covers);

  if (runtimeTarget === 'imperative') {
    activeBook = new PaivaBook(stage, {
      source,
      theme: activePreset.theme,
      materials: activePreset.materials,
      physics: activePreset.physics,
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
      physics: activePreset.physics,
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
  btn.className = 'preset-card';
  btn.ariaPressed = String(preset === activePreset);
  btn.dataset.presetId = preset.id;
  btn.innerHTML = `<strong>${preset.name}</strong><small>${preset.tagline}</small>`;
  btn.addEventListener('click', () => {
    if (activePreset === preset) return;
    activePreset = preset;
    presetLabel.textContent = preset.name;
    for (const card of presetList.querySelectorAll('.preset-card')) {
      card.ariaPressed = String(card === btn);
    }
    const reader = activeBook ?? activeElement;
    reader?.setTheme(preset.theme);
    reader?.setMaterials(preset.materials);
    reader?.setPhysics(preset.physics);
    reader?.setBranding(preset.branding);
    activeSource?.setCovers?.(preset.covers, reader);
  });
  presetList.appendChild(btn);
}

const impBtn = document.getElementById('mode-imperative')!;
const elBtn = document.getElementById('mode-element')!;
impBtn.addEventListener('click', () => {
  runtimeTarget = 'imperative';
  impBtn.ariaPressed = 'true';
  elBtn.ariaPressed = 'false';
  mountViewer();
});
elBtn.addEventListener('click', () => {
  runtimeTarget = 'element';
  elBtn.ariaPressed = 'true';
  impBtn.ariaPressed = 'false';
  mountViewer();
});

const sourceButtons: Array<[string, Edition]> = [
  ['src-images', 'images'],
  ['src-html', 'html'],
  ['src-pdf', 'pdf'],
];
for (const [id, kind] of sourceButtons) {
  const btn = document.getElementById(id)!;
  btn.addEventListener('click', () => {
    if (sourceKind === kind) return;
    sourceKind = kind;
    for (const [otherId] of sourceButtons) {
      document.getElementById(otherId)!.ariaPressed = String(otherId === id);
    }
    mountViewer();
  });
}

const rtlBtn = document.getElementById('toggle-rtl')!;
rtlBtn.addEventListener('click', () => {
  direction = direction === 'ltr' ? 'rtl' : 'ltr';
  rtlBtn.ariaPressed = String(direction === 'rtl');
  (activeBook ?? activeElement)?.setInteraction({ direction });
});

const soundBtn = document.getElementById('toggle-sound')!;
settings.addEventListener('beforetoggle', () => {
  soundEnabled = (activeBook ?? activeElement)?.getState()?.soundEnabled ?? soundEnabled;
  soundBtn.ariaPressed = String(soundEnabled);
});
soundBtn.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  soundBtn.ariaPressed = String(soundEnabled);
  (activeBook ?? activeElement)?.setSound({ enabled: true, muted: !soundEnabled });
});

mountViewer();
