import { describe, expect, it } from 'vitest';
import { encodeMp3, mp3Duration } from '../src/audio/mp3';
import { id3Tag, wavHeader } from '../src/audio/tags';
import type { Doc } from '../src/lib/types';
import { GitHubStore, synchronize, SyncError, type LocalAccess } from '../src/sync/github';
import { emptyIndex, planSync } from '../src/sync/merge';
import { phonemeIds, joinClauses } from '../src/tts/phonemes';

const doc = (id: string, updatedAt: number, title = id): Doc => ({
  id,
  title,
  lang: 'de',
  source: 'text',
  createdAt: 1,
  updatedAt,
  blocks: [{ id: 'b', kind: 'paragraph', text: 'Über Änderungen 😀' }],
  excluded: [],
  words: 2,
});

/** GitHub im Speicher, gerade genug von der Contents-API */
function fakeGitHub(isPrivate = true) {
  const files = new Map<string, { content: string; sha: string }>();
  let counter = 0;
  const fetcher = async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace('/repos/me/data', '');
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (path === '') return json({ private: isPrivate });
    const name = path.replace('/contents/', '');
    const file = files.get(name);
    if (init.method === 'PUT') {
      const body = JSON.parse(init.body as string) as { content: string; sha?: string };
      if (file && body.sha !== file.sha) return json({}, 409);
      files.set(name, { content: Buffer.from(body.content, 'base64').toString('utf8'), sha: String(++counter) });
      return json({});
    }
    if (init.method === 'DELETE') {
      files.delete(name);
      return json({});
    }
    if (name.endsWith('/docs')) {
      const list = [...files].filter(([k]) => k.startsWith(`${name}/`)).map(([k, v]) => ({ name: k.split('/').pop(), sha: v.sha }));
      return list.length ? json(list) : json({}, 404);
    }
    if (!file) return json({}, 404);
    if (String((init.headers as Record<string, string>).Accept).includes('raw')) return new Response(file.content);
    return json({ sha: file.sha, content: Buffer.from(file.content).toString('base64') });
  };
  return { files, store: new GitHubStore({ repo: 'me/data', token: 't' }, fetcher) };
}

function device(...docs: Doc[]) {
  const state = { docs: new Map(docs.map((d) => [d.id, d])), deleted: {} as Record<string, number> };
  const access: LocalAccess = {
    state: async () => ({
      docs: Object.fromEntries([...state.docs.values()].map((d) => [d.id, d.updatedAt])),
      deleted: state.deleted,
      positions: {},
    }),
    getDoc: async (id) => state.docs.get(id),
    apply: async (plan, downloaded) => {
      downloaded.forEach((d) => state.docs.set(d.id, d));
      plan.deleteLocal.forEach((id) => state.docs.delete(id));
      state.deleted = plan.index.deleted;
    },
  };
  return { state, access };
}

describe('Abgleich', () => {
  it('überträgt Texte zwischen zwei Geräten, auch Änderungen und Löschungen', async () => {
    const { files, store } = fakeGitHub();
    const laptop = device(doc('a', 10, 'Paper'));
    const phone = device();

    await synchronize(store, laptop.access);
    await synchronize(store, phone.access);
    expect(phone.state.docs.get('a')!.blocks[0]!.text).toBe('Über Änderungen 😀');

    phone.state.docs.set('a', doc('a', 20, 'Neuer Titel'));
    await synchronize(store, phone.access);
    await synchronize(store, laptop.access);
    expect(laptop.state.docs.get('a')!.title).toBe('Neuer Titel');

    laptop.state.docs.delete('a');
    laptop.state.deleted = { a: 30 };
    await synchronize(store, laptop.access);
    await synchronize(store, phone.access);
    expect(phone.state.docs.size).toBe(0);
    expect(files.has('vorleser/docs/a.json')).toBe(false);
  });

  it('schreibt nichts in öffentliche Repos', async () => {
    const { files, store } = fakeGitHub(false);
    await expect(synchronize(store, device(doc('a', 1)).access)).rejects.toThrow(SyncError);
    expect(files.size).toBe(0);
  });

  it('lässt die neuere Hörposition gewinnen', () => {
    const position = (updatedAt: number) => ({ docId: 'a', chapterId: 'c', sentence: updatedAt, offset: 0, progress: 0, updatedAt });
    const remote = { ...emptyIndex(), docs: { a: 1 }, positions: { a: position(5) } };
    const plan = planSync({ docs: { a: 1 }, deleted: {}, positions: { a: position(3) } }, remote);
    expect(plan.positionsToLocal).toEqual([position(5)]);
    expect(plan.indexChanged).toBe(false);
  });
});

describe('Audio', () => {
  it('erzeugt MP3 mit passender Dauer, auch aneinandergehängt', () => {
    const tone = Int16Array.from({ length: 22050 * 2 }, (_, i) => Math.sin(i / 8) * 8000);
    const mp3 = encodeMp3([tone], 22050);
    expect(mp3Duration(mp3)).toBeGreaterThan(1.99);
    expect(mp3Duration(mp3)).toBeLessThan(2.15);
    const joined = new Uint8Array([...mp3, ...mp3]);
    expect(mp3Duration(joined)).toBeCloseTo(2 * mp3Duration(mp3), 5);
  });
  it('schreibt ID3- und WAV-Köpfe', () => {
    const tag = id3Tag({ title: 'Über', album: 'A', track: '1/2' });
    expect(new TextDecoder().decode(tag.subarray(0, 3))).toBe('ID3');
    const size = (tag[6]! << 21) | (tag[7]! << 14) | (tag[8]! << 7) | tag[9]!;
    expect(size).toBe(tag.length - 10);
    const wav = wavHeader(100, 22050);
    expect(wav.length).toBe(44);
    expect(new DataView(wav.buffer).getUint32(40, true)).toBe(200);
  });
});

describe('Phoneme', () => {
  it('rahmt die IDs ein und trennt mit Füllzeichen', () => {
    const map = { _: [0], '^': [1], $: [2], a: [5], '.': [9] };
    expect(phonemeIds('a.x', map)).toEqual([1, 0, 5, 0, 9, 0, 2]);
    expect(joinClauses([{ phonemes: '(en)halˈoː', terminator: ',' }, { phonemes: 'vɛlt', terminator: '.' }])).toBe('halˈoː, vɛlt.');
  });
});
