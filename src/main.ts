import '@fontsource-variable/source-serif-4/wght.css';
import './app.css';
import { mount } from 'svelte';
import { setPauseHandler, player } from './player/player.svelte';
import { loadSettings } from './storage/settings.svelte';
import { loadSyncConfig, scheduleSync, syncNow } from './sync/sync.svelte';
import { renderHooks } from './tts/render.svelte';
import { requestPersistence } from './tts/voices';
import App from './ui/App.svelte';
import { pwa } from './ui/pwa.svelte';

await loadSettings();
await loadSyncConfig();
mount(App, { target: document.getElementById('app')! });

void requestPersistence();
setPauseHandler(() => scheduleSync(1000));
// Fertiges Audio gleich aufs andere Gerät, aber nicht nach jedem Kapitel einzeln.
renderHooks.chapterDone = () => scheduleSync(20_000);
void syncNow().then(() => player.restore());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void syncNow().then(() => player.restore());
  else scheduleSync(0);
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const controlled = !!navigator.serviceWorker.controller;
  const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  const offer = (worker: ServiceWorker | null) => {
    if (worker && controlled) pwa.update = () => worker.postMessage('update');
  };
  offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => worker.state === 'installed' && offer(worker));
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => controlled && location.reload());
  void navigator.serviceWorker.ready.then(() => (pwa.offlineReady = true));
}
