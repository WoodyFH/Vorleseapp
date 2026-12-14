/**
 * Ein einziges <audio>-Element für die ganze App. Alle fertigen Kapitel werden zu
 * einer Datei zusammengehängt. So muss beim Kapitelwechsel nichts neu geladen werden,
 * und die Wiedergabe läuft auch bei gesperrtem iPhone weiter.
 */
import type { ChapterAudio, Doc, Position, Timing } from '../lib/types';
import { audioFor, getDoc, getPosition, putPosition } from '../storage/db';
import { saveSettings, settings } from '../storage/settings.svelte';

export interface PlayerChapter {
  id: string;
  title: string;
  start: number;
  duration: number;
  sentences: Timing[];
}

export const playerState = $state({
  docId: '',
  title: '',
  chapters: [] as PlayerChapter[],
  time: 0,
  duration: 0,
  playing: false,
  chapter: 0,
  sentence: 0,
  /** Sekunden bis zum automatischen Stopp, 0 = aus */
  sleep: 0,
});

export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const audio = new Audio();
audio.preload = 'auto';

let url = '';
let hashes = '';
let stale = false;
let lastSaved = 0;
/** Nur wirklich Gehörtes oder Angesprungenes speichern, sonst verdrängt ein Gerät die Position des anderen. */
let moved = false;
let sleepTimer: ReturnType<typeof setInterval> | undefined;
let sleepEnd = 0;
let onPause: () => void = () => {};

export function setPauseHandler(handler: () => void) {
  onPause = handler;
}

function locate() {
  const t = audio.currentTime;
  const { chapters } = playerState;
  let c = chapters.findIndex((ch) => t < ch.start + ch.duration);
  if (c < 0) c = chapters.length - 1;
  const chapter = chapters[c];
  if (!chapter) return;
  const local = t - chapter.start;
  let s = 0;
  while (s + 1 < chapter.sentences.length && chapter.sentences[s + 1]!.start <= local + 0.05) s++;
  playerState.chapter = c;
  playerState.sentence = s;
  playerState.time = t;
}

function position(): Position | null {
  const chapter = playerState.chapters[playerState.chapter];
  if (!playerState.docId || !chapter) return null;
  const sentence = chapter.sentences[playerState.sentence];
  return {
    docId: playerState.docId,
    chapterId: chapter.id,
    sentence: playerState.sentence,
    offset: Math.max(0, audio.currentTime - chapter.start - (sentence?.start ?? 0)),
    progress: playerState.duration ? Math.min(1, audio.currentTime / playerState.duration) : 0,
    updatedAt: Date.now(),
  };
}

async function save() {
  if (!moved) return;
  const p = position();
  lastSaved = Date.now();
  moved = !audio.paused;
  if (p) await putPosition(p);
}

function timeOf(p: Position | undefined): number {
  if (!p) return 0;
  const chapter = playerState.chapters.find((c) => c.id === p.chapterId);
  if (!chapter) return p.progress * playerState.duration;
  const sentence = chapter.sentences[Math.min(p.sentence, chapter.sentences.length - 1)];
  return chapter.start + (sentence?.start ?? 0) + p.offset;
}

function setSource(list: ChapterAudio[]) {
  let start = 0;
  playerState.chapters = list.map((a) => {
    const chapter = { id: a.chapterId, title: a.title, start, duration: a.duration, sentences: a.sentences };
    start += a.duration;
    return chapter;
  });
  playerState.duration = start;
  hashes = list.map((a) => a.chapterId + a.hash).join();
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(new Blob(list.map((a) => a.mp3), { type: 'audio/mpeg' }));
  audio.src = url;
  audio.load();
  stale = false;
}

function seekWhenReady(time: number, resume: boolean) {
  const apply = () => {
    audio.currentTime = time;
    audio.playbackRate = settings.rate;
    locate();
    updatePositionState();
  };
  if (audio.readyState >= 1) apply();
  else audio.addEventListener('loadedmetadata', apply, { once: true });
  if (resume) void audio.play();
}

function updatePositionState() {
  if (!('mediaSession' in navigator) || !playerState.duration) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: playerState.duration,
      playbackRate: audio.playbackRate,
      position: Math.min(audio.currentTime, playerState.duration),
    });
  } catch {
    // Manche Browser lehnen Werte während des Ladens ab.
  }
}

let shownChapter = -1;
function updateMetadata() {
  if (!('mediaSession' in navigator)) return;
  const chapter = playerState.chapters[playerState.chapter];
  shownChapter = playerState.chapter;
  const icon = `${import.meta.env.BASE_URL}icons/icon-512.png`;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: chapter?.title ?? playerState.title,
    artist: playerState.title,
    album: 'Vorleser',
    artwork: [{ src: icon, sizes: '512x512', type: 'image/png' }],
  });
}

