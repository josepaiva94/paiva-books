import { createHtmlSource } from '@paiva-books/core/html';
import { createImageSource } from '@paiva-books/core/images';
import { createPdfSource } from '@paiva-books/core/pdf';
import {
  createBrandPresets,
  createEditorialImagePages,
  createInteractiveHtmlPages,
  createSamplePdfBytes,
} from '@paiva-books/example-shared';
import { PaivaBook, type PaivaBookRef } from '@paiva-books/react';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useMemo, useRef, useState } from 'react';

export function App() {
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
      <aside className="sidebar">
        <h1>PaivaBooks React</h1>
        <p className="subtitle">Controlled Page · Portal Slots · Ref API</p>

        <section className="group">
          <h2>Content Source</h2>
          <div className="btn-row">
            {(['images', 'html', 'pdf'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                className={`chip ${sourceKind === kind ? 'active' : ''}`}
                onClick={() => {
                  setPage(0);
                  setSourceKind(kind);
                }}
              >
                {kind === 'images' ? 'Images' : kind === 'html' ? 'Interactive HTML' : 'Live PDF'}
              </button>
            ))}
          </div>
        </section>

        <section className="group">
          <h2>White-Label Brand Presets</h2>
          <div className="preset-list">
            {presets.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                className={`preset-card ${idx === presetIdx ? 'active' : ''}`}
                onClick={() => setPresetIdx(idx)}
              >
                <strong>{p.name}</strong>
                <small>{p.tagline}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="group">
          <h2>Toolbar Portal</h2>
          <div className="btn-row">
            <button
              type="button"
              className={`chip ${customToolbar ? 'active' : ''}`}
              onClick={() => setCustomToolbar((v) => !v)}
            >
              {customToolbar ? 'Custom React Portal' : 'Default Reader UI'}
            </button>
            <button
              type="button"
              className="chip"
              onClick={() => void bookRef.current?.goToPage(0)}
            >
              Cover
            </button>
          </div>
        </section>
      </aside>

      <main className="stage-wrap">
        <PaivaBook
          key={customToolbar ? 'custom-tb' : 'default-tb'}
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
                  <div className="custom-react-bar">
                    <button type="button" onClick={() => void book.prev()}>
                      ← Prev
                    </button>
                    <button type="button" onClick={() => void book.next()}>
                      Next →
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
