/**
 * Layout-Analyse für PDFs, unabhängig von pdf.js und damit testbar.
 * Koordinaten: x von links, y von oben (Grundlinie), in PDF-Punkten.
 */
import type { RawBlock } from '../cleaning/pipeline';
import type { Cut, RemovalReason } from '../lib/types';
import { joinLine, vocabulary } from '../cleaning/hyphenation';
import { isCaption, isPageNumber, isReferencesHeading } from '../cleaning/rules';
import { normalizeUnicode } from '../cleaning/unicode';

export interface Item {
  str: string;
  x: number;
  y: number;
  width: number;
  size: number;
  bold: boolean;
}

export interface Page {
  width: number;
  height: number;
  items: Item[];
}

export interface Line {
  page: number;
  /** Spalte innerhalb der Seite, 0 = volle Breite oder links */
  column: number;
  x: number;
  y: number;
  right: number;
  size: number;
  bold: boolean;
  text: string;
  /** Hochgestellte Zeichen als Offsets im Text */
  cuts: Cut[];
  /** Anzahl deutlich getrennter Zellen (Hinweis auf Tabellen) */
  cells: number;
  removed?: RemovalReason;
}

/** Items mit gleicher Grundlinie zu Zeilen zusammenfassen. Hochgestelltes zählt zur Zeile. */
function groupRows(items: Item[]): Item[][] {
  const sorted = [...items].sort((a, b) => b.size - a.size || a.y - b.y);
  const rows: { y: number; size: number; items: Item[] }[] = [];
  for (const item of sorted) {
    const row = rows.find((r) => Math.abs(r.y - item.y) <= r.size * (item.size < r.size * 0.85 ? 0.6 : 0.3));
    if (row) row.items.push(item);
    else rows.push({ y: item.y, size: item.size, items: [item] });
  }
  return rows.sort((a, b) => a.y - b.y).map((r) => r.items.sort((a, b) => a.x - b.x));
}

/** Sucht einen durchgehenden senkrechten Weißraum in der Seitenmitte. */
export function findGutter(rows: Item[][], left: number, right: number): number | null {
  const width = right - left;
  if (rows.length < 6 || width < 250) return null;
  const candidates: { x: number; crossing: number; both: number }[] = [];
  for (let x = left + width * 0.3; x <= left + width * 0.7; x += 3) {
    let crossing = 0;
    let onLeft = 0;
    let onRight = 0;
    for (const row of rows) {
      if (row.some((i) => i.x < x - 1 && i.x + i.width > x + 1)) crossing++;
      else {
        if (row.some((i) => i.x + i.width <= x + 1)) onLeft++;
        if (row.some((i) => i.x >= x - 1)) onRight++;
      }
    }
    candidates.push({ x, crossing, both: Math.min(onLeft, onRight) });
  }
  const crossing = Math.min(...candidates.map((c) => c.crossing));
  const open = candidates.filter((c) => c.crossing === crossing);
  const both = Math.max(...open.map((c) => c.both));
  const best = open.filter((c) => c.both === both);
  if (crossing > rows.length * 0.25 || both < Math.max(3, rows.length * 0.12)) return null;
  // Mitte des Weißraums, damit hochgestellte Zeichen am Spaltenrand nicht stören.
  return best[Math.floor(best.length / 2)]!.x;
}

const SUPERSCRIPT_MARK = /^[\d,–*†‡§¶\s-]{1,12}$/;

