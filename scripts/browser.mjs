import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { build, preview } from 'vite';

const root = resolve('examples/vanilla');
const outDir = await mkdtemp(join(tmpdir(), 'paiva-books-smoke-'));
const host = '127.0.0.1';
const port = 5392;
const origin = `http://${host}:${port}`;

await build({
  root,
  logLevel: 'error',
  build: {
    outDir,
    emptyOutDir: false,
    rollupOptions: { input: [resolve(root, 'index.html'), resolve(root, 'tests/reader.html')] },
  },
});

const server = await preview({
  root,
  build: { outDir },
  preview: { host, port, strictPort: true, cors: false },
  plugins: [{
    name: 'reader-test-report',
    configurePreviewServer(server) {
      server.middlewares.use('/report', (req, res) => {
        if (req.method !== 'POST' || req.headers.origin !== origin) {
          res.writeHead(403).end();
          return;
        }
        let report = '';
        req.on('data', chunk => { if (report.length < 4096) report += chunk; });
        req.on('end', () => {
          console.log(JSON.stringify(report.slice(0, 4096)));
          res.writeHead(204).end();
        });
      });
    },
  }],
});
const url = `${origin}/tests/reader.html`;
if (process.argv.includes('--ci')) {
  try {
    const { chromium, firefox, webkit } = await import('playwright');
    for (const engine of [chromium, firefox, webkit]) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        page.on('response', r => {
          if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
        });
        await page.goto(url, { waitUntil: 'commit' });
        const report = await page.getByRole('status').filter({ hasText: /^(PASS|FAIL)/ })
          .innerText({ timeout: 150_000 });
        console.log(engine.name(), report);
        if (!report.startsWith('PASS') || errors.length) {
          throw new Error([engine.name(), report, ...errors].join('\n'));
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    await server.close();
  }
} else {
  console.log(`Open ${url} in each browser. Keep the tab visible until it finishes.`);
}
