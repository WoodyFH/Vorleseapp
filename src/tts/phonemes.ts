/** Phoneme in die IDs des Stimmmodells umwandeln, wie in piper1-gpl. */

export interface Clause {
  phonemes: string;
  terminator: string;
}

const PAD = '_';
const BOS = '^';
const EOS = '$';

export function joinClauses(clauses: Clause[]): string {
  let out = '';
  for (const { phonemes, terminator } of clauses) {
    // Sprachwechsel-Markierungen wie „(en)“ entfernen
    out += phonemes.replace(/\([^)]+\)/g, '').normalize('NFD') + terminator;
    if (terminator === ',' || terminator === ':' || terminator === ';') out += ' ';
    else if (terminator) out += ' ';
  }
  return out.trim();
}

export function phonemeIds(phonemes: string, map: Record<string, number[]>): number[] {
  const pad = map[PAD] ?? [0];
  const ids = [...(map[BOS] ?? [1]), ...pad];
  for (const symbol of phonemes) {
    const mapped = map[symbol];
    if (mapped) ids.push(...mapped, ...pad);
  }
  ids.push(...(map[EOS] ?? [2]));
  return ids;
}
