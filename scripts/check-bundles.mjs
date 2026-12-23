import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// Compare both paths with the 0.1.2 builds. Moving code between files
// alone must not pass the full 3D startup budget.
const baseline = {
  vanilla: { flat: 399387, flatGzip: 110697, bytes: 722181, gzip: 188765 },
  vue: { flat: 475544, flatGzip: 139593, bytes: 798338, gzip: 217661 },
  react: { flat: 629951, flatGzip: 181414, bytes: 952745, gzip: 259482 },
};

for (const [demo, before] of Object.entries(baseline)) {
  const dist = `examples/${demo}/dist`;
  const manifest = JSON.parse(readFileSync(`${dist}/.vite/manifest.json`, 'utf8'));
  const entry = 'index.html';
  const webgl = manifest[entry].dynamicImports.find(id => id.includes('/webgl-'));
  assert(webgl, `${demo} must defer WebGL until a context is available`);
  const core = manifest[entry].imports?.find(id => manifest[id].name === 'three-core');
  assert(core && manifest[webgl].imports?.includes(core), `${demo} must share one Three.js core with WebGL`);
  const visited = new Set();
  const total = { bytes: 0, gzip: 0 };

  function include(id) {
    if (visited.has(id)) return;
    visited.add(id);
    const chunk = manifest[id];
    const js = readFileSync(`${dist}/${chunk.file}`);
    assert(js.length < 500_000, `${demo} startup chunk ${chunk.file} exceeds 500 kB`);
    total.bytes += js.length;
    total.gzip += gzipSync(js).length;
    for (const dep of chunk.imports ?? []) include(dep);
  }

  include(entry);
  assert(!visited.has(webgl), `${demo} statically includes the renderer`);
  const fallback = { ...total };
  include(webgl);
  assert(total.bytes - fallback.bytes > 300000, `${demo} eagerly shipped WebGL dependencies`);
  for (const name of ['pdf', 'courtyard', 'fieldNotes', ...(demo === 'vanilla' ? ['element'] : [])]) {
    const id = Object.keys(manifest).find(key => manifest[key].name === name);
    assert(id && manifest[id].isDynamicEntry && !visited.has(id), `${demo} must defer ${name}`);
  }
  console.log(`${demo} startup JS (bytes, gzip)  2D ${fallback.bytes}, ${fallback.gzip}  3D ${total.bytes}, ${total.gzip}`);
  assert(fallback.bytes < before.flat && fallback.gzip < before.flatGzip, `${demo} 2D startup size regressed`);
  assert(total.bytes < before.bytes && total.gzip < before.gzip, `${demo} 3D startup size regressed`);
}
