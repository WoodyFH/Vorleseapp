<script lang="ts">
  import { canShare, download, mp3File, txtFile, wavFile, zipFile } from '../audio/export';
  import type { Doc } from '../lib/types';
  import { formatBytes } from '../lib/util';
  import { audioFor } from '../storage/db';
  import { renderStatus } from '../tts/render.svelte';
  import Dialog from './Dialog.svelte';

  let { doc, onclose }: { doc: Doc; onclose: () => void } = $props();

  let file = $state<File | null>(null);
  let busy = $state(false);
  let error = $state('');
  let hasAudio = $state(false);
  /** Noch nicht umgewandelte Kapitel würden in der Datei fehlen. */
  let status = $state({ done: 0, total: 0 });

  $effect(() => {
    void audioFor(doc.id).then((list) => (hasAudio = list.length > 0));
    void renderStatus($state.snapshot(doc) as Doc).then((s) => (status = { done: s.done, total: s.plan.length }));
  });

  async function prepare(kind: 'mp3' | 'zip' | 'wav' | 'txt') {
    busy = true;
    error = '';
    file = null;
    try {
      const audio = await audioFor(doc.id);
      const plain = $state.snapshot(doc) as Doc;
      if (kind === 'txt') file = txtFile(plain);
      else if (kind === 'mp3') file = mp3File(plain, audio);
      else if (kind === 'zip') file = await zipFile(plain, audio);
      else file = await wavFile(plain, audio);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    busy = false;
  }

  // Eigener Klick, weil iOS das Teilen-Menü nur direkt nach einer Berührung öffnet.
  async function share() {
    try {
      await navigator.share({ files: [file!] });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') error = 'Teilen ging nicht. Nimm stattdessen Herunterladen.';
    }
  }
</script>

<Dialog title="Speichern" {onclose}>
  {#if hasAudio && status.done < status.total}
    <p class="hint" role="alert">
      Erst {status.done} von {status.total} Kapiteln sind umgewandelt. Eine Audiodatei enthält jetzt nur diese. Schließe zuerst die
      Umwandlung ab.
    </p>
  {/if}
  <div class="stack">
    <button class:primary={!file} onclick={() => prepare('mp3')} disabled={busy || !hasAudio}>Ganzen Text als eine MP3</button>
    <button onclick={() => prepare('zip')} disabled={busy || !hasAudio}>Kapitel einzeln als ZIP</button>
    <button onclick={() => prepare('wav')} disabled={busy || !hasAudio}>Ganzen Text als WAV</button>
    <button onclick={() => prepare('txt')} disabled={busy}>Nur den Text als TXT</button>
  </div>
  {#if !hasAudio}<p class="small muted">Audio gibt es erst nach dem Umwandeln.</p>{/if}
  <div role="status">
    {#if busy}<p>Datei wird erstellt …</p>{/if}
    {#if file}
      <p class="small muted">{file.name} ({formatBytes(file.size)})</p>
      <div class="row">
        {#if canShare(file)}<button class="primary" onclick={share}>Teilen</button>{/if}
        <button class={canShare(file) ? '' : 'primary'} onclick={() => download(file!)}>Herunterladen</button>
      </div>
    {/if}
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button class="quiet" onclick={onclose}>Schließen</button>
</Dialog>

<style>
  .hint {
    padding: var(--s3) var(--s4);
    background: var(--accent-soft);
    border-radius: var(--r2);
  }
</style>
