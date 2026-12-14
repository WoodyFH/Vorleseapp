/** DOCX über mammoth. Kopf- und Fußzeilen liefert mammoth gar nicht erst aus. */
import mammoth from 'mammoth';
import type { RawBlock } from '../cleaning/pipeline';

const styleMap = [
  "p[style-name='Title'] => h1.title:fresh",
  "p[style-name='Titel'] => h1.title:fresh",
  "p[style-name='Caption'] => p.caption:fresh",
  "p[style-name='caption'] => p.caption:fresh",
  "p[style-name='Beschriftung'] => p.caption:fresh",
  "p[style-name='TOC Heading'] => p.toc:fresh",
  "p[style-name='Inhaltsverzeichnisüberschrift'] => p.toc:fresh",
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    `p[style-name='toc ${n}'] => p.toc:fresh`,
    `p[style-name='Verzeichnis ${n}'] => p.toc:fresh`,
    `p[style-name='Überschrift ${n}'] => h${n}:fresh`,
  ]),
];

/** Wandelt das HTML von mammoth in Blöcke um. Getrennt, damit es testbar bleibt. */
export function htmlToBlocks(html: string): RawBlock[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const blocks: RawBlock[] = [];

  // Fußnoten- und Endnotenzeichen im Text
  doc.querySelectorAll('sup').forEach((sup) => {
    if (sup.querySelector('a[href^="#footnote-"], a[href^="#endnote-"]')) sup.remove();
  });
  doc.querySelectorAll('img').forEach((img) => img.remove());

  const text = (el: Element) => (el.textContent ?? '').replace(/↑/g, '').trim();

  const walk = (el: Element) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'table') {
      blocks.push({ kind: 'paragraph', text: Array.from(el.querySelectorAll('td, th'), text).join(' '), removed: 'table' });
    } else if (tag === 'ol' || tag === 'ul') {
      for (const li of Array.from(el.children)) {
        if (/^(footnote|endnote)-/.test(li.id)) blocks.push({ kind: 'paragraph', text: text(li), removed: 'footnote' });
        else {
          const nested = Array.from(li.children).filter((c) => /^(ol|ul)$/i.test(c.tagName));
          nested.forEach((n) => n.remove());
          if (text(li)) blocks.push({ kind: 'paragraph', text: text(li) });
          nested.forEach(walk);
        }
      }
    } else if (/^h[1-6]$/.test(tag)) {
      blocks.push({ kind: 'heading', level: Number(tag[1]), text: text(el) });
    } else if (el.classList.contains('caption')) {
      blocks.push({ kind: 'paragraph', text: text(el), removed: 'caption' });
    } else if (el.classList.contains('toc') || el.querySelector('a[href^="#_Toc"]')) {
      blocks.push({ kind: 'paragraph', text: text(el), removed: 'toc' });
    } else if (text(el)) {
      blocks.push({ kind: 'paragraph', text: text(el) });
    }
  };

  Array.from(doc.body.children).forEach(walk);
  return blocks.filter((b) => b.text);
}

export async function parseDocx(file: Blob): Promise<{ blocks: RawBlock[]; title?: string }> {
  const result = await mammoth.convertToHtml(
    { arrayBuffer: await file.arrayBuffer() },
    { styleMap, convertImage: mammoth.images.imgElement(async () => ({ src: '' })) },
  );
  const blocks = htmlToBlocks(result.value);
  return { blocks, title: blocks.find((b) => b.kind === 'heading')?.text };
}
