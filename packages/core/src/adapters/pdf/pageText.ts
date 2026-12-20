import type { PDFPageProxy } from 'pdfjs-dist';
import type { PageText } from '../../types/source';

type Structure = Awaited<ReturnType<PDFPageProxy['getStructTree']>>;

export async function extractPageText(page: PDFPageProxy): Promise<PageText> {
  const [content, structure] = await Promise.all([
    page.getTextContent({ includeMarkedContent: true }),
    page.getStructTree().catch(() => null),
  ]);

  const runs = new Map<string, string>();
  const parents: Array<{ id?: string; artifact: boolean }> = [];
  let plain = '';
  let untagged = false;
  for (const item of content.items) {
    if (!('str' in item)) {
      if (item.type === 'endMarkedContent') parents.pop();
      else {
        const parent = parents.at(-1);
        parents.push({
          id: item.id ?? parent?.id,
          artifact: !!parent?.artifact || ('tag' in item && item.tag === 'Artifact'),
        });
      }
      continue;
    }
    // Running heads and folios marked as artifacts are separate from authored body text.
    if (structure && parents.at(-1)?.artifact) continue;
    const value = item.str + (item.hasEOL ? '\n' : '');
    plain += value;
    const id = parents.at(-1)?.id;
    if (id) runs.set(id, (runs.get(id) ?? '') + value);
    else if (item.str.trim()) untagged = true;
  }

  const result: PageText = { blocks: [] };
  if (content.lang) result.lang = content.lang;
  const visit = (node: Structure, level?: number) => {
    const headingLevel = /^H[1-6]$/.test(node.role) ? Number(node.role[1]) : level;
    if (node.role === 'Figure' && 'alt' in node && typeof node.alt === 'string' && node.alt.trim()) {
      result.blocks.push({ text: node.alt.trim(), figure: true });
    }
    let text = '';
    const flush = () => {
      if (text.trim()) result.blocks.push({ text: text.trim(), headingLevel });
      text = '';
    };
    for (const child of node.children) {
      if ('role' in child) {
        flush();
        visit(child, headingLevel);
      } else if (child.type === 'content') {
        text += runs.get(child.id) ?? '';
        runs.delete(child.id);
      }
    }
    flush();
  };
  if (structure && !untagged) visit(structure);
  // A partial structure tree must never silently discard readable text.
  if (!structure || untagged || [...runs.values()].some(value => value.trim())) {
    result.blocks = plain.split(/\n+/).map(line => line.trim()).filter(Boolean).map(text => ({ text }));
  }
  return result;
}
