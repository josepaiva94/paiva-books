import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import semver from 'semver';
import { metadata, packages } from './publish.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

export function releasePlan(tag, versions) {
  const version = tag.slice(1);
  assert(tag.startsWith('v') && semver.valid(version) === version, 'Expected vX.Y.Z or a SemVer prerelease');
  for (const pkg of packages) {
    assert.equal(versions[pkg], version, `@paiva-books/${pkg} must match ${tag}`);
  }
  return { version, tag, channel: semver.prerelease(version) ? 'next' : 'latest' };
}

export function previousTag({ version, channel }, tags) {
  const older = tags.filter(t => t.startsWith('v') && semver.valid(t.slice(1)) === t.slice(1)
    && semver.lt(t, version) && (channel === 'next' || !semver.prerelease(t)));
  return older.sort(semver.rcompare)[0];
}

export function checkChannel({ version, channel }, tags) {
  for (const name of new Set(['latest', channel])) {
    if (tags[name]) assert(semver.gte(version, tags[name]), `Refusing to release ${version} behind ${name} (${tags[name]})`);
  }
}

export function releaseNotes(plan, previous, log, highlights = '') {
  const { tag, version, channel } = plan;
  const repo = 'https://github.com/josepaiva94/paiva-books';
  const changes = log.split('\n').filter(Boolean).map(line => {
    const sha = line.slice(0, 40);
    const subject = line.slice(41).replace(/[\\*_\[\]`<>]/g, '\\$&');
    return `- ${subject} ([${sha.slice(0, 7)}](${repo}/commit/${sha}))`;
  });
  const rows = packages.map(pkg =>
    `| [@paiva-books/${pkg}](https://www.npmjs.com/package/@paiva-books/${pkg}/v/${version}) | \`npm install @paiva-books/${pkg}@${version}\` |`);
  return [
    channel === 'next' ? '**Prerelease** · Published on npm under `next`.' : '',
    highlights,
    '[Getting started](https://books.jcpaiva.dev/getting-started.html) · [Live reader](https://books.jcpaiva.dev/demo/) · [API](https://books.jcpaiva.dev/api.html)',
    changes.length && '## Changes' + (previous ? ` since ${previous}` : ''),
    changes.slice(0, 30).join('\n'),
    previous ? `[Full changelog](${repo}/compare/${previous}...${tag})` : '',
    '## Install',
    ['| Package | Command |', '| --- | --- |', ...rows].join('\n'),
    'Both wrappers install the matching core package. Verify the downloads with `shasum -a 256 -c SHA256SUMS`.',
  ].filter(Boolean).join('\n\n') + '\n';
}

if (import.meta.main) {
  const versions = Object.fromEntries(packages.map(pkg => [
    pkg, JSON.parse(readFileSync(`packages/${pkg}/package.json`, 'utf8')).version,
  ]));
  const tag = process.env.GITHUB_EVENT_NAME === 'push' ? process.env.GITHUB_REF_NAME : `v${versions.core}`;
  const plan = releasePlan(tag, versions);
  let highlights = '';
  if (process.env.GITHUB_EVENT_NAME === 'push') {
    assert.equal(git('rev-parse', `refs/tags/${tag}^{commit}`), git('rev-parse', 'HEAD'));
    if (git('cat-file', '-t', `refs/tags/${tag}`) === 'tag') {
      highlights = git('for-each-ref', '--format=%(contents:body)', `refs/tags/${tag}`);
    }
    for (const pkg of packages) checkChannel(plan, (await metadata(pkg))['dist-tags']);
  }
  const previous = previousTag(plan, git('tag', '--merged', 'HEAD', '--list', 'v*').split('\n'));
  const log = git('log', '--no-merges', '--format=%H %s', '-30', previous ? `${previous}..HEAD` : 'HEAD');
  mkdirSync('dist/npm', { recursive: true });
  writeFileSync('dist/npm/notes.md', releaseNotes(plan, previous, log, highlights));
  console.log(`${tag} → npm ${plan.channel}`);
  if (process.env.GITHUB_OUTPUT) {
    for (const [key, value] of Object.entries(plan)) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}
