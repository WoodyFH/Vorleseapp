<script lang="ts">
  import { untrack } from 'svelte';
  import { chapters, effectiveText, estimateSeconds, includedWords, START_CHAPTER } from '../../cleaning/pipeline';
  import { bus } from '../../lib/bus.svelte';
  import type { Block, Doc, Lang, RemovalReason } from '../../lib/types';
  import { countWords, formatDuration, formatMinutes } from '../../lib/util';
  import { getDoc, putDoc } from '../../storage/db';
  import { settings } from '../../storage/settings.svelte';
  import { scheduleSync } from '../../sync/sync.svelte';
  import { cancelRender, job, renderOptions, renderStatus, startRender } from '../../tts/render.svelte';
  import { isIOS } from '../../player/player.svelte';
  import { CATALOG, downloadVoice, installedVoices, voiceName } from '../../tts/voices';
  import ExportDialog from '../ExportDialog.svelte';
  import { href } from '../router.svelte';
  import Paragraph from './Paragraph.svelte';

  let { id }: { id: string } = $props();

  let doc = $state<Doc | null>(null);
  let missing = $state(false);
  let installed = $state<{ id: string; lang: Lang }[]>([]);
  let status = $state({ done: 0, total: 0, partial: false });
  let download = $state(-1);
  let error = $state('');
  let exporting = $state(false);
  let open = $state<Record<string, boolean>>({});

  const reasons: Record<RemovalReason, string> = {
    'header-footer': 'Kopf- und Fußzeilen',
    'page-number': 'Seitenzahlen',
    caption: 'Beschriftungen',
    table: 'Tabellen',
    footnote: 'Fußnoten',
    references: 'Literaturverzeichnis',
    'front-matter': 'Titelei',
    formula: 'Formeln',
    toc: 'Inhaltsverzeichnis',
  };

  async function load() {
    const found = await getDoc(id);
    if (!found) {
      missing = true;
      return;
    }
    found.render = renderOptions(found);
    doc = found;
    installed = await installedVoices();
    await refreshStatus();
  }

  async function refreshStatus() {
    if (!doc) return;
    const s = await renderStatus($state.snapshot(doc) as Doc);
    status = { done: s.done, total: s.plan.length, partial: s.partial };
  }

  $effect(() => {
    void id;
    void load();
  });
  $effect(() => {
    void bus.changed;
    void untrack(async () => {
      // Hat der Abgleich eine neuere Fassung gebracht?
      const stored = await getDoc(id);
      if (doc && stored && stored.updatedAt > doc.updatedAt) await load();
      else await refreshStatus();
    });
  });

  const list = $derived(doc ? chapters(doc) : []);
  const words = $derived(doc ? includedWords(doc) : 0);
  const running = $derived(job.running && job.docId === id);
  const voices = $derived.by(() => {
    if (!doc) return [];
    const lang = doc.lang;
    const local = installed.filter((v) => v.lang === lang).map((v) => ({ id: v.id, label: voiceName(v.id), local: true }));
    const remote = CATALOG.filter((v) => v.lang === lang && !installed.some((i) => i.id === v.id)).map((v) => ({
      id: v.id,
      label: v.engine === 'kokoro' && isIOS ? `${v.name} (nur am Laptop)` : `${v.name} (${v.megabytes} MB laden)`,
      local: false,
    }));
    return [...local, ...remote];
  });
  const voiceReady = $derived(!!doc && installed.some((v) => v.id === doc!.render!.voiceId));
  const selected = $derived(CATALOG.find((v) => v.id === doc?.render?.voiceId));
  /** Diese Stimme rechnet auf dem Gerät nicht. Das Audio kann trotzdem per Abgleich kommen. */
  const unavailable = $derived(selected?.engine === 'kokoro' && isIOS && !voiceReady);

  /** Entfernte Blöcke eines Kapitels, die hintereinander stehen und denselben Grund haben */
  function groups(blocks: Block[]) {
    const out: { key: string; block?: Block; removed?: Block[] }[] = [];
    for (const block of blocks) {
      const last = out[out.length - 1];
      if (!block.removed) out.push({ key: block.id, block });
      else if (last?.removed && last.removed[0]!.removed === block.removed) last.removed.push(block);
      else out.push({ key: block.id, removed: [block] });
    }
    return out;
  }

  async function changed(content = true) {
    if (!doc) return;
    if (content) {
      doc.updatedAt = Date.now();
      doc.words = words;
    }
    await putDoc($state.snapshot(doc) as Doc);
    await refreshStatus();
    if (content) scheduleSync();
  }

  function include(chapterId: string, on: boolean) {
    doc!.excluded = on ? doc!.excluded.filter((x) => x !== chapterId) : [...doc!.excluded, chapterId];
    void changed();
  }

  function restore(blocks: Block[]) {
    for (const block of blocks) delete block.removed;
    void changed();
  }

  function setLanguage(lang: Lang) {
    doc!.lang = lang;
    doc!.render!.voiceId = settings.voices[lang];
    void changed();
  }

  async function convert() {
    if (!doc) return;
    error = '';
    await putDoc($state.snapshot(doc) as Doc);
    if (!voiceReady) {
      try {
        download = 0;
        await downloadVoice(doc.render!.voiceId, (r) => (download = r));
        installed = await installedVoices();
      } catch (e) {
        download = -1;
        error = e instanceof Error && e.name !== 'TypeError' ? e.message : 'Der Download ging nicht. Bist du online?';
        return;
      }
      download = -1;
    }
    await startRender(id);
  }
