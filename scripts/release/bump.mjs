import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import semver from 'semver';
import { checkChannel, releasePlan } from './prepare.mjs';
import { metadata, packages } from './publish.mjs';

const usage = 'pnpm release <patch|minor|major> [--dry-run] [--notes "Release highlights"]';
const branch = 'refs/heads/main';

function planBump(cwd, kind) {
  const versions = {};
  const files = packages.map(pkg => {
    const path = `packages/${pkg}/package.json`;
    const file = join(cwd, path);
    const before = readFileSync(file, 'utf8');
    const manifest = JSON.parse(before);
    assert.equal(manifest.name, `@paiva-books/${pkg}`, `Unexpected package in ${path}`);
    versions[pkg] = manifest.version;
    return { path, file, before, manifest };
  });
  const current = releasePlan(`v${versions.core}`, versions);
  const version = semver.inc(current.version, kind);
  assert(version, `Cannot increment ${current.version}`);
  for (const entry of files) {
    // Preserve the formatting and workspace:* references in each manifest.
    entry.after = entry.before.replace(/("version"\s*:\s*")[^"]+"/, (_, prefix) => prefix + version + '"');
    assert.deepEqual(JSON.parse(entry.after), { ...entry.manifest, version });
  }
  return { files, current, version, tag: `v${version}`, channel: 'latest' };
}

function checkWorkspace(cwd) {
  for (const script of ['test:release', 'typecheck', 'pack:release', 'test']) {
    execFileSync('pnpm', [script], { cwd, stdio: 'inherit' });
  }
}

function releaseRemote(git, base, tag) {
  const tracking = git('for-each-ref', '--format=%(upstream:remotename)%09%(upstream:remoteref)', branch);
  const [remote, upstream] = tracking.split('\t');
  assert(remote && remote !== '.' && upstream === branch, 'Set main to track a remote main branch first.');
  // The ref check and atomic push must target the same repository.
  assert(git('remote', 'get-url', '--push', '--all', remote) === git('remote', 'get-url', remote),
    'Use a single matching fetch and push URL for the release remote.');
  const ref = `refs/tags/${tag}`;
  const refs = git('ls-remote', '--refs', remote, branch, ref).split('\n');
  assert(refs.includes(`${base}\t${branch}`), `Sync main with ${remote}/main before releasing.`);
  assert(!refs.some(line => line.endsWith(`\t${ref}`)), `Remote tag ${tag} already exists.`);
  return remote;
}

export async function release(args, { cwd = process.cwd(), inspect = metadata, check = checkWorkspace } = {}) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { 'dry-run': { type: 'boolean' }, notes: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help) return console.log(usage);
  const [kind] = positionals;
  assert(positionals.length === 1 && ['patch', 'minor', 'major'].includes(kind), usage);
  const plan = planBump(cwd, kind);
  const { files, current, version, tag } = plan;
  const paths = files.map(f => f.path);
  const notes = values.notes?.trim();
  console.log(`PaivaBooks ${kind} • ${current.tag} → ${tag} • npm latest`);
  if (values['dry-run']) {
    console.log(`Dry run. Would update ${paths.join(', ')}, run checks, commit and push main with ${tag}.`);
    if (notes) console.log(notes);
    return;
  }

  const git = (...argv) => execFileSync('git', argv, { cwd, encoding: 'utf8', stdio: 'pipe' }).trimEnd();
  const base = git('rev-parse', 'HEAD');
  const onBase = () => git('branch', '--show-current') === 'main' && git('rev-parse', 'HEAD') === base;
  const clean = () => {
    assert(onBase(), 'Release from main. The branch and HEAD must stay unchanged during checks.');
    assert(!git('status', '--porcelain', '-uall'), 'Commit or set aside all changes before releasing.');
    assert(!git('tag', '--list', tag), `Local tag ${tag} already exists.`);
  };
  clean();
  const remote = releaseRemote(git, base, tag);
  await Promise.all(packages.map(async pkg => {
    const doc = await inspect(pkg);
    checkChannel(plan, doc['dist-tags']);
    assert(!doc.versions[version], `@paiva-books/${pkg}@${version} is already on npm.`);
  }));

  clean();
  try {
    for (const { file, before, after } of files) {
      assert(readFileSync(file, 'utf8') === before, `${file} changed during preflight.`);
      writeFileSync(file, after);
    }
    await check(cwd);
    assert(onBase(), 'The current branch or commit changed during checks.');
    assert.equal(git('status', '--porcelain', '-uall'), paths.map(path => ` M ${path}`).join('\n'),
      'Unexpected workspace changes during checks.');
    for (const { file, after } of files) {
      assert(readFileSync(file, 'utf8') === after, `${file} changed during checks.`);
    }
    git('commit', '--only', '-m', `chore(release): bump core, React and Vue to ${version}`, '--', ...paths);
  } catch (error) {
    // Undo only our own pending edits. Never reset Git or overwrite concurrent edits.
    if (onBase()) {
      const staged = git('diff', '--cached', '--name-only').split('\n');
      for (const { path, file, before, after } of files) {
        if (!staged.includes(path) && existsSync(file) && readFileSync(file, 'utf8') === after) {
          writeFileSync(file, before);
        }
      }
    }
    throw error;
  }

  const commit = git('rev-parse', 'HEAD');
  console.log(`Created ${commit} on main.`);
  assert.equal(git('rev-parse', 'HEAD^'), base);
  assert.equal(git('diff', '--name-only', base, commit), paths.join('\n'));
  for (const { path, after } of files) {
    assert(git('show', `${commit}:${path}`) === after.trimEnd(), `Unexpected committed changes in ${path}.`);
  }
  const ref = `refs/tags/${tag}`;
  git('tag', '-a', tag, commit, '--cleanup=whitespace', '-m', `PaivaBooks ${tag}`, ...(notes ? ['-m', notes] : []));
  console.log(`Pushing main and ${tag} together to ${remote}.`);
  try {
    git('push', '--atomic', '--no-follow-tags', remote, `${commit}:${branch}`, `${ref}:${ref}`);
  } catch (error) {
    throw new Error(`${error.message}\nKept the local commit and ${tag}. Check the remote before retrying the push. See RELEASING.md.`);
  }
  console.log(`Pushed ${tag}. Follow publication at https://github.com/josepaiva94/paiva-books/actions/workflows/release.yml`);
}

if (import.meta.main) {
  release(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
