import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildPlan } from '../src/cleaning/plan';
import { DEFAULT_ABBREVIATIONS } from '../src/cleaning/speech';
import { importText } from '../src/import';
import { chunkTokens, joinPhonemes, MAX_TOKENS, parseVoices, styleFor, tokenize, trimSilence } from '../src/tts/kokoro';
import { KOKORO_VOCAB } from '../src/tts/kokoro-vocab';

describe('Kokoro', () => {
  it('kennt Leerzeichen, Satzzeichen und deutsche Laute im Vokabular', () => {
    for (const symbol of [' ', '.', ',', '?', 'ç', 'ʁ', 'ɐ', 'ʃ', 'ŋ', 'ø', 'œ', 'ː', 'ˈ']) expect(KOKORO_VOCAB.has(symbol), symbol).toBe(true);
  });

  it('setzt Phoneme zusammen und lässt Unbekanntes weg', () => {
    const phonemes = joinPhonemes([
      { phonemes: 'haloː', terminator: ',' },
      { phonemes: 'vɛlt(en)', terminator: '.' },
    ]);
    expect(phonemes).toBe('haloː, vɛlt.');
    // ʏ ist nicht im Vokabular und fällt wie im Referenzcode weg.
    expect(tokenize('kʏçə')).toEqual(tokenize('kçə'));
    expect(tokenize('ha')).toEqual([KOKORO_VOCAB.get('h'), KOKORO_VOCAB.get('a')]);
  });

  it('teilt zu lange Folgen an Leerzeichen', () => {
    const space = KOKORO_VOCAB.get(' ')!;
    const word = Array.from({ length: 9 }, () => 50);
    const ids = Array.from({ length: 120 }, () => [...word, space]).flat();
    const chunks = chunkTokens(ids);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= MAX_TOKENS)).toBe(true);
    expect(chunks.flat().filter((id) => id !== space).length).toBe(120 * 9);
  });

  it('liest Stimmen aus npz', () => {
    const floats = Float32Array.from({ length: 510 * 256 }, (_, i) => i / 1000);
    const header = "{'descr': '<f4', 'fortran_order': False, 'shape': (510, 1, 256), }";
    const padded = header.padEnd(118, ' ').slice(0, 117) + '\n';
    const npy = new Uint8Array(10 + padded.length + floats.byteLength);
    npy.set([0x93, ...'NUMPY'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c)));
    npy.set([1, 0, padded.length & 255, padded.length >> 8], 6);
    npy.set(new TextEncoder().encode(padded), 10);
    npy.set(new Uint8Array(floats.buffer), 10 + padded.length);
    const fromNpz = parseVoices(zipSync({ 'voice.npy': [npy, { level: 0 }] }));
    expect(Array.from(fromNpz.subarray(0, 5))).toEqual(Array.from(floats.subarray(0, 5)));
    expect(fromNpz.length).toBe(510 * 256);
    expect(Array.from(styleFor(fromNpz, 2).subarray(0, 2))).toEqual(Array.from(floats.subarray(512, 514)));
    expect(() => parseVoices(new Uint8Array(100))).toThrow();
  });

  it('schneidet Stille ab, aber nicht den Anfang der Sprache', () => {
    const audio = new Float32Array(24000);
    audio.fill(0.5, 12000, 12100);
    const trimmed = trimSilence(audio);
    expect(trimmed.length).toBeLessThan(2500);
    expect(trimmed.some((v) => v === 0.5)).toBe(true);
  });
});

describe('Renderplan mit gespeichertem Stand', () => {
  const doc = importText('# Titel\n\nDas gilt z. B. hier.');
  const options = { voiceId: 'v', speakerId: 0, tempo: 1, sentencePause: 0.3, paragraphPause: 0.8 };
  const device = (abbreviations: [string, string][]) => ({ abbreviations, readYear: true });

  it('gibt auf Geräten mit anderen Abkürzungslisten denselben Hash, solange der Stand im Dokument liegt', () => {
    const snapshot = { abbreviations: DEFAULT_ABBREVIATIONS.de, readYear: true };
    const withSnapshot = { ...options, speech: snapshot };
    const laptop = buildPlan(doc, withSnapshot, device(DEFAULT_ABBREVIATIONS.de));
    const phone = buildPlan(doc, withSnapshot, device([['z. B.', 'beispielsweise']]));
    expect(phone.map((c) => c.hash)).toEqual(laptop.map((c) => c.hash));
    // Ohne Stand zählt das Gerät, und der Hash weicht ab.
    const loose = buildPlan(doc, options, device([['z. B.', 'beispielsweise']]));
    expect(loose.map((c) => c.hash)).not.toEqual(laptop.map((c) => c.hash));
  });
});
