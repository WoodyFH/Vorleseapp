<script lang="ts">
  import Trash from '@lucide/svelte/icons/trash-2';
  import { onDestroy } from 'svelte';
  import { DEFAULT_ABBREVIATIONS } from '../../cleaning/speech';
  import type { Lang, StoredVoice } from '../../lib/types';
  import { formatBytes } from '../../lib/util';
  import { isIOS, player } from '../../player/player.svelte';
  import { saveSettings, settings } from '../../storage/settings.svelte';
  import { connect, disconnect, setAudioSync, syncNow, syncState } from '../../sync/sync.svelte';
  import { db } from '../../storage/db';
  import { sample } from '../../tts/render.svelte';
  import { CATALOG, downloadVoice, type CatalogVoice, importVoice, installedVoices, removeVoice, requestPersistence, voiceName } from '../../tts/voices';

  let installed = $state<StoredVoice[]>([]);
  let progress = $state<Record<string, number>>({});
  let testing = $state('');
  let error = $state('');
  let persisted = $state(false);
  let usage = $state({ used: 0, quota: 0 });
  let abbrLang = $state<Lang>('de');
  let repo = $state('');
  let token = $state('');
  let connecting = $state(false);
  let syncError = $state('');

  const probe = new Audio();
  onDestroy(() => probe.pause());

  async function load() {
    installed = await installedVoices();
    persisted = await requestPersistence();
    const estimate = await navigator.storage?.estimate?.();
    // Selbst zählen, die Schätzung der Browser hinkt oft weit hinterher.
    const store = await db();
    let used = installed.reduce((n, v) => n + v.bytes, 0);
    for (const a of await store.getAll('audio')) used += a.mp3.size;
    usage = { used, quota: estimate?.quota ?? 0 };
  }
  void load();

  const all = $derived(
    (['de', 'en'] as const).map((lang) => ({
      lang,
      voices: [
        ...CATALOG.filter((v) => v.lang === lang),
        ...installed
          .filter((v) => v.lang === lang && !CATALOG.some((c) => c.id === v.id))
          .map((v): CatalogVoice => ({ id: v.id, lang, name: v.id, detail: 'Selbst importiert', megabytes: Math.round(v.bytes / 1e6), license: '' })),
      ],
    })),
  );
  const has = (id: string) => installed.some((v) => v.id === id);

  const message = (e: unknown) => (e instanceof Error && e.name !== 'TypeError' ? e.message : 'Keine Verbindung. Bist du online?');

  async function get(id: string) {
    error = '';
    progress[id] = 0;
    try {
      await downloadVoice(id, (r) => (progress[id] = r));
      await load();
    } catch (e) {
      error = message(e);
    }
    delete progress[id];
  }

  async function listen(id: string, lang: Lang) {
    error = '';
    testing = id;
    player.pause();
    // Sofort im Klick entsperren, sonst blockiert iOS das spätere Abspielen.
    probe.play().catch(() => {});
    try {
      const text = lang === 'de' ? 'So klingt diese Stimme, wenn sie dir einen Text vorliest.' : 'This is how this voice sounds when it reads to you.';
      URL.revokeObjectURL(probe.src);
      probe.src = URL.createObjectURL(await sample(id, text, settings.tempo, settings.speakerId));
      await probe.play();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    testing = '';
  }

  async function remove(id: string) {
    await removeVoice(id);
    await load();
  }

  async function add(input: HTMLInputElement) {
    error = '';
    try {
      await importVoice(Array.from(input.files ?? []));
      await load();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    input.value = '';
  }

  async function link() {
    connecting = true;
    syncError = '';
    try {
      await connect(repo, token);
      token = '';
    } catch (e) {
      syncError = message(e);
    }
    connecting = false;
  }
</script>

<div class="stack sections">
  <h1>Einstellungen</h1>

  <section class="stack">
    <h2>Darstellung</h2>
    <label class="field">
      Farbschema
      <select bind:value={settings.theme} onchange={saveSettings}>
        <option value="auto">Wie das System</option>
        <option value="light">Hell</option>
        <option value="dark">Dunkel</option>
      </select>
    </label>
  </section>

  <section class="stack">
    <h2>Stimmen</h2>
    <p class="muted small">Stimmen werden einmal von Hugging Face geladen und bleiben dann auf dem Gerät.</p>
    {#each all as group (group.lang)}
      <h3>{group.lang === 'de' ? 'Deutsch' : 'Englisch'}</h3>
      <ul class="list">
        {#each group.voices as v (v.id)}
          <li class="voice">
            <label class="check">
              <input
                type="radio"
                name="voice-{group.lang}"
                value={v.id}
                bind:group={settings.voices[group.lang]}
                onchange={saveSettings}
              />
              <span>
                <strong>{v.name}</strong>
                <span class="small muted block">{v.detail}, {v.megabytes} MB{v.license ? `, Lizenz ${v.license}` : ''}</span>
                {#if v.engine === 'kokoro'}
                  <span class="small muted block">
                    {isIOS ? 'Auf dem iPhone nicht möglich. Das Audio kommt per Abgleich vom Laptop.' : 'Rechnet deutlich länger als die anderen Stimmen. Am besten am Laptop, mit Netzteil und eingeschaltetem Bildschirm.'}
                  </span>
                {/if}
              </span>
            </label>
            <div class="row">
              {#if progress[v.id] !== undefined}
                <span class="small num" role="status">{Math.round(progress[v.id]! * 100)} %</span>
              {:else if has(v.id)}
                <button onclick={() => listen(v.id, group.lang)} disabled={!!testing}>{testing === v.id ? 'Lädt …' : 'Hörprobe'}</button>
                <button class="quiet icon" onclick={() => remove(v.id)} aria-label="{voiceName(v.id)} löschen"><Trash size={18} strokeWidth={1.75} /></button>
              {:else}
                <button onclick={() => get(v.id)} disabled={v.engine === 'kokoro' && isIOS}>Herunterladen</button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/each}
    <p class="small muted">Die ausgewählte Stimme gilt als Standard für ihre Sprache.</p>
    <div>
      <label class="button">
        Stimme aus Dateien importieren
        <input class="visually-hidden" type="file" multiple accept=".onnx,.json" onchange={(e) => add(e.currentTarget)} />
      </label>
      <p class="small muted">Wähle die .onnx und die .onnx.json zusammen aus. Das geht ganz ohne Internet.</p>
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </section>

  <section class="stack">
    <h2>Sprechen</h2>
    <p class="muted small">Gilt für neue Umwandlungen.</p>
    <label class="field">
      <span class="num">Sprechtempo {settings.tempo.toFixed(2).replace('.', ',')}</span>
      <input type="range" min="0.7" max="1.4" step="0.05" bind:value={settings.tempo} onchange={saveSettings} />
    </label>
    <label class="field">
      <span class="num">Pause zwischen Sätzen {settings.sentencePause.toFixed(1).replace('.', ',')} s</span>
      <input type="range" min="0" max="1.5" step="0.1" bind:value={settings.sentencePause} onchange={saveSettings} />
    </label>
    <label class="field">
      <span class="num">Pause zwischen Absätzen {settings.paragraphPause.toFixed(1).replace('.', ',')} s</span>
      <input type="range" min="0.2" max="3" step="0.1" bind:value={settings.paragraphPause} onchange={saveSettings} />
    </label>
    <label class="check">
      <input type="checkbox" bind:checked={settings.readYear} onchange={saveSettings} />
      <span>Jahreszahl bei Zitaten im Satz mitlesen</span>
    </label>
  </section>

  <section class="stack">
    <h2>Abkürzungen</h2>
    <label class="field">
      Sprache
      <select bind:value={abbrLang}>
        <option value="de">Deutsch</option>
        <option value="en">Englisch</option>
      </select>
    </label>
    <details>
      <summary>{settings.abbreviations[abbrLang].length} Einträge bearbeiten</summary>
      <div class="stack abbr">
        {#each settings.abbreviations[abbrLang] as entry, i (i)}
          <div class="pair">
            <input type="text" aria-label="Abkürzung" bind:value={entry[0]} onchange={saveSettings} />
            <input type="text" aria-label="Gesprochen als" bind:value={entry[1]} onchange={saveSettings} />
            <button
              class="quiet icon"
              aria-label="Eintrag {entry[0]} löschen"
              onclick={() => (settings.abbreviations[abbrLang].splice(i, 1), saveSettings())}><Trash size={18} strokeWidth={1.75} /></button
            >
          </div>
        {/each}
        <div class="row">
          <button onclick={() => settings.abbreviations[abbrLang].push(['', ''])}>Eintrag hinzufügen</button>
          <button
            class="quiet"
            onclick={() => ((settings.abbreviations[abbrLang] = structuredClone(DEFAULT_ABBREVIATIONS[abbrLang])), saveSettings())}
            >Liste zurücksetzen</button
          >
        </div>
      </div>
    </details>
  </section>

  <section class="stack">
    <h2>Abgleich zwischen Geräten</h2>
    <p class="muted small">
      Freiwillig. Texte, Hörpositionen und auf Wunsch das fertige Audio wandern in ein privates GitHub-Repo, das dir gehört. Sie verlassen dabei dein
      Gerät. Stimmen bleiben lokal.
    </p>
    {#if syncState.configured}
      <p>Verbunden mit <strong>{syncState.repo}</strong></p>
      <p class="small" class:error={syncState.error} role="status">{syncState.busy ? 'Wird abgeglichen …' : syncState.message}</p>
      <label class="check">
        <input type="checkbox" checked={syncState.audio} onchange={(e) => setAudioSync(e.currentTarget.checked)} />
        <span>Fertiges Audio mit abgleichen<span class="small muted block">Eine halbe Stunde Audio sind etwa 14 MB im Repo. Am Handy lohnt sich das nur im WLAN.</span></span>
      </label>
      <div class="row">
        <button onclick={syncNow} disabled={syncState.busy}>Jetzt abgleichen</button>
        <button class="quiet" onclick={disconnect}>Verbindung trennen</button>
      </div>
    {:else}
      <ol class="small steps">
        <li>Lege auf github.com ein <strong>privates</strong> Repo mit README an.</li>
        <li>
          Erstelle unter <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer"
            >Fine-grained tokens</a
          > einen Token nur für dieses Repo. Bei „Contents“ braucht er „Read and write“.
        </li>
        <li>Trage beides hier ein, auf jedem Gerät einmal.</li>
      </ol>
      <form class="stack" onsubmit={(e) => (e.preventDefault(), link())}>
        <label class="field">Repo <input type="text" bind:value={repo} placeholder="Name/Repo" autocapitalize="off" autocorrect="off" required /></label>
        <label class="field">Token <input type="password" bind:value={token} autocomplete="off" required /></label>
        <div><button disabled={connecting}>{connecting ? 'Verbindet …' : 'Verbinden'}</button></div>
      </form>
      {#if syncError}<p class="error" role="alert">{syncError}</p>{/if}
    {/if}
  </section>

  <section class="stack">
    <h2>Speicher</h2>
    <p class="num">
      Stimmen und Audio belegen {formatBytes(usage.used)}.{usage.quota ? ` Der Browser erlaubt etwa ${formatBytes(usage.quota)}.` : ''}
    </p>
    <p class="small muted">
      {persisted
        ? 'Der Browser behält die Daten dauerhaft.'
        : 'Der Browser darf die Daten bei Platzmangel löschen. Installiere die App, dann ist das unwahrscheinlicher.'}
    </p>
  </section>
</div>

<style>
  .sections {
    gap: var(--s7);
  }
  .voice {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: var(--s2);
  }
  .voice label {
    flex: 1 1 260px;
  }
  .block {
    display: block;
  }
  select {
    max-width: 320px;
  }
  summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
  }
  .abbr {
    gap: var(--s2);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1.6fr 44px;
    gap: var(--s2);
  }
  .steps {
    padding-left: var(--s5);
    margin: 0;
  }
  label.button:focus-within {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
</style>
