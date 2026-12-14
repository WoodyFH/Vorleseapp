<script lang="ts">
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import { chapters, estimateSeconds, includedWords } from '../../cleaning/pipeline';
  import { bus } from '../../lib/bus.svelte';
  import type { Doc } from '../../lib/types';
  import { formatBytes, formatMinutes } from '../../lib/util';
  import { isIOS, player, playerState } from '../../player/player.svelte';
  import { addTombstone, allDocs, audioFor, db, deleteDocData, getPosition, putDoc } from '../../storage/db';
  import { scheduleSync } from '../../sync/sync.svelte';
  import { cancelRender, job, renderStatus } from '../../tts/render.svelte';
  import Dialog from '../Dialog.svelte';
  import ExportDialog from '../ExportDialog.svelte';
  import { isStandalone } from '../pwa.svelte';
  import { go, href } from '../router.svelte';

  interface Entry {
    doc: Doc;
    seconds: number;
    bytes: number;
    listened: number;
    ready: number;
    total: number;
    partial: boolean;
  }

  let entries = $state<Entry[] | null>(null);
  let query = $state('');
  let menu = $state<Doc | null>(null);
  let mode = $state<'menu' | 'rename' | 'delete' | 'export'>('menu');
  let newTitle = $state('');
  let voiceBytes = $state(0);

  const installHint = isIOS && !isStandalone();

  async function load() {
    const docs = (await allDocs()).sort((a, b) => b.createdAt - a.createdAt);
    entries = await Promise.all(
      docs.map(async (doc) => {
        const audio = await audioFor(doc.id);
        const status = await renderStatus(doc);
        const complete = status.plan.length > 0 && status.missing.length === 0;
        return {
          doc,
          seconds: complete
            ? audio.reduce((n, a) => n + a.duration, 0)
            : estimateSeconds(includedWords(doc), doc.render?.tempo),
          bytes: audio.reduce((n, a) => n + a.mp3.size, 0) + JSON.stringify(doc).length,
          listened: (await getPosition(doc.id))?.progress ?? 0,
          ready: status.done,
          total: status.plan.length,
          partial: status.partial,
        };
      }),
    );
    voiceBytes = (await (await db()).getAll('voices')).reduce((n, v) => n + v.bytes, 0);
  }

  $effect(() => {
    void bus.changed;
    void load();
  });

  const shown = $derived(
    (entries ?? []).filter((e) => e.doc.title.toLowerCase().includes(query.trim().toLowerCase())),
  );

  function status(e: Entry): string {
    if (job.running && job.docId === e.doc.id) return `Wird umgewandelt, ${Math.round(job.progress * 100)} %`;
    if (e.total && e.ready === e.total) return 'Fertig';
    if (e.ready) return `${e.ready} von ${e.total} Kapiteln fertig`;
    return e.partial ? 'Angefangen' : 'Noch nicht umgewandelt';
  }

  function openMenu(doc: Doc) {
    menu = doc;
    mode = 'menu';
    newTitle = doc.title;
  }

  async function rename() {
    if (!menu || !newTitle.trim()) return;
    menu.title = newTitle.trim();
    menu.updatedAt = Date.now();
    await putDoc(menu);
    menu = null;
    scheduleSync();
    await load();
  }

  async function remove() {
    if (!menu) return;
    const id = menu.id;
    if (job.docId === id) cancelRender();
    if (playerState.docId === id) player.close();
    await addTombstone(id);
    await deleteDocData(id);
    menu = null;
    scheduleSync();
    await load();
  }
</script>

<div class="stack">
  <h1>Bibliothek</h1>

  {#if installHint}
    <p class="hint">
      Installiere die App, damit iOS deine Daten nicht löscht. Tippe in Safari auf Teilen und dann auf „Zum Home-Bildschirm“.
    </p>
  {/if}

  {#if entries && entries.length > 5}
    <label>
      <span class="visually-hidden">Bibliothek durchsuchen</span>
      <input type="search" bind:value={query} placeholder="Titel suchen" />
    </label>
  {/if}

  {#if !entries}
    <p class="muted" role="status">Wird geladen …</p>
  {:else if !entries.length}
    <div class="empty stack">
      <p>Noch keine Texte. Füge einen Text ein oder lade ein Paper als PDF hoch.</p>
      <div><a class="button primary" href={href('new')}>Text hinzufügen</a></div>
    </div>
  {:else}
    <ul class="list">
      {#each shown as e (e.doc.id)}
        <li class="entry">
          <a href={href(e.ready ? 'play' : 'doc', e.doc.id)}>
            <h2>{e.doc.title}</h2>
            <span class="small muted num">
              {e.doc.lang === 'de' ? 'Deutsch' : 'Englisch'} · {formatMinutes(e.seconds)} · {status(e)} · {formatBytes(e.bytes)}
            </span>
            {#if e.listened > 0.005}
              <span class="bar" role="img" aria-label="{Math.round(e.listened * 100)} % gehört">
                <span style:transform="scaleX({e.listened})"></span>
              </span>
            {/if}
          </a>
          <button class="quiet icon" onclick={() => openMenu(e.doc)} aria-label="Aktionen für {e.doc.title}">
            <Ellipsis size={20} strokeWidth={1.75} />
          </button>
        </li>
      {:else}
        <li class="muted">Kein Titel passt zu „{query}“.</li>
      {/each}
    </ul>
    <p class="small muted">
      Texte und Audio belegen {formatBytes(entries.reduce((n, e) => n + e.bytes, 0))}, Stimmen {formatBytes(voiceBytes)}.
    </p>
  {/if}
</div>

{#if menu && mode === 'export'}
  <ExportDialog doc={menu} onclose={() => (menu = null)} />
{:else if menu}
  <Dialog title={mode === 'delete' ? 'Text löschen?' : menu.title} onclose={() => (menu = null)}>
    {#if mode === 'menu'}
      <div class="stack">
        <button onclick={() => go('doc', menu!.id)}>Text prüfen</button>
        <button onclick={() => (mode = 'rename')}>Umbenennen</button>
        <button onclick={() => (mode = 'export')}>Ganzen Text speichern</button>
        <button class="danger" onclick={() => (mode = 'delete')}>Löschen</button>
        <button class="quiet" onclick={() => (menu = null)}>Schließen</button>
      </div>
    {:else if mode === 'rename'}
      <form class="stack" onsubmit={(e) => (e.preventDefault(), rename())}>
        <label class="field">Titel <input type="text" bind:value={newTitle} required /></label>
        <div class="row">
          <button class="primary">Speichern</button>
          <button type="button" class="quiet" onclick={() => (menu = null)}>Abbrechen</button>
        </div>
      </form>
    {:else}
      <p>„{menu.title}“ und das Audio dazu werden gelöscht. Mit aktivem Abgleich verschwindet der Text auch auf deinen anderen Geräten.</p>
      <div class="row">
        <button class="danger" onclick={remove}>Endgültig löschen</button>
        <button class="quiet" onclick={() => (menu = null)}>Abbrechen</button>
      </div>
    {/if}
  </Dialog>
{/if}

<style>
  .entry {
    display: flex;
    gap: var(--s2);
    align-items: flex-start;
  }
  .entry a {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: var(--s1);
    text-decoration: none;
    color: inherit;
    padding: var(--s1) 0;
  }
  .entry a:hover h2 {
    color: var(--accent);
  }
  .bar {
    margin-top: var(--s1);
    max-width: 240px;
  }
  .hint {
    padding: var(--s3) var(--s4);
    background: var(--accent-soft);
    border-radius: var(--r2);
  }
</style>
