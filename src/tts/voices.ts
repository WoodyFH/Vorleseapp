/**
 * Kuratierte Stimmen aus rhasspy/piper-voices (Namen und Größen aus voices.json),
 * Download und manueller Import.
 */
import { db } from '../storage/db';
import type { Engine, Lang, StoredVoice, VoiceConfig } from '../lib/types';
import { KOKORO_RATE, parseVoices } from './kokoro';

const SOURCE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';

export interface CatalogVoice {
  id: string;
  lang: Lang;
  name: string;
  detail: string;
  megabytes: number;
  license: string;
  speakers?: number;
  engine?: Engine;
  /** Nur Kokoro: Quelle von Modell und Stimm-Vektoren */
  files?: { model: string; voices: string };
}

const MARTIN = 'https://huggingface.co/Godelaune/Kokoro-82M-ONNX-German-Martin/resolve/main';

export const CATALOG: CatalogVoice[] = [
  {
    id: 'kokoro-de-martin',
    lang: 'de',
    engine: 'kokoro',
    name: 'Martin (Kokoro)',
    detail: 'Männlich, deutlich natürlicher, braucht viel Rechenzeit und Speicher',
    megabytes: 327,
    license: 'Apache-2.0',
    files: { model: `${MARTIN}/kokoro-martin.onnx`, voices: `${MARTIN}/voices-martin.npz` },
  },
  { id: 'de_DE-thorsten-medium', lang: 'de', name: 'Thorsten', detail: 'Männlich, mittlere Qualität, gute Wahl fürs Handy', megabytes: 63, license: 'CC0' },
  { id: 'de_DE-thorsten-high', lang: 'de', name: 'Thorsten hoch', detail: 'Männlich, hohe Qualität, rechnet deutlich länger', megabytes: 114, license: 'CC0' },
  { id: 'de_DE-kerstin-medium', lang: 'de', name: 'Kerstin', detail: 'Weiblich, mittlere Qualität', megabytes: 63, license: 'CC0' },
  { id: 'de_DE-kerstin-low', lang: 'de', name: 'Kerstin einfach', detail: 'Weiblich, niedrige Qualität', megabytes: 63, license: 'CC0' },
  { id: 'de_DE-thorsten_emotional-medium', lang: 'de', name: 'Thorsten emotional', detail: 'Männlich, acht Sprechweisen', megabytes: 77, license: 'CC0', speakers: 8 },
  { id: 'en_US-lessac-medium', lang: 'en', name: 'Lessac (US)', detail: 'Weiblich, mittlere Qualität', megabytes: 63, license: 'Blizzard 2013, Forschung' },
  { id: 'en_US-ryan-high', lang: 'en', name: 'Ryan (US) hoch', detail: 'Männlich, hohe Qualität, rechnet deutlich länger', megabytes: 121, license: 'CC BY-NC-SA 4.0' },
  { id: 'en_US-ryan-medium', lang: 'en', name: 'Ryan (US)', detail: 'Männlich, mittlere Qualität', megabytes: 63, license: 'CC BY-NC-SA 4.0' },
  { id: 'en_GB-alba-medium', lang: 'en', name: 'Alba (schottisch)', detail: 'Weiblich, mittlere Qualität', megabytes: 63, license: 'CC BY 4.0' },
  { id: 'en_GB-cori-high', lang: 'en', name: 'Cori (britisch) hoch', detail: 'Weiblich, hohe Qualität', megabytes: 114, license: 'Public Domain' },
];

export const voiceName = (id: string): string => CATALOG.find((v) => v.id === id)?.name ?? id;

/** `de_DE-thorsten-high` liegt unter `de/de_DE/thorsten/high/`. */
export function voiceUrl(id: string): string {
  const [code, name, quality] = id.split('-');
  return `${SOURCE}/${code!.split('_')[0]}/${code}/${name}/${quality}/${id}.onnx`;
}

export function parseConfig(json: string): VoiceConfig {
  const config = JSON.parse(json) as VoiceConfig;
  if (!config.audio?.sample_rate || !config.espeak?.voice || !config.phoneme_id_map || !config.inference) {
    throw new Error('Die Datei .onnx.json ist keine Piper-Konfiguration.');
  }
  config.num_speakers ??= 1;
  return config;
}

async function store(id: string, config: VoiceConfig, model: Blob, imported: boolean) {
  const family = config.language?.family ?? config.espeak.voice.slice(0, 2);
  const voice: StoredVoice = { id, lang: family === 'de' ? 'de' : 'en', config, model, bytes: model.size, imported };
  await (await db()).put('voices', voice);
  await requestPersistence();
}

/** Lädt eine Datei und meldet den Fortschritt in Bytes. */
async function fetchBlob(url: string, onBytes: (n: number) => void, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`Download fehlgeschlagen (${response.status}).`);
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array<ArrayBuffer>);
    onBytes(value.length);
  }
  return new Blob(chunks);
}

async function downloadKokoro(id: string, onProgress: (ratio: number) => void, signal?: AbortSignal) {
  const entry = CATALOG.find((v) => v.id === id)!;
  const total = entry.megabytes * 1e6;
  let received = 0;
  const count = (n: number) => onProgress(Math.min(1, (received += n) / total));
  const styles = parseVoices(new Uint8Array(await (await fetchBlob(entry.files!.voices, count, signal)).arrayBuffer()));
  const model = await fetchBlob(entry.files!.model, count, signal);
  const config: VoiceConfig = {
    audio: { sample_rate: KOKORO_RATE },
    espeak: { voice: 'de' },
    inference: { noise_scale: 0, length_scale: 1, noise_w: 0 },
    phoneme_id_map: {},
    num_speakers: 1,
  };
  await (await db()).put('voices', { id, lang: 'de', engine: 'kokoro', config, styles: styles.buffer as ArrayBuffer, model, bytes: model.size + styles.byteLength, imported: false });
  await requestPersistence();
}

export async function downloadVoice(id: string, onProgress: (ratio: number) => void, signal?: AbortSignal) {
  if (CATALOG.find((v) => v.id === id)?.engine === 'kokoro') return downloadKokoro(id, onProgress, signal);
  const url = voiceUrl(id);
  const configResponse = await fetch(`${url}.json`, { signal });
  if (!configResponse.ok) throw new Error(`Download fehlgeschlagen (${configResponse.status}).`);
  const config = parseConfig(await configResponse.text());
  const total = Number((await fetch(url, { method: 'HEAD', signal }).catch(() => null))?.headers.get('content-length')) || (CATALOG.find((v) => v.id === id)?.megabytes ?? 63) * 1e6;
  let received = 0;
  const model = await fetchBlob(url, (n) => onProgress(Math.min(1, (received += n) / total)), signal);
  await store(id, config, model, false);
}

export async function importVoice(files: File[]) {
  const model = files.find((f) => f.name.endsWith('.onnx'));
  const json = files.find((f) => f.name.endsWith('.json'));
  if (!model || !json) throw new Error('Wähle beide Dateien zusammen aus, die .onnx und die .onnx.json.');
  await store(model.name.replace(/\.onnx$/, ''), parseConfig(await json.text()), model, true);
}

export const installedVoices = async () => (await db()).getAll('voices');
export const removeVoice = async (id: string) => (await db()).delete('voices', id);

export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false;
  } catch {
    return false;
  }
}
