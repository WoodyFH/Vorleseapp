/** Phonemizer und Stimmmodelle (Piper und Kokoro). Läuft nur im Web Worker. */
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import * as ort from 'onnxruntime-web/wasm';
import { toInt16 } from '../audio/tags';
import { db } from '../storage/db';
import type { VoiceConfig } from '../lib/types';
import { chunkTokens, joinPhonemes, MAX_TOKENS, styleFor, tokenize, trimSilence } from './kokoro';
import { joinClauses, phonemeIds } from './phonemes';

const base = new URL(import.meta.env.BASE_URL, self.location.origin).href;

// Ein Thread läuft überall, auch auf iOS, und braucht keine besonderen Server-Header.
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = `${base}ort/`;

type Loaded =
  | { engine: 'piper'; id: string; config: VoiceConfig; session: ort.InferenceSession }
  | { engine: 'kokoro'; id: string; config: VoiceConfig; session: ort.InferenceSession; styles: Float32Array };

let phonemizer: Promise<void> | undefined;
let loaded: Loaded | undefined;

function initPhonemizer() {
  phonemizer ??= initialize({
    wasm: `${base}espeak/espeak-ng.wasm`,
    manifest: `${base}espeak/manifest.json`,
    data: `${base}espeak/data.data`,
  });
  return phonemizer;
}

/** Lädt die Stimme und gibt die Abtastrate des Ergebnisses zurück. */
export async function loadVoice(voiceId: string): Promise<number> {
  await initPhonemizer();
  if (loaded?.id !== voiceId) {
    const voice = await (await db()).get('voices', voiceId);
    if (!voice) throw new Error('Diese Stimme ist nicht auf dem Gerät. Lade sie in den Einstellungen herunter.');
    await loaded?.session.release();
    loaded = undefined;
    const session = await ort.InferenceSession.create(new Uint8Array(await voice.model.arrayBuffer()), {
      executionProviders: ['wasm'],
    });
    loaded =
      voice.engine === 'kokoro'
        ? { engine: 'kokoro', id: voiceId, config: voice.config, session, styles: new Float32Array(voice.styles!) }
        : { engine: 'piper', id: voiceId, config: voice.config, session };
  }
  const name = loaded.config.espeak.voice;
  try {
    await setVoice(name);
  } catch {
    await setVoice(name.startsWith('en-gb') ? 'en-gb-x-rp' : name.split('-')[0]!);
  }
  return loaded.config.audio.sample_rate;
}

export function synthesize(text: string, speakerId: number, tempo: number): Promise<Int16Array<ArrayBuffer>> {
  if (!loaded) throw new Error('Keine Stimme geladen.');
  return loaded.engine === 'kokoro' ? synthesizeKokoro(loaded, text, tempo) : synthesizePiper(loaded, text, speakerId, tempo);
}

async function synthesizePiper(
  { config, session }: Extract<Loaded, { engine: 'piper' }>,
  text: string,
  speakerId: number,
  tempo: number,
): Promise<Int16Array<ArrayBuffer>> {
  const ids = phonemeIds(joinClauses(getPhonemes(text)), config.phoneme_id_map);
  const feeds: Record<string, ort.Tensor> = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor(
      'float32',
      Float32Array.from([config.inference.noise_scale, config.inference.length_scale / tempo, config.inference.noise_w]),
      [3],
    ),
  };
  if (config.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(speakerId)]), [1]);
  const result = await session.run(feeds);
  const output = result[session.outputNames[0]!]!;
  const audio = output.data as Float32Array;
  let peak = 0.01;
  for (const v of audio) peak = Math.max(peak, Math.abs(v));
  const pcm = toInt16(audio, 0.95 / peak);
  output.dispose();
  return pcm;
}

async function synthesizeKokoro(
  { session, styles }: Extract<Loaded, { engine: 'kokoro' }>,
  text: string,
  tempo: number,
): Promise<Int16Array<ArrayBuffer>> {
  const tokens = tokenize(joinPhonemes(getPhonemes(text)));
  const parts: Float32Array[] = [];
  for (const chunk of chunkTokens(tokens.length ? tokens : [0])) {
    if (chunk.length > MAX_TOKENS) continue;
    const padded = [0, ...chunk, 0];
    const result = await session.run({
      tokens: new ort.Tensor('int64', BigInt64Array.from(padded, BigInt), [1, padded.length]),
      style: new ort.Tensor('float32', Float32Array.from(styleFor(styles, chunk.length)), [1, 256]),
      speed: new ort.Tensor('float32', Float32Array.of(tempo), [1]),
    });
    // Die Modelle nennen die Ausgabe unterschiedlich (waveform oder audio), die erste ist immer die Wellenform.
    const wave = result[session.outputNames[0]!]!;
    parts.push(trimSilence(Float32Array.from(wave.data as Float32Array)));
    for (const tensor of Object.values(result)) tensor.dispose();
  }
  const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    audio.set(part, offset);
    offset += part.length;
  }
  let peak = 0.01;
  for (const v of audio) peak = Math.max(peak, Math.abs(v));
  return toInt16(audio, 0.95 / peak);
}
