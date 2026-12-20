import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dist = 'docs/.vitepress/dist';
const base = new URL(process.env.DOCS_BASE || '/', 'https://books.jcpaiva.dev');
const pages = readdirSync(dist).filter(file => file.endsWith('.html'));
const read = file => readFileSync(join(dist, file), 'utf8');

for (const name of ['index', 'getting-started', 'api', 'adapters', 'customization', 'architecture', 'sound-and-physics']) {
  assert(pages.includes(name + '.html'), `Missing ${name} page`);
}

// Catch missing preloads, broken navigation and assets escaping a project subpath.
for (const file of [...pages, 'demo/index.html']) {
  const page = new URL(file, base);
  for (const [, href] of read(file).matchAll(/\b(?:src|href)="([^"]+)"/g)) {
    const url = new URL(href, page);
    if (url.origin !== base.origin) continue;
    assert(url.pathname.startsWith(base.pathname), `${file} links outside ${base.pathname} via ${href}`);
    const path = decodeURIComponent(url.pathname.slice(base.pathname.length));
    const target = url.pathname.endsWith('/') ? path + 'index.html' : path;
    assert(existsSync(join(dist, target)), `${file} references missing ${target}`);
  }
}

const home = read('index.html');
for (const name of ['core', 'react', 'vue']) {
  assert(home.includes('@paiva-books/' + name), `Missing install instructions for ${name}`);
}
assert(home.includes(`href="${base.pathname}demo/"`), 'Missing live demo link');
assert(read('getting-started.html').includes('id="web-component"'), 'Broken npm README anchor');
assert(readdirSync(join(dist, 'demo/assets')).some(name => /^pdf\.worker.*\.mjs$/.test(name)), 'Missing PDF worker');
console.log(`Verified ${pages.length} documentation pages and the live demo at ${base.pathname}`);
