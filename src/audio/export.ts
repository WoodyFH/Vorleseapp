/** Export als MP3, ZIP, WAV oder TXT und Weitergabe über das Teilen-Menü. */
import { zip } from 'fflate';
import { chapters, effectiveText, spokenBlocks } from '../cleaning/pipeline';
import type { ChapterAudio, Doc } from '../lib/types';
import { fileName } from '../lib/util';
import { id3Tag, toInt16, wavHeader } from './tags';

export function mp3File(doc: Doc, audio: ChapterAudio[]): File {
  const tag = id3Tag({ title: doc.title, album: doc.title });
  return new File([tag, ...audio.map((a) => a.mp3)], `${fileName(doc.title)}.mp3`, { type: 'audio/mpeg' });
}

export async function zipFile(doc: Doc, audio: ChapterAudio[]): Promise<File> {
  const entries: Record<string, Uint8Array> = {};
  for (const [i, chapter] of audio.entries()) {
    const tag = id3Tag({ title: chapter.title, album: doc.title, track: `${i + 1}/${audio.length}` });
    const data = new Uint8Array(await chapter.mp3.arrayBuffer());
    const joined = new Uint8Array(tag.length + data.length);
    joined.set(tag);
    joined.set(data, tag.length);
    entries[`${String(i + 1).padStart(2, '0')} ${fileName(chapter.title)}.mp3`] = joined;
  }
  const packed = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) =>
    // MP3 ist schon komprimiert, deshalb nur speichern.
    zip(entries, { level: 0 }, (error, data) => (error ? reject(error) : resolve(data as Uint8Array<ArrayBuffer>))),
  );
  return new File([packed], `${fileName(doc.title)}.zip`, { type: 'application/zip' });
}

/** Dekodiert Kapitel für Kapitel, damit nie alles gleichzeitig im Speicher liegt. */
export async function wavFile(doc: Doc, audio: ChapterAudio[]): Promise<File> {
  const rate = audio[0]!.sampleRate;
  const parts: Blob[] = [];
  let samples = 0;
  for (const chapter of audio) {
    const context = new OfflineAudioContext(1, 1, rate);
    const buffer = await context.decodeAudioData(await chapter.mp3.arrayBuffer());
    const pcm = toInt16(buffer.getChannelData(0));
    samples += pcm.length;
    parts.push(new Blob([pcm]));
  }
  return new File([wavHeader(samples, rate), ...parts], `${fileName(doc.title)}.wav`, { type: 'audio/wav' });
}

export function plainText(doc: Doc): string {
  return chapters(doc)
    .filter((c) => c.included)
    .map((c) => spokenBlocks(c).map(effectiveText).join('\n\n'))
    .filter(Boolean)
    .join('\n\n\n');
}

export const txtFile = (doc: Doc): File =>
  new File([plainText(doc)], `${fileName(doc.title)}.txt`, { type: 'text/plain' });

export const canShare = (file: File): boolean => !!navigator.canShare?.({ files: [file] });

export function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
