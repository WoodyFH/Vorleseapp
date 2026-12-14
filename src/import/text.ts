/** Eingefügter Text, TXT und Markdown. */
import type { RawBlock } from '../cleaning/pipeline';
import { joinLines, vocabulary } from '../cleaning/hyphenation';
import { normalizeUnicode } from '../cleaning/unicode';

function stripInline(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
    .replace(/<(?:\/?[a-z][^>]*)>/gi, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(?<![\p{L}\p{N}])([*_])(?=\S)([^*_]*?\S)\1(?![\p{L}\p{N}])/gu, '$2')
    .replace(/~~([^~]+)~~/g, '$1');
}

export function parseText(input: string): RawBlock[] {
  const text = normalizeUnicode(input.replace(/\r\n?/g, '\n'))
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '');
  const lines = text.split('\n');
  const vocab = vocabulary(lines);

  // Hart umbrochener Text (z. B. aus einem PDF kopiert) oder ein Absatz pro Zeile?
  const filled = lines.filter((l) => l.trim().length > 30);
  const open = filled.filter((l) => !/[.!?:…]["”“)]*\s*$/.test(l)).length;
  const average = filled.reduce((n, l) => n + l.length, 0) / (filled.length || 1);
  const hardWrapped = filled.length > 2 && average < 110 && open / filled.length > 0.5;

  const blocks: RawBlock[] = [];
  let paragraph: string[] = [];
  let table: string[] = [];

  const flush = () => {
    if (paragraph.length) {
      blocks.push({ kind: 'paragraph', text: stripInline(joinLines(paragraph, vocab)) });
      paragraph = [];
    }
    if (table.length) {
      blocks.push({ kind: 'paragraph', text: table.join(' '), removed: 'table' });
      table = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1]!.length, text: stripInline(heading[2]!) });
    } else if (!line) {
      flush();
    } else if (/^(=|-){3,}$/.test(line) && paragraph.length === 1) {
      blocks.push({ kind: 'heading', level: line[0] === '=' ? 1 : 2, text: stripInline(paragraph[0]!) });
      paragraph = [];
    } else if (/^([-*_]\s*){3,}$/.test(line)) {
      flush();
    } else if (/^\|.*\|$/.test(line)) {
      if (paragraph.length) flush();
      if (!/^[|\s:-]+$/.test(line)) table.push(line.replace(/\|/g, ' ').trim());
    } else if (/^\[\^[^\]]+\]:/.test(line)) {
      flush();
      blocks.push({ kind: 'paragraph', text: line.replace(/^\[\^[^\]]+\]:\s*/, ''), removed: 'footnote' });
    } else {
      if (table.length) flush();
      const listItem = /^(?:[-*+•▪‣]|\d{1,2}[.)])\s+/.exec(line);
      if (listItem) flush();
      paragraph.push(line.replace(/^>\s?/, '').replace(/^(?:[-*+•▪‣])\s+/, ''));
      if (!hardWrapped && !listItem) flush();
    }
  }
  flush();

  markPlainHeadings(blocks);
  return blocks;
}

/** Kurze Zeilen ohne Satzzeichen mit Nummer oder bekanntem Namen gelten als Überschrift. */
function markPlainHeadings(blocks: RawBlock[]) {
  const known =
    /^(abstract|zusammenfassung|einleitung|introduction|methods?|methodik|methode|results?|ergebnisse|discussion|diskussion|conclusions?|fazit|ausblick|literatur(verzeichnis)?|references|bibliography|anhang|appendix)$/i;
  for (const b of blocks) {
    if (b.kind !== 'paragraph' || b.removed) continue;
    const numbered = /^\d+(\.\d+)*\.?\s+\p{Lu}/u.test(b.text) && b.text.length < 80 && !/[.!?:;,]$/.test(b.text);
    if (numbered || known.test(b.text)) {
      b.kind = 'heading';
      b.level = (b.text.match(/^\d+((?:\.\d+)*)/)?.[1]?.split('.').length ?? 1);
    }
  }
}
