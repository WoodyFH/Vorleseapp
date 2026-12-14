<script lang="ts">
  import Library from '@lucide/svelte/icons/library';
  import Plus from '@lucide/svelte/icons/plus';
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import { onMount } from 'svelte';
  import { importFile, importText } from '../import';
  import { bus } from '../lib/bus.svelte';
  import { playerState } from '../player/player.svelte';
  import { db, putDoc } from '../storage/db';
  import { job } from '../tts/render.svelte';
  import MiniPlayer from './MiniPlayer.svelte';
  import { pwa } from './pwa.svelte';
  import { go, href, route } from './router.svelte';
  import DocView from './views/DocView.svelte';
  import LibraryView from './views/LibraryView.svelte';
  import NewView from './views/NewView.svelte';
  import PlayerView from './views/PlayerView.svelte';
  import SettingsView from './views/SettingsView.svelte';

  let shareError = $state('');

  const nav = [
    { view: 'library', label: 'Bibliothek', icon: Library },
    { view: 'new', label: 'Neu', icon: Plus },
    { view: 'settings', label: 'Einstellungen', icon: SettingsIcon },
  ] as const;

  // Inhalte aus dem Teilen-Menü (Android) übernehmen
  onMount(async () => {
    const store = await db();
    const items = await store.getAll('inbox');
    if (!items.length) return;
    await store.clear('inbox');
    history.replaceState(null, '', import.meta.env.BASE_URL + location.hash);
    try {
      let last = '';
      for (const item of items) {
        const docs = item.files.length
          ? await Promise.all(item.files.map(importFile))
          : [importText([item.text, item.url].filter(Boolean).join('\n\n'), item.title)];
        for (const doc of docs) {
          await putDoc(doc);
          last = doc.id;
        }
      }
      bus.changed++;
      if (last) go('doc', last);
    } catch (error) {
      shareError = error instanceof Error ? error.message : String(error);
    }
  });
</script>

<a class="skip" href="#main" onclick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>Zum Inhalt</a>

<div class="shell">
  <nav aria-label="Hauptnavigation">
    <span class="brand">Vorleser</span>
    {#each nav as item (item.view)}
      <a href={href(item.view)} aria-current={route.view === item.view ? 'page' : undefined}>
        <item.icon size={22} strokeWidth={1.75} aria-hidden="true" />
        <span>{item.label}</span>
      </a>
    {/each}
  </nav>

  <main id="main" tabindex="-1">
    {#if pwa.update}
      <p class="notice row spread">
        <span>Eine neue Version ist bereit.</span>
        <button onclick={pwa.update}>Neu laden</button>
      </p>
    {/if}
    {#if shareError}<p class="notice error" role="alert">{shareError}</p>{/if}
    {#if job.running && !(route.view === 'doc' && route.id === job.docId)}
      <a class="notice job" href={href('doc', job.docId)}>
        <span class="row spread"
          ><span>„{job.title}“ wird umgewandelt</span><span class="num">{Math.round(job.progress * 100)} %</span></span
        >
        <span class="bar"><span style:transform="scaleX({job.progress})"></span></span>
      </a>
    {/if}

    {#if route.view === 'new'}
      <NewView />
    {:else if route.view === 'doc'}
      {#key route.id}<DocView id={route.id} />{/key}
    {:else if route.view === 'play'}
      {#key route.id}<PlayerView id={route.id} />{/key}
    {:else if route.view === 'settings'}
      <SettingsView />
    {:else}
      <LibraryView />
    {/if}
  </main>

  {#if playerState.docId && route.view !== 'play'}<MiniPlayer />{/if}
</div>

<style>
  .skip {
    position: absolute;
    left: -999px;
  }
  .skip:focus {
    left: var(--s4);
    top: var(--s4);
    z-index: 10;
    background: var(--surface);
    padding: var(--s2);
  }
  .shell {
    --nav: 64px;
    min-height: 100dvh;
    padding-bottom: calc(var(--nav) + var(--mini, 0px) + env(safe-area-inset-bottom));
  }
  .shell:has(:global(.mini)) {
    --mini: 72px;
  }
  main {
    max-width: 760px;
    margin: 0 auto;
    padding: calc(var(--s5) + env(safe-area-inset-top)) max(var(--s4), env(safe-area-inset-right)) var(--s7)
      max(var(--s4), env(safe-area-inset-left));
  }
  main:focus {
    outline: none;
  }
  nav {
    position: fixed;
    z-index: 3;
    inset: auto 0 0 0;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    height: calc(var(--nav) + env(safe-area-inset-bottom));
    padding-bottom: env(safe-area-inset-bottom);
    background: var(--surface);
    border-top: 1px solid var(--line);
  }
  .brand {
    display: none;
  }
  nav a {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--s1);
    color: var(--muted);
    text-decoration: none;
    font-size: 0.75rem;
  }
  nav a[aria-current='page'] {
    color: var(--accent);
    font-weight: 600;
  }
  .notice {
    display: grid;
    gap: var(--s2);
    padding: var(--s3) var(--s4);
    margin-bottom: var(--s5);
    border: 1px solid var(--line);
    border-radius: var(--r2);
    background: var(--surface);
  }
  p.notice.row {
    display: flex;
  }
  .job {
    text-decoration: none;
    color: inherit;
  }

  @media (min-width: 900px) {
    .shell {
      --side: 224px;
      padding-left: var(--side);
      padding-bottom: var(--mini, 0px);
    }
    nav {
      inset: 0 auto 0 0;
      width: var(--side);
      height: auto;
      display: flex;
      flex-direction: column;
      gap: var(--s1);
      padding: var(--s6) var(--s3);
      border-top: 0;
      border-right: 1px solid var(--line);
      background: var(--bg);
    }
    .brand {
      display: block;
      font-family: var(--serif);
      font-size: 1.25rem;
      font-weight: 600;
      padding: 0 var(--s3) var(--s5);
    }
    nav a {
      flex-direction: row;
      justify-content: flex-start;
      gap: var(--s3);
      min-height: 44px;
      padding: 0 var(--s3);
      border-radius: var(--r1);
      font-size: 1rem;
    }
    nav a:hover,
    nav a[aria-current='page'] {
      background: var(--sunken);
    }
    main {
      padding-top: var(--s7);
    }
  }
</style>
