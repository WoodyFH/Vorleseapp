<script lang="ts">
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import RotateCw from '@lucide/svelte/icons/rotate-cw';
  import SkipBack from '@lucide/svelte/icons/skip-back';
  import SkipForward from '@lucide/svelte/icons/skip-forward';
  import type { Doc } from '../../lib/types';
  import { formatDuration } from '../../lib/util';
  import { player, playerState } from '../../player/player.svelte';
  import { getDoc } from '../../storage/db';
  import { saveSettings, settings } from '../../storage/settings.svelte';
  import { job } from '../../tts/render.svelte';
  import ExportDialog from '../ExportDialog.svelte';
  import { href } from '../router.svelte';

  let { id }: { id: string } = $props();

  let doc = $state<Doc | null>(null);
  let loading = $state(true);
  let exporting = $state(false);
  let sleep = $state(0);
  let text = $state<HTMLElement>();

  $effect(() => {
    void (async () => {
      doc = (await getDoc(id)) ?? null;
      await player.load(id);
      loading = false;
    })();
  });

  const chapter = $derived(playerState.chapters[playerState.chapter]);

  // Dem vorgelesenen Satz folgen
  $effect(() => {
    void playerState.sentence;
    void playerState.chapter;
    if (!settings.followText || !playerState.playing) return;
    const current = text?.querySelector('[aria-current="true"]');
    current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });

  const rates = [0.75, 1, 1.1, 1.25, 1.4, 1.5, 1.75, 2, 2.25, 2.5];

  function key(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, select, textarea, button, a, dialog')) return;
    if (e.key === ' ') (e.preventDefault(), player.toggle());
    else if (e.key === 'ArrowLeft') player.skip(-15);
    else if (e.key === 'ArrowRight') player.skip(30);
  }
</script>

<svelte:window onkeydown={key} />

