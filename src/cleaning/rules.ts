/** Block-Regeln. Jede Funktion ist ein eigener, einzeln testbarer Schritt. */
import type { Block, RemovalReason } from '../lib/types';

const CAPTION = /^(Abbildung|Abb\.|Figure|Fig\.?|Tabelle|Tab\.|Table|Quelle|Source|Anmerkung(?:en)?|Notes?|Note)(?=\s|:|\.)/;
const CAPTION_STRICT =
  /^(?:(?:Abbildung|Abb\.|Figure|Fig\.?|Tabelle|Tab\.|Table)\s*(?:[A-Z]\.?)?\d+(?:\.\d+)*[a-z]?\s*(?:[:.|–-]|\s\p{Lu}|$)|(?:Quelle|Source|Anmerkung(?:en)?|Notes?|Note)\s*[:.])/u;

export function isCaption(text: string, smallFont = false): boolean {
  if (CAPTION_STRICT.test(text)) return true;
  return smallFont && CAPTION.test(text);
}

export function isPageNumber(text: string): boolean {
  return /^[-–—\s|]*(?:(?:Seite|Page|S\.|p\.)\s*)?(?:\d{1,4}|[ivxl]{1,7})(?:\s*(?:von|of|\/)\s*\d{1,4})?[-–—\s|]*$/i.test(text);
}

const MATH = /[=+−×÷∑∫√∂∇≤≥≈≠∈∉⊂∪∩→←↔∀∃±∏∞^_{}|<>*/Α-ω\u{1D400}-\u{1D7FF}]/gu;

export function isFormula(text: string): boolean {
  const compact = text.replace(/\s/g, '');
  if (compact.length < 3) return false;
  const math = compact.match(MATH)?.length ?? 0;
  const words = text.match(/\p{L}{3,}/gu)?.length ?? 0;
  if (math / compact.length > 0.18 && words < 8) return true;
  return /[=≤≥≈≠]|∑|∫/.test(text) && words < 3 && text.length < 160;
}

/** Überwiegend Zahlen, wie in einer aufgelösten Tabelle. */
export function isNumericTable(text: string): boolean {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length < 6) return false;
  const numeric = tokens.filter((t) => /^[<>=±−+-]?[\d.,%*†‡()[\]–-]+$/.test(t) && /\d/.test(t)).length;
  return numeric / tokens.length > 0.5;
}

const NUMBERING = String.raw`(?:(?:\d+(?:\.\d+)*|[IVXL]+|[A-Z])[.)]?\s+)?`;
const REFERENCES = new RegExp(
  `^${NUMBERING}(literatur(?:verzeichnis)?|quellen(?:verzeichnis)?|literatur- und quellenverzeichnis|references|bibliography|reference list|works cited)\\s*:?$`,
  'i',
);
const APPENDIX = new RegExp(`^${NUMBERING}(anhang|anhänge|appendix|appendices|supplementary materials?)\\b.{0,80}$`, 'i');
const TOC = /^(inhalt|inhaltsverzeichnis|contents|table of contents)$/i;

export const isReferencesHeading = (text: string): boolean => REFERENCES.test(text.trim());
export const isAppendixHeading = (text: string): boolean => APPENDIX.test(text.trim());
export const isTocLine = (text: string): boolean => /(?:\.\s?){5,}\s*\d+$/.test(text) || TOC.test(text.trim());

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const META_LINE =
  /^(?:received|accepted|revised|published(?: online)?|available online|eingegangen|angenommen|online veröffentlicht|keywords?|key words|schlüsselwörter|schlagwörter|index terms|doi|https?:\/\/|www\.|orcid|issn|isbn|copyright|correspondence|corresponding author|©)\b|^©|^https?:\/\//i;
const COPYRIGHT = /(©|\(c\)\s*(?:19|20)\d{2}|all rights reserved|alle rechte vorbehalten|creative commons|open access article|this article is licensed)/i;
const AFFILIATION =
  /\b(university|universität|université|institute?|institut|department|faculty|fakultät|hochschule|school of|lehrstuhl|college|laboratory|centre for|center for|gmbh)\b/i;

/** Titelei wie E-Mail, DOI, Affiliation. `inFront` gilt nur vor dem ersten Hauptkapitel. */
export function isFrontMatter(text: string, inFront: boolean): boolean {
  const t = text.trim();
  if (/^(?:https?:\/\/\S+|(?:doi:\s*)?10\.\d{4,9}\/\S+)$/i.test(t)) return true;
  if (!inFront) return false;
  if (META_LINE.test(t) || /orcid\.org|\bdoi\.org\//i.test(t)) return true;
  if (t.length < 300 && (EMAIL.test(t) || COPYRIGHT.test(t))) return true;
  // Affiliationszeilen sind kurz und enden selten wie ein Satz.
  return t.length < 220 && AFFILIATION.test(t) && !/\p{Ll}{2,}\.$/u.test(t);
}

const INTRO = new RegExp(`^${NUMBERING}(einleitung|introduction|einführung|background|hintergrund)\\b`, 'i');
const ABSTRACT = /^(abstract|zusammenfassung|summary)\b/i;

/**
 * Wendet alle Block-Regeln auf die Block-Liste an (in Lesereihenfolge).
 * Gibt die Block-IDs der Anhang-Kapitel zurück, die standardmäßig ausgeschlossen sind.
 */
export function classifyBlocks(blocks: Block[]): string[] {
  const excluded: string[] = [];
  let inReferences = false;
  let inAppendix = false;
  let inFront = true;
  let inToc = false;

  const mark = (b: Block, reason: RemovalReason) => {
    b.removed ??= reason;
  };

  blocks.forEach((block, index) => {
    const text = block.text.trim();

    if (INTRO.test(text) || index > 25) inFront = false;

    if (isAppendixHeading(text) && (block.kind === 'heading' || text.length < 60)) {
      block.kind = 'heading';
      block.level ??= 1;
      block.appendix = true;
      delete block.removed;
      inReferences = false;
      inAppendix = true;
    }

    if (inAppendix && block.kind === 'heading') excluded.push(block.id);

    if (!inAppendix && isReferencesHeading(text)) {
      block.kind = 'heading';
      inReferences = true;
    }
    if (inReferences) return mark(block, 'references');

    if (TOC.test(text)) {
      inToc = true;
      return mark(block, 'toc');
    }
    if (inToc) {
      if (isTocLine(text) || /\s\d{1,3}$/.test(text)) return mark(block, 'toc');
      inToc = false;
    }
    if (isTocLine(text)) return mark(block, 'toc');

    if (block.removed) return;
    if (block.kind === 'heading') {
      if (ABSTRACT.test(text)) return;
      if (isCaption(text)) mark(block, 'caption');
      else if (isFrontMatter(text, inFront)) mark(block, 'front-matter');
      return;
    }
    if (isPageNumber(text)) mark(block, 'page-number');
    else if (isCaption(text)) mark(block, 'caption');
    else if (isNumericTable(text)) mark(block, 'table');
    else if (isFormula(text)) mark(block, 'formula');
    else if (isFrontMatter(text, inFront)) mark(block, 'front-matter');
  });

  return excluded;
}
