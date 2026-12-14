// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { cleanBlocks, effectiveText } from '../src/cleaning/pipeline';
import { htmlToBlocks } from '../src/import/docx';
import { analyzePages, type Item, type Page } from '../src/import/pdf-layout';

const item = (str: string, x: number, y: number, extra: Partial<Item> = {}): Item => ({
  str,
  x,
  y,
  width: str.length * 4.6,
  size: 10,
  bold: false,
  ...extra,
});

/** Zweispaltige Seite mit Titel, Kopfzeile, Fußnote und Seitenzahl. */
function page(n: number): Page {
  const items: Item[] = [item('Journal of Example Maintenance, Vol. 4', 60, 30, { size: 8 }), item(String(n), 300, 780, { size: 8 })];
  if (n === 1) items.push(item('A Study of Predictive Maintenance in Plants', 60, 80, { size: 18, width: 450, bold: true }));
  const left = [
    'The first column starts here and it keeps',
    'going with more words about the plant and',
    'its machines that need regular mainte-',
    'nance so that they do not fail at night.',
  ];
  const right = [
    'The second column follows after the first',
    'one and describes the results of the work',
    'in the same level of detail as before, so',
    `the reader gets page ${n} in the right order.`,
  ];
  // pdf.js liefert Spalten oft verschränkt, deshalb abwechselnd einfügen.
  for (let i = 0; i < 4; i++) {
    items.push(item(left[i]!, 60, 130 + i * 12, { width: 200 }));
    items.push(item(right[i]!, 310, 130 + i * 12, { width: 200 }));
  }
  items.push(item('1', 260, 162, { size: 6, width: 4 }));
  items.push(item('1 A footnote that should disappear.', 60, 700, { size: 7 }));
  return { width: 595, height: 842, items };
}

describe('PDF-Layout', () => {
  const raw = analyzePages([page(1), page(2), page(3)]);
  const result = cleanBlocks(raw);
  const spoken = result.blocks.filter((b) => !b.removed).map(effectiveText);
  const all = spoken.join(' ');

  it('liest spaltenweise und löst Trennungen auf', () => {
    expect(all.indexOf('first column')).toBeLessThan(all.indexOf('second column'));
    expect(all).toContain('regular maintenance so that');
    expect(all).not.toMatch(/The first column starts here and it keeps The second/);
  });
  it('erkennt den Titel als Überschrift', () => {
    expect(result.blocks.find((b) => b.kind === 'heading' && !b.removed)?.text).toContain('Predictive Maintenance');
  });
  it('entfernt Kopfzeile, Seitenzahl und Fußnote', () => {
    expect(all).not.toContain('Journal of Example');
    expect(all).not.toContain('footnote');
    const reasons = new Set(result.blocks.map((b) => b.removed).filter(Boolean));
    expect(reasons).toEqual(new Set(['header-footer', 'page-number', 'footnote']));
  });
  it('entfernt Tabellenzeilen', () => {
    const rows = [0, 1, 2, 3].map((i) => [
      item(`Group ${i}`, 60, 200 + i * 12),
      item('12.4', 160, 200 + i * 12),
      item('3.1', 260, 200 + i * 12),
      item('0.04', 360, 200 + i * 12),
    ]);
    const table = analyzePages([{ width: 595, height: 842, items: rows.flat() }]);
    expect(table.every((b) => b.removed === 'table')).toBe(true);
  });
});

describe('DOCX', () => {
  const blocks = htmlToBlocks(
    '<h1>Titel</h1><p>Text mit Fußnote<sup><a href="#footnote-1" id="footnote-ref-1">[1]</a></sup>.</p>' +
      '<p class="caption">Abbildung 1: Bild</p><table><tr><td><p>A</p></td><td><p>B</p></td></tr></table>' +
      '<p><a href="#_Toc123">Einleitung 3</a></p><ol><li id="footnote-1"><p>Die Fußnote ↑</p></li></ol>',
  );
  it('ordnet Überschrift, Beschriftung, Tabelle, Verzeichnis und Fußnote zu', () => {
    expect(blocks.map((b) => [b.kind, b.removed ?? '', b.text])).toEqual([
      ['heading', '', 'Titel'],
      ['paragraph', '', 'Text mit Fußnote.'],
      ['paragraph', 'caption', 'Abbildung 1: Bild'],
      ['paragraph', 'table', 'A B'],
      ['paragraph', 'toc', 'Einleitung 3'],
      ['paragraph', 'footnote', 'Die Fußnote'],
    ]);
  });
});