/** Baut aus den Items einer Zeile den Text und merkt sich hochgestellte Zeichen. */
export function buildLine(items: Item[], page: number, column: number): Line {
  const main = items.reduce((a, b) => (b.str.length > a.str.length ? b : a), items[0]!);
  let text = '';
  let end = items[0]!.x;
  let cells = 1;
  const cuts: Cut[] = [];
  let bold = 0;
  for (const item of items) {
    const gap = item.x - end;
    if (text && gap > main.size * 1.5) cells++;
    if (text && gap > Math.min(item.size, main.size) * 0.17 && !text.endsWith(' ') && !item.str.startsWith(' ')) {
      text += ' ';
    }
    const str = normalizeUnicode(item.str);
    const raised = item.size < main.size * 0.85 && item.y < main.y - main.size * 0.15;
    const previous = text.trimEnd();
    // „m²“, „10⁵“ sind Potenzen, keine Fußnoten.
    const power = /(?:^|[\s\d(])(?:[kcm]?m|10|[xyzn])$/.test(previous) && /^[2-9n]$/.test(str.trim());
    if (raised && SUPERSCRIPT_MARK.test(str.trim()) && previous && !power) {
      cuts.push({ start: previous.length, end: text.length + str.trimEnd().length, reason: 'footnote' });
      text = previous + (text.length > previous.length ? ' ' : '') + str.trimEnd();
      cuts[cuts.length - 1]!.end = text.length;
    } else {
      text += str;
    }
    if (item.bold) bold += item.str.length;
    end = item.x + item.width;
  }
  const length = items.reduce((n, i) => n + i.str.length, 0);
  const trimmed = text.replace(/\s+$/, '');
  return {
    page,
    column,
    x: items[0]!.x,
    y: main.y,
    right: end,
    size: main.size,
    bold: bold > length * 0.6,
    text: trimmed,
    cuts: cuts.filter((c) => c.end <= trimmed.length),
    cells,
  };
}

/** Zeilen einer Seite in Lesereihenfolge, auch bei mehrspaltigem Satz. */
function readRows(rows: Item[][], page: number, left: number, right: number, column: number, depth: number): Line[] {
  const gutter = depth < 2 ? findGutter(rows, left, right) : null;
  if (gutter === null) return rows.map((r) => buildLine(r, page, column));

  const out: Line[] = [];
  let lefts: Item[][] = [];
  let rights: Item[][] = [];
  const flush = () => {
    if (lefts.length) out.push(...readRows(lefts, page, left, gutter, column * 2 + 1, depth + 1));
    if (rights.length) out.push(...readRows(rights, page, gutter, right, column * 2 + 2, depth + 1));
    lefts = [];
    rights = [];
  };

  for (const row of rows) {
    const l = row.filter((i) => i.x + i.width / 2 < gutter);
    const r = row.filter((i) => i.x + i.width / 2 >= gutter);
    const crosses = row.some((i) => i.x < gutter - 1 && i.x + i.width > gutter + 1);
    const spacing =
      l.length && r.length ? r[0]!.x - (l[l.length - 1]!.x + l[l.length - 1]!.width) : Number.POSITIVE_INFINITY;
    if (crosses || spacing < row[0]!.size * 0.6) {
      // Volle Breite (Titel, Abstract): erst die Spalten darüber abschließen.
      flush();
      out.push(buildLine(row, page, column));
    } else {
      if (l.length) lefts.push(l);
      if (r.length) rights.push(r);
    }
  }
  flush();
  return out;
}

export function pageLines(page: Page, index: number): Line[] {
  const items = page.items.filter((i) => i.str.trim());
  if (!items.length) return [];
  const rows = groupRows(items);
  const left = Math.min(...items.map((i) => i.x));
  const right = Math.max(...items.map((i) => i.x + i.width));
  return readRows(rows, index, left, right, 0, 0).filter((l) => l.text);
}

/** Häufigste Schriftgröße, gewichtet nach Zeichenzahl. */
export function bodySize(lines: Line[]): number {
  const weight = new Map<number, number>();
  for (const line of lines) {
    const size = Math.round(line.size * 2) / 2;
    weight.set(size, (weight.get(size) ?? 0) + line.text.length);
  }
  return [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}

export function markHeadersAndFooters(lines: Line[], pages: Page[]) {
  const zone = (l: Line, ratio: number) => {
    const h = pages[l.page]!.height;
    return l.y < h * ratio || l.y > h * (1 - ratio);
  };
  const key = (l: Line) => l.text.toLowerCase().replace(/\d+/g, '#').trim();
  const seen = new Map<string, Set<number>>();
  for (const l of lines) {
    if (!zone(l, 0.09)) continue;
    const set = seen.get(key(l)) ?? new Set<number>();
    seen.set(key(l), set.add(l.page));
  }
  // Ab drei Seiten auch Kopfzeilen erfassen, die nur auf geraden oder ungeraden Seiten stehen.
  const needed = pages.length <= 2 ? 2 : Math.max(2, Math.ceil(pages.length * 0.3));
  for (const l of lines) {
    if (zone(l, 0.1) && isPageNumber(l.text)) l.removed = 'page-number';
    else if (zone(l, 0.09) && (seen.get(key(l))?.size ?? 0) >= needed) l.removed = 'header-footer';
  }
}

/** Kleine Schrift am Fuß der Spalte, unterhalb des letzten Fließtexts. */
export function markFootnotes(lines: Line[], pages: Page[], body: number) {
  const groups = new Map<string, Line[]>();
  for (const l of lines) {
    if (l.removed) continue;
    const k = `${l.page}:${l.column}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => b.y - a.y);
    for (const line of sorted) {
      const low = line.y > pages[line.page]!.height * 0.6;
      if (low && line.size <= body * 0.92) line.removed = 'footnote';
      else break;
    }
  }
}

/** Mehrere aufeinanderfolgende Zeilen mit getrennten Zellen oder fast nur Zahlen. */
export function markTables(lines: Line[]) {
  const tabular = (l: Line) => {
    const tokens = l.text.split(/\s+/);
    const numeric = tokens.filter((t) => /\d/.test(t) && !/\p{L}{3,}/u.test(t)).length;
    return l.cells >= 3 || (l.cells >= 2 && numeric / tokens.length >= 0.4) || (tokens.length >= 4 && numeric / tokens.length > 0.6);
  };
  let run: Line[] = [];
  const flush = () => {
    if (run.length >= 3) run.forEach((l) => (l.removed ??= 'table'));
    run = [];
  };
  for (const line of lines) {
    if (line.removed) continue;
    if (run.length && run[0]!.page !== line.page) flush();
    if (tabular(line)) run.push(line);
    else flush();
  }
  flush();
}

/** Zeilen zu Absätzen und Überschriften gruppieren. */
export function toBlocks(lines: Line[], body: number): RawBlock[] {
  const vocab = vocabulary(lines.map((l) => l.text));
  const gaps = lines
    .slice(1)
    .map((l, i) => (l.page === lines[i]!.page && l.column === lines[i]!.column ? l.y - lines[i]!.y : 0))
    .filter((g) => g > 0 && g < body * 3)
    .sort((a, b) => a - b);
  const leading = gaps[Math.floor(gaps.length / 2)] ?? body * 1.2;

  const headingLike = (l: Line) => {
    const t = l.text.trim();
    if (t.length > 160 || !/\p{L}/u.test(t) || isCaption(t)) return false;
    if (isReferencesHeading(t)) return true;
    if (l.size >= body * 1.1) return true;
    const short = t.length < 90 && !/[.!?,;]$/.test(t);
    if (l.bold && short && l.size >= body * 0.98) return true;
    return short && /^\d+(\.\d+)*\.?\s+\p{Lu}/u.test(t) && l.size >= body * 1.03;
  };

  interface Draft extends RawBlock {
    cuts: Cut[];
    size: number;
    last: Line;
  }
  const blocks: Draft[] = [];
  let current: Draft | null = null;
  const removed: Draft[] = [];
  let currentRemoved: Draft | null = null;

  for (const line of lines) {
    if (line.removed) {
      if (currentRemoved && currentRemoved.removed === line.removed && currentRemoved.last.page === line.page) {
        currentRemoved.text = joinLine(currentRemoved.text, line.text, vocab);
        currentRemoved.last = line;
      } else {
        currentRemoved = { kind: 'paragraph', text: line.text, removed: line.removed, cuts: [], size: line.size, last: line };
        removed.push(currentRemoved);
        blocks.push(currentRemoved);
      }
      continue;
    }

    const isHeading = headingLike(line);
    const prev = current?.last;
    let start = !current || !prev;
    if (current && prev) {
      const sameFlow = prev.page === line.page && prev.column === line.column;
      const gap = line.y - prev.y;
      const sameStyle = Math.abs(line.size - prev.size) < body * 0.08 && line.bold === prev.bold;
      if (current.kind === 'heading') {
        // Mehrzeilige Überschriften zusammenhalten
        start = !(isHeading && sameStyle && sameFlow && gap < line.size * 1.8 && !/^\d+(\.\d+)*\.?\s/.test(line.text));
      } else if (isHeading) {
        start = true;
      } else if (!sameStyle && Math.abs(line.size - prev.size) >= body * 0.08) {
        start = true;
      } else if (sameFlow) {
        const indented = line.x - prev.x > body * 0.8;
        const ended = /[.!?:…]["”“)\]]*$/.test(prev.text);
        start = gap > leading * 1.45 || gap < 0 || (indented && ended) || /^[•▪‣]\s/.test(line.text);
      } else {
        // Spalten- oder Seitenwechsel: weiterlesen, wenn der Satz offen ist.
        const ended = /[.!?:…]["”“)\]]*$/.test(prev.text);
        start = ended && !/^\p{Ll}/u.test(line.text);
      }
      if (isCaption(line.text, line.size < body * 0.95)) start = true;
    }

    if (start) {
      current = {
        kind: isHeading ? 'heading' : 'paragraph',
        text: line.text.replace(/^[•▪‣]\s+/, ''),
        cuts: line.cuts.map((c) => ({ ...c })),
        size: line.size,
        last: line,
      };
      if (!isHeading && isCaption(line.text, line.size < body * 0.95)) current.removed = 'caption';
      blocks.push(current);
      currentRemoved = null;
    } else {
      const joined = joinLine(current!.text, line.text, vocab);
      // Offsets der neuen Zeile verschieben sich um den bisherigen Text.
      const shift = joined.length - line.text.length;
      current!.cuts.push(...line.cuts.map((c) => ({ ...c, start: c.start + shift, end: c.end + shift })));
      current!.text = joined;
      current!.last = line;
    }
  }

  const headingSizes = [...new Set(blocks.filter((b) => b.kind === 'heading').map((b) => Math.round(b.size)))].sort((a, b) => b - a);

  return blocks.map((b) => {
    const out: RawBlock = { kind: b.kind, text: b.text };
    if (b.kind === 'heading') out.level = Math.min(3, headingSizes.indexOf(Math.round(b.size)) + 1);
    if (b.removed) out.removed = b.removed;
    if (b.cuts.length) out.cuts = b.cuts.filter((c) => c.start >= 0 && c.end <= b.text.length);
    return out;
  });
}

export function analyzePages(pages: Page[]): RawBlock[] {
  const lines = pages.flatMap((p, i) => pageLines(p, i));
  const body = bodySize(lines);
  markHeadersAndFooters(lines, pages);
  markFootnotes(lines, pages, body);
  markTables(lines);
  return toBlocks(lines, body);
}
