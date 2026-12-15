/** Reine Hilfsfunktionen für die Kokoro-Stimmen. Der Ablauf selbst steht in engine.ts. */
import { unzipSync } from 'fflate';
import { KOKORO_VOCAB } from './kokoro-vocab';
import type { Clause } from './phonemes';

export const KOKORO_RATE = 24000;
/** Mehr Zeichen verträgt das Modell pro Aufruf nicht. */
export const MAX_TOKENS = 510;
export const STYLE_SIZE = 256;

/** Liest die Stimm-Vektoren aus einer .npz-Datei. Form (510, 1, 256), float32. */
export function parseVoices(npz: Uint8Array): Float32Array {
  const entry = Object.values(unzipSync(npz))[0];
  if (!entry) throw new Error('Die Stimmdatei ist leer.');
  const header = new DataView(entry.buffer, entry.byteOffset, entry.byteLength);
  if (String.fromCharCode(...entry.subarray(1, 6)) !== 'NUMPY') throw new Error('Die Stimmdatei hat ein unbekanntes Format.');
  const start = 10 + header.getUint16(8, true);
  // Kopie, weil float32-Ansichten auf 4 Bytes ausgerichtet sein müssen
  const styles = new Float32Array(entry.slice(start).buffer);
  if (styles.length !== MAX_TOKENS * STYLE_SIZE) throw new Error('Die Stimmdatei hat nicht die erwartete Größe.');
  return styles;
}

/** Phoneme von espeak zu einer Zeichenkette zusammensetzen, Satzzeichen bleiben erhalten. */
export function joinPhonemes(clauses: Clause[]): string {
  return clauses
    .map(({ phonemes, terminator }) => phonemes.replace(/\([^)]+\)/g, '') + terminator)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Unbekannte Zeichen fallen weg, wie im Referenzcode der Stimme. */
export function tokenize(phonemes: string): number[] {
  const ids: number[] = [];
  for (const symbol of phonemes) {
    const id = KOKORO_VOCAB.get(symbol);
    if (id !== undefined) ids.push(id);
  }
  return ids;
}

/** Teilt zu lange Phonemfolgen an Leerzeichen, damit jedes Stück ins Limit passt. */
export function chunkTokens(ids: number[]): number[][] {
  const space = KOKORO_VOCAB.get(' ')!;
  const chunks: number[][] = [];
  let rest = ids;
  while (rest.length > MAX_TOKENS) {
    let cut = rest.lastIndexOf(space, MAX_TOKENS);
    if (cut < MAX_TOKENS / 2) cut = MAX_TOKENS;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut + (rest[cut] === space ? 1 : 0));
  }
  if (rest.length) chunks.push(rest);
  return chunks;
}

export const styleFor = (styles: Float32Array, tokens: number): Float32Array =>
  styles.subarray(tokens * STYLE_SIZE, (tokens + 1) * STYLE_SIZE);

/** Schneidet Stille am Anfang und Ende ab und lässt 40 ms stehen. */
export function trimSilence(audio: Float32Array, rate = KOKORO_RATE): Float32Array {
  const limit = 0.004;
  let first = 0;
  let last = audio.length - 1;
  while (first < last && Math.abs(audio[first]!) < limit) first++;
  while (last > first && Math.abs(audio[last]!) < limit) last--;
  const margin = Math.round(rate * 0.04);
  return audio.subarray(Math.max(0, first - margin), Math.min(audio.length, last + margin));
}
