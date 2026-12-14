/**
 * Freiwilliger Abgleich der Texte über ein privates GitHub-Repo.
 * Übertragen werden Texte und Hörpositionen, kein Audio und keine Stimmen.
 */
import type { Doc } from '../lib/types';
import { emptyIndex, planSync, type LocalState, type RemoteIndex, type SyncPlan } from './merge';

export interface SyncConfig {
  repo: string;
  token: string;
}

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

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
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

  private async put(path: string, content: string, message: string, sha?: string) {
    const response = await this.request(`/contents/${path}`, {
      method: 'PUT',
      body: JSON.stringify({ message, content: toBase64(content), sha }),
    });
    if (!response.ok) throw new SyncError('Schreiben in das Repo ist fehlgeschlagen. Ist es noch ganz leer, lege zuerst eine README an.', response.status);
  }

  putDoc = (doc: Doc, sha?: string) => this.put(`${ROOT}/docs/${doc.id}.json`, JSON.stringify(doc), 'Vorleser: Text gespeichert', sha);
  putIndex = (index: RemoteIndex, sha?: string) => this.put(`${ROOT}/index.json`, JSON.stringify(index), 'Vorleser: Abgleich', sha);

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
}

/** Ein kompletter Abgleich. Bei gleichzeitigem Schreiben eines anderen Geräts ein zweiter Versuch. */
export async function synchronize(store: GitHubStore, local: LocalAccess, attempt = 1): Promise<{ up: number; down: number }> {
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

    if (plan.indexChanged) await store.putIndex(plan.index, sha);
    await local.apply(plan, downloaded);
    return { up: plan.upload.length, down: downloaded.length };
  } catch (error) {
    if (attempt === 1 && error instanceof SyncError && (error.status === 409 || error.status === 422)) {
      return synchronize(store, local, 2);
    }
    throw error;
  }
}
