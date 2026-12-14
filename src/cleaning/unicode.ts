/** Ligaturen, Sonderleerzeichen und Steuerzeichen normalisieren. */

const LIGATURES: Record<string, string> = {
  'ﬀ': 'ff',
  'ﬁ': 'fi',
  'ﬂ': 'fl',
  'ﬃ': 'ffi',
  'ﬄ': 'ffl',
  'ﬅ': 'st',
  'ﬆ': 'st',
};

export function normalizeUnicode(text: string): string {
  // Bewusst NFC und nicht NFKC, sonst würden hochgestellte Ziffern zu normalen Ziffern.
  return text
    .normalize('NFC')
    .replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c] ?? c)
    .replace(/[  -   　\t]/g, ' ')
    .replace(/[​‌‍⁠﻿]/g, '')
    .replace(/‐|‑/g, '-')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

export const squeeze = (text: string): string => text.replace(/\s+/g, ' ').trim();
