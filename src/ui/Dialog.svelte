<script lang="ts">
  import type { Snippet } from 'svelte';

  let { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } = $props();

  function open(node: HTMLDialogElement) {
    node.showModal();
    return () => node.close();
  }
</script>

<dialog {@attach open} aria-label={title} oncancel={(e) => (e.preventDefault(), onclose())}>
  <div class="stack">
    <h2>{title}</h2>
    {@render children()}
  </div>
</dialog>
