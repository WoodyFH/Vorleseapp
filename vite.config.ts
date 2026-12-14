import { svelte } from '@sveltejs/vite-plugin-svelte';
import { copyFileSync, mkdirSync } from 'node:fs';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

/** GitHub Pages liefert die App unter /<Repo>/ aus. */
const base = process.env.BASE_PATH ?? '/Vorleseapp/';

/**
 * Einzige erlaubte Ziele sind die eigene App, Hugging Face (samt Download-Server *.hf.co)
 * für Stimmen und die GitHub-API für den freiwilligen Abgleich.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "worker-src 'self' blob:",
  "connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co https://api.github.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/** WASM-Dateien aus den Paketen nach public/ kopieren, damit nichts von außen geladen wird. */
function copyRuntime(): Plugin {
  const files = [
    ['node_modules/onnxruntime-web/dist/ort-wasm-simd.wasm', 'public/ort/ort-wasm-simd.wasm'],
    ['node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', 'public/espeak/espeak-ng.wasm'],
    ['node_modules/espeak-phonemizer/dist/data/manifest.json', 'public/espeak/manifest.json'],
    ['node_modules/espeak-phonemizer/dist/data/data.data', 'public/espeak/data.data'],
  ] as const;
  return {
    name: 'copy-runtime',
    buildStart() {
      mkdirSync('public/ort', { recursive: true });
      mkdirSync('public/espeak', { recursive: true });
      for (const [from, to] of files) copyFileSync(from, to);
    },
  };
}

/** CSP nur im fertigen Build, der Entwicklungsserver braucht Inline-Skripte. */
function csp(): Plugin {
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    ],
  };
}

export default defineConfig({
  base,
  define: { __CSP__: JSON.stringify(CSP) },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
  plugins: [
    copyRuntime(),
    csp(),
    svelte(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,mjs,css,html,wasm,data,json,woff2,png,svg,webmanifest}'],
        globIgnores: ['**/*-cyrillic*', '**/*-greek*', '**/*-vietnamese*'],
        maximumFileSizeToCacheInBytes: 30 * 1024 * 1024,
      },
      manifest: {
        id: base,
        name: 'Vorleser',
        short_name: 'Vorleser',
        description: 'Liest wissenschaftliche Texte vor. Alles bleibt auf deinem Gerät.',
        lang: 'de',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#fafaf8',
        theme_color: '#fafaf8',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        share_target: {
          action: `${base}share-target`,
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [
              {
                name: 'file',
                accept: [
                  'application/pdf',
                  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                  'text/plain',
                  'text/markdown',
                  '.pdf',
                  '.docx',
                  '.txt',
                  '.md',
                ],
              },
            ],
          },
        },
      },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'] },
});
