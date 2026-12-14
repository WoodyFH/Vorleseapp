import { describe, expect, it } from 'vitest';
import { joinLines } from '../src/cleaning/hyphenation';
import { detectLanguage } from '../src/cleaning/language';
import { chapters, cleanBlocks, effectiveText, type RawBlock } from '../src/cleaning/pipeline';
import { isAppendixHeading, isCaption, isFormula, isFrontMatter, isNumericTable, isPageNumber, isReferencesHeading } from '../src/cleaning/rules';
import { normalizeUnicode } from '../src/cleaning/unicode';

describe('Silbentrennung', () => {
  it('fügt getrennte Wörter zusammen', () => {
    expect(joinLines(['Die Instand-', 'haltung ist wichtig.'])).toBe('Die Instandhaltung ist wichtig.');
    expect(joinLines(['We study mainte-', 'nance planning.'])).toBe('We study maintenance planning.');
    expect(joinLines(['Pro­', 'duktion'])).toBe('Produktion');
  });
  it('erhält echte Bindestriche', () => {
    expect(joinLines(['Produktions-', 'und Instandhaltungsmanagement'])).toBe('Produktions- und Instandhaltungsmanagement');
    expect(joinLines(['Die COVID-', '19 Pandemie'])).toBe('Die COVID-19 Pandemie');
    expect(joinLines(['in Baden-', 'Württemberg'])).toBe('in Baden-Württemberg');
  });
  it('nutzt andere Vorkommen als Hinweis', () => {
    const lines = ['Das ist ein well-known Effekt hier.', 'Also a well-', 'known result.'];
    expect(joinLines(lines)).toContain('Also a well-known result.');
  });
});

describe('Unicode', () => {
  it('löst Ligaturen auf und lässt Hochzahlen stehen', () => {
    expect(normalizeUnicode('eﬃzient ﬂach m²')).toBe('effizient flach m²');
  });
});

describe('Bildunterschriften', () => {
  it.each(['Abbildung 1: Aufbau der Studie', 'Abb. 2. Ergebnisse', 'Figure 3: Model overview', 'Fig. 4 Flowchart', 'Tabelle 2: Kennzahlen', 'Table 1. Descriptives', 'Quelle: eigene Darstellung', 'Note. N = 120.'])(
    'erkennt „%s“',
    (t) => expect(isCaption(t)).toBe(true),
  );
  it.each(['Abbildung 1 zeigt den Aufbau der Studie.', 'Note that this is important.', 'Tabellen sind nützlich.', 'Figure skating is popular.'])(
    'behält „%s“',
    (t) => expect(isCaption(t)).toBe(false),
  );
});

describe('weitere Regeln', () => {
  it('Seitenzahlen', () => {
    ['12', '- 3 -', 'Seite 4 von 10', 'Page 2', 'iv'].forEach((t) => expect(isPageNumber(t)).toBe(true));
    expect(isPageNumber('2020 war ein besonderes Jahr')).toBe(false);
  });
  it('Formeln und Tabellen', () => {
    expect(isFormula('y = β0 + β1x + ε')).toBe(true);
    expect(isFormula('∑ (x_i − μ)² / n')).toBe(true);
    expect(isFormula('Die Verfügbarkeit ist = 98 Prozent in unserem Werk, sagte die Leitung gestern Abend.')).toBe(false);
    expect(isNumericTable('Gruppe 12,4 3,1 14,2 2,9 0,04')).toBe(true);
    expect(isNumericTable('Im Jahr 2020 stiegen die Kosten um 4 Prozent.')).toBe(false);
  });
  it('Überschriften für Literatur und Anhang', () => {
    ['Literatur', 'Literaturverzeichnis', 'References', '7. References', 'Bibliography', 'Quellenverzeichnis'].forEach((t) =>
      expect(isReferencesHeading(t)).toBe(true),
    );
    expect(isReferencesHeading('Literature review')).toBe(false);
    expect(isAppendixHeading('Anhang A: Fragebogen')).toBe(true);
    expect(isAppendixHeading('Appendix')).toBe(true);
  });
  it('Titelei', () => {
    expect(isFrontMatter('max.muster@uni-beispiel.de', true)).toBe(true);
    expect(isFrontMatter('Department of Mechanical Engineering, Example University, Berlin', true)).toBe(true);
    expect(isFrontMatter('Received 3 May 2024; accepted 9 June 2024', true)).toBe(true);
    expect(isFrontMatter('Keywords: maintenance, planning', true)).toBe(true);
    expect(isFrontMatter('https://doi.org/10.1000/abc', false)).toBe(true);
    expect(isFrontMatter('Wir befragten Studierende der Universität Beispiel zu ihren Erfahrungen.', true)).toBe(false);
  });
  it('Spracherkennung', () => {
    expect(detectLanguage('Die Ergebnisse zeigen, dass der Effekt nicht nur bei uns auftritt.')).toBe('de');
    expect(detectLanguage('The results show that the effect is not limited to this sample.')).toBe('en');
  });
});

describe('ganze Pipeline', () => {
  const raw: RawBlock[] = [
    { kind: 'heading', level: 1, text: 'Vorausschauende Instandhaltung in kleinen Betrieben' },
    { kind: 'paragraph', text: 'kontakt@example.org' },
    { kind: 'heading', level: 2, text: 'Abstract' },
    { kind: 'paragraph', text: 'Wir untersuchen, wie Betriebe planen (Müller, 2020).' },
    { kind: 'heading', level: 2, text: '1 Einleitung' },
    { kind: 'paragraph', text: 'Meier (2019) beschreibt das Problem.' },
    { kind: 'paragraph', text: 'Abbildung 1: Ein Schema' },
    { kind: 'heading', level: 2, text: 'Literaturverzeichnis' },
    { kind: 'paragraph', text: 'Müller, A. (2020). Titel. Verlag.' },
    { kind: 'heading', level: 2, text: 'Anhang' },
    { kind: 'paragraph', text: 'Der Fragebogen umfasst zehn Fragen.' },
  ];
  const result = cleanBlocks(raw);
  const list = chapters({ ...result, title: 'x' });

  it('bildet Kapitel und schließt den Anhang aus', () => {
    expect(list.map((c) => [c.title, c.included])).toEqual([
      ['Vorausschauende Instandhaltung in kleinen Betrieben', true],
      ['Abstract', true],
      ['1 Einleitung', true],
      ['Anhang', false],
    ]);
  });
  it('markiert Entferntes mit Grund statt es zu löschen', () => {
    const reasons = result.blocks.filter((b) => b.removed).map((b) => b.removed);
    expect(reasons).toEqual(['front-matter', 'caption', 'references', 'references']);
    expect(result.blocks).toHaveLength(raw.length);
  });
  it('liefert den vorzulesenden Text ohne Klammerzitat', () => {
    expect(effectiveText(result.blocks[3]!)).toBe('Wir untersuchen, wie Betriebe planen.');
    expect(effectiveText(result.blocks[5]!)).toBe('Meier (2019) beschreibt das Problem.');
  });
});
