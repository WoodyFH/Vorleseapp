/**
 * Reine Abgleichlogik. Pro Dokument gewinnt die neuere Änderung,
 * Hörpositionen werden unabhängig davon zusammengeführt.
 */
import type { Position } from '../lib/types';

/** Welches Audio zu einem Kapitel im Repo liegt. Der Hash kommt aus dem Renderplan. */
export interface AudioEntry {
  hash: string;
  renderedAt: number;
}
export type AudioIndex = Record<string, Record<string, AudioEntry>>;

export interface RemoteIndex {
  version: 1;
  docs: Record<string, number>;
  deleted: Record<string, number>;
  positions: Record<string, Position>;
  audio: AudioIndex;
}

export const emptyIndex = (): RemoteIndex => ({ version: 1, docs: {}, deleted: {}, positions: {}, audio: {} });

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
  index.audio = remote.audio ?? {};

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
    JSON.stringify([i.docs, i.deleted, i.positions, i.audio ?? {}].map((o) => Object.entries(o).sort(([a], [b]) => a.localeCompare(b))));
  plan.indexChanged = canonical(index) !== canonical(remote);
  return plan;
}

export interface AudioPlan {
  upload: [docId: string, chapterId: string][];
  download: [docId: string, chapterId: string][];
  /** Audio von Dokumenten, die es nicht mehr gibt */
  removeDocs: string[];
  /** Kapitel, die der Text nicht mehr enthält */
  removeChapters: [docId: string, chapterId: string][];
  audio: AudioIndex;
}

/**
 * Pro Kapitel zählt nur Audio, das zum aktuellen Text passt (Hash gleich dem Hash im Renderplan).
 * @param local Fertiges Audio auf diesem Gerät, das zum Plan passt
 * @param wanted Hash jedes Kapitels laut Plan des Dokuments auf diesem Gerät
 * @param active Dokumente, die nach dem Textabgleich noch existieren
 */
export function planAudio(
  local: AudioIndex,
  wanted: Record<string, Record<string, string>>,
  remote: AudioIndex,
  active: Set<string>,
): AudioPlan {
  const plan: AudioPlan = { upload: [], download: [], removeDocs: [], removeChapters: [], audio: {} };

  for (const docId of Object.keys(remote)) if (!active.has(docId)) plan.removeDocs.push(docId);

  for (const docId of active) {
    const mine = local[docId] ?? {};
    const theirs = remote[docId] ?? {};
    const plannedHashes = wanted[docId];
    const merged: Record<string, AudioEntry> = {};

    for (const chapterId of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const l = mine[chapterId];
      const r = theirs[chapterId];
      const hash = plannedHashes?.[chapterId];
      if (plannedHashes && Object.keys(plannedHashes).length && hash === undefined) {
        if (r) plan.removeChapters.push([docId, chapterId]);
        continue;
      }
      if (l && l.hash === hash) {
        if (r && r.hash === l.hash) merged[chapterId] = r;
        else {
          plan.upload.push([docId, chapterId]);
          merged[chapterId] = l;
        }
      } else if (r) {
        if (r.hash === hash) plan.download.push([docId, chapterId]);
        merged[chapterId] = r;
      }
    }
    if (Object.keys(merged).length) plan.audio[docId] = merged;
  }
  return plan;
}
