<script lang="ts">
  import Pencil from '@lucide/svelte/icons/pencil';
  import { effectiveText } from '../../cleaning/pipeline';
  import type { Block } from '../../lib/types';

  let { block, onchange }: { block: Block; onchange: () => void } = $props();

  let editing = $state(false);
  let draft = $state('');

  const reasons = { citation: 'Zitat', footnote: 'Fußnotenzeichen', url: 'Link' };

  /** Text in normale und entfernte Abschnitte zerlegen */
  const parts = $derived.by(() => {
    if (block.edited !== undefined) return [{ text: block.edited }];
    const out: { text: string; cut?: number }[] = [];
    let pos = 0;
    (block.cuts ?? []).forEach((cut, i) => {
      out.push({ text: block.text.slice(pos, cut.start) });
      out.push({ text: block.text.slice(cut.start, cut.end), cut: i });
      pos = cut.end;
    });
    out.push({ text: block.text.slice(pos) });
    return out.filter((p) => p.text);
  });

  function toggle(index: number) {
    const cut = block.cuts![index]!;
    cut.restored = !cut.restored;
    onchange();
  }

  function start() {
    draft = effectiveText(block);
    editing = true;
  }
  function save() {
    block.edited = draft.trim();
    editing = false;
    onchange();
  }
  function reset() {
    delete block.edited;
    editing = false;
    onchange();
  }
</script>

{#if editing}
  <form class="stack" onsubmit={(e) => (e.preventDefault(), save())}>
    <label>
      <span class="visually-hidden">Absatz bearbeiten</span>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea rows={Math.min(14, Math.ceil(draft.length / 60) + 1)} bind:value={draft} autofocus></textarea>
    </label>
    <div class="row">
      <button class="primary">Übernehmen</button>
      <button type="button" class="quiet" onclick={() => (editing = false)}>Abbrechen</button>
      {#if block.edited !== undefined}<button type="button" class="quiet" onclick={reset}>Original zurückholen</button>{/if}
    </div>
  </form>
{:else}
  <div class="para" class:heading={block.kind === 'heading'}>
    <p>
      {#each parts as part, i (i)}{#if part.cut === undefined}{part.text}{:else}{@const cut = block.cuts![part.cut]!}<button
            class="cut"
            class:restored={cut.restored}
            aria-pressed={!!cut.restored}
            title="{reasons[cut.reason]}. Antippen, um es {cut.restored ? 'wegzulassen' : 'mitzulesen'}."
            onclick={() => toggle(part.cut!)}>{part.text}</button
          >{/if}{:else}<span class="muted">Leer</span>{/each}
    </p>
    <button class="quiet icon edit" onclick={start} aria-label="Absatz bearbeiten">
      <Pencil size={16} strokeWidth={1.75} />
    </button>
  </div>
{/if}

<style>
  .para {
    display: flex;
    gap: var(--s2);
    align-items: flex-start;
  }
  p {
    flex: 1;
    min-width: 0;
    font-family: var(--serif);
    font-size: 1.0625rem;
    line-height: 1.6;
    max-width: 65ch;
  }
  .heading p {
    font-weight: 600;
  }
  .edit {
    color: var(--muted);
  }
  .cut {
    display: inline;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: var(--sunken);
    color: var(--muted);
    font-weight: 400;
    text-decoration: line-through;
    text-align: left;
    white-space: pre-wrap;
  }
  .cut.restored {
    background: var(--accent-soft);
    color: inherit;
    text-decoration: none;
  }
  .cut:active {
    transform: none;
  }
</style>
