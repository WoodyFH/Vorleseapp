/** Gemeinsame Bereinigung für alle Importwege. */
import type { Block, Chapter, Doc, Lang } from '../lib/types';
import { countWords, uid } from '../lib/util';
import { applyCuts, findCuts } from './citations';
import { detectLanguage } from './language';
import { classifyBlocks } from './rules';
import { normalizeUnicode, squeeze } from './unicode';

export interface RawBlock {
  kind: 'heading' | 'paragraph';
  level?: number;
  text: string;
  /** Bereits beim Import erkannt (Tabellen, Fußnoten, Kopfzeilen …) */
  removed?: Block['removed'];
  /** Stellen, die der Import schon kennt, z. B. hochgestellte Zeichen im PDF */
  cuts?: Block['cuts'];
}

export interface Cleaned {
  blocks: Block[];
  excluded: string[];
  lang: Lang;
  words: number;
}

export function cleanBlocks(raw: RawBlock[]): Cleaned {
  const blocks: Block[] = [];
  for (const r of raw) {
    // Vom Import gemeldete Offsets gelten für den unveränderten Text.
    const text = r.cuts?.length ? r.text : squeeze(normalizeUnicode(r.text));
    if (!text.trim()) continue;
    const block: Block = { id: uid(), kind: r.kind, text };
    if (r.level) block.level = r.level;
    if (r.removed) block.removed = r.removed;
    if (r.cuts?.length) block.cuts = r.cuts;
    blocks.push(block);
  }

  const excluded = classifyBlocks(blocks);

  for (const block of blocks) {
    if (block.removed) continue;
    const found = findCuts(block.text);
    const known = block.cuts ?? [];
    const merged = [...known, ...found.filter((f) => !known.some((k) => f.start < k.end && k.start < f.end))];
    if (merged.length) block.cuts = merged.sort((a, b) => a.start - b.start);
  }

  const lang = detectLanguage(
    blocks
      .filter((b) => !b.removed)
      .map((b) => b.text)
      .join(' ')
      .slice(0, 20000),
  );
  const words = blocks.reduce((n, b) => n + (b.removed ? 0 : countWords(effectiveText(b))), 0);
  return { blocks, excluded, lang, words };
}

/** Der Text, wie er vorgelesen wird (vor der Sprachnormalisierung). */
export function effectiveText(block: Block): string {
  return block.edited ?? applyCuts(block.text, block.cuts);
}

export const START_CHAPTER = 'start';

export function chapters(doc: Pick<Doc, 'blocks' | 'excluded' | 'title' | 'lang'>): Chapter[] {
  const list: Chapter[] = [];
  let current: Chapter | undefined;
  for (const block of doc.blocks) {
    const isBreak = block.kind === 'heading' && !block.removed;
    if (isBreak) {
      current = { id: block.id, title: effectiveText(block), blocks: [], included: !doc.excluded.includes(block.id) };
      list.push(current);
    } else if (!current) {
      current = {
        id: START_CHAPTER,
        title: doc.lang === 'de' ? 'Anfang' : 'Beginning',
        blocks: [],
        included: !doc.excluded.includes(START_CHAPTER),
      };
      list.push(current);
    }
    current.blocks.push(block);
  }
  return list;
}

export const spokenBlocks = (chapter: Chapter): Block[] => chapter.blocks.filter((b) => !b.removed);

export function includedWords(doc: Doc): number {
  return chapters(doc)
    .filter((c) => c.included)
    .flatMap(spokenBlocks)
    .reduce((n, b) => n + countWords(effectiveText(b)), 0);
}

/** Grobe Schätzung bei etwa 155 Wörtern pro Minute. */
export const estimateSeconds = (words: number, tempo = 1): number => (words / 155 / tempo) * 60;
