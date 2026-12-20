import { defineConfig } from 'vitepress'
import { exampleConfig } from '../../examples/shared/build'

const repo = 'https://github.com/josepaiva94/paiva-books'
const base = process.env.DOCS_BASE || '/'

export default defineConfig({
  title: 'PaivaBooks',
  description: 'Embed an interactive book in your website with JavaScript, React or Vue.',
  lang: 'en-US',
  base,
  vite: {
    plugins: [...exampleConfig.plugins, {
      name: 'serve-reader-demo',
      // VitePress dev treats directory URLs as Markdown routes. Pages and
      // the production preview already serve the demo's own index.html.
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === base + 'demo/') req.url += 'index.html'
          next()
        })
      },
    }],
  },
  head: [['link', { rel: 'icon', href: base + 'book.svg', type: 'image/svg+xml' }]],
  themeConfig: {
    logo: '/book.svg',
    search: { provider: 'local' },
    nav: [
      { text: 'Guide', link: '/getting-started', activeMatch: '^/(getting-started|adapters|customization|sound-and-physics)' },
      { text: 'API', link: '/api' },
      { text: 'Live demo', link: '/demo/', target: '_blank', rel: 'noopener' },
    ],
    sidebar: [
      { text: 'Guide', items: [
        { text: 'Getting started', link: '/getting-started' },
        { text: 'Content sources', link: '/adapters' },
        { text: 'Customization', link: '/customization' },
        { text: 'Sound and physics', link: '/sound-and-physics' },
      ] },
      { text: 'Reference', items: [
        { text: 'Reader API', link: '/api' },
        { text: 'Engine architecture', link: '/architecture' },
        { text: 'Testing the reader', link: '/reader-review' },
      ] },
    ],
    socialLinks: [{ icon: 'github', link: repo }],
    editLink: { pattern: repo + '/edit/main/docs/:path' },
    footer: {
      message: '<a href="' + repo + '/blob/main/LICENSE">MIT licence</a>',
      copyright: '© 2026 <a href="https://jcpaiva.dev">José C. Paiva</a>',
    },
  },
})
