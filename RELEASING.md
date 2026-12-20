# Publishing PaivaBooks

The three npm packages share a version. The root workspace, examples and documentation stay private to the package manager. The library and documentation are MIT licensed by [José C. Paiva](https://jcpaiva.dev).

## Prepare the first release

1. Review the files and commit history before making [the repository](https://github.com/josepaiva94/paiva-books) public. Check the rights to any third-party material you add to the demos.
2. Use an npm account with two-factor authentication and publishing rights to the [`@paiva-books` scope](https://docs.npmjs.com/creating-and-publishing-an-organization-scoped-package/). Create the npm organization if needed and available. GitHub repository ownership does not grant rights to the npm scope.
3. Check that the documentation and demo links in the READMEs and package manifests resolve after deployment.
4. Choose an unused version for all three manifests under `packages/`. The initial version in this repository is `0.1.0`.

## Publish the guides and demo

The [Pages workflow](./.github/workflows/pages.yml) deploys **only the static site** from `main` when the repository is public. npm releases are separate. GitHub Pages and the repository's visibility are controlled in GitHub settings.

1. Once the repository is public, go to **Settings → Pages → Build and deployment** and select **GitHub Actions**.
2. Verify `jcpaiva.dev` in the owner's GitHub account, then assign `books.jcpaiva.dev` under **Custom domain** in the repository's Pages settings. Domain verification alone does not connect the site to the repository.
3. Keep the DNS `CNAME` for `books` pointing to `josepaiva94.github.io`. GitHub documents [the domain and HTTPS settings](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site). Enable **Enforce HTTPS** as soon as the certificate is ready.
4. Push the reviewed commits to `main` or run **Actions → Publish documentation → Run workflow** on `main`. Run it again if you change the domain. The workflow reads the current Pages path, so the project address uses `/paiva-books/` and the custom domain uses `/`.
5. Open [the guide](https://books.jcpaiva.dev/getting-started.html) directly and refresh it. Open [the demo](https://books.jcpaiva.dev/demo/), switch to **Live PDF** and check **Text view**.

For local development run `pnpm docs:dev`. Restart it after editing the library or full demo. To test the release build, use `pnpm docs:build` followed by `pnpm docs:preview`. Prefix both commands with `DOCS_BASE=/paiva-books/` to reproduce the project path. VitePress renders the Markdown in `docs/`. The build also type-checks the interactive preview and verifies links, preloaded files and the bundled PDF worker in `docs/.vitepress/dist/`.

## Build and inspect

Use Node.js 24 and the pnpm version pinned in `package.json`. Run from the repository root with a clean checkout.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm pack:release
pnpm test
pnpm build:examples
pnpm test:bundles
```

`pack:release` builds the libraries and writes verified tarballs under `dist/npm/`. It requires `tar`. Each archive contains the compiled distribution, manifest, README and root MIT licence. JavaScript maps include source content. Core ships the Three.js declarations used by its public types. The PDF engine remains optional.

Use [pnpm packing](https://pnpm.io/workspaces#publishing-workspace-packages) to convert the wrappers' `workspace:*` references to the exact core version. Preview the actual archives locally, substituting the chosen version in all commands.

```sh
npm publish ./dist/npm/paiva-books-core-0.1.0.tgz --access public --dry-run
npm publish ./dist/npm/paiva-books-react-0.1.0.tgz --access public --dry-run
npm publish ./dist/npm/paiva-books-vue-0.1.0.tgz --access public --dry-run
```

## Publish intentionally

After reviewing the release commit and the dry runs, sign in with `npm login`. Run the same commands without `--dry-run`, starting with core. Verify `npm view @paiva-books/core@0.1.0 version` before publishing the wrappers. Verify each wrapper's `dependencies` and smoke-test installation in a separate app. Tag that commit `v0.1.0` and create a GitHub Release with the changes and migration notes.

If a publish is interrupted, check which packages already exist on npm and resume with the missing packages. A published name and version cannot be reused.

For later releases, [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) can connect each package to a separate GitHub Actions release workflow using OIDC. Configure it when ready to publish. The documentation workflow has no npm publishing step.
