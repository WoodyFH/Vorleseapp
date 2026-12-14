/** Verbindet den Abgleich mit IndexedDB und hält den Status für die Oberfläche. */
import { bus } from '../lib/bus.svelte';
import { allDocs, db, deleteDocData, getDoc, getTombstones, kvDelete, kvGet, kvSet, putDoc, putPosition } from '../storage/db';
import { GitHubStore, synchronize, type LocalAccess, type SyncConfig } from './github';

export const syncState = $state({ configured: false, repo: '', busy: false, message: '', error: false });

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
};

export async function loadSyncConfig() {
  const config = await kvGet<SyncConfig | null>('sync', null);
  syncState.configured = !!config;
  syncState.repo = config?.repo ?? '';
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
    await synchronize(new GitHubStore(config), access);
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
