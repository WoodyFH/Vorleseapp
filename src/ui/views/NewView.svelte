<script lang="ts">
  import FileUp from '@lucide/svelte/icons/file-up';
  import { importFile, importText } from '../../import';
  import { bus } from '../../lib/bus.svelte';
  import type { Doc } from '../../lib/types';
  import { putDoc } from '../../storage/db';
  import { scheduleSync } from '../../sync/sync.svelte';
  import { go } from '../router.svelte';

  let title = $state('');
  let text = $state('');
  let busy = $state('');
  let error = $state('');
  let dragging = $state(false);

  async function add(make: () => Doc | Promise<Doc>, label: string) {
    busy = label;
    error = '';
    try {
      // Kurz warten, damit die Meldung sichtbar wird, bevor gerechnet wird.
      await new Promise((resolve) => setTimeout(resolve, 30));
      const doc = await make();
      await putDoc(doc);
      bus.changed++;
      scheduleSync();
      go('doc', doc.id);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    busy = '';
  }

  function files(list: FileList | null | undefined) {
    const file = list?.[0];
    if (file) void add(() => importFile(file), `${file.name} wird gelesen …`);
  }
</script>

<svelte:window
  ondragover={(e) => (e.preventDefault(), (dragging = true))}
  ondragleave={(e) => !e.relatedTarget && (dragging = false)}
  ondrop={(e) => (e.preventDefault(), (dragging = false), files(e.dataTransfer?.files))}
/>

<div class="stack" class:dragging>
  <h1>Neuer Text</h1>

  <form class="stack" onsubmit={(e) => (e.preventDefault(), add(() => importText(text, title), 'Text wird bereinigt …'))}>
    <label class="field">
      Titel (freiwillig)
      <input type="text" bind:value={title} />
    </label>
    <label class="field">
      Text
      <textarea rows="12" bind:value={text} placeholder="Text hier einfügen. Zeilen mit # werden zu Kapiteln."></textarea>
    </label>
    <div><button class="primary" disabled={!text.trim() || !!busy}>Text prüfen</button></div>
  </form>

  <div class="drop">
    <FileUp size={24} strokeWidth={1.75} aria-hidden="true" />
    <p>Oder eine Datei hierher ziehen. PDF, DOCX, TXT und MD gehen.</p>
    <label class="button">
      Datei wählen
      <input
        class="visually-hidden"
        type="file"
        accept=".pdf,.docx,.txt,.md,.markdown,application/pdf,text/plain"
        onchange={(e) => (files(e.currentTarget.files), (e.currentTarget.value = ''))}
      />
    </label>
  </div>

  <div role="status">
    {#if busy}<p>{busy}</p>{/if}
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  textarea {
    font-family: var(--serif);
    font-size: 1.0625rem;
  }
  .drop {
    display: grid;
    justify-items: start;
    gap: var(--s3);
    padding: var(--s5);
    border: 1px dashed var(--line-strong);
    border-radius: var(--r2);
  }
  .dragging .drop {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  label.button:focus-within {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
</style>
