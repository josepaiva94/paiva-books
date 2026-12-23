# Releasing PaivaBooks

Pushing a version tag starts the [Release workflow](./.github/workflows/release.yml). It publishes the three MIT-licensed npm packages and creates a GitHub Release. A push to `main` only publishes the [documentation](https://books.jcpaiva.dev/).

## Release all three packages

Review the changes, demo asset rights and links. Start at the repository root with dependencies installed, a clean `main` branch and your reviewed changes already on GitHub. Run **one** command. Each command pushes to GitHub and starts a public release.

| Command | Use for | Example starting at 0.1.1 |
| --- | --- | --- |
| `pnpm release patch` | Bug fixes | `0.1.2` |
| `pnpm release minor` | New features | `0.2.0` |
| `pnpm release major` | Breaking changes | `1.0.0` |

Use `pnpm release patch --dry-run` for an offline preview. It reads the local manifests and prints the plan. It skips remote checks, builds and all writes.

To include highlights or migration instructions in the generated release notes, supply Markdown with `--notes`. Preview the wording first, then omit `--dry-run` to publish.

```sh
pnpm release minor --dry-run --notes "Describe the new features and any migration steps here."
```

The command reads the remote tracked by `main`, so both `origin` and this checkout’s `josepaiva94/paiva-books` work. Check that the upstream points to the official repository and uses the same URL for fetching and pushing. The command checks that local and remote `main` match, all three versions agree, the tag is available locally and remotely, and each npm package can advance to the requested version.

It updates only the version fields in [core](./packages/core/package.json), [React](./packages/react/package.json) and [Vue](./packages/vue/package.json). Packing replaces the wrappers’ `workspace:*` dependencies with the exact core version. The command runs `pnpm test:release`, `pnpm typecheck`, `pnpm pack:release` and `pnpm test`, then creates one commit and an annotated tag. Git pushes both atomically.

The command finishes after the push. Follow the [Release workflow](https://github.com/josepaiva94/paiva-books/actions/workflows/release.yml) through publication before starting another release. The workflow adds up to 30 commit summaries since the previous version, a full comparison link, documentation and versioned install commands.

## Rehearsals and manual tags

Use **Actions → Release → Run workflow** on a branch for a hosted rehearsal. This runs the checks and provides the archives and notes as an artifact. It has no publishing permissions.

For a prerelease, set the same unused version such as `0.2.0-rc.1` in the three manifests. Keep the wrappers’ `workspace:*` dependencies. Run the [local checks](#verify-locally), commit and push the reviewed changes, then tag that commit. Use the remote name from `git remote` if yours differs.

```sh
version=$(node -p "require('./packages/core/package.json').version")
git tag -a "v$version" -m "PaivaBooks v$version"
git push josepaiva94/paiva-books "refs/tags/v$version"
```

Add a second `-m` to the tag command for highlights or migration instructions.

| Example tag | npm channel | GitHub Release |
| --- | --- | --- |
| `v0.2.0` | `latest` | Latest |
| `v0.2.0-rc.1` | `next` | Prerelease |

Push one tag at a time. The workflow rejects mismatched manifests, invalid SemVer, build metadata and versions older than the target channel. Tag deletions and forced updates do not release anything.

## What runs

- **Checks** install the frozen lockfile, check versions, run release tests and type-check core, React and Vue before any build. The job builds and inspects the npm archives, runs Vitest, checks the demo bundle budgets, builds the docs and exercises the reader in Chromium, Firefox and WebKit.
- **Smoke** downloads those exact archives, verifies SHA-256 checksums, runs offline npm publish previews and installs all three in a fresh Vite 8 project. The job checks for unexpected esbuild or package install scripts, runs strict TypeScript and renders React and Vue on the server. It builds a state-only entry and three browser apps, checking for warnings, oversized chunks and eager WebGL imports.
- **Publish** runs only for a tag push. It checks all three names for conflicting versions before publishing. Core must download from npm with the expected integrity before React and Vue are published in order. Each package includes provenance.
- **GitHub release** runs only after all three public downloads match. It attaches the three tested archives and `SHA256SUMS` to the notes. Verify downloads with `shasum -a 256 -c SHA256SUMS`.

## Trusted publishing

The [GitHub environment](https://github.com/josepaiva94/paiva-books/settings/environments) named `npm` accepts tags matching `v*.*.*` only. Limit tag creation and workflow changes to people you trust to publish. The publishing job alone has `id-token: write`. Only the final GitHub Release job has `contents: write`.

[Core](https://www.npmjs.com/package/@paiva-books/core), [React](https://www.npmjs.com/package/@paiva-books/react) and [Vue](https://www.npmjs.com/package/@paiva-books/vue) each have an [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) with these settings.

| Setting | Value |
| --- | --- |
| Provider | GitHub Actions on GitHub-hosted runners |
| Owner and repository | `josepaiva94` / `paiva-books` |
| Workflow filename | `release.yml` |
| Environment | `npm` |
| Allowed action | Direct `npm publish` enabled |

No npm token or sign-in step is needed in CI. Keep all three settings in sync if you rename the workflow, environment or repository. A manual rehearsal cannot prove the live OIDC exchange.

## Recover a partial release

If a local check fails, the command restores the version edits it made and preserves concurrent edits. Inspect `git status` before retrying.

If Git rejects the push, the commit and tag remain local. Check the [workflow history](https://github.com/josepaiva94/paiva-books/actions/workflows/release.yml) and remote refs before retrying. If the remote still points to the original commit, the tag is absent there and your local `main` still points to the intended release commit, retry the same push without bumping again.

```sh
remote=$(git config branch.main.remote)
version=$(node -p "require('./packages/core/package.json').version")
tag="v$version"
git ls-remote --refs "$remote" refs/heads/main "refs/tags/$tag"
git show --stat "$tag"
```

After confirming those conditions, run the push in the same shell.

```sh
git push --atomic --no-follow-tags "$remote" refs/heads/main "refs/tags/$tag"
```

If the tag already exists remotely, check its commit and release run. Never overwrite an existing release tag.

Use **Re-run failed jobs** on the original tag run. The workflow reuses the tested artifact and skips a package only if its version and integrity match. It waits up to ten minutes per package for registry propagation. If the registry is still catching up, retry the same run later.

A conflicting archive stops the run. A published name and version cannot be reused. Investigate the mismatch and choose a new version if the files differ. Keep existing tags in place. If GitHub already has a draft, check its notes and downloads against the run artifact before finishing it.

## Verify locally

Use Node.js 24 and the pnpm version pinned in `package.json`. From a fresh checkout run the type check **before any build**.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test:release
pnpm pack:release
node scripts/release/smoke.mjs "$(node -p 'require("./packages/core/package.json").version')" latest
pnpm test
pnpm build:examples
pnpm test:bundles
pnpm docs:build
pnpm exec playwright install chromium firefox webkit
pnpm test:browser:ci
```

The smoke command uses a temporary npm project and previews publication offline. It needs registry access to install the test dependencies. Use `next` for prereleases.

The workspace runs Vite 6 and VitePress with the native esbuild binaries provided by the frozen lockfile. Keep optional platform dependencies installed. [pnpm's build policy](https://pnpm.io/10.x/settings#allowbuilds) explicitly declines esbuild's fallback installer. Check both `pnpm build` and `pnpm docs:build` after updating either tool.

The wrappers resolve core and its UI from [source](./tsconfig.wrappers.json) during type checking. The original [v0.1.0 tag](https://github.com/josepaiva94/paiva-books/releases/tag/v0.1.0) predates the fix and needs `pnpm build` first. The Pages workflow checks that type checking leaves all three packages unbuilt.

`pnpm pack:release` includes the library build and requires `tar`. Each archive under `dist/npm/` contains the compiled distribution, manifest, README and root MIT licence. The checks reject workspace imports in published types. JavaScript maps include source content. Core ships Three.js declarations. PDF.js remains optional.

## Publish the guides and demo

The [Pages workflow](./.github/workflows/pages.yml) deploys **only the static site** from `main` when the repository is public. npm releases are separate. GitHub Pages and the repository's visibility are controlled in GitHub settings.

1. Once the repository is public, go to **Settings → Pages → Build and deployment** and select **GitHub Actions**.
2. Verify `jcpaiva.dev` in the owner's GitHub account, then assign `books.jcpaiva.dev` under **Custom domain** in the repository's Pages settings. Domain verification alone does not connect the site to the repository.
3. Keep the DNS `CNAME` for `books` pointing to `josepaiva94.github.io`. GitHub documents [the domain and HTTPS settings](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site). Enable **Enforce HTTPS** as soon as the certificate is ready.
4. Push the reviewed commits to `main` or run **Actions → Publish documentation → Run workflow** on `main`. Run it again if you change the domain. The workflow reads the current Pages path, so the project address uses `/paiva-books/` and the custom domain uses `/`.
5. Open [the guide](https://books.jcpaiva.dev/getting-started.html) directly and refresh it. Open [the demo](https://books.jcpaiva.dev/demo/), switch to **Live PDF** and check **Text view**.

For local development run `pnpm docs:dev`. Restart it after editing the library or full demo. To test the release build, use `pnpm docs:build` followed by `pnpm docs:preview`. Prefix both commands with `DOCS_BASE=/paiva-books/` to reproduce the project path. VitePress renders the Markdown in `docs/`. The build also type-checks the interactive preview and verifies links, preloaded files and the bundled PDF worker in `docs/.vitepress/dist/`.
