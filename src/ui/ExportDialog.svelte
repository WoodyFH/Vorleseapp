<script lang="ts">
  import { canShare, download, mp3File, txtFile, wavFile, zipFile } from '../audio/export';
  import type { Doc } from '../lib/types';
  import { formatBytes } from '../lib/util';
  import { audioFor } from '../storage/db';
  import Dialog from './Dialog.svelte';

  let { doc, onclose }: { doc: Doc; onclose: () => void } = $props();

  let file = $state<File | null>(null);
  let busy = $state(false);
  let error = $state('');
  let hasAudio = $state(false);

  $effect(() => {
    void audioFor(doc.id).then((list) => (hasAudio = list.length > 0));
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

<Dialog title="Exportieren" {onclose}>
  <div class="stack">
    <button onclick={() => prepare('mp3')} disabled={busy || !hasAudio}>Eine MP3-Datei</button>
    <button onclick={() => prepare('zip')} disabled={busy || !hasAudio}>MP3 je Kapitel als ZIP</button>
    <button onclick={() => prepare('wav')} disabled={busy || !hasAudio}>WAV-Datei</button>
    <button onclick={() => prepare('txt')} disabled={busy}>Bereinigter Text als TXT</button>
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