</script>

{#if missing}
  <p>Dieses Dokument gibt es nicht mehr. <a href={href('library')}>Zur Bibliothek</a></p>
{:else if doc}
  <div class="stack">
    <label>
      <span class="visually-hidden">Titel</span>
      <input class="title" type="text" bind:value={doc.title} onchange={() => changed()} />
    </label>

    <div class="row spread">
      <p class="muted num">{words.toLocaleString('de-DE')} Wörter, etwa {formatMinutes(estimateSeconds(words, doc.render!.tempo))}</p>
      <label class="row">
        <span class="small muted">Sprache</span>
        <select value={doc.lang} onchange={(e) => setLanguage(e.currentTarget.value as Lang)}>
          <option value="de">Deutsch</option>
          <option value="en">Englisch</option>
        </select>
      </label>
    </div>

    <section class="convert stack" aria-label="Umwandeln">
      <div class="grid">
        <label class="field">
          Stimme
          <select bind:value={doc.render!.voiceId} onchange={() => changed(false)} disabled={running}>
            {#each voices as v (v.id)}<option value={v.id}>{v.label}</option>{/each}
          </select>
        </label>
        <label class="field">
          <span class="num">Sprechtempo {doc.render!.tempo.toFixed(2).replace('.', ',')}</span>
          <input type="range" min="0.7" max="1.4" step="0.05" bind:value={doc.render!.tempo} onchange={() => changed(false)} disabled={running} />
        </label>
        {#if doc.render!.voiceId.includes('emotional')}
          <label class="field">
            Sprechweise
            <select bind:value={doc.render!.speakerId} onchange={() => changed(false)} disabled={running}>
              {#each ['amüsiert', 'wütend', 'angewidert', 'betrunken', 'neutral', 'schläfrig', 'überrascht', 'flüsternd'] as mood, i (mood)}
                <option value={i}>{mood}</option>
              {/each}
            </select>
          </label>
        {/if}
      </div>

      {#if download >= 0}
        <div role="status">
          <p class="small num">Stimme wird geladen, {Math.round(download * 100)} %</p>
          <div class="bar"><span style:transform="scaleX({download})"></span></div>
        </div>
      {:else if running}
        <div role="status" class="stack">
          <p class="row spread num">
            <span>{job.chaptersDone} von {job.chaptersTotal} Kapiteln fertig</span>
            <span>{job.remaining ? `noch etwa ${formatDuration(job.remaining)}` : 'Restzeit wird berechnet'}</span>
          </p>
          <div class="bar"><span style:transform="scaleX({job.progress})"></span></div>
          <p class="small muted">Bildschirm anlassen, bis die Umwandlung fertig ist. Fertige Sätze bleiben gespeichert.</p>
        </div>
      {/if}

      <div class="row">
        {#if running}
          <button onclick={cancelRender}>Abbrechen</button>
        {:else if download < 0 && (status.done < status.total || !status.total)}
          <button class="primary" onclick={convert} disabled={!status.total || unavailable}>
            {status.done || status.partial ? 'Weiter umwandeln' : voiceReady ? 'Umwandeln' : 'Stimme laden und umwandeln'}
          </button>
        {/if}
        {#if !running && status.total && status.done === status.total}
          <button class="quiet" onclick={() => startRender(id, true)} title="Wendet geänderte Abkürzungen an und rechnet nur betroffene Kapitel neu">Mit aktuellen Einstellungen prüfen</button>
        {/if}
        {#if status.done}<a class="button" class:primary={status.done === status.total} href={href('play', id)}>Anhören</a>{/if}
        <button class="quiet" onclick={() => (exporting = true)}>Ganzen Text speichern</button>
      </div>
      {#if unavailable}
        <p class="small muted">Diese Stimme rechnet nur am Laptop. Wandle den Text dort um, das Audio kommt dann per Abgleich hierher. Oder wähle eine andere Stimme.</p>
      {:else if selected?.engine === 'kokoro' && !running && status.done < status.total}
        <p class="small muted">Diese Stimme rechnet deutlich länger als Piper. Stell das Gerät ans Netz und lass den Bildschirm an.</p>
      {/if}
      {#if error || (job.error && job.docId === id)}<p class="error" role="alert">{error || job.error}</p>{/if}
      {#if !status.total}<p class="small muted">Wähle mindestens ein Kapitel aus.</p>{/if}
    </section>

    {#each list as chapter (chapter.id)}
      {@const heading = chapter.id === START_CHAPTER ? null : chapter.blocks[0]!}
      {@const body = heading ? chapter.blocks.slice(1) : chapter.blocks}
      {@const silent = !heading && body.every((b) => b.removed)}
      <section class="chapter" class:off={!chapter.included}>
        {#if !silent}<label class="check">
          <input type="checkbox" checked={chapter.included} onchange={(e) => include(chapter.id, e.currentTarget.checked)} />
          <h2>{chapter.title}</h2>
          <span class="small muted num">
            {body.filter((b) => !b.removed).reduce((n, b) => n + countWords(effectiveText(b)), 0)} Wörter
          </span>
        </label>{/if}
        {#if chapter.included || silent}
          <div class="stack">
            {#if heading && (heading.cuts?.length || heading.edited !== undefined)}
              <Paragraph block={heading} onchange={() => changed()} />
            {/if}
            {#each groups(body) as group (group.key)}
              {#if group.block}
                <Paragraph block={group.block} onchange={() => changed()} />
              {:else if group.removed}
                <div class="removed">
                  <div class="row spread">
                    <button class="quiet small" aria-expanded={!!open[group.key]} onclick={() => (open[group.key] = !open[group.key])}>
                      {reasons[group.removed[0]!.removed!]} weggelassen ({group.removed.length})
                    </button>
                    <button class="quiet small" onclick={() => restore(group.removed!)}>
                      {group.removed.length > 1 ? 'Alle mitlesen' : 'Mitlesen'}
                    </button>
                  </div>
                  {#if open[group.key]}
                    <ul>
                      {#each group.removed as block (block.id)}
                        <li class="row spread">
                          <span class="small muted">{block.text}</span>
                          {#if group.removed.length > 1}
                            <button class="quiet small" onclick={() => restore([block])}>Mitlesen</button>
                          {/if}
                        </li>
                      {/each}
                    </ul>
                  {/if}
                </div>
              {/if}
            {/each}
          </div>
        {/if}
      </section>
    {/each}
  </div>
  {#if exporting}<ExportDialog {doc} onclose={() => (exporting = false)} />{/if}
{/if}

<style>
  input.title {
    font-family: var(--serif);
    font-size: 1.5rem;
    font-weight: 600;
    background: transparent;
    border-color: transparent;
    border-bottom-color: var(--line);
    border-radius: 0;
    padding-inline: 0;
  }
  select {
    width: auto;
    max-width: 100%;
  }
  .convert {
    padding: var(--s4) 0 var(--s5);
    border-block: 1px solid var(--line);
  }
  .grid {
    display: grid;
    gap: var(--s4);
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    align-items: end;
  }
  .grid select {
    width: 100%;
  }
  .chapter {
    padding-top: var(--s5);
  }
  .chapter .check {
    margin-bottom: var(--s3);
  }
  .check h2 {
    flex: 1;
    min-width: 0;
  }
  .off h2 {
    color: var(--muted);
  }
  .removed {
    background: var(--sunken);
    border-radius: var(--r1);
  }
  .removed ul {
    margin: 0;
    padding: 0 var(--s4) var(--s3);
    list-style: none;
  }
  .removed li {
    padding: var(--s2) 0;
    border-top: 1px solid var(--line);
    flex-wrap: nowrap;
  }
  .small {
    font-size: 0.875rem;
  }
</style>
