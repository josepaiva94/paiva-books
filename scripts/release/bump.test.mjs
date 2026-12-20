import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { release } from './bump.mjs';
import { packages } from './publish.mjs';

const path = pkg => `packages/${pkg}/package.json`;
const versions = { patch: '2.4.10', minor: '2.5.0', major: '3.0.0' };

// Keep the test process's disposable repositories independent of any parent Git hook.
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY']) {
  delete process.env[key];
}
process.env.GIT_CONFIG_GLOBAL = devNull;

function fixture(t) {
  const temp = mkdtempDisposableSync(join(tmpdir(), 'paiva-books-bump-'));
  t.after(() => temp.remove());
  const cwd = join(temp.path, 'checkout');
  const repo = join(temp.path, 'remote.git');
  const inDirectory = dir => (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trimEnd();
  inDirectory(temp.path)('init', '--bare', '-b', 'main', repo);
  inDirectory(temp.path)('init', '-b', 'main', cwd);
  const git = inDirectory(cwd);
  const remote = inDirectory(repo);
  git('config', 'user.name', 'Release test');
  git('config', 'user.email', 'release@example.invalid');
  git('remote', 'add', 'team/books', repo);
  const read = pkg => readFileSync(join(cwd, path(pkg)), 'utf8');
  const write = (pkg, text) => writeFileSync(join(cwd, path(pkg)), text);
  for (const pkg of packages) {
    mkdirSync(join(cwd, 'packages', pkg), { recursive: true });
    const dependencies = pkg === 'core' ? {} : { '@paiva-books/core': 'workspace:*' };
    write(pkg, JSON.stringify({ name: '@paiva-books/' + pkg, version: '2.4.9', dependencies }) + '\n');
  }
  git('add', 'packages');
  git('commit', '-m', 'Initial packages');
  git('push', '-u', 'team/books', 'main');
  const base = git('rev-parse', 'HEAD');
  const output = t.mock.method(console, 'log', () => {});
  const inspect = () => ({ versions: {}, 'dist-tags': { latest: '2.4.9' } });
  const run = (args, options) => release(args, { cwd, inspect, check: () => {}, ...options });
  return { git, remote, base, run, read, write, output, cwd };
}

for (const [kind, version] of Object.entries(versions)) {
  test(`${kind} pushes a single scoped commit and its annotated tag to main's upstream`, async t => {
    const { git, remote, base, run, read } = fixture(t);
    const original = packages.map(read);
    const notes = '## Highlights\n\nA new reader & improved controls.';
    const tag = 'v' + version;
    const checks = [];
    git('tag', '-a', 'unrelated', '-m', 'Keep local');
    git('config', 'push.followTags', 'true');
    await run([kind, '--notes', notes], {
      check() {
        assert.equal(git('rev-parse', 'HEAD'), base);
        assert.equal(git('tag', '--list', tag), '');
        for (const [i, pkg] of packages.entries()) {
          assert.equal(read(pkg), original[i].replace('2.4.9', version));
          checks.push(pkg);
        }
      },
    });
    assert.deepEqual(checks, packages);
    assert.equal(git('status', '--porcelain'), '');
    assert.equal(remote('rev-parse', 'main^'), base);
    assert.equal(remote('rev-parse', 'main'), git('rev-parse', 'HEAD'));
    assert.equal(remote('log', '-1', '--format=%s'), `chore(release): bump core, React and Vue to ${version}`);
    assert.equal(remote('diff', '--name-only', base, 'main'), packages.map(path).join('\n'));
    assert.equal(remote('tag', '--list'), tag);
    assert.equal(remote('cat-file', '-t', tag), 'tag');
    assert.equal(remote('rev-parse', tag + '^{commit}'), remote('rev-parse', 'main'));
    assert.equal(remote('for-each-ref', '--format=%(contents:body)', 'refs/tags/' + tag), notes);
    for (const pkg of packages) assert.equal(remote('show', 'main:' + path(pkg)), read(pkg).trimEnd());
  });
}

test('preview is offline and read-only, and malformed commands never release', async t => {
  const { git, remote, base, run, output } = fixture(t);
  const unexpected = () => assert.fail('Unexpected registry lookup or checks');
  for (const [kind, version] of Object.entries(versions)) {
    await run([kind, '--dry-run'], { check: unexpected, inspect: unexpected });
    assert(output.mock.calls.some(c => c.arguments[0].includes('v2.4.9 → v' + version)));
  }
  for (const args of [[], ['latest'], ['patch', 'minor'], ['major', '--dryrun'], ['minor', '--notes']]) {
    await assert.rejects(run(args), /pnpm release|Unknown option|argument missing|requires|expects/i);
  }
  assert.equal(git('rev-parse', 'HEAD'), base);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(remote('tag'), '');
});

test('rejects a detached checkout, uncommitted changes and mismatched versions', async t => {
  const { git, remote, run, read, write, base } = fixture(t);
  git('switch', '--detach');
  await assert.rejects(run(['patch']), /from main/);
  git('switch', 'main');
  const vue = read('vue');
  write('vue', vue + '\n');
  await assert.rejects(run(['patch']), /set aside/);
  assert.equal(read('vue'), vue + '\n');
  write('vue', vue.replace('2.4.9', '2.4.8'));
  await assert.rejects(run(['patch']), /must match/);
  assert.equal(remote('rev-parse', 'main'), base);
});

test('refuses existing tags, unavailable npm versions and an out-of-sync main', async t => {
  const { git, remote, base, run } = fixture(t);
  git('tag', 'v2.4.10');
  await assert.rejects(run(['patch']), /Local tag/);
  remote('tag', 'v2.5.0');
  await assert.rejects(run(['minor']), /Remote tag/);
  const inspect = pkg => ({ versions: pkg === 'vue' ? { '3.0.0': {} } : {}, 'dist-tags': {} });
  await assert.rejects(run(['major'], { inspect }), /vue@3.0.0 is already on npm/);
  assert.equal(git('status', '--porcelain'), '');
  git('commit', '--allow-empty', '-m', 'Local changes');
  await assert.rejects(run(['major']), /Sync main/);
  assert.equal(remote('rev-parse', 'main'), base);
});

test('rechecks the worktree after registry lookups and never includes unrelated files', async t => {
  const { cwd, git, remote, base, run } = fixture(t);
  const inspect = pkg => {
    if (pkg === 'vue') writeFileSync(join(cwd, 'unrelated.txt'), 'unsaved work');
    return { versions: {}, 'dist-tags': {} };
  };
  await assert.rejects(run(['minor'], { inspect }), /set aside/);
  assert.equal(git('status', '--porcelain'), '?? unrelated.txt');
  assert.equal(git('rev-parse', 'HEAD'), base);
  assert.equal(remote('tag'), '');
});

test('a failed check restores only the pending bump and preserves concurrent edits', async t => {
  const { git, remote, base, run, read, write } = fixture(t);
  const fail = () => { throw new Error('Tests failed'); };
  await assert.rejects(run(['minor'], { check: fail }), /Tests failed/);
  assert.equal(git('status', '--porcelain'), '');
  const edited = read('vue') + '\n';
  await assert.rejects(run(['minor'], { check: () => write('vue', edited) }), /changed during checks/);
  assert.equal(read('vue'), edited);
  assert.equal(git('status', '--porcelain'), ' M ' + path('vue'));
  assert.equal(git('rev-parse', 'HEAD'), base);
  assert.equal(remote('tag'), '');
});

test('a tag created remotely during checks rejects the entire push and retains local work', async t => {
  const { git, remote, base, run } = fixture(t);
  const tag = 'v2.4.10';
  await assert.rejects(run(['patch'], { check: () => remote('tag', tag) }), /git push --atomic/);
  assert.equal(remote('rev-parse', 'main'), base);
  assert.equal(remote('rev-parse', tag), base);
  assert.equal(git('rev-parse', 'HEAD^'), base);
  assert.equal(git('rev-parse', tag + '^{commit}'), git('rev-parse', 'HEAD'));
  assert.equal(git('status', '--porcelain'), '');
});
