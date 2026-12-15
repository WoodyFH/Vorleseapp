/**
 * Freiwilliger Abgleich der Texte über ein privates GitHub-Repo.
 * Übertragen werden Texte und Hörpositionen, kein Audio und keine Stimmen.
 */
import type { ChapterAudio, Doc } from '../lib/types';
import { emptyIndex, planAudio, planSync, type AudioIndex, type LocalState, type RemoteIndex, type SyncPlan } from './merge';

export interface SyncConfig {
  repo: string;
  token: string;
  /** Fertiges Audio mit abgleichen. Fehlt der Wert, gilt ja. */
  audio?: boolean;
}

/** Alles zu einem Kapitel außer der MP3 selbst */
export type ChapterMeta = Omit<ChapterAudio, 'docId' | 'chapterId' | 'mp3'>;

/** Die Contents-API nimmt Dateien bis 100 MB, mit Base64 wird es größer. Mehr als ein Kapitel dieser Größe ist unrealistisch. */
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

const API = 'https://api.github.com';
const ROOT = 'vorleser';

function toBase64(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const fromBase64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export class GitHubStore {
  constructor(
    private readonly config: SyncConfig,
    private readonly fetcher: Fetcher = (url, init) => fetch(url, init),
  ) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(config.repo)) throw new SyncError('Gib das Repo als Name/Repo an.');
  }

  private async request(path: string, init: RequestInit = {}, accept = 'application/vnd.github+json'): Promise<Response> {
    const response = await this.fetcher(`${API}/repos/${this.config.repo}${path}`, {
      ...init,
      cache: 'no-store',
      headers: {
        Accept: accept,
        Authorization: `Bearer ${this.config.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    if (response.ok || response.status === 404) return response;
    if (response.status === 401) throw new SyncError('GitHub lehnt den Token ab. Vielleicht ist er abgelaufen.', 401);
    if (response.status === 403) throw new SyncError('Dem Token fehlt das Schreibrecht für dieses Repo, oder GitHub bremst gerade.', 403);
    throw new SyncError(`GitHub meldet Fehler ${response.status}.`, response.status);
  }

  /** Texte landen nur in privaten Repos. */
  async assertPrivate(): Promise<void> {
    const response = await this.request('');
    if (response.status === 404) throw new SyncError('Repo nicht gefunden. Prüfe den Namen und die Rechte des Tokens.', 404);
    const repo = (await response.json()) as { private: boolean };
    if (!repo.private) throw new SyncError('Dieses Repo ist öffentlich. Deine Texte wären für alle sichtbar, deshalb schreibe ich nichts hinein.');
  }

  private async file(path: string): Promise<{ sha: string; content: string } | null> {
    const response = await this.request(`/contents/${path}`);
    if (response.status === 404) return null;
    const data = (await response.json()) as { sha: string; content?: string };
    return { sha: data.sha, content: data.content ? fromBase64(data.content) : '' };
  }

  async index(): Promise<{ index: RemoteIndex; sha?: string }> {
    const file = await this.file(`${ROOT}/index.json`);
    if (!file) return { index: emptyIndex() };
    return { index: { ...emptyIndex(), ...(JSON.parse(file.content) as RemoteIndex) }, sha: file.sha };
  }

  async shas(): Promise<Record<string, string>> {
    const response = await this.request(`/contents/${ROOT}/docs`);
    if (response.status === 404) return {};
    const list = (await response.json()) as { name: string; sha: string }[];
    return Object.fromEntries(list.map((f) => [f.name.replace(/\.json$/, ''), f.sha]));
  }

  async doc(id: string): Promise<Doc | null> {
    const response = await this.request(`/contents/${ROOT}/docs/${id}.json`, {}, 'application/vnd.github.raw+json');
    return response.status === 404 ? null : ((await response.json()) as Doc);
  }

  private async put(path: string, content: string | Uint8Array, message: string, sha?: string) {
    const response = await this.request(`/contents/${path}`, {
      method: 'PUT',
      body: JSON.stringify({ message, content: toBase64(content), sha }),
    });
    if (!response.ok) throw new SyncError('Schreiben in das Repo ist fehlgeschlagen. Ist es noch ganz leer, lege zuerst eine README an.', response.status);
  }

  putDoc = (doc: Doc, sha?: string) => this.put(`${ROOT}/docs/${doc.id}.json`, JSON.stringify(doc), 'Vorleser: Text gespeichert', sha);
  putIndex = (index: RemoteIndex, sha?: string) => this.put(`${ROOT}/index.json`, JSON.stringify(index), 'Vorleser: Abgleich', sha);

  /** Dateinamen und Prüfsummen im Audio-Ordner eines Dokuments */
  async audioShas(docId: string): Promise<Record<string, string>> {
    const response = await this.request(`/contents/${ROOT}/audio/${docId}`);
    if (response.status === 404) return {};
    const list = (await response.json()) as { name: string; sha: string }[];
    return Object.fromEntries(list.map((f) => [f.name, f.sha]));
  }

  async audioMeta(docId: string): Promise<Record<string, ChapterMeta>> {
    const response = await this.request(`/contents/${ROOT}/audio/${docId}/meta.json`, {}, 'application/vnd.github.raw+json');
    return response.status === 404 ? {} : ((await response.json()) as Record<string, ChapterMeta>);
  }

  async audioMp3(docId: string, chapterId: string): Promise<Blob | null> {
    const response = await this.request(`/contents/${ROOT}/audio/${docId}/${chapterId}.mp3`, {}, 'application/vnd.github.raw+json');
    return response.status === 404 ? null : new Blob([await response.arrayBuffer()], { type: 'audio/mpeg' });
  }

  async putAudioMp3(docId: string, chapterId: string, mp3: Blob, sha?: string) {
    if (mp3.size > MAX_AUDIO_BYTES) throw new SyncError('Ein Kapitel ist zu groß für den Abgleich über GitHub.');
    await this.put(`${ROOT}/audio/${docId}/${chapterId}.mp3`, new Uint8Array(await mp3.arrayBuffer()), 'Vorleser: Audio gespeichert', sha);
  }

  putAudioMeta = (docId: string, meta: Record<string, ChapterMeta>, sha?: string) =>
    this.put(`${ROOT}/audio/${docId}/meta.json`, JSON.stringify(meta), 'Vorleser: Audio gespeichert', sha);

  async deleteAudioFile(docId: string, name: string, sha: string) {
    await this.request(`/contents/${ROOT}/audio/${docId}/${name}`, {
      method: 'DELETE',
      body: JSON.stringify({ message: 'Vorleser: Audio gelöscht', sha }),
    });
  }

  async deleteDoc(id: string, sha: string) {
    await this.request(`/contents/${ROOT}/docs/${id}.json`, {
      method: 'DELETE',
      body: JSON.stringify({ message: 'Vorleser: Text gelöscht', sha }),
    });
  }
}

export interface LocalAccess {
  state(): Promise<LocalState>;
  getDoc(id: string): Promise<Doc | undefined>;
  /** Ergebnis des Abgleichs lokal übernehmen */
  apply(plan: SyncPlan, downloaded: Doc[]): Promise<void>;
  /** Fertiges Audio, das zum aktuellen Text passt, und der erwartete Hash je Kapitel */
  audio(): Promise<{ local: AudioIndex; wanted: Record<string, Record<string, string>> }>;
  readAudio(docId: string, chapterId: string): Promise<ChapterAudio | undefined>;
  saveAudio(audio: ChapterAudio): Promise<void>;
  /** Wird nach geladenem Audio aufgerufen, damit der Player es übernimmt */
  audioChanged?(docIds: string[]): void;
}

/** Audio hoch- und herunterladen und im Index vermerken. Gibt zurück, wie viele Kapitel bewegt wurden. */
async function synchronizeAudio(store: GitHubStore, local: LocalAccess, plan: SyncPlan): Promise<{ up: number; down: number }> {
  const state = await local.audio();
  const audio = planAudio(state.local, state.wanted, plan.index.audio, new Set(Object.keys(plan.index.docs)));
  const touched = new Set<string>([...audio.upload, ...audio.download, ...audio.removeChapters].map(([id]) => id));

  // Entfernte Dokumente
  for (const docId of audio.removeDocs) {
    for (const [name, sha] of Object.entries(await store.audioShas(docId))) await store.deleteAudioFile(docId, name, sha);
  }

  // Hochladen
  for (const docId of new Set(audio.upload.map(([id]) => id))) {
    const shas = await store.audioShas(docId);
    const meta = await store.audioMeta(docId);
    for (const [id, chapterId] of audio.upload) {
      if (id !== docId) continue;
      const chapter = await local.readAudio(docId, chapterId);
      if (!chapter) continue;
      await store.putAudioMp3(docId, chapterId, chapter.mp3, shas[`${chapterId}.mp3`]);
      const { docId: _d, chapterId: _c, mp3: _m, ...rest } = chapter;
      meta[chapterId] = rest;
    }
    for (const [id, chapterId] of audio.removeChapters) if (id === docId) delete meta[chapterId];
    await store.putAudioMeta(docId, meta, shas['meta.json']);
  }

  // Kapitel, die der Text nicht mehr enthält
  for (const docId of new Set(audio.removeChapters.map(([id]) => id))) {
    const shas = await store.audioShas(docId);
    const meta = await store.audioMeta(docId);
    let changed = false;
    for (const [id, chapterId] of audio.removeChapters) {
      if (id !== docId) continue;
      if (shas[`${chapterId}.mp3`]) await store.deleteAudioFile(docId, `${chapterId}.mp3`, shas[`${chapterId}.mp3`]!);
      changed = delete meta[chapterId] || changed;
    }
    if (changed && !audio.upload.some(([id]) => id === docId)) await store.putAudioMeta(docId, meta, shas['meta.json']);
  }

  // Herunterladen
  const loaded: string[] = [];
  for (const docId of new Set(audio.download.map(([id]) => id))) {
    const meta = await store.audioMeta(docId);
    for (const [id, chapterId] of audio.download) {
      const info = meta[chapterId];
      if (id !== docId || !info) continue;
      const mp3 = await store.audioMp3(docId, chapterId);
      if (mp3) await local.saveAudio({ ...info, docId, chapterId, mp3 });
    }
    loaded.push(docId);
  }
  if (loaded.length) local.audioChanged?.(loaded);

  const changed = JSON.stringify(plan.index.audio) !== JSON.stringify(audio.audio);
  plan.index.audio = audio.audio;
  plan.indexChanged ||= changed || touched.size > 0;
  return { up: audio.upload.length, down: audio.download.length };
}

/** Ein kompletter Abgleich. Bei gleichzeitigem Schreiben eines anderen Geräts ein zweiter Versuch. */
export async function synchronize(
  store: GitHubStore,
  local: LocalAccess,
  withAudio = true,
  attempt = 1,
): Promise<{ up: number; down: number; audioUp: number; audioDown: number }> {
  try {
    await store.assertPrivate();
    const { index, sha } = await store.index();
    const plan = planSync(await local.state(), index);

    const shas = plan.upload.length || plan.deleteRemote.length ? await store.shas() : {};
    for (const id of plan.upload) {
      const doc = await local.getDoc(id);
      if (doc) await store.putDoc(doc, shas[id]);
    }
    for (const id of plan.deleteRemote) if (shas[id]) await store.deleteDoc(id, shas[id]);

    const downloaded: Doc[] = [];
    for (const id of plan.download) {
      const doc = await store.doc(id);
      if (doc) downloaded.push(doc);
    }

    // Erst die Texte übernehmen, denn ob Audio passt, hängt vom aktuellen Text ab.
    await local.apply(plan, downloaded);
    const audio = withAudio ? await synchronizeAudio(store, local, plan) : { up: 0, down: 0 };
    if (plan.indexChanged) await store.putIndex(plan.index, sha);
    return { up: plan.upload.length, down: downloaded.length, audioUp: audio.up, audioDown: audio.down };
  } catch (error) {
    if (attempt === 1 && error instanceof SyncError && (error.status === 409 || error.status === 422)) {
      return synchronize(store, local, withAudio, 2);
    }
    throw error;
  }
}
