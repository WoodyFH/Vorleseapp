import { describe, expect, it } from 'vitest';
import { applyCuts, findCuts } from '../src/cleaning/citations';

const clean = (text: string) => applyCuts(text, findCuts(text));

describe('Klammerzitate (APA)', () => {
  it.each([
    ['Die Wirkung ist belegt (Müller, 2020).', 'Die Wirkung ist belegt.'],
    ['Die Wirkung ist belegt (Müller & Meier, 2020, S. 12).', 'Die Wirkung ist belegt.'],
    ['Das gilt auch hier (vgl. Müller, 2020; Meier et al., 2019).', 'Das gilt auch hier.'],
    ['Teams lernen schneller (Smith et al., 2021, p. 4), wenn sie üben.', 'Teams lernen schneller, wenn sie üben.'],
    ['Instandhaltung ist teuer (ebd., S. 3).', 'Instandhaltung ist teuer.'],
    ['This was shown before (e.g., Brown & Lee, 2018a; Chen, 2019).', 'This was shown before.'],
    ['Older work agrees (van der Berg 2004).', 'Older work agrees.'],
    ['Das ist umstritten (Schmidt u. a., 2017, S. 4–6).', 'Das ist umstritten.'],
  ])('entfernt „%s“', (input, expected) => expect(clean(input)).toBe(expected));

  it.each([
    'Müller (2020) zeigt einen Effekt.',
    'According to Smith et al. (2021), the effect holds.',
    'Die Anlage läuft (seit 2020) stabil.',
    'Die Messung (Mai 2020) war eindeutig.',
    'Er bekam 2000 Euro (etwa die Hälfte).',
    'The revision (Version 2020) is current.',
  ])('behält „%s“', (input) => expect(clean(input)).toBe(input));
});

describe('numerische Zitate und Fußnotenzeichen', () => {
  it.each([
    ['Das wurde gezeigt [12].', 'Das wurde gezeigt.'],
    ['Mehrere Studien [3–5] und [1, 4] belegen es.', 'Mehrere Studien und belegen es.'],
    ['Deep learning works [1], [2].', 'Deep learning works.'],
    ['Die Quote steigt.¹² Danach fällt sie.', 'Die Quote steigt. Danach fällt sie.'],
  ])('entfernt „%s“', (input, expected) => expect(clean(input)).toBe(expected));

  it('behält Potenzen an Einheiten', () => {
    expect(clean('Die Fläche beträgt 12 m² und 3 cm³.')).toBe('Die Fläche beträgt 12 m² und 3 cm³.');
  });

  it('entfernt URLs und DOIs', () => {
    expect(clean('Mehr dazu unter https://example.org/a_b?x=1.')).toBe('Mehr dazu unter.');
    expect(clean('Siehe doi: 10.1000/xyz123 für Details.')).toBe('Siehe für Details.');
  });

  it('lässt sich wiederherstellen', () => {
    const text = 'Belegt (Müller, 2020) und [3].';
    const cuts = findCuts(text);
    cuts[0]!.restored = true;
    expect(applyCuts(text, cuts)).toBe('Belegt (Müller, 2020) und.');
  });
});
