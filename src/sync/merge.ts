/**
 * Reine Abgleichlogik. Pro Dokument gewinnt die neuere Änderung,
 * Hörpositionen werden unabhängig davon zusammengeführt.
 */
import type { Position } from '../lib/types';

export interface RemoteIndex {
  version: 1;
  docs: Record<string, number>;
  deleted: Record<string, number>;
  positions: Record<string, Position>;
}

export const emptyIndex = (): RemoteIndex => ({ version: 1, docs: {}, deleted: {}, positions: {} });

export interface LocalState {
  docs: Record<string, number>;
  deleted: Record<string, number>;
  positions: Record<string, Position>;
}

export interface SyncPlan {
  upload: string[];
  download: string[];
  deleteLocal: string[];
  deleteRemote: string[];
  positionsToLocal: Position[];
  index: RemoteIndex;
  indexChanged: boolean;
}

export function planSync(local: LocalState, remote: RemoteIndex): SyncPlan {
  const plan: SyncPlan = {
    upload: [],
    download: [],
    deleteLocal: [],
    deleteRemote: [],
    positionsToLocal: [],
    index: emptyIndex(),
    indexChanged: false,
  };
  const { index } = plan;

  const ids = new Set([...Object.keys(local.docs), ...Object.keys(remote.docs), ...Object.keys(local.deleted), ...Object.keys(remote.deleted)]);
  for (const id of ids) {
    const mine = local.docs[id];
    const theirs = remote.docs[id];
    const deleted = Math.max(local.deleted[id] ?? 0, remote.deleted[id] ?? 0);
    if (deleted && deleted >= Math.max(mine ?? 0, theirs ?? 0)) {
      index.deleted[id] = deleted;
      if (mine !== undefined) plan.deleteLocal.push(id);
      if (theirs !== undefined) plan.deleteRemote.push(id);
      continue;
    }
    if (mine !== undefined && (theirs === undefined || mine > theirs)) plan.upload.push(id);
    else if (theirs !== undefined && (mine === undefined || theirs > mine)) plan.download.push(id);
    index.docs[id] = Math.max(mine ?? 0, theirs ?? 0);
  }

  for (const id of Object.keys(index.docs)) {
    const mine = local.positions[id];
    const theirs = remote.positions[id];
    const newest = theirs && (!mine || theirs.updatedAt > mine.updatedAt) ? theirs : mine;
    if (!newest) continue;
    index.positions[id] = newest;
    if (newest === theirs) plan.positionsToLocal.push(theirs);
  }

  const canonical = (i: RemoteIndex) =>
    JSON.stringify([i.docs, i.deleted, i.positions].map((o) => Object.entries(o).sort(([a], [b]) => a.localeCompare(b))));
  plan.indexChanged = canonical(index) !== canonical(remote);
  return plan;
}
