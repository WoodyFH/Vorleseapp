/** Phonemizer und Stimmmodell. Läuft nur im Web Worker. */
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import * as ort from 'onnxruntime-web/wasm';
import { toInt16 } from '../audio/tags';
import { db } from '../storage/db';
import type { VoiceConfig } from '../lib/types';
import { joinClauses, phonemeIds } from './phonemes';

const base = new URL(import.meta.env.BASE_URL, self.location.origin).href;

// Ein Thread läuft überall, auch auf iOS, und braucht keine besonderen Server-Header.
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = `${base}ort/`;

let phonemizer: Promise<void> | undefined;
let loaded: { id: string; config: VoiceConfig; session: ort.InferenceSession } | undefined;

function initPhonemizer() {
  phonemizer ??= initialize({
    wasm: `${base}espeak/espeak-ng.wasm`,
    manifest: `${base}espeak/manifest.json`,
    data: `${base}espeak/data.data`,
  });
  return phonemizer;
}

export async function loadVoice(voiceId: string): Promise<VoiceConfig> {
  await initPhonemizer();
  if (loaded?.id !== voiceId) {
    const voice = await (await db()).get('voices', voiceId);
    if (!voice) throw new Error('Diese Stimme ist nicht auf dem Gerät. Lade sie in den Einstellungen herunter.');
    await loaded?.session.release();
    loaded = undefined;
    const session = await ort.InferenceSession.create(new Uint8Array(await voice.model.arrayBuffer()), {
      executionProviders: ['wasm'],
    });
    loaded = { id: voiceId, config: voice.config, session };
  }
  const name = loaded.config.espeak.voice;
  try {
    await setVoice(name);
  } catch {
    await setVoice(name.startsWith('en-gb') ? 'en-gb-x-rp' : name.split('-')[0]!);
  }
  return loaded.config;
}

export async function synthesize(text: string, speakerId: number, tempo: number): Promise<Int16Array<ArrayBuffer>> {
  if (!loaded) throw new Error('Keine Stimme geladen.');
  const { config, session } = loaded;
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
