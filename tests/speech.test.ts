import { describe, expect, it } from 'vitest';
import { buildPlan } from '../src/cleaning/plan';
import { DEFAULT_ABBREVIATIONS, expandAbbreviations, inSentenceCitations, normalizeNumbers, splitSentences, toSpeech } from '../src/cleaning/speech';
import { importText } from '../src/import';

const de = (t: string) => expandAbbreviations(t, DEFAULT_ABBREVIATIONS.de);
const en = (t: string) => expandAbbreviations(t, DEFAULT_ABBREVIATIONS.en);

describe('Abkürzungen', () => {
  it('Deutsch', () => {
    expect(de('Das gilt z. B. für Pumpen, d.h. für vieles.')).toBe('Das gilt zum Beispiel für Pumpen, das heißt für vieles.');
    expect(de('Vgl. Abb. 3 auf S. 12 bzw. Kap. 2.')).toBe('Vgl. Abbildung 3 auf Seite 12 beziehungsweise Kapitel 2.');
    expect(de('Pumpen, Ventile usw. Danach folgt mehr.')).toBe('Pumpen, Ventile und so weiter. Danach folgt mehr.');
    expect(de('Meier et al. zeigen das.')).toBe('Meier und andere zeigen das.');
  });
  it('Englisch', () => {
    expect(en('Many tools, e.g. pumps, i.e. assets, vs. people.')).toBe('Many tools, for example pumps, that is assets, versus people.');
    expect(en('Smith et al. in Fig. 2')).toBe('Smith and colleagues in Figure 2');
  });
});

describe('Zahlen und Zeichen', () => {
  it('Bereiche, Prozent, Paragraphen, Einheiten', () => {
    expect(normalizeNumbers('2019–2021 stiegen es um 5 %.', 'de')).toBe('2019 bis 2021 stiegen es um 5 Prozent.');
    expect(normalizeNumbers('§ 5 gilt bei 80 km/h und 20 °C.', 'de')).toBe('Paragraph 5 gilt bei 80 Kilometer pro Stunde und 20 Grad Celsius.');
    expect(normalizeNumbers('Between 10-15% of 5 km', 'en')).toBe('Between 10 to 15 percent of 5 kilometers');
    expect(normalizeNumbers('Am 2020-01-05', 'de')).toBe('Am 2020-01-05');
  });
  it('Zitate im Satz', () => {
    expect(inSentenceCitations('Müller (2020) zeigt das.', true)).toBe('Müller 2020 zeigt das.');
    expect(inSentenceCitations('Müller (2020, S. 4) zeigt das.', true)).toBe('Müller 2020 zeigt das.');
    expect(inSentenceCitations('Smith et al. (2021a) argue.', false)).toBe('Smith et al. argue.');
    expect(toSpeech('According to Smith et al. (2021), it works.', { lang: 'en', abbreviations: DEFAULT_ABBREVIATIONS.en, readYear: true })).toBe(
      'According to Smith and colleagues 2021, it works.',
    );
  });
});

describe('Satzzerlegung', () => {
  it('trennt nicht an Abkürzungen, Initialen und Ordnungszahlen', () => {
    expect(splitSentences('Das gilt z. B. Pumpen. Am 3. Mai kam Dr. A. Müller. Ende?')).toEqual([
      'Das gilt z. B. Pumpen.',
      'Am 3. Mai kam Dr. A. Müller.',
      'Ende?',
    ]);
  });
  it('trennt nach Jahreszahlen und Zitaten', () => {
    expect(splitSentences('Das war 2020. Danach (Teil 2) ging es weiter.')).toHaveLength(2);
    expect(splitSentences('Smith et al. (2021) agree. We do too.')).toEqual(['Smith et al. (2021) agree.', 'We do too.']);
  });
  it('teilt sehr lange Sätze', () => {
    const long = `${'Dieses Wort wiederholt sich, '.repeat(30)}und endet.`;
    expect(splitSentences(long).every((s) => s.length <= 380)).toBe(true);
  });
});

describe('Importweg Textfeld und Renderplan', () => {
  const doc = importText('# Einleitung\n\nDas ist **wichtig** (Müller, 2020). Es kostet 5 %.\n\n## Methode\n\n- Erstens\n- Zweitens', '');
  const options = { voiceId: 'v', speakerId: 0, tempo: 1, sentencePause: 0.3, paragraphPause: 0.8 };
  const plan = buildPlan(doc, options, { abbreviations: DEFAULT_ABBREVIATIONS.de, readYear: true });

  it('erkennt Markdown-Kapitel und entfernt die Syntax', () => {
    expect(doc.title).toBe('Einleitung');
    expect(doc.lang).toBe('de');
    expect(plan.map((c) => c.title)).toEqual(['Einleitung', 'Methode']);
    expect(plan[0]!.sentences.map((s) => s.spoken)).toEqual(['Einleitung', 'Das ist wichtig.', 'Es kostet 5 Prozent.']);
  });
  it('ändert den Hash nur für geänderte Kapitel', () => {
    const changed = structuredClone(doc);
    changed.blocks.at(-1)!.edited = 'Drittens';
    const next = buildPlan(changed, options, { abbreviations: DEFAULT_ABBREVIATIONS.de, readYear: true });
    expect(next[0]!.hash).toBe(plan[0]!.hash);
    expect(next[1]!.hash).not.toBe(plan[1]!.hash);
  });
  it('fügt hart umbrochenen Text zusammen', () => {
    const wrapped = importText(
      'Die vorausschauende Instand-\nhaltung nutzt Messwerte aus dem laufen-\nden Betrieb, um Ausfälle früh zu erkennen\nund Wartungen besser zu planen.',
    );
    expect(wrapped.blocks).toHaveLength(1);
    expect(wrapped.blocks[0]!.text).toContain('Instandhaltung nutzt Messwerte aus dem laufenden Betrieb');
  });
});
