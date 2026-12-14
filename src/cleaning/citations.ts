/**
 * Markiert Zitate, Fußnotenzeichen und URLs als entfernbare Stellen (`Cut`).
 * Der Text selbst bleibt unverändert, damit jede Stelle wiederherstellbar ist.
 */
import type { Cut } from '../lib/types';

const YEAR = String.raw`(?:1[89]|20)\d{2}[a-z]?`;
const NOT_AUTHORS =
  /^(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|January|February|March|May|June|July|October|December|Stand|Seit|Since|Ab|Bis|Im|In|Jahr|Year|Version|Sommer|Winter|Frühjahr|Herbst|Spring|Summer|Fall|Autumn|Ende|Anfang|Mitte|Vor|Nach|Zwischen|Von|Table|Tabelle|Figure|Abbildung|ISO|DIN)$/i;

const LEAD_IN = /^(?:(?:vgl|siehe|s|so|z\.\s?B|u\.\s?a|see|also|e\.\s?g|cf|i\.\s?e|but see|zit\.\s?nach|zitiert nach|as cited in|nach)\.?,?\s+)+/i;
const PAGE = String.raw`(?:,?\s*(?::\s*)?(?:(?:S|p|pp|Kap|Chap|chap|Ch|ch|Abschn|Sec|sec)\.?\s*)?\d+(?:\s*[–-]\s*\d+)?(?:\s*(?:f|ff)\.)?)`;
const NAME = String.raw`(?:(?:van|von|de|del|der|den|da|le|la)\s+)*\p{Lu}[\p{L}'’.-]*`;
const AUTHORS = String.raw`${NAME}(?:(?:\s*,\s*|\s*&\s*|\s+und\s+|\s+and\s+|\s*/\s*|\s+)(?:&\s*)?${NAME})*(?:\s+(?:et\s+al\.?|u\.\s?a\.))?`;

const AUTHOR_YEAR = new RegExp(
  `^(${AUTHORS})\\s*,?\\s*(?:${YEAR}|n\\.\\s?d\\.|o\\.\\s?J\\.|in press|im Druck)(?:\\s*,\\s*${YEAR})*${PAGE}*$`,
  'u',
);
const IBID = new RegExp(`^(?:ebd|ebda|ibid|ebenda|a\\.\\s?a\\.\\s?O)\\.?${PAGE}*$`, 'i');

function isCitationPart(part: string, isFirst: boolean): boolean {
  const p = part.trim().replace(LEAD_IN, '').trim();
  if (!p) return false;
  if (IBID.test(p)) return true;
  // Folgeeinträge wie „(Müller, 2019; 2021)“
  if (!isFirst && new RegExp(`^${YEAR}${PAGE}*$`).test(p)) return true;
  const match = AUTHOR_YEAR.exec(p);
  if (!match) return false;
  return !NOT_AUTHORS.test(match[1]!.split(/\s+/)[0]!.replace(/[.,]$/, ''));
}

export function isParentheticalCitation(inner: string): boolean {
  const parts = inner.split(';');
  return parts.every((part, i) => isCitationPart(part, i === 0));
}

/** Nimmt das Leerzeichen davor mit, damit keine Lücken bleiben. */
function withLeadingSpace(text: string, start: number): number {
  let s = start;
  while (s > 0 && text[s - 1] === ' ') s--;
  return s;
}

function collect(text: string, re: RegExp, reason: Cut['reason'], out: Cut[], accept?: (m: RegExpExecArray) => boolean) {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (accept && !accept(m)) continue;
    out.push({ start: withLeadingSpace(text, m.index), end: m.index + m[0].length, reason });
  }
}

const UNIT_BEFORE_POWER = /(?:^|[\s\d/(])(?:[kcdmµn]?m|[xyzneabrR]|10)$/;

export function findCuts(text: string): Cut[] {
  const cuts: Cut[] = [];

  collect(text, /\(([^()]{2,300})\)/g, 'citation', cuts, (m) => isParentheticalCitation(m[1]!));

  // Numerisch: [12], [3–5], [1, 4], auch [1], [2]
  const bracket = String.raw`\[\s*\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*\s*\]`;
  collect(text, new RegExp(`${bracket}(?:\\s*[,–-]\\s*${bracket})*`, 'g'), 'citation', cuts);

  // Hochgestellte Ziffern als Zitat oder Fußnotenzeichen, aber nicht in „m²“ oder „x²“
  collect(text, /(?<=[\p{L}\p{N}.,;:!?)\]"”“’])[¹²³⁴⁵⁶⁷⁸⁹⁰]+(?:[,˒–⁻-]\s?[¹²³⁴⁵⁶⁷⁸⁹⁰]+)*/gu, 'footnote', cuts, (m) => {
    const before = text.slice(Math.max(0, m.index - 4), m.index);
    return !(/^[²³ⁿ]$/.test(m[0]) && UNIT_BEFORE_POWER.test(before));
  });

  // URLs und DOIs
  collect(text, /\(?\b(?:(?:https?:\/\/|www\.)[^\s<>()]+[^\s<>().,;:]|doi:\s?10\.\d{4,9}\/[^\s<>()]+[^\s<>().,;:])\)?/gi, 'url', cuts);

  return mergeCuts(cuts);
}

export function mergeCuts(cuts: Cut[]): Cut[] {
  const sorted = [...cuts].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Cut[] = [];
  for (const cut of sorted) {
    const last = out[out.length - 1];
    if (last && cut.start < last.end) last.end = Math.max(last.end, cut.end);
    else out.push({ ...cut });
  }
  return out;
}

/** Doppelte Leerzeichen, leere Klammern und Leerzeichen vor Satzzeichen beseitigen. */
export function tidy(text: string): string {
  return text
    .replace(/\(\s*[,;]?\s*\)|\[\s*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?)\]])/g, '$1')
    .replace(/([([])\s+/g, '$1')
    .replace(/,\s*([.;:!?])/g, '$1')
    .trim();
}

export function applyCuts(text: string, cuts: Cut[] = []): string {
  let out = '';
  let pos = 0;
  for (const cut of cuts) {
    if (cut.restored) continue;
    out += text.slice(pos, cut.start);
    pos = cut.end;
  }
  return tidy(out + text.slice(pos));
}
