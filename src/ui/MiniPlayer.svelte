<script lang="ts">
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import { player, playerState } from '../player/player.svelte';
  import { href } from './router.svelte';
</script>

<div class="mini">
  <div class="bar"><span style:transform="scaleX({playerState.duration ? playerState.time / playerState.duration : 0})"></span></div>
  <div class="inner">
    <a href={href('play', playerState.docId)}>
      <strong>{playerState.title}</strong>
      <span class="small muted">{playerState.chapters[playerState.chapter]?.title ?? ''}</span>
    </a>
    <button class="icon" onclick={player.toggle} aria-label={playerState.playing ? 'Pause' : 'Abspielen'}>
      {#if playerState.playing}<Pause size={22} strokeWidth={1.75} />{:else}<Play size={22} strokeWidth={1.75} />{/if}
    </button>
  </div>
</div>

<style>
  .mini {
    position: fixed;
    z-index: 2;
    left: 0;
    right: 0;
    bottom: calc(64px + env(safe-area-inset-bottom));
    height: 72px;
    background: var(--surface);
    border-top: 1px solid var(--line);
  }
  .bar {
    border-radius: 0;
    height: 2px;
  }
  .inner {
    display: flex;
    align-items: center;
    gap: var(--s3);
    height: 70px;
    padding: 0 var(--s4);
    max-width: 760px;
    margin: 0 auto;
  }
  a {
    flex: 1;
    min-width: 0;
    display: grid;
    text-decoration: none;
    color: inherit;
  }
  strong,
  a span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  @media (min-width: 900px) {
    .mini {
      left: 224px;
      bottom: 0;
    }
  }
</style>