{#if loading}
  <p class="muted" role="status">Wird geladen …</p>
{:else if playerState.docId !== id}
  <div class="stack">
    <p>Für diesen Text gibt es auf diesem Gerät noch kein Audio.</p>
    <div><a class="button primary" href={href('doc', id)}>Text umwandeln</a></div>
  </div>
{:else}
  <div class="stack">
    <header class="stack">
      <h1>{playerState.title}</h1>
      <label class="field">
        <span class="visually-hidden">Kapitel</span>
        <select value={playerState.chapter} onchange={(e) => player.chapter(Number(e.currentTarget.value))}>
          {#each playerState.chapters as c, i (c.id)}
            <option value={i}>{c.title} ({formatDuration(c.duration)})</option>
          {/each}
        </select>
      </label>
      {#if job.running && job.docId === id}
        <p class="small muted" role="status">Weitere Kapitel werden noch umgewandelt. Lass den Bildschirm dafür an.</p>
      {/if}
      <div class="row">
        <label class="check">
          <input type="checkbox" bind:checked={settings.followText} onchange={saveSettings} />
          <span>Text mitlesen</span>
        </label>
        <a class="button quiet" href={href('doc', id)}>Text prüfen</a>
        {#if doc}<button class="quiet" onclick={() => (exporting = true)}>Ganzen Text speichern</button>{/if}
      </div>
    </header>

    {#if settings.followText && chapter}
      <div class="text" bind:this={text}>
        {#each chapter.sentences as s, i (i)}
          {#if i && chapter.sentences[i - 1]!.blockId !== s.blockId}<span class="gap"></span>{/if}
          <button class="sentence" aria-current={i === playerState.sentence} onclick={() => player.sentence(playerState.chapter, i)}>
            {s.text}
          </button>{' '}
        {/each}
      </div>
    {/if}
  </div>

  <div class="controls">
    <div class="inner">
      <label>
        <span class="visually-hidden">Position</span>
        <input
          type="range"
          min="0"
          max={playerState.duration}
          step="1"
          value={playerState.time}
          oninput={(e) => player.seek(Number(e.currentTarget.value))}
          aria-valuetext="{formatDuration(playerState.time)} von {formatDuration(playerState.duration)}"
        />
      </label>
      <p class="times small muted num">
        <span>{formatDuration(playerState.time)}</span>
        <span>{formatDuration(playerState.duration)}</span>
      </p>
      <div class="buttons">
        <button class="quiet icon" onclick={() => player.previousChapter()} aria-label="Kapitel zurück"><SkipBack size={22} strokeWidth={1.75} /></button>
        <button class="quiet icon jump" onclick={() => player.skip(-15)} aria-label="15 Sekunden zurück"
          ><RotateCcw size={24} strokeWidth={1.75} /><span>15</span></button
        >
        <button class="primary play" onclick={player.toggle} aria-label={playerState.playing ? 'Pause' : 'Abspielen'}>
          {#if playerState.playing}<Pause size={28} strokeWidth={1.75} />{:else}<Play size={28} strokeWidth={1.75} />{/if}
        </button>
        <button class="quiet icon jump" onclick={() => player.skip(30)} aria-label="30 Sekunden vor"
          ><RotateCw size={24} strokeWidth={1.75} /><span>30</span></button
        >
        <button class="quiet icon" onclick={() => player.nextChapter()} aria-label="Kapitel vor"><SkipForward size={22} strokeWidth={1.75} /></button>
      </div>
      <div class="options">
        <label>
          <span class="visually-hidden">Wiedergabetempo</span>
          <select value={settings.rate} onchange={(e) => player.setRate(Number(e.currentTarget.value))}>
            {#each rates as r (r)}<option value={r}>{String(r).replace('.', ',')}-fach</option>{/each}
          </select>
        </label>
        <label>
          <span class="visually-hidden">Schlaftimer</span>
          <select bind:value={sleep} onchange={() => player.setSleep(sleep)}>
            <option value={0}>Schlaftimer aus</option>
            {#each [5, 15, 30, 45, 60] as m (m)}
              <option value={m}>{sleep === m && playerState.sleep ? `Stopp in ${formatDuration(playerState.sleep)}` : `${m} Minuten`}</option>
            {/each}
          </select>
        </label>
      </div>
    </div>
  </div>
  {#if exporting && doc}<ExportDialog {doc} onclose={() => (exporting = false)} />{/if}
{/if}

<style>
  h1 {
    font-size: 1.5rem;
  }
  .text {
    font-family: var(--serif);
    font-size: 1.1875rem;
    line-height: 1.7;
    max-width: 65ch;
    padding-bottom: 240px;
    border-top: 1px solid var(--line);
    padding-top: var(--s5);
  }
  .sentence {
    display: inline;
    min-height: 0;
    padding: 2px 0;
    border: 0;
    border-radius: 3px;
    font-weight: 400;
    text-align: left;
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }
  .sentence:active {
    transform: none;
  }
  .sentence[aria-current='true'] {
    background: var(--accent-soft);
  }
  .gap {
    display: block;
    height: var(--s4);
  }
  .controls {
    position: fixed;
    z-index: 2;
    left: 0;
    right: 0;
    bottom: calc(64px + env(safe-area-inset-bottom));
    background: var(--surface);
    border-top: 1px solid var(--line);
  }
  .inner {
    max-width: 760px;
    margin: 0 auto;
    padding: var(--s2) var(--s4) var(--s3);
  }
  .times {
    display: flex;
    justify-content: space-between;
  }
  .buttons {
    display: flex;
    justify-content: space-between;
    align-items: center;
    max-width: 380px;
    margin: 0 auto var(--s2);
  }
  .play {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    padding: 0;
  }
  .jump {
    flex-direction: column;
    gap: 0;
    min-width: 48px;
  }
  .jump span {
    font-size: 0.6875rem;
    line-height: 1;
  }
  .options {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s2);
    max-width: 380px;
    margin: 0 auto;
  }
  @media (min-width: 900px) {
    .controls {
      left: 224px;
      bottom: 0;
    }
  }
  @media (max-height: 500px) {
    .options,
    .times {
      display: none;
    }
  }
</style>
