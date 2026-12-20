import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const registry = 'https://registry.npmjs.org';
export const packages = ['core', 'react', 'vue'];
const integrity = bytes => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-cache' });
  assert(response.ok, `${url} returned HTTP ${response.status}`);
  return response;
}

export async function metadata(pkg) {
  return (await get(`${registry}/@paiva-books%2f${pkg}`)).json();
}

export function matches(pkg, version, expected, doc) {
  const name = '@paiva-books/' + pkg;
  assert.equal(doc.name, name);
  const manifest = doc.versions[version];
  if (!manifest) return false;
  assert.equal(manifest.dist.integrity, expected, `${name}@${version} already exists with different contents`);
  if (pkg !== 'core') assert.equal(manifest.dependencies['@paiva-books/core'], version);
  return true;
}

export async function verifyDownload({ pkg, version, expected }, channel) {
  // A new version and its tarball can reach the public registry at different times.
  const deadline = Date.now() + 10 * 60_000;
  do {
    let doc;
    try {
      doc = await metadata(pkg);
    } catch (error) {
      console.warn(error.message);
    }
    if (doc && matches(pkg, version, expected, doc) && doc['dist-tags'][channel] === version) {
      const url = `${registry}/@paiva-books/${pkg}/-/${pkg}-${version}.tgz`;
      assert.equal(doc.versions[version].dist.tarball, url);
      let bytes;
      try {
        bytes = await (await get(url)).arrayBuffer();
      } catch (error) {
        console.warn(error.message);
      }
      if (bytes) {
        assert.equal(integrity(new Uint8Array(bytes)), expected, `Unexpected ${pkg} download`);
        console.log(`Verified @paiva-books/${pkg}@${version} on ${channel}`);
        return;
      }
    }
    await delay(15_000);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for @paiva-books/${pkg}@${version} on ${channel}. Re-run the failed job.`);
}

export async function publishAll(archives, channel, { inspect, publish, verify }) {
  // Detect collisions across all three names before making the first write.
  const existing = await Promise.all(archives.map(async ({ pkg, version, expected }) =>
    matches(pkg, version, expected, await inspect(pkg))));
  for (const [index, archive] of archives.entries()) {
    if (!existing[index]) await publish(archive, channel);
    else console.log(`${archive.pkg} matches npm, skipping publication`);
    await verify(archive, channel);
  }
}

if (import.meta.main) {
  const [version, channel] = process.argv.slice(2);
  assert.equal(process.env.GITHUB_EVENT_NAME, 'push');
  assert.equal(process.env.GITHUB_REF, 'refs/tags/v' + version);
  assert.equal(process.env.GITHUB_REPOSITORY, 'josepaiva94/paiva-books');
  assert.equal(channel, version.includes('-') ? 'next' : 'latest');
  const [major, minor, patch] = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim().split('.').map(Number);
  assert(major > 11 || (major === 11 && (minor > 5 || (minor === 5 && patch >= 1))), 'npm 11.5.1+ is required for OIDC');
  const archives = packages.map(pkg => {
    const file = `./dist/npm/paiva-books-${pkg}-${version}.tgz`;
    return { pkg, file, version, expected: integrity(readFileSync(file)) };
  });
  await publishAll(archives, channel, {
    inspect: metadata,
    verify: verifyDownload,
    publish({ file }, tag) {
      execFileSync('npm', ['publish', file, '--access', 'public', '--provenance',
        '--ignore-scripts', '--registry', registry, '--tag', tag], { stdio: 'inherit' });
    },
  });
}
