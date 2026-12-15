import { describe, expect, it } from 'vitest';
import type { ChapterAudio, Doc } from '../src/lib/types';
import { synchronize, type LocalAccess } from '../src/sync/github';
import { planAudio } from '../src/sync/merge';
import { fakeGitHub } from './fake-github';

const entry = (hash: string, renderedAt = 1) => ({ hash, renderedAt });

describe('planAudio', () => {
  const active = new Set(['a']);
  it('lädt hoch, was lokal zum Text passt und im Repo fehlt', () => {
    const plan = planAudio({ a: { c1: entry('h1') } }, { a: { c1: 'h1' } }, {}, active);
    expect(plan.upload).toEqual([['a', 'c1']]);
    expect(plan.audio.a).toEqual({ c1: entry('h1') });
  });
  it('lädt herunter, was im Repo zum Text passt und lokal fehlt', () => {
    const plan = planAudio({}, { a: { c1: 'h1' } }, { a: { c1: entry('h1') } }, active);
    expect(plan.download).toEqual([['a', 'c1']]);
  });
  it('lässt gleiches Audio in Ruhe', () => {
    const plan = planAudio({ a: { c1: entry('h1') } }, { a: { c1: 'h1' } }, { a: { c1: entry('h1') } }, active);
    expect(plan.upload).toEqual([]);
    expect(plan.download).toEqual([]);
  });
  it('ersetzt veraltetes Audio im Repo, wenn das lokale zum Text passt', () => {
    const plan = planAudio({ a: { c1: entry('neu', 9) } }, { a: { c1: 'neu' } }, { a: { c1: entry('alt', 99) } }, active);
    expect(plan.upload).toEqual([['a', 'c1']]);
    expect(plan.audio.a!.c1!.hash).toBe('neu');
  });
  it('ignoriert Audio im Repo, das nicht zum Text dieses Geräts passt', () => {
    const plan = planAudio({}, { a: { c1: 'neu' } }, { a: { c1: entry('alt') } }, active);
    expect(plan.download).toEqual([]);
  });
  it('räumt Kapitel und Dokumente weg, die es nicht mehr gibt', () => {
    const plan = planAudio({}, { a: { c1: 'h1' } }, { a: { c1: entry('h1'), c2: entry('x') }, b: { c9: entry('y') } }, active);
    expect(plan.removeChapters).toEqual([['a', 'c2']]);
    expect(plan.removeDocs).toEqual(['b']);
  });
});

const doc = (): Doc => ({
  id: 'a', title: 'Paper', lang: 'de', source: 'text', createdAt: 1, updatedAt: 1, excluded: [], words: 2,
  blocks: [{ id: 'b', kind: 'paragraph', text: 'Text' }],
});

/** Ein Gerät mit Text und Audio. `wanted` ersetzt die Planberechnung. */
function device(wanted: Record<string, string>, audio: ChapterAudio[] = []) {
  const state = { docs: new Map([['a', doc()]]), audio: new Map(audio.map((x) => [x.chapterId, x])), deleted: {} as Record<string, number> };
  const access: LocalAccess = {
    state: async () => ({ docs: { a: 1 }, deleted: state.deleted, positions: {} }),
    getDoc: async (id) => state.docs.get(id),
    apply: async (plan) => void (state.deleted = plan.index.deleted),
    audio: async () => ({
      local: { a: Object.fromEntries([...state.audio.values()].filter((x) => x.hash === wanted[x.chapterId]).map((x) => [x.chapterId, { hash: x.hash, renderedAt: x.renderedAt ?? 0 }])) },
      wanted: { a: wanted },
    }),
    readAudio: async (_d, chapterId) => state.audio.get(chapterId),
    saveAudio: async (x) => void state.audio.set(x.chapterId, x),
  };
  return { state, access };
}

const chapter = (id: string, hash: string, bytes: number[]): ChapterAudio => ({
  docId: 'a', chapterId: id, title: `Kapitel ${id}`, order: 0, hash, mp3: new Blob([new Uint8Array(bytes)]), duration: 12.5, sampleRate: 24000, renderedAt: 5,
  sentences: [{ start: 0.05, end: 2, text: 'Ein Satz.', blockId: 'b' }],
});

describe('Audio über das Repo', () => {
  it('bringt fertiges Audio vom Laptop aufs Handy, Byte für Byte', async () => {
    const { files, store } = fakeGitHub();
    const bytes = Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
    const laptop = device({ c1: 'h1' }, [chapter('c1', 'h1', bytes)]);
    const phone = device({ c1: 'h1' });

    const up = await synchronize(store, laptop.access);
    expect(up.audioUp).toBe(1);
    expect(files.has('vorleser/audio/a/c1.mp3')).toBe(true);

    const down = await synchronize(store, phone.access);
    expect(down.audioDown).toBe(1);
    const got = phone.state.audio.get('c1')!;
    expect(Array.from(new Uint8Array(await got.mp3.arrayBuffer()))).toEqual(bytes);
    expect(got.sentences[0]!.text).toBe('Ein Satz.');
    expect(got.duration).toBe(12.5);

    // Beim nächsten Abgleich bewegt sich nichts mehr.
    const again = await synchronize(store, phone.access);
    expect([again.audioUp, again.audioDown]).toEqual([0, 0]);
  });

  it('lädt kein Audio, das nicht zum Text des Handys passt', async () => {
    const { store } = fakeGitHub();
    await synchronize(store, device({ c1: 'h1' }, [chapter('c1', 'h1', [1, 2, 3])]).access);
    const phone = device({ c1: 'anderer-hash' });
    expect((await synchronize(store, phone.access)).audioDown).toBe(0);
    expect(phone.state.audio.size).toBe(0);
  });

  it('lässt das Audio aus, wenn der Abgleich ohne Audio läuft', async () => {
    const { files, store } = fakeGitHub();
    const result = await synchronize(store, device({ c1: 'h1' }, [chapter('c1', 'h1', [1])]).access, false);
    expect(result.audioUp).toBe(0);
    expect([...files.keys()].some((k) => k.includes('/audio/'))).toBe(false);
  });
});
