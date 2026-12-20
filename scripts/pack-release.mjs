import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const output = resolve('dist/npm');
const license = readFileSync('LICENSE', 'utf8');
const core = JSON.parse(readFileSync('packages/core/package.json', 'utf8'));
const entry = readFileSync('packages/core/dist/index.js', 'utf8');
assert.doesNotMatch(entry, /pdfjs|ui\/index|createDefaultUI|createPdfSource|HtmlPageSource|ImagePageSource/,
  'Core must keep UI and page adapters out of its main entry');
mkdirSync(output, { recursive: true });

for (const name of ['core', 'react', 'vue']) {
  // pnpm rewrites the wrappers' workspace:* dependency and adds the root licence.
  const archive = join(output, `paiva-books-${name}-${core.version}.tgz`);
  execFileSync('pnpm', ['--dir', `packages/${name}`, 'pack', '--out', archive], { stdio: 'pipe' });
  const tar = (...args) => execFileSync('tar', args, { encoding: 'utf8' });
  const files = new Set(tar('-tzf', archive).trim().split('\n'));
  const manifest = JSON.parse(tar('-xOf', archive, 'package/package.json'));

  assert.equal(manifest.name, `@paiva-books/${name}`);
  assert.equal(manifest.version, core.version);
  assert.equal(manifest.repository.url, 'git+https://github.com/josepaiva94/paiva-books.git');
  assert.equal(manifest.repository.directory, `packages/${name}`);
  assert.equal(manifest.publishConfig.access, 'public');
  assert.equal(manifest.license, 'MIT');
  assert.equal(tar('-xOf', archive, 'package/LICENSE'), license);
  assert(files.has('package/README.md'), `Missing README for ${name}`);
  for (const file of files) {
    assert(/^package\/(dist\/|README\.md$|LICENSE$|package\.json$)/.test(file), `Unexpected file ${file}`);
  }
  for (const entry of Object.values(manifest.exports)) {
    for (const target of typeof entry === 'string' ? [entry] : Object.values(entry)) {
      assert(files.has(target.replace(/^\.\//, 'package/')), `Missing export ${name} ${target}`);
    }
  }
  if (name === 'core') {
    assert(manifest.dependencies['@types/three'], 'Core declarations expose Three.js types');
  } else {
    assert.equal(manifest.dependencies['@paiva-books/core'], core.version);
    const declarations = [...files].filter(file => file.endsWith('.d.ts'));
    const types = tar('-xOf', archive, ...declarations);
    assert.match(types, /from ['"]@paiva-books\/core['"]/, `${name} must import the public core types`);
    assert.doesNotMatch(types, /\/core\/src\//, `${name} declarations reference workspace source`);
  }
  console.log(`Verified ${archive} (${files.size} files)`);
}
