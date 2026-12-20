import assert from 'node:assert/strict';
import test from 'node:test';
import { checkChannel, previousTag, releaseNotes, releasePlan } from './prepare.mjs';
import { packages, publishAll } from './publish.mjs';

const versions = version => ({ core: version, react: version, vue: version });
const stable = releasePlan('v1.0.0', versions('1.0.0'));
const preview = releasePlan('v1.0.0-rc.2', versions('1.0.0-rc.2'));

test('tags must be canonical npm versions matching all three manifests', () => {
  for (const tag of ['1.0.0', 'v1', 'v01.1.0', 'vv1.0.0', 'v1.0.0-01', 'v1.0.0+build', 'v1.0.0\nbad']) {
    assert.throws(() => releasePlan(tag, versions(tag.slice(1))));
  }
  for (const pkg of packages) {
    assert.throws(() => releasePlan('v1.0.0', { ...versions('1.0.0'), [pkg]: '0.9.9' }), /must match/);
  }
});

test('stable and prerelease channels cannot roll back newer versions', () => {
  assert.equal(stable.channel, 'latest');
  assert.equal(preview.channel, 'next');
  checkChannel(stable, { latest: '1.0.0', next: '2.0.0-alpha' });
  assert.throws(() => checkChannel(stable, { latest: '1.0.1' }), /behind latest/);
  assert.throws(() => checkChannel(preview, { latest: '1.0.0' }), /behind latest/);
  assert.throws(() => checkChannel(preview, { next: '1.0.0-rc.10' }), /behind next/);
});

test('notes include direct commits, tag body, comparison and versioned install links', () => {
  const tags = ['misc', 'v1.0.0-rc.1', 'v0.9.0', 'v0.10.0', 'v1.0.0', 'v2.0.0'];
  assert.equal(previousTag(stable, tags), 'v0.10.0');
  assert.equal(previousTag(preview, tags), 'v1.0.0-rc.1');
  const log = 'a'.repeat(40) + ' fix(core): restore bookmarks';
  const notes = releaseNotes(preview, previousTag(preview, tags), log, 'Migration guidance');
  assert.match(notes, /Migration guidance/);
  assert.match(notes, /restore bookmarks/);
  assert(notes.includes('/compare/v1.0.0-rc.1...v1.0.0-rc.2'));
  for (const pkg of packages) assert(notes.includes(`npm install @paiva-books/${pkg}@1.0.0-rc.2`));
});

const archives = packages.map(pkg => ({ pkg, version: stable.version, expected: pkg + '-integrity' }));
const registry = (pkg, integrity) => ({
  name: '@paiva-books/' + pkg,
  versions: integrity ? {
    [stable.version]: { dist: { integrity }, dependencies: { '@paiva-books/core': stable.version } },
  } : {},
});

function mockPublisher(existing = {}) {
  const events = [];
  return {
    events,
    inspect: pkg => registry(pkg, existing[pkg]),
    publish: ({ pkg }, tag) => events.push(`publish ${pkg} ${tag}`),
    verify: ({ pkg }) => events.push('verify ' + pkg),
  };
}

test('verify core before either wrapper and verify each subsequent publish', async () => {
  const mock = mockPublisher();
  await publishAll(archives, stable.channel, mock);
  assert.deepEqual(mock.events, [
    'publish core latest', 'verify core', 'publish react latest', 'verify react', 'publish vue latest', 'verify vue',
  ]);
});

test('a retry only publishes missing versions and still verifies prior downloads', async () => {
  const mock = mockPublisher({ core: 'core-integrity', react: 'react-integrity' });
  await publishAll(archives, stable.channel, mock);
  assert.deepEqual(mock.events, ['verify core', 'verify react', 'publish vue latest', 'verify vue']);
});

test('a mismatch in the last wrapper blocks all writes', async () => {
  const mock = mockPublisher({ vue: 'different' });
  await assert.rejects(publishAll(archives, stable.channel, mock), /different contents/);
  assert.deepEqual(mock.events, []);
});

test('a failed download blocks all later packages', async () => {
  const mock = mockPublisher();
  mock.verify = () => { throw new Error('unavailable'); };
  await assert.rejects(publishAll(archives, stable.channel, mock), /unavailable/);
  assert.deepEqual(mock.events, ['publish core latest']);
});
