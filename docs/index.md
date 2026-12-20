---
layout: page
sidebar: false
outline: false
title: PaivaBooks
titleTemplate: A flipbook reader for the web
description: Embed a book in JavaScript, React or Vue. Turn the pages of a working example, install PaivaBooks and choose a PDF, images or HTML.
---

<script setup>
import { withBase } from 'vitepress'
import BookPreview from './.vitepress/theme/BookPreview.vue'
</script>

<main class="manual">
<div class="opening">
<div class="introduction">

<h1>Build your first <em>flipbook</em></h1>

PaivaBooks turns PDFs, images and HTML into a book you can leaf through with a mouse, a keyboard or a touch screen.

<div class="vp-doc install">

::: code-group
```sh [JavaScript]
npm install @paiva-books/core
```

```sh [React]
npm install @paiva-books/core @paiva-books/react
```

```sh [Vue]
npm install @paiva-books/core @paiva-books/vue
```
:::

</div>

<div class="actions">
  <a :href="withBase('/getting-started.html')" class="start">Get started <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 10H17M11 4L17 10L11 16"/></svg></a>
  <a :href="withBase('/demo/')" target="_blank" rel="noopener">Open full demo <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M5 15L15 5M5 5H15V15"/></svg></a>
</div>

</div>
<BookPreview />
</div>

<section class="contents">

## In this guide

- [Content sources](./adapters.md) Load a PDF, images or interactive HTML.
- [Customization](./customization.md) Choose a binding, surface and toolbar.
- [Sound and physics](./sound-and-physics.md) Adjust the curl and sound of each sheet.
- [Reader API](./api.md) Control the book and listen for events.
- [Engine architecture](./architecture.md) Follow a page from source to screen.

</section>
</main>
