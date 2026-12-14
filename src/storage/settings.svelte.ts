/** Einstellungen als reaktiver Zustand, dauerhaft in IndexedDB. */
import { DEFAULT_ABBREVIATIONS, type Abbreviation } from '../cleaning/speech';
import type { Lang } from '../lib/types';
import { kvGet, kvSet } from './db';

export interface Settings {
  theme: 'auto' | 'light' | 'dark';
  voices: Record<Lang, string>;
  speakerId: number;
  tempo: number;
  sentencePause: number;
  paragraphPause: number;
  readYear: boolean;
  abbreviations: Record<Lang, Abbreviation[]>;
  rate: number;
  followText: boolean;
}

export const settings: Settings = $state({
  theme: 'auto',
  voices: { de: 'de_DE-thorsten-medium', en: 'en_US-lessac-medium' },
  // „neutral“ bei Thorsten emotional, andere Stimmen haben nur einen Sprecher
  speakerId: 4,
  tempo: 1,
  sentencePause: 0.3,
  paragraphPause: 0.8,
  readYear: true,
  abbreviations: structuredClone(DEFAULT_ABBREVIATIONS),
  rate: 1,
  followText: true,
});

export async function loadSettings() {
  Object.assign(settings, await kvGet<Partial<Settings>>('settings', {}));
  applyTheme();
}

export async function saveSettings() {
  applyTheme();
  await kvSet('settings', $state.snapshot(settings));
}

export function applyTheme() {
  const root = document.documentElement;
  if (settings.theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = settings.theme;
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#141617' : '#fafaf8');
}
