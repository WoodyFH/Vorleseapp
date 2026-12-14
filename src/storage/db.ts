/**
 * IndexedDB für alles, auch Audio und Stimmmodelle. Das funktioniert in allen
 * Zielbrowsern. OPFS wäre in älteren Safari-Versionen nur im Worker beschreibbar.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ChapterAudio, Doc, Position, StoredVoice } from '../lib/types';

export interface Segment {
  docId: string;
  hash: string;
  index: number;
  pcm: Int16Array;
  /** Länge der Sprache ohne die angehängte Pause, in Samples */
  speech: number;
}

export interface SharedItem {
  id?: number;
  title: string;
  text: string;
  url: string;
  files: File[];
}

interface Schema extends DBSchema {
  docs: { key: string; value: Doc };
  audio: { key: [string, string]; value: ChapterAudio; indexes: { doc: string } };
  segments: { key: [string, string, number]; value: Segment; indexes: { doc: string } };
  positions: { key: string; value: Position };
  voices: { key: string; value: StoredVoice };
  kv: { key: string; value: unknown };
  inbox: { key: number; value: SharedItem };
}

let handle: Promise<IDBPDatabase<Schema>> | undefined;

export function db(): Promise<IDBPDatabase<Schema>> {
  handle ??= openDB<Schema>('vorleser', 1, {
    upgrade(d) {
      d.createObjectStore('docs', { keyPath: 'id' });
      d.createObjectStore('audio', { keyPath: ['docId', 'chapterId'] }).createIndex('doc', 'docId');
      d.createObjectStore('segments', { keyPath: ['docId', 'hash', 'index'] }).createIndex('doc', 'docId');
      d.createObjectStore('positions', { keyPath: 'docId' });
      d.createObjectStore('voices', { keyPath: 'id' });
      d.createObjectStore('kv');
      d.createObjectStore('inbox', { keyPath: 'id', autoIncrement: true });
    },
  });
  return handle;
}

export const getDoc = async (id: string) => (await db()).get('docs', id);
export const allDocs = async () => (await db()).getAll('docs');
export const putDoc = async (doc: Doc) => void (await (await db()).put('docs', doc));

export async function audioFor(docId: string): Promise<ChapterAudio[]> {
  const list = await (await db()).getAllFromIndex('audio', 'doc', docId);
  return list.sort((a, b) => a.order - b.order);
}

export const getPosition = async (docId: string) => (await db()).get('positions', docId);
export const putPosition = async (p: Position) => void (await (await db()).put('positions', p));

export async function deleteAudio(docId: string) {
  const d = await db();
  const tx = d.transaction(['audio', 'segments'], 'readwrite');
  for (const name of ['audio', 'segments'] as const) {
    for (const key of await tx.objectStore(name).index('doc').getAllKeys(docId)) {
      await tx.objectStore(name).delete(key as never);
    }
  }
  await tx.done;
}

export async function deleteDocData(id: string) {
  await deleteAudio(id);
  const d = await db();
  await d.delete('docs', id);
  await d.delete('positions', id);
}

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  return ((await (await db()).get('kv', key)) as T | undefined) ?? fallback;
}

export const kvSet = async (key: string, value: unknown) => void (await (await db()).put('kv', value, key));
export const kvDelete = async (key: string) => (await db()).delete('kv', key);

/** Gelöschte Dokumente merken, damit der Abgleich sie nicht zurückholt. */
export type Tombstones = Record<string, number>;
export const getTombstones = () => kvGet<Tombstones>('deleted', {});
export async function addTombstone(id: string) {
  await kvSet('deleted', { ...(await getTombstones()), [id]: Date.now() });
}
