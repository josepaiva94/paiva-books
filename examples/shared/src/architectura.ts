import type { ImagePageInput } from '@paiva-books/core';

// All plates use the same drawing units so fine rules survive thumbnailing.
function page(art: string, alt: string): ImagePageInput {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1120" viewBox="0 0 800 1120"
    font-family="Georgia, 'Times New Roman', serif">${art}</svg>`;
  return { aspectRatio: 800 / 1120, full: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, alt };
}

function repeat(count: number, draw: (i: number) => string): string {
  return Array.from({ length: count }, (_, i) => draw(i)).join('');
}

function column(x: number, y: number, width: number, height: number): string {
  return `<g transform="translate(${x} ${y})">
    <path d="M0 0h${width}v5H0z M2 9h${width - 4} M2 ${height - 6}h${width - 4} M0 ${height}h${width}"/>
    ${repeat(6, i => `<path d="M${5 + i * (width - 10) / 5} 12L${4 + i * (width - 8) / 5} ${height - 9}"/>`)}
  </g>`;
}

// An elevation of a ribbed dome. The same copperplate is printed in foil on the case.
function cupola(): string {
  return `<g stroke="currentColor" fill="none" stroke-width="1.8">
    <path d="M320 7v33m-8-20h16 M295 61q25-52 50 0z M291 66h58m-55 27h52m-59 6h66"/>
    ${repeat(5, i => `<path d="M${300 + i * 10} 69v21"/>`)}
    <path d="M118 301H522 M124 295H516 M134 287H506 M144 279H496" stroke-width="3"/>
    ${repeat(17, i => {
      const t = Math.sin((i - 8) * Math.PI / 16);
      return `<path d="M${320 + 32 * t} 102 Q${320 + 161 * t} 150 ${320 + 171 * t} 279"/>`;
    })}
    ${repeat(9, i => `<path d="M${174 + i * 36.5} 268v-10a7 7 0 0 1 14 0v10z"/>`)}
    <path d="M130 308H510 M139 315H501 M133 418H507 M116 426H524 M94 436H546" stroke-width="3"/>
    ${repeat(7, i => column(140 + 56 * i, 320, 24, 93))}
    ${repeat(6, i => `<path d="M${169 + i * 56} 406v-56a11 11 0 0 1 22 0v56z m11 0v-67m-11 20h22"/>`)}
    <path d="M24 479H616 M31 475l98-44m382 0 98 44 M37 485h566 M49 493h542 M43 508h554 M20 515h600 M4 523h632"/>
    ${repeat(19, i => `<path d="M${51 + i * 29.5} 495v10"/>`)}
    <path d="M129 471L320 396 511 471Z M161 465L320 404 479 465Z" stroke-width="3"/>
    <circle cx="320" cy="441" r="13"/><circle cx="320" cy="441" r="8"/>
  </g>`;
}

function caseArt(front: boolean): string {
  return `
    <defs>
      <linearGradient id="calf" x2="1" y2="0.6">
        <stop stop-color="#113f3d"/><stop offset="0.55" stop-color="#0c3332"/><stop offset="1" stop-color="#072625"/>
      </linearGradient>
      <linearGradient id="gold" x2="0.9" y2="1">
        <stop stop-color="#bf9048"/><stop offset="0.4" stop-color="#ffe2a0"/><stop offset="0.7" stop-color="#cba159"/><stop offset="1" stop-color="#ffe5ae"/>
      </linearGradient>
    </defs>
    <rect width="800" height="1120" fill="url(#calf)"/>
    <g fill="none" stroke="url(#gold)">
      <rect x="64" y="46" width="672" height="1028" stroke-width="3"/>
      <rect x="72" y="54" width="656" height="1012" stroke-width="1.4"/>
    </g>
    ${[1, -1].map(x => [1, -1].map(y => `
      <g transform="translate(${400 - 328 * x} ${560 - 506 * y}) scale(${x} ${y})" stroke="#e1bd78" fill="none" stroke-width="2">
        <path d="M0 93Q0 41 41 41Q41 0 93 0 M0 54L54 0 M0 65L65 0"/>
        <path d="M10 10l15 5-10 10z" fill="#e1bd78"/>
      </g>`).join('')).join('')}
    <g text-anchor="middle" fill="#f3d494">
      ${front ? `
        <text x="400" y="183" font-size="24" letter-spacing="8">MONOGRAPH SERIES</text>
        <text x="400" y="287" font-size="65" letter-spacing="3.5" fill="url(#gold)">ARCHITECTURA</text>
        <text x="400" y="351" font-size="26" letter-spacing="5">VOL. IV</text>
        <path d="M198 342H300M500 342H602" stroke="#deb873" stroke-width="2"/>
        <g transform="translate(128 414) scale(.85)" color="#e2bb75">
          <circle cx="320" cy="288" r="224" fill="none" stroke="currentColor" stroke-dasharray="2 5" stroke-width="2"/>
          ${cupola()}
        </g>` : `
        <g transform="translate(256 358) scale(.45)" color="#e2bb75">${cupola()}</g>
        <text x="400" y="683" font-size="34" font-style="italic">Published by Atelier Press</text>`}
      <text x="400" y="984" font-size="27" letter-spacing="6">ATELIER PRESS</text>
    </g>`;
}

function arcade(bays: number, color: string): string {
  const span = 600 / bays;
  const r = span * 0.41;
  return `<rect width="640" height="440" fill="#e7c08b"/>
    <circle cx="475" cy="123" r="81" fill="#fff1ce"/>
    <path fill="#9a6246" d="M0 237Q118 185 268 250T640 199V440H0Z"/>
    <path fill="#526664" d="M0 285Q188 310 395 260T640 280V440H0Z"/>
    <path fill="#d59763" d="M0 320H640V440H0Z"/>
    ${repeat(bays, i => {
      const x = 20 + i * span;
      return `<g transform="translate(${x} 0)">
        <path fill="${color}" fill-rule="evenodd" d="M-1 0h${span + 2}v320H-1Z M${span / 2 - r} 320V185a${r} ${r} 0 0 1 ${r * 2} 0v135Z"/>
        <path fill="${color}" d="M-20 320H${span / 2 - r}l-128 120h-60Z"/>
        <path fill="none" stroke="#e1ae70" stroke-width="2" d="M4 320V185a${span / 2 - 4} ${span / 2 - 4} 0 0 1 ${span - 8} 0v135"/>
      </g>`;
    })}
    <path fill="${color}" d="M0 0H20V320H0Z M620 0H640V320H620Z"/>
    <path d="M0 22H640 M0 30H640 M0 320H640 M0 364H640 M0 424H640" fill="none" stroke="#f1ca94" stroke-width="2"/>`;
}

const chapters = [
  ['Light &amp; Shadow', 'A shaft of light slips through the arcade.', 'By noon it has crossed the floor, tracing', 'the curve of the arch in a line of gold.'],
  ['Timber &amp; Stone', 'Follow the lintel from one column to the', 'next. A single beam of timber bridges the', 'space between two stacks of stone.'],
  ['Spatial Rhythm', 'Stand at one end of the gallery and count', 'the openings. As you walk, the landscape', 'disappears and returns with each step.'],
  ['Tactile Surfaces', 'At the base of the dome the mason left', 'fine grooves in the stone. Far above, the', 'ribs catch the light in the same pattern.'],
  ['Living Courtyards', 'A tree leans into the open square of sky.', 'The rooms around it stay cool long after', 'the sun has reached the courtyard floor.'],
  ['Archive &amp; Index', 'Six studies of the way a building meets', 'the light, from the first line of shadow', 'to the last open view of the sky.'],
] as const;

export function plate(index: number): string {
  switch (index) {
    case 0: return arcade(3, '#173f40');
    case 1: return `<g stroke="#573726" stroke-width="2" fill="none">
      <path d="M15 406H625M28 393H612M39 380H601 M37 128H603V145H37Z M48 120L320 15 592 120Z M98 110L320 27 542 110Z"/>
      ${repeat(8, i => column(51 + i * 72, 152, 34, 222))}
      <circle cx="320" cy="81" r="20"/><circle cx="320" cy="81" r="15"/>
    </g>`;
    case 2: return arcade(5, '#713d30');
    case 3: return `<g transform="translate(64 0) scale(.8)" color="#21413b">${cupola()}</g>`;
    case 4: return arcade(2, '#244c43') + `<path d="M440 340v-98" stroke="#593823" stroke-width="10"/>
      <path d="M440 117Q336 318 440 302Q544 318 440 117Z" fill="#233e34"/>`;
    default: return chapters.slice(0, 5).map(([title], i) => `
      <text x="8" y="${55 + 82 * i}" font-size="36">${title}</text>
      <text x="630" y="${55 + 82 * i}" text-anchor="end" font-size="30">${i + 1}</text>
      <path stroke="#b09b7d" d="M8 ${76 + 82 * i}h622"/>`).join('');
  }
}

export function createEditorialImagePages(): ImagePageInput[] {
  const interior = chapters.map(([chapter, ...lines], i) => page(`
    <rect width="800" height="1120" fill="#fffdf8"/>
    <g fill="#28241d">
      <text x="80" y="92" font-size="22" letter-spacing="4">ARCHITECTURA</text>
      <text x="720" y="92" text-anchor="end" font-size="22" letter-spacing="4">PLATE 0${i + 1}</text>
      <path d="M80 118H720 M80 1000H720" stroke="#95704e" stroke-width="1.5"/>
      <text x="80" y="220" font-size="61">${chapter}</text>
      <svg x="80" y="285" width="640" height="440" overflow="hidden">${plate(i)}</svg>
      ${lines.map((text, line) => `<text x="80" y="${808 + 51 * line}" font-size="34">${text}</text>`).join('')}
      <text x="400" y="1054" text-anchor="middle" font-size="26">${i + 1}</text>
    </g>`, [chapter.replace('&amp;', '&'), ...lines].join(' ')));
  return [page(caseArt(true), 'Architectura, volume IV'), ...interior, page(caseArt(false), 'Atelier Press')];
}