export const player = {
  /** Lädt ein Dokument, ohne abzuspielen. */
  async load(docId: string) {
    if (playerState.docId === docId && url && !stale) return;
    const [doc, list, saved] = await Promise.all([getDoc(docId), audioFor(docId), getPosition(docId)]);
    if (playerState.docId && playerState.docId !== docId) await save();
    audio.pause();
    moved = false;
    if (!doc || !list.length) {
      this.close();
      return;
    }
    playerState.docId = docId;
    playerState.title = doc.title;
    shownChapter = -1;
    setSource(list);
    seekWhenReady(timeOf(saved), false);
  },

  /** Neue oder geänderte Kapitel übernehmen. Während der Wiedergabe erst am Ende. */
  async refresh(docId: string) {
    if (playerState.docId !== docId) return;
    const list = await audioFor(docId);
    if (list.map((a) => a.chapterId + a.hash).join() === hashes) return;
    if (!audio.paused) {
      stale = true;
      return;
    }
    const current = position();
    if (!list.length) return this.close();
    setSource(list);
    seekWhenReady(timeOf(current ?? undefined), false);
  },

  /** Nach dem Abgleich die Position vom anderen Gerät übernehmen. */
  async restore() {
    if (!playerState.docId || !audio.paused) return;
    const saved = await getPosition(playerState.docId);
    const current = position();
    if (saved && current && saved.updatedAt > lastSaved) seekWhenReady(timeOf(saved), false);
  },

  close() {
    audio.pause();
    audio.removeAttribute('src');
    if (url) URL.revokeObjectURL(url);
    url = '';
    hashes = '';
    Object.assign(playerState, { docId: '', title: '', chapters: [], time: 0, duration: 0, playing: false, chapter: 0, sentence: 0 });
  },

  play: () => void audio.play(),
  pause: () => audio.pause(),
  toggle: () => (audio.paused ? void audio.play() : audio.pause()),

  seek(time: number) {
    audio.currentTime = Math.max(0, Math.min(time, playerState.duration - 0.1));
    moved = true;
    locate();
    if (audio.paused) void save();
    updatePositionState();
  },
  skip(seconds: number) {
    this.seek(audio.currentTime + seconds);
  },
  chapter(index: number) {
    const chapter = playerState.chapters[index];
    if (chapter) this.seek(chapter.start);
  },
  previousChapter() {
    const current = playerState.chapters[playerState.chapter];
    const intoChapter = current ? audio.currentTime - current.start : 0;
    this.chapter(intoChapter > 3 ? playerState.chapter : Math.max(0, playerState.chapter - 1));
  },
  nextChapter() {
    this.chapter(playerState.chapter + 1);
  },
  sentence(chapterIndex: number, sentenceIndex: number) {
    const chapter = playerState.chapters[chapterIndex];
    const sentence = chapter?.sentences[sentenceIndex];
    if (chapter && sentence) this.seek(chapter.start + sentence.start);
  },

  setRate(rate: number) {
    settings.rate = rate;
    audio.playbackRate = rate;
    updatePositionState();
    void saveSettings();
  },

  setSleep(minutes: number) {
    clearInterval(sleepTimer);
    playerState.sleep = minutes * 60;
    sleepEnd = minutes ? Date.now() + minutes * 60_000 : 0;
    if (minutes) sleepTimer = setInterval(checkSleep, 1000);
  },
};

function checkSleep() {
  if (!sleepEnd) return;
  playerState.sleep = Math.max(0, Math.round((sleepEnd - Date.now()) / 1000));
  if (playerState.sleep) return;
  sleepEnd = 0;
  clearInterval(sleepTimer);
  audio.pause();
}

audio.addEventListener('timeupdate', () => {
  if (!playerState.chapters.length) return;
  locate();
  if (shownChapter !== playerState.chapter) updateMetadata();
  if (!audio.paused && Date.now() - lastSaved > 5000) void save();
  // Auch hier prüfen, weil Timer im Hintergrund stark gedrosselt werden.
  checkSleep();
});
audio.addEventListener('play', () => {
  playerState.playing = true;
  moved = true;
  audio.playbackRate = settings.rate;
  updateMetadata();
  updatePositionState();
});
audio.addEventListener('pause', () => {
  playerState.playing = false;
  if (!playerState.docId) return;
  void save().then(async () => {
    onPause();
    // In der Pause können neu umgewandelte Kapitel ohne Aussetzer übernommen werden.
    if (stale && !audio.ended && audio.paused && document.visibilityState === 'visible') await player.refresh(playerState.docId);
  });
});
audio.addEventListener('ended', async () => {
  if (!stale) return;
  // Während des Abspielens sind Kapitel dazugekommen, also dort weiterlesen.
  const at = playerState.duration;
  setSource(await audioFor(playerState.docId));
  seekWhenReady(at, true);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && playerState.docId) void save();
});

// iOS: als Medienwiedergabe anmelden, dann läuft der Ton auch im Hintergrund und trotz Stummschalter.
const session = (navigator as { audioSession?: { type: string } }).audioSession;
if (session) session.type = 'playback';

if ('mediaSession' in navigator) {
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => player.play()],
    ['pause', () => player.pause()],
    ['seekbackward', (d) => player.skip(-(d.seekOffset ?? 15))],
    ['seekforward', (d) => player.skip(d.seekOffset ?? 30)],
    ['seekto', (d) => d.seekTime !== undefined && d.seekTime !== null && player.seek(d.seekTime)],
  ];
  // iOS zeigt auf dem Sperrbildschirm nur ein Paar. Dort bleiben die Sprünge um Sekunden.
  if (!isIOS) {
    handlers.push(['previoustrack', () => player.previousChapter()], ['nexttrack', () => player.nextChapter()]);
  }
  for (const [action, handler] of handlers) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Aktion wird nicht unterstützt.
    }
  }
}

export async function currentDoc(): Promise<Doc | undefined> {
  return playerState.docId ? getDoc(playerState.docId) : undefined;
}
