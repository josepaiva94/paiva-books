import { createHtmlSource } from '@paiva-books/core/html';
import { createImageSource } from '@paiva-books/core/images';
import { createPdfSource } from '@paiva-books/core/pdf';
import {
  createBrandPresets,
  installSettingsFallback,
  createEditorialImagePages,
  createInteractiveHtmlPages,
  createSamplePdfBytes,
} from '@paiva-books/example-shared';
import { PaivaBook, type PaivaBookRef } from '@paiva-books/react';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useMemo, useRef, useState } from 'react';

export function App() {
  useEffect(installSettingsFallback, []);
  const presets = useMemo(() => createBrandPresets(), []);
  const [presetIdx, setPresetIdx] = useState(0);
  const [sourceKind, setSourceKind] = useState<'images' | 'html' | 'pdf'>('images');
  const [customToolbar, setCustomToolbar] = useState(false);
  const [page, setPage] = useState(0);
  const bookRef = useRef<PaivaBookRef>(null);

  const activePreset = presets[presetIdx]!;

  const source = useMemo(() => {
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
  }, [sourceKind]);

  return (
    <div className="layout">
      <header className="masthead">
        <h1>PaivaBooks <small>React</small></h1>
        <div className="sources" role="group" aria-label="Content source">
          {(['images', 'html', 'pdf'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={sourceKind === kind}
              onClick={() => {
                if (kind === sourceKind) return;
                setPage(0);
                setSourceKind(kind);
              }}
            >
              {kind === 'images' ? 'Images' : kind === 'html' ? 'Interactive HTML' : 'Live PDF'}
            </button>
          ))}
        </div>
        <button className="settings" type="button" popoverTarget="settings" aria-label="Book settings">
          <span>{activePreset.name}</span>
        </button>
      </header>

      <aside id="settings" popover="auto" aria-label="Book settings">
        <h2>Book settings</h2>
        <div className="preset-list" role="group" aria-label="Brand preset">
          {presets.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              className="preset-card"
              data-preset-id={p.id}
              aria-pressed={idx === presetIdx}
              onClick={() => setPresetIdx(idx)}
            >
              <strong>{p.name}</strong>
              <small>{p.tagline}</small>
            </button>
          ))}
        </div>
        <h3>React controls</h3>
        <div className="btn-row">
          <button type="button" aria-pressed={customToolbar} onClick={() => setCustomToolbar((v) => !v)}>
            Custom toolbar portal
          </button>
          <button type="button" onClick={() => void bookRef.current?.goToPage(0)}>
            Cover
          </button>
        </div>
        <p>Drag a corner or tap the edge to turn a page. Double-tap to zoom.</p>
      </aside>

      <main className="stage-wrap">
        <PaivaBook
          ref={bookRef}
          source={source}
          page={page}
          theme={activePreset.theme}
          materials={activePreset.materials}
          branding={activePreset.branding}
          style={{ width: '100%', height: '100%' }}
          onPageChange={(e) => setPage(e.page)}
          renderToolbar={
            customToolbar
              ? ({ book, state }) => (
                  <div className="custom-bar">
                    <button type="button" onClick={() => void book.prev()}>
                      Previous
                    </button>
                    <button type="button" onClick={() => void book.next()}>
                      Next
                    </button>
                    <span className="pill">
                      {activePreset.name} · Page {state.currentPage + 1} / {state.pageCount}
                    </span>
                  </div>
                )
              : undefined
          }
        />
      </main>
    </div>
  );
}
