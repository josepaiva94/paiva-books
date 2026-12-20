import { createPdfSource } from '@paiva-books/core/pdf';

export function createCourtyard(workerSrc: string) {
  return createPdfSource({ src: createSamplePdfBytes(), workerSrc });
}

export function createSamplePdfBytes(pageCount = 6): Uint8Array {
  const objects: string[] = [];
  const pageIds: number[] = [];

  // Keep the PDF streams ASCII so byte offsets and text lengths agree.
  const studies = [
    ['The Gate', 'One step takes us from the street', 'into the courtyard. Traffic fades.', 'The fountain comes into earshot.'],
    ['The Arcade', 'At noon the arches cut the sun', 'into bright rectangles. A cool path', 'runs along the inner wall.'],
    ['The Garden', 'A single tree fills the courtyard.', 'From the gallery we can see the wind', 'move through its upper branches.'],
    ['The Gallery', 'Before dusk the stone glows red.', 'From one end of the gallery we watch', 'the last light leave the garden.'],
  ] as const;
  objects.push(''); // Catalog references the structure tree and optional outline.
  objects.push(''); // placeholder for 2 0 obj (Pages)
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>\nendobj\n');

  const structure = 4;
  const parentTree = 5;
  objects.push('', '');
  const elements: string[] = [];
  const parents: string[] = [];
  let nextId = 6;
  for (let i = 0; i < pageCount; i++) {
    const pageObjId = nextId++;
    const contentObjId = nextId++;
    pageIds.push(pageObjId);

    const cover = i === 0 || i === pageCount - 1;
    const [title, ...lines] = cover
      ? [i === 0 ? 'The Courtyard' : 'Atelier Press', 'Architectura    /    A study in four parts']
      : studies[(i - 1) % studies.length]!;
    const ink = cover ? '0.99 0.88 0.68' : '0.13 0.20 0.18';
    const bays = cover ? 3 : 2 + (i - 1) % studies.length;
    const width = 450 / bays;
    const arches = Array.from({ length: bays }, (_, b) => {
      const x = 73 + b * width;
      const r = width * 0.41;
      return `q ${r} 0 0 ${r} ${x + width / 2} 450 cm
        -1 -4 m -1 0 l -1 0.552 -0.552 1 0 1 c 0.552 1 1 0.552 1 0 c 1 -4 l f Q`;
    });
    const heading = i === 0 ? 'H1' : 'H2';
    const stream = [
      '/Artifact BMC',
      `${cover ? '0.10 0.25 0.23' : '1 0.99 0.96'} rg 0 0 595 842 re f`,
      '0.71 0.55 0.32 RG 1.5 w 38 38 519 766 re S 73 718 m 523 718 l S',
      `BT /F1 17 Tf ${ink} rg 73 744 Td (ATELIER     /     PDF EDITION) Tj ET`,
      `EMC /${heading} << /MCID 0 >> BDC`,
      `BT /F1 54 Tf 73 627 Td (${title}) Tj ET`,
      'EMC /Figure << /MCID 1 >> BDC',
      'q 73 300 450 260 re W n 0.54 0.29 0.21 rg 73 300 450 260 re f',
      '0.95 0.74 0.47 rg',
      ...arches,
      '0.18 0.33 0.29 rg 73 346 m 190 400 380 295 523 389 c 523 300 l 73 300 l f',
      '0.77 0.49 0.30 rg 73 323 450 23 re f Q',
      'EMC /P << /MCID 2 >> BDC',
      ...lines.map((line, n) => `BT /F1 25 Tf ${ink} rg 73 ${232 - 38 * n} Td (${line}) Tj ET`),
      'EMC /Artifact BMC',
      `BT /F1 18 Tf 73 77 Td (${i + 1}    /    ${pageCount}) Tj ET`,
      'EMC',
    ].join('\n');

    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /StructParents ${i} /Tabs /S /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
    // Each MCID indexes the corresponding page's entry in the parent number tree.
    const refs = [heading, 'Figure', 'P'].map((role, mcid) => {
      const id = nextId++;
      const alt = role === 'Figure' ? ` /Alt (An arcade of ${bays} arches overlooks the water.)` : '';
      objects.push(`${id} 0 obj\n<< /Type /StructElem /S /${role} /P ${structure} 0 R /Pg ${pageObjId} 0 R /K ${mcid}${alt} >>\nendobj\n`);
      return `${id} 0 R`;
    });
    elements.push(...refs);
    parents.push(`${i} [${refs.join(' ')}]`);
  }

  objects[structure - 1] = `${structure} 0 obj\n<< /Type /StructTreeRoot /K [${elements.join(' ')}] /ParentTree ${parentTree} 0 R >>\nendobj\n`;
  objects[parentTree - 1] = `${parentTree} 0 obj\n<< /Nums [${parents.join(' ')}] >>\nendobj\n`;
  const outline = pageCount > 2 ? ` /Outlines ${nextId} 0 R` : '';
  objects[0] = `1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Lang (en-US) /MarkInfo << /Marked true >> /StructTreeRoot ${structure} 0 R${outline} >>\nendobj\n`;

  if (pageCount > 2) {
    const root = nextId++;
    const inner = pageIds.slice(1, -1);
    objects.push(`${root} 0 obj\n<< /Type /Outlines /Count ${inner.length} /First ${nextId} 0 R /Last ${root + inner.length} 0 R >>\nendobj\n`);
    inner.forEach((pageId, i) => {
      const id = nextId++;
      const prev = i > 0 ? `/Prev ${id - 1} 0 R` : '';
      const next = i < inner.length - 1 ? `/Next ${id + 1} 0 R` : '';
      const title = studies[i % studies.length]![0];
      objects.push(`${id} 0 obj\n<< /Title (${title}) /Parent ${root} 0 R ${prev} ${next} /Dest [${pageId} 0 R /Fit] >>\nendobj\n`);
    });
  }

  const kids = pageIds.map((id) => `${id} 0 R`).join(' ');
  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageIds.length} >>\nendobj\n`;

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const header = encoder.encode('%PDF-1.4\n');
  chunks.push(header);

  let offset = header.length;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(offset);
    const bytes = encoder.encode(obj);
    chunks.push(bytes);
    offset += bytes.length;
  }

  const xrefStart = offset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(encoder.encode(xrefLines.join('') + trailer));

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    result.set(c, pos);
    pos += c.length;
  }
  return result;
}
