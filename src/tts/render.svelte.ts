/** Steuert die Umwandlung: Plan bilden, Worker starten, Fortschritt, Wake Lock. */
import { buildPlan, type PlannedChapter } from '../cleaning/plan';
import { bus } from '../lib/bus.svelte';
import type { Doc, RenderOptions } from '../lib/types';
import { player } from '../player/player.svelte';
import { audioFor, db, getDoc, putDoc } from '../storage/db';
import { settings } from '../storage/settings.svelte';
import type { WorkerRequest, WorkerResponse } from './worker';
import RenderWorker from './worker?worker';

export const job = $state({
  docId: '',
  title: '',
  running: false,
  progress: 0,
  /** Sekunden, 0 solange noch nicht schätzbar */
  remaining: 0,
  chaptersDone: 0,
  chaptersTotal: 0,
  error: '',
});

/** Wird nach jedem fertigen Kapitel gerufen, z. B. für den Abgleich. */
export const renderHooks = { chapterDone: () => {} };

let worker: Worker | undefined;
let wakeLock: WakeLockSentinel | undefined;

const speechOptions = (doc: Doc) => ({ abbreviations: $state.snapshot(settings.abbreviations[doc.lang]), readYear: settings.readYear });

export function renderOptions(doc: Doc): RenderOptions {
  return (
    doc.render ?? {
      voiceId: settings.voices[doc.lang],
      speakerId: settings.speakerId,
      tempo: settings.tempo,
      sentencePause: settings.sentencePause,
      paragraphPause: settings.paragraphPause,
    }
  );
}

export interface RenderStatus {
  plan: PlannedChapter[];
  /** Kapitel, die fehlen oder zum Text nicht mehr passen */
  missing: PlannedChapter[];
  done: number;
  /** Es liegen schon Sätze eines unfertigen Kapitels vor */
  partial: boolean;
}

export async function renderStatus(doc: Doc): Promise<RenderStatus> {
  const plan = buildPlan(doc, renderOptions(doc), speechOptions(doc));
  const have = new Map((await audioFor(doc.id)).map((a) => [a.chapterId, a.hash]));
  const missing = plan.filter((c) => have.get(c.chapterId) !== c.hash);
  const partial = (await (await db()).countFromIndex('segments', 'doc', doc.id)) > 0;
  return { plan, missing, done: plan.length - missing.length, partial };
}

async function lockScreen() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    // Ohne Wake Lock läuft alles weiter, der Hinweis in der Oberfläche bleibt.
  }
}

document.addEventListener('visibilitychange', () => {
  if (job.running && document.visibilityState === 'visible') void lockScreen();
});

export function cancelRender() {
  worker?.terminate();
  worker = undefined;
  job.running = false;
  void wakeLock?.release();
  bus.changed++;
}

/**
 * @param refresh Einstellungen für Abkürzungen neu übernehmen. Sonst bleibt der Stand der ersten Umwandlung,
 *   damit Audio von anderen Geräten gültig bleibt.
 */
export async function startRender(docId: string, refresh = false) {
  cancelRender();
  const doc = await getDoc(docId);
  if (!doc) return;
  const before = JSON.stringify(doc.render ?? null);
  doc.render = renderOptions(doc);
  if (refresh || !doc.render.speech) {
    doc.render.speech = { abbreviations: structuredClone($state.snapshot(settings.abbreviations[doc.lang])), readYear: settings.readYear };
  }
  // Ändert sich etwas, muss es auch auf die anderen Geräte.
  if (JSON.stringify(doc.render) !== before) doc.updatedAt = Date.now();
  await putDoc(doc);

  job.docId = docId;
  job.title = doc.title;
  job.error = '';
  job.progress = 0;
  job.remaining = 0;

  if (!(await (await db()).getKey('voices', doc.render.voiceId))) {
    job.error = 'Die gewählte Stimme ist noch nicht auf dem Gerät.';
    return;
  }

  const { plan, missing } = await renderStatus(doc);

  // Audio von Kapiteln entfernen, die es nicht mehr gibt, und die Reihenfolge nachziehen.
  const store = await db();
  for (const audio of await audioFor(docId)) {
    const planned = plan.find((c) => c.chapterId === audio.chapterId);
    if (!planned || planned.hash !== audio.hash) await store.delete('audio', [docId, audio.chapterId]);
    else if (planned.order !== audio.order) await store.put('audio', { ...audio, order: planned.order, title: planned.title });
  }
  // Zwischengespeicherte Sätze zu überholtem Text wegräumen
  for (const key of await store.getAllKeysFromIndex('segments', 'doc', docId)) {
    if (!plan.some((c) => c.hash === key[1])) await store.delete('segments', key);
  }
  await player.refresh(docId);

  job.chaptersTotal = plan.length;
  job.chaptersDone = plan.length - missing.length;
  if (!missing.length) {
    job.progress = 1;
    bus.changed++;
    return;
  }

  const chars = (list: PlannedChapter[]) => list.reduce((n, c) => n + c.sentences.reduce((m, s) => m + s.spoken.length, 0), 0);
  const total = chars(plan);
  const already = total - chars(missing);
  let fresh = 0;
  let started = 0;
  job.progress = already / total;
  job.running = true;
  await lockScreen();

  worker = new RenderWorker();
  worker.onerror = (event) => {
    job.error = event.message || 'Die Umwandlung ist abgebrochen. Vielleicht reicht der Arbeitsspeicher nicht.';
    cancelRender();
  };
  worker.onmessage = async ({ data }: MessageEvent<WorkerResponse>) => {
    if (data.type === 'progress') {
      // Die Zeit zählt erst ab dem ersten Satz, das Laden des Modells verfälscht sie sonst.
      if (!started) started = performance.now();
      else fresh += data.chars;
      job.progress = Math.min(1, job.progress + data.chars / total);
      const elapsed = (performance.now() - started) / 1000;
      if (fresh > 200 && elapsed > 3) job.remaining = ((1 - job.progress) * total * elapsed) / fresh;
    } else if (data.type === 'chapter') {
      job.chaptersDone++;
      await player.refresh(docId);
      bus.changed++;
      renderHooks.chapterDone();
    } else if (data.type === 'done') {
      cancelRender();
      job.progress = 1;
    } else if (data.type === 'error') {
      job.error = data.message;
      cancelRender();
    }
  };
  worker.postMessage({ type: 'render', docId, chapters: missing, options: doc.render } satisfies WorkerRequest);
}

/** Kurze Hörprobe einer installierten Stimme. */
export function sample(voiceId: string, text: string, tempo: number, speakerId = 0): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const probe = new RenderWorker();
    probe.onerror = (event) => {
      probe.terminate();
      reject(new Error(event.message || 'Die Hörprobe ist fehlgeschlagen.'));
    };
    probe.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      probe.terminate();
      if (data.type === 'sample') resolve(new Blob([data.mp3], { type: 'audio/mpeg' }));
      else reject(new Error(data.type === 'error' ? data.message : 'Die Hörprobe ist fehlgeschlagen.'));
    };
    probe.postMessage({ type: 'sample', voiceId, speakerId, tempo, text } satisfies WorkerRequest);
  });
}
