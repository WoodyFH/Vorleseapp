/** ID3v2.3-Tags und WAV-Header. */

function textFrame(id: string, value: string): number[] {
  // UTF-16 mit BOM, damit Umlaute überall ankommen.
  const body = [1, 0xff, 0xfe];
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    body.push(c & 0xff, c >> 8);
  }
  const size = body.length;
  return [
    ...[...id].map((c) => c.charCodeAt(0)),
    (size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff,
    0, 0,
    ...body,
  ];
}

export interface Id3 {
  title: string;
  album: string;
  track?: string;
}

export function id3Tag({ title, album, track }: Id3): Uint8Array<ArrayBuffer> {
  const frames = [...textFrame('TIT2', title), ...textFrame('TALB', album), ...textFrame('TPE1', 'Vorleser')];
  if (track) frames.push(...textFrame('TRCK', track));
  const size = frames.length;
  // Die Gesamtlänge steht „synchsafe“ mit je 7 Bit im Kopf.
  const header = [0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f];
  return new Uint8Array([...header, ...frames]);
}

export function wavHeader(samples: number, sampleRate: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);
  const ascii = (offset: number, s: string) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples * 2, true);
  return new Uint8Array(buffer);
}

export function toInt16(input: Float32Array, gain = 1): Int16Array<ArrayBuffer> {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(input[i]! * gain * 32767)));
  return out;
}
