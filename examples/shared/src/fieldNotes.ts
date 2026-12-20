import type { HtmlPageInput } from '@paiva-books/core';
import { createHtmlSource } from '@paiva-books/core/html';
import { plate } from './architectura';

export function createFieldNotes() {
  return createHtmlSource({ pages: createInteractiveHtmlPages() });
}

function createInteractiveHtmlPages(): HtmlPageInput[] {
  const page = 'padding:72px 76px;height:100%;display:flex;flex-direction:column;box-sizing:border-box;font:36px/1.45 Georgia,serif;color-scheme:light;';
  const paper = page + 'background:#f8eed9;color:#29241d;';
  const label = 'font:500 22px/1.4 system-ui,sans-serif;letter-spacing:4px;text-transform:uppercase;';
  const rule = label + 'border-bottom:2px solid #b69a72;padding-bottom:22px;';
  const illustration = (index: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 640 440" style="width:100%;display:block;overflow:hidden;">${plate(index)}</svg>`;
  const cover = (front: boolean) => `
    <div style="${page}background:#743e2e;color:#ffe2af;text-align:center;justify-content:space-between;">
      <span style="${rule}">Architectura &nbsp; / &nbsp; Interactive edition</span>
      <h2 style="margin:0;font:normal 98px/1.1 Georgia,serif;">Field Notes</h2>
      ${illustration(front ? 2 : 0)}
      <p style="font-style:italic;margin:0;">${front ? 'A walk through the arcade' : 'Atelier Press'}</p>
    </div>`;
  let votes = 0;
  let note = '';
  return [
    cover(true),
    () => {
      const leaf = document.createElement('div');
      leaf.style.cssText = paper;
      leaf.innerHTML = `
        <span style="${rule}">Field Notes &nbsp; / &nbsp; 01</span>
        <h2 style="font:normal 64px Georgia,serif;margin:46px 0;">A view in shade</h2>
        ${illustration(0)}
        <p>Three arches frame the same hillside. Each offers a different view.</p>
        <button data-vote-btn style="background:#123b38;color:#fff4db;font:500 31px system-ui,sans-serif;padding:24px;border:0;border-radius:8px;cursor:pointer;">Like this plate (${votes})</button>
        <a href="https://threejs.org" target="_blank" rel="noopener noreferrer" style="color:#18534c;font:28px system-ui,sans-serif;margin-top:auto;">Explore Three.js ↗</a>`;
      const button = leaf.querySelector<HTMLButtonElement>('[data-vote-btn]')!;
      button.addEventListener('click', () => {
        button.textContent = `Like this plate (${++votes})`;
      });
      return leaf;
    },
    () => {
      const leaf = document.createElement('div');
      leaf.style.cssText = paper;
      leaf.innerHTML = `
        <span style="${rule}">Field Notes &nbsp; / &nbsp; 02</span>
        <h2 style="font:normal 64px Georgia,serif;margin:46px 0;">In the margin</h2>
        <p style="margin:0;">By late afternoon the steps have lost their heat. A strip of sun still catches the edge of the stone.</p>
        <blockquote style="margin:60px 0;padding:0 40px;border-left:4px solid #b69a72;color:#743e2e;font:italic 48px/1.35 Georgia,serif;">Which detail would you sketch first?</blockquote>
        <label style="${label}margin-top:auto;">Your note
          <input id="pb-demo-reader-note" name="reader-note" type="text" placeholder="Write in the margin…" style="display:block;width:100%;margin:12px 0 24px;padding:24px 0;border:0;border-bottom:2px solid #b69a72;font:italic 36px Georgia,serif;background:transparent;color:#123b38;" />
        </label>
        <small style="font:26px/1.4 system-ui,sans-serif;color:#635642;">Select the text or type a note. Notes last until you switch editions or reload.</small>`;
      const input = leaf.querySelector('input')!;
      input.value = note;
      input.addEventListener('input', () => { note = input.value; });
      return leaf;
    },
    cover(false),
  ];
}
