/// <reference lib="webworker" />
/** Service Worker: App offline bereitstellen, Worker absichern, geteilte Inhalte annehmen. */
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { db } from './storage/db';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };
declare const __CSP__: string;

const base = new URL(self.registration.scope).pathname;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Android „Teilen“: Inhalt ablegen und die App öffnen.
  if (request.method === 'POST' && url.pathname === `${base}share-target`) {
    event.respondWith(receiveShare(request));
    return;
  }

  // Web Worker erben die Richtlinie der Seite nicht, sie brauchen eigene Header.
  if (request.destination === 'worker') {
    event.respondWith(
      (async () => {
        const response = (await matchPrecache(url.pathname)) ?? (await fetch(request));
        const headers = new Headers(response.headers);
        headers.set('Content-Security-Policy', __CSP__);
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      })(),
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => (await matchPrecache(`${base}index.html`)) ?? fetch(request))());
  }
});

async function receiveShare(request: Request): Promise<Response> {
  const form = await request.formData();
  const field = (name: string) => String(form.get(name) ?? '');
  await (await db()).add('inbox', {
    title: field('title'),
    text: field('text'),
    url: field('url'),
    files: form.getAll('file').filter((f): f is File => f instanceof File),
  });
  return Response.redirect(`${base}?shared=1`, 303);
}

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

self.addEventListener('message', (event) => {
  if (event.data === 'update') void self.skipWaiting();
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
