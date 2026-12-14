/** Zeilen zu Absätzen zusammenfügen und Silbentrennung auflösen. */

const CONJUNCTIONS = /^(und|oder|sowie|bzw\.|beziehungsweise|wie|als|bis|noch|and|or|nor|to)\b/i;

/** Alle Wörter eines Dokuments, um Trennungen anhand anderer Vorkommen zu entscheiden. */
export function vocabulary(lines: string[]): Set<string> {
  const words = new Set<string>();
  for (const line of lines) {
    const tokens = line.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [];
    // Erstes und letztes Wort einer Zeile können angeschnitten sein.
    tokens.slice(1, -1).forEach((t) => words.add(t.toLowerCase()));
  }
  return words;
}

/** Fügt `next` an `text` an und behandelt dabei einen Trennstrich am Zeilenende. */
export function joinLine(text: string, next: string, vocab: Set<string> = new Set()): string {
  if (!text) return next.trim();
  const left = text.replace(/\s+$/, '');
  const right = next.replace(/^\s+/, '');
  if (!right) return left;

  if (left.endsWith('­')) return left.slice(0, -1) + right;

  const hyphenated = /(\p{L}|\p{N})-$/u.test(left);
  if (!hyphenated) return `${left} ${right}`;

  // „Produktions- und Instandhaltungsmanagement“ bleibt mit Ergänzungsstrich.
  if (CONJUNCTIONS.test(right)) return `${left} ${right}`;

  const before = left.slice(0, -1).match(/[\p{L}\p{N}-]+$/u)?.[0] ?? '';
  const after = right.match(/^[\p{L}\p{N}]+/u)?.[0] ?? '';

  // „COVID-19“, „E-Mail“, „Baden-Württemberg“
  if (!/^\p{Ll}/u.test(right) || /^[\p{Lu}\p{N}]+$/u.test(before)) return left + right;

  const joined = (before + after).toLowerCase();
  const dashed = `${before}-${after}`.toLowerCase();
  if (vocab.has(dashed) && !vocab.has(joined)) return left + right;

  return left.slice(0, -1) + right;
}

export function joinLines(lines: string[], vocab = vocabulary(lines)): string {
  return lines.reduce((acc, line) => joinLine(acc, line, vocab), '');
}
