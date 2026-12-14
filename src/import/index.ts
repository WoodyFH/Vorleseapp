/** Alle Importwege enden in einem `Doc`. */
import { cleanBlocks, type RawBlock } from '../cleaning/pipeline';
import type { Doc, SourceType } from '../lib/types';
import { uid } from '../lib/util';
import { parseText } from './text';

export function makeDoc(raw: RawBlock[], source: SourceType, title?: string): Doc {
  const { blocks, excluded, lang, words } = cleanBlocks(raw);
  if (!blocks.some((b) => !b.removed)) throw new Error('Nach der Bereinigung ist kein Text zum Vorlesen übrig.');
  const first = blocks.find((b) => !b.removed)!.text;
  const now = Date.now();
  return {
    id: uid(),
    title: title?.trim() || (first.length > 70 ? `${first.slice(0, 67).trimEnd()}…` : first),
    lang,
    source,
    createdAt: now,
    updatedAt: now,
    blocks,
    excluded,
    words,
  };
}

export function importText(text: string, title?: string): Doc {
  const raw = parseText(text);
  return makeDoc(raw, 'text', title || raw.find((b) => b.kind === 'heading')?.text);
}

export async function importFile(file: File): Promise<Doc> {
  const name = file.name.replace(/\.[^.]+$/, '');
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf' || file.type === 'application/pdf') {
    // Große Bibliotheken erst bei Bedarf laden
    const { parsePdf } = await import('./pdf');
    const { blocks, title } = await parsePdf(file);
    return makeDoc(blocks, 'pdf', title || name);
  }
  if (ext === 'docx') {
    const { parseDocx } = await import('./docx');
    const { blocks, title } = await parseDocx(file);
    return makeDoc(blocks, 'docx', title || name);
  }
  if (ext === 'txt' || ext === 'md' || ext === 'markdown' || file.type.startsWith('text/')) {
    const raw = parseText(await file.text());
    return makeDoc(raw, ext === 'txt' ? 'txt' : 'md', raw.find((b) => b.kind === 'heading')?.text || name);
  }
  throw new Error('Dieses Format kann ich nicht lesen. Möglich sind PDF, DOCX, TXT und MD.');
}
