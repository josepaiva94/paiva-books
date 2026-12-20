import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// Compare the complete graphical startup graph to the pre-split production
// builds. Splitting a file without reducing traffic must not pass this check.
const baseline = {
  vanilla: { bytes: 762410, gzip: 194830 },
  vue: { bytes: 804460, gzip: 217720 },
  react: { bytes: 960520, gzip: 260450 },
};

for (const [demo, before] of Object.entries(baseline)) {
  const dist = `examples/${demo}/dist`;
  const manifest = JSON.parse(readFileSync(`${dist}/.vite/manifest.json`, 'utf8'));
  const entry = 'index.html';
  const webgl = manifest[entry].dynamicImports.find(id => id.includes('/webgl-'));
  assert(webgl, `${demo} must defer WebGL until a context is available`);
  const visited = new Set();
  const total = { bytes: 0, gzip: 0 };

  function include(id) {
    if (visited.has(id)) return;
    visited.add(id);
    const chunk = manifest[id];
    const js = readFileSync(`${dist}/${chunk.file}`);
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
  assert(total.bytes < before.bytes && total.gzip < before.gzip, `${demo} startup size regressed`);
}
