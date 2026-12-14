/**
 * Sprachnormalisierung und Satzzerlegung. Läuft erst beim Umwandeln,
 * damit die Kontrollansicht den Text so zeigt, wie er geschrieben ist.
 */
import type { Lang } from '../lib/types';

export type Abbreviation = [string, string];

export const DEFAULT_ABBREVIATIONS: Record<Lang, Abbreviation[]> = {
  de: [
    ['z. B.', 'zum Beispiel'],
    ['d. h.', 'das heißt'],
    ['u. a.', 'unter anderem'],
    ['z. T.', 'zum Teil'],
    ['i. d. R.', 'in der Regel'],
    ['bzw.', 'beziehungsweise'],
    ['vgl.', 'vergleiche'],
    ['ca.', 'circa'],
    ['ggf.', 'gegebenenfalls'],
    ['sog.', 'sogenannte'],
    ['evtl.', 'eventuell'],
    ['inkl.', 'inklusive'],
    ['S.', 'Seite'],
    ['Abb.', 'Abbildung'],
    ['Tab.', 'Tabelle'],
    ['Kap.', 'Kapitel'],
    ['Nr.', 'Nummer'],
    ['usw.', 'und so weiter'],
    ['etc.', 'et cetera'],
    ['et al.', 'und andere'],
  ],
  en: [
    ['e.g.', 'for example'],
    ['i.e.', 'that is'],
    ['etc.', 'et cetera'],
    ['vs.', 'versus'],
    ['cf.', 'compare'],
    ['approx.', 'approximately'],
    ['Fig.', 'Figure'],
    ['Figs.', 'Figures'],
    ['Eq.', 'Equation'],
    ['No.', 'Number'],
    ['et al.', 'and colleagues'],
  ],
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** „z. B.“ findet auch „z.B.“ */
function abbreviationPattern(abbr: string): RegExp {
  const body = abbr.split(/(?<=\.)\s*(?=\p{L})|\s+/u).map(escape).join('\\s?');
  const end = /\p{L}$/u.test(abbr) ? '(?![\\p{L}])' : '';
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}${end}`, 'gu');
}

export function expandAbbreviations(text: string, list: Abbreviation[]): string {
  // Längere Einträge zuerst, damit „et al.“ vor kürzeren greift.
  return [...list]
    .filter(([a]) => a.trim())
    .sort((a, b) => b[0].length - a[0].length)
    .reduce((acc, [abbr, full]) => acc.replace(abbreviationPattern(abbr), (match, offset: number, all: string) => {
      // Endet der Satz mit der Abkürzung, bleibt der Schlusspunkt erhalten.
      const rest = all.slice(offset + match.length);
      const endsSentence = match.endsWith('.') && /^\s*(?:$|\p{Lu}\p{Ll}+\s)/u.test(rest) && /^(usw|etc)\./i.test(abbr);
      return full + (endsSentence ? '.' : '');
    }), text);
}

const UNITS: Record<Lang, Record<string, string>> = {
  de: {
    'km/h': 'Kilometer pro Stunde', 'm/s': 'Meter pro Sekunde', '°C': 'Grad Celsius', 'µm': 'Mikrometer',
    km: 'Kilometer', cm: 'Zentimeter', mm: 'Millimeter', kg: 'Kilogramm', mg: 'Milligramm', ml: 'Milliliter',
    ms: 'Millisekunden', kWh: 'Kilowattstunden', MHz: 'Megahertz', GHz: 'Gigahertz', GB: 'Gigabyte', MB: 'Megabyte', '€': 'Euro',
  },
  en: {
    'km/h': 'kilometers per hour', 'm/s': 'meters per second', '°C': 'degrees Celsius', 'µm': 'micrometers',
    km: 'kilometers', cm: 'centimeters', mm: 'millimeters', kg: 'kilograms', mg: 'milligrams', ml: 'milliliters',
    ms: 'milliseconds', kWh: 'kilowatt hours', MHz: 'megahertz', GHz: 'gigahertz', GB: 'gigabytes', MB: 'megabytes', '€': 'euros',
  },
};

export function normalizeNumbers(text: string, lang: Lang): string {
  const to = lang === 'de' ? 'bis' : 'to';
  const percent = lang === 'de' ? 'Prozent' : 'percent';
  let out = text
    // Zahlenbereiche, aber keine Datumsangaben oder Kennungen wie 2020-01-05
    .replace(/(?<![\d.,–-])(\d+(?:[.,]\d+)?)\s?(%?)\s?[–-]\s?(\d+(?:[.,]\d+)?)(?![\d–-]|[.,]\d)/g, `$1$2 ${to} $3`)
    .replace(/(\d)\s?%/g, `$1 ${percent}`)
    .replace(/§§\s?/g, lang === 'de' ? 'Paragraphen ' : 'sections ')
    .replace(/§\s?/g, lang === 'de' ? 'Paragraph ' : 'section ')
    .replace(/\s&\s/g, lang === 'de' ? ' und ' : ' and ');
  for (const [unit, spoken] of Object.entries(UNITS[lang])) {
    out = out.replace(new RegExp(`(\\d)\\s?${escape(unit)}(?![\\p{L}\\p{N}/])`, 'gu'), `$1 ${spoken}`);
  }
  return out;
}

/** „Müller (2020) zeigt“ wird zu „Müller 2020 zeigt“ oder „Müller zeigt“. */
export function inSentenceCitations(text: string, readYear: boolean): string {
  return text.replace(
    /\s?\(((?:1[89]|20)\d{2}[a-z]?)(?:\s*[,;:]\s*(?:(?:S|p|pp)\.?\s*)?\d+(?:\s*[–-]\s*\d+)?(?:\s*ff?\.)?|\s*[,;]\s*(?:1[89]|20)\d{2}[a-z]?)*\)/g,
    (_all, year: string) => (readYear ? ` ${year.replace(/[a-z]$/, '')}` : ''),
  );
}

export interface SpeechOptions {
  lang: Lang;
  abbreviations: Abbreviation[];
  readYear: boolean;
}

export function toSpeech(sentence: string, opts: SpeechOptions): string {
  let out = inSentenceCitations(sentence, opts.readYear);
  out = expandAbbreviations(out, opts.abbreviations);
  out = normalizeNumbers(out, opts.lang);
  return out.replace(/\s{2,}/g, ' ').trim();
}

const NEVER_END = new Set(
  'dr prof hr fr st mr mrs ms vs cf vgl bzw ca ggf sog evtl inkl abb tab fig figs eq nr no kap s p pp z b d h u a i e g al bd hrsg ed eds vol jr sr dipl ing mag phil med rer nat resp approx ch sec chap'.split(' '),
);
const MONTHS = /^(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|Jahrhundert)\b/;
const MAX_SENTENCE = 380;

export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  const boundary = /[.!?…]+["”“»«'’)\]]*(?=\s+["„“»«'‘(\[]?[\p{Lu}\p{N}]|\s*$)/gu;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(text))) {
    const end = m.index + m[0].length;
    if (m[0].startsWith('.') && end < text.length) {
      const word = text.slice(start, m.index).match(/[\p{L}\p{N}]+$/u)?.[0] ?? '';
      const rest = text.slice(end).trimStart();
      if (NEVER_END.has(word.toLowerCase()) || /^\p{Lu}$/u.test(word)) continue;
      // Ordnungszahlen: „am 3. Mai“, „im 19. Jahrhundert“
      if (/^\d{1,2}$/.test(word) && MONTHS.test(rest)) continue;
      // „etc. und“ geht weiter, die Vorausschau verlangt schon Großschreibung oder Ziffer.
      if (/^\p{N}/u.test(rest) && /^(etc|usw)$/i.test(word) === false && /^[a-z]{1,3}$/i.test(word)) continue;
    }
    sentences.push(text.slice(start, end).trim());
    start = end;
  }
  if (start < text.length) sentences.push(text.slice(start).trim());
  return sentences.filter(Boolean).flatMap(splitLong);
}

/** Sehr lange Sätze teilen, damit die Synthese auf Handys nicht zu viel Speicher braucht. */
function splitLong(sentence: string): string[] {
  if (sentence.length <= MAX_SENTENCE) return [sentence];
  const middle = sentence.length / 2;
  const candidates = (re: RegExp) => [...sentence.matchAll(re)].map((m) => m.index + m[0].length);
  let cuts = candidates(/[;:]\s/g);
  if (!cuts.some((c) => c > 60 && c < sentence.length - 60)) cuts = candidates(/,\s/g);
  if (!cuts.some((c) => c > 60 && c < sentence.length - 60)) cuts = candidates(/\s/g);
  const cut = cuts
    .filter((c) => c > 60 && c < sentence.length - 60)
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  if (!cut) return [sentence];
  return [sentence.slice(0, cut).trim(), sentence.slice(cut).trim()].flatMap(splitLong);
}
