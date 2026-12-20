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

await preview({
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
console.log(`Open ${origin}/tests/reader.html in each browser. Keep the tab visible until it finishes.`);
