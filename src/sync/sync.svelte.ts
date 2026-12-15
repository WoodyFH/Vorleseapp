/** Verbindet den Abgleich mit IndexedDB und hält den Status für die Oberfläche. */
import { bus } from '../lib/bus.svelte';
import { player } from '../player/player.svelte';
import { allDocs, audioFor, db, deleteDocData, getDoc, getTombstones, kvDelete, kvGet, kvSet, putDoc, putPosition } from '../storage/db';
import { renderStatus } from '../tts/render.svelte';
import { GitHubStore, synchronize, type LocalAccess, type SyncConfig } from './github';
import type { AudioIndex } from './merge';

export const syncState = $state({ configured: false, repo: '', audio: true, busy: false, message: '', error: false });

const access: LocalAccess = {
  async state() {
    const docs = await allDocs();
    const positions = await (await db()).getAll('positions');
    return {
      docs: Object.fromEntries(docs.map((d) => [d.id, d.updatedAt])),
      deleted: await getTombstones(),
      positions: Object.fromEntries(positions.map((p) => [p.docId, p])),
    };
  },
  getDoc,
  async apply(plan, downloaded) {
    for (const doc of downloaded) await putDoc(doc);
    for (const id of plan.deleteLocal) await deleteDocData(id);
    for (const position of plan.positionsToLocal) await putPosition(position);
    await kvSet('deleted', plan.index.deleted);
    if (downloaded.length || plan.deleteLocal.length || plan.positionsToLocal.length) bus.changed++;
  },
  async audio() {
    const local: AudioIndex = {};
    const wanted: Record<string, Record<string, string>> = {};
    for (const doc of await allDocs()) {
      const { plan } = await renderStatus(doc);
      const hashes = Object.fromEntries(plan.map((c) => [c.chapterId, c.hash]));
      wanted[doc.id] = hashes;
      local[doc.id] = {};
      for (const a of await audioFor(doc.id)) {
        // Nur Audio, das zum aktuellen Text passt, wird weitergegeben.
        if (hashes[a.chapterId] === a.hash) local[doc.id]![a.chapterId] = { hash: a.hash, renderedAt: a.renderedAt ?? 0 };
      }
    }
    return { local, wanted };
  },
  readAudio: async (docId, chapterId) => (await db()).get('audio', [docId, chapterId]),
  saveAudio: async (audio) => void (await (await db()).put('audio', audio)),
  audioChanged(docIds) {
    bus.changed++;
    for (const id of docIds) void player.refresh(id);
  },
};

export async function loadSyncConfig() {
  const config = await kvGet<SyncConfig | null>('sync', null);
  syncState.configured = !!config;
  syncState.repo = config?.repo ?? '';
  syncState.audio = config?.audio !== false;
}

export async function setAudioSync(on: boolean) {
  const config = await kvGet<SyncConfig | null>('sync', null);
  if (config) await kvSet('sync', { ...config, audio: on });
  syncState.audio = on;
  scheduleSync(500);
}

export async function connect(repo: string, token: string) {
  const config = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), token: token.trim() };
  await new GitHubStore(config).assertPrivate();
  await kvSet('sync', config);
  await loadSyncConfig();
  await syncNow();
}

export async function disconnect() {
  await kvDelete('sync');
  await loadSyncConfig();
  syncState.message = '';
}

let timer: ReturnType<typeof setTimeout> | undefined;
let again = false;

export async function syncNow() {
  const config = await kvGet<SyncConfig | null>('sync', null);
  if (!config || !navigator.onLine) return;
  if (syncState.busy) {
    again = true;
    return;
  }
  syncState.busy = true;
  try {
    await synchronize(new GitHubStore(config), access, config.audio !== false);
    syncState.message = `Zuletzt abgeglichen um ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
    syncState.error = false;
  } catch (error) {
    syncState.message = error instanceof Error ? error.message : String(error);
    syncState.error = true;
  } finally {
    syncState.busy = false;
    if (again) {
      again = false;
      scheduleSync();
    }
  }
}

export function scheduleSync(delay = 4000) {
  if (!syncState.configured) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}
