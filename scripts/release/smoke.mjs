import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { packages } from './publish.mjs';

const [version, channel] = process.argv.slice(2);
const cwd = mkdtempSync(join(tmpdir(), 'paiva-books-consumer-'));
const run = (bin, args) => execFileSync(bin, args, { cwd, stdio: 'inherit' });
const tarballs = packages.map(pkg => resolve(`dist/npm/paiva-books-${pkg}-${version}.tgz`));
for (const file of tarballs) {
  // A rehearsal may use an already published version. Check the files without contacting npm.
  run('npm', ['publish', file, '--dry-run', '--offline', '--cache', join(cwd, 'cache'),
    '--ignore-scripts', '--access', 'public', '--tag', channel, '--loglevel', 'error']);
}

writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
run('npm', ['install', '--ignore-scripts', '--no-fund', '--no-audit', ...tarballs,
  'react@19', 'react-dom@19', '@types/node@24', '@types/react@19', '@types/react-dom@19',
  'vue@3', 'typescript@5.9.3', 'vite@8.4.5']);
const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'));
assert(!Object.keys(lock.packages).some(path => path.endsWith('node_modules/esbuild')),
  'Unexpected esbuild install script in the Vite 8 consumer');
for (const pkg of packages) {
  const name = '@paiva-books/' + pkg;
  const entry = lock.packages['node_modules/' + name];
  assert.equal(entry.version, version);
  assert(entry.resolved.startsWith('file:'), `Expected the local ${name} archive`);
  assert(!entry.hasInstallScript, `${name} must install without lifecycle scripts`);
  if (pkg !== 'core') assert.equal(entry.dependencies['@paiva-books/core'], version);
}

writeFileSync(join(cwd, 'reader.ts'), `
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { h } from 'vue';
import { renderToString as vueSSR } from 'vue/server-renderer';
import { defineConfig } from 'vite';
import { createPlaceholderSource } from '@paiva-books/core';
import { paivaBooks } from '@paiva-books/core/vite';
import { createDefaultUI } from '@paiva-books/core/ui';
import { PaivaBook as ReactReader } from '@paiva-books/react';
import { PaivaBook as VueReader } from '@paiva-books/vue';

defineConfig({ plugins: [paivaBooks()] });
const source = createPlaceholderSource({ pageCount: 8 });
assert.equal(await source.getPageCount(), 8);
assert.equal(typeof createDefaultUI, 'function');
assert.match(renderToString(createElement(ReactReader, { source })), /data-pb-react-host/);
assert.match(await vueSSR(h(VueReader, { source })), /data-pb-vue-host/);
await source.dispose();
`);
run('node', ['node_modules/typescript/bin/tsc', '--strict', '--module', 'ESNext',
  '--moduleResolution', 'Bundler', '--target', 'ES2022', 'reader.ts']);
run('node', ['reader.js']);
console.log('Clean install, public types and server rendering passed.');

// Resolve Vite and PaivaBooks from the clean npm install, including on CI.
copyFileSync(new URL('./consumer-build.mjs', import.meta.url), join(cwd, 'consumer-build.mjs'));
run('node', ['consumer-build.mjs']);
