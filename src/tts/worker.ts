/**
 * Rendert Kapitel im Hintergrund-Thread. Jeder Satz wird sofort gespeichert,
 * nach einem Abbruch geht es beim ersten fehlenden Satz weiter.
 */
import type { PlannedChapter } from '../cleaning/plan';
import { ENCODER_DELAY, encodeMp3, mp3Duration } from '../audio/mp3';
import { db } from '../storage/db';
import type { RenderOptions, Timing } from '../lib/types';
import { loadVoice, synthesize } from './engine';

export type WorkerRequest =
  | { type: 'render'; docId: string; chapters: PlannedChapter[]; options: RenderOptions }
  | { type: 'sample'; voiceId: string; speakerId: number; tempo: number; text: string };

export type WorkerResponse =
  | { type: 'progress'; chars: number }
  | { type: 'chapter'; chapterId: string }
  | { type: 'done' }
  | { type: 'sample'; mp3: Uint8Array<ArrayBuffer> }
  | { type: 'error'; message: string };

const send = (message: WorkerResponse) => self.postMessage(message);

async function renderChapter(docId: string, chapter: PlannedChapter, options: RenderOptions, sampleRate: number) {
  const store = await db();
  const { hash } = chapter;

  for (const [index, sentence] of chapter.sentences.entries()) {
    const existing = await store.getKey('segments', [docId, hash, index]);
    if (!existing) {
      const speech = await synthesize(sentence.spoken, options.speakerId, options.tempo);
      const pcm = new Int16Array(speech.length + Math.round(sentence.pause * sampleRate));
      pcm.set(speech);
      await store.put('segments', { docId, hash, index, pcm, speech: speech.length });
    }
    send({ type: 'progress', chars: sentence.spoken.length });
  }

  const timings: Timing[] = [];
  const parts: Int16Array[] = [];
  let offset = 0;
  for (const [index, sentence] of chapter.sentences.entries()) {
    const segment = (await store.get('segments', [docId, hash, index]))!;
    timings.push({
      start: (offset + ENCODER_DELAY) / sampleRate,
      end: (offset + ENCODER_DELAY + segment.speech) / sampleRate,
      text: sentence.text,
      blockId: sentence.blockId,
    });
    offset += segment.pcm.length;
    parts.push(segment.pcm);
  }

  const data = encodeMp3(parts, sampleRate);
  await store.put('audio', {
    docId,
    chapterId: chapter.chapterId,
    title: chapter.title,
    order: chapter.order,
    hash,
    mp3: new Blob([data], { type: 'audio/mpeg' }),
    duration: mp3Duration(data),
    sampleRate,
    sentences: timings,
    renderedAt: Date.now(),
  });
  const tx = store.transaction('segments', 'readwrite');
  for (const key of await tx.store.index('doc').getAllKeys(docId)) {
    if (key[1] === hash) await tx.store.delete(key);
  }
  await tx.done;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    if (request.type === 'sample') {
      const sampleRate = await loadVoice(request.voiceId);
      const pcm = await synthesize(request.text, request.speakerId, request.tempo);
      send({ type: 'sample', mp3: encodeMp3([pcm], sampleRate) });
      return;
    }
    const sampleRate = await loadVoice(request.options.voiceId);
    for (const chapter of request.chapters) {
      await renderChapter(request.docId, chapter, request.options, sampleRate);
      send({ type: 'chapter', chapterId: chapter.chapterId });
    }
    send({ type: 'done' });
  } catch (error) {
    send({ type: 'error', message: describe(error) });
  }
};

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/memory|allocat|RangeError/i.test(message)) {
    return 'Der Arbeitsspeicher reicht nicht. Schließe andere Apps oder nimm eine Stimme mit mittlerer Qualität.';
  }
  if (/quota/i.test(message)) return 'Der Speicherplatz ist voll. Lösche alte Dokumente oder Stimmen.';
  return message;
}
