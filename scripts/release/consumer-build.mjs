import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, createLogger } from 'vite';
import { paivaBooks } from '@paiva-books/core/vite';

// smoke.mjs runs this inside a fresh npm project. Use actual browser entry
// points, including a statically imported React DOM client in the largest one.
const root = mkdtempSync(join(import.meta.dirname, 'app-'));
writeFileSync(join(root, 'index.html'), '<div id="book"></div><script type="module" src="./main.js"></script>');

async function bundle(label, source, plugins = [paivaBooks()]) {
  writeFileSync(join(root, 'main.js'), source);
  const logger = createLogger('warn');
  const { output } = await build({
    root, configFile: false, plugins, customLogger: logger, build: { write: false },
  });
  assert(!logger.hasWarned, `${label} produced build warnings`);
  const chunks = output.filter(file => file.type === 'chunk');
  const largest = Math.max(...chunks.map(chunk => Buffer.byteLength(chunk.code)));
  console.log(`${label} largest JavaScript chunk: ${largest} bytes`);
  assert(largest < 500_000, `${label} exceeds 500 kB`);
  return chunks;
}

const state = await bundle('State model', `
  import { BookStateModel } from '@paiva-books/core';
  window.Model = BookStateModel;
`);
assert.equal(state.length, 1, 'State-only imports should have no renderer or empty chunks');
assert(Buffer.byteLength(state[0].code) < 8_000, 'State-only imports retained Three.js');

const setup = `
  import { createPlaceholderSource } from '@paiva-books/core';
  const source = createPlaceholderSource({ pageCount: 8 });
  const host = document.getElementById('book');
`;
const clients = [
  ['Vanilla', setup + `
    import { PaivaBook } from '@paiva-books/core';
    import { createDefaultUI } from '@paiva-books/core/ui';
    new PaivaBook(host, { source, ui: createDefaultUI() });
  `, []],
  ['React', setup + `
    import { createElement } from 'react';
    import { createRoot } from 'react-dom/client';
    import { PaivaBook } from '@paiva-books/react';
    createRoot(host).render(createElement(PaivaBook, { source }));
  `],
  ['Vue', setup + `
    import { createApp, h } from 'vue';
    import { PaivaBook } from '@paiva-books/vue';
    createApp({ render: () => h(PaivaBook, { source }) }).mount(host);
  `],
];

for (const [label, source, plugins] of clients) {
  const chunks = await bundle(label, source, plugins);
  const renderer = chunks.find(chunk => chunk.isDynamicEntry && chunk.facadeModuleId?.includes('/webgl-'));
  assert(renderer && renderer.moduleIds.some(id => id.endsWith('/three.module.js')),
    `${label} must keep the WebGL renderer in the dynamic import`);
  if (label !== 'Vanilla') {
    assert(chunks.some(chunk => chunk.name === 'three-core'), `${label} must split Three.js core`);
  }
}
