/** Deutsch oder Englisch anhand häufiger Funktionswörter. */
import type { Lang } from '../lib/types';

const DE = new Set(
  'der die das und ist nicht ein eine einer eines mit von zu den dem des im für auf als auch sich es sind wird werden wurde bei durch nach über oder zur zum dass wie nur noch aber kann können aus'.split(' '),
);
const EN = new Set(
  'the and of to is in that for it with as was were are be this by on not or from at an which have has can their its these we our they more than been such also between'.split(' '),
);

export function detectLanguage(text: string): Lang {
  let de = 0;
  let en = 0;
  for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    if (DE.has(word)) de++;
    if (EN.has(word)) en++;
  }
  if (de === en) return /[äöüß]/i.test(text) || de === 0 ? 'de' : 'en';
  return de > en ? 'de' : 'en';
}
