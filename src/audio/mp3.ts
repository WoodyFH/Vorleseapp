/** MP3 mit konstanter Bitrate. So lassen sich Kapitel einfach aneinanderhängen. */
import { Mp3Encoder } from '@breezystack/lamejs';

export const BITRATE = 64;
/** Verzögerung durch den Encoder, für die Satz-Zeitstempel */
export const ENCODER_DELAY = 1105;

export function encodeMp3(chunks: Iterable<Int16Array>, sampleRate: number): Uint8Array<ArrayBuffer> {
  const encoder = new Mp3Encoder(1, sampleRate, BITRATE);
  const parts: Uint8Array[] = [];
  const push = (data: Uint8Array) => {
    if (data.length) parts.push(new Uint8Array(data));
  };
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 1152) push(encoder.encodeBuffer(chunk.subarray(i, i + 1152)));
  }
  push(encoder.flush());
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const BITRATES_MPEG2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
const BITRATES_MPEG1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];

/** Exakte Dauer durch Zählen der Frames (Layer III). */
export function mp3Duration(data: Uint8Array): number {
  let pos = 0;
  let seconds = 0;
  while (pos + 4 <= data.length) {
    if (data[pos] !== 0xff || (data[pos + 1]! & 0xe0) !== 0xe0) {
      pos++;
      continue;
    }
    const version = (data[pos + 1]! >> 3) & 3;
    const bitrate = (version === 3 ? BITRATES_MPEG1 : BITRATES_MPEG2)[data[pos + 2]! >> 4]!;
    const rate = RATES[version]?.[(data[pos + 2]! >> 2) & 3];
    if (!bitrate || !rate) {
      pos++;
      continue;
    }
    const samples = version === 3 ? 1152 : 576;
    const padding = (data[pos + 2]! >> 1) & 1;
    pos += Math.floor(((samples / 8) * bitrate * 1000) / rate) + padding;
    seconds += samples / rate;
  }
  return seconds;
}
