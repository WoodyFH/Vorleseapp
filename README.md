# Vorleser

Eine App für den Browser, die wissenschaftliche Paper und andere Texte vorliest, auf Deutsch oder Englisch. Gedacht ist sie zum Hören unterwegs. Zitate, Bildunterschriften, Tabellen, Fußnoten und das Literaturverzeichnis lässt sie weg.

Die App läuft unter **https://woodyfh.github.io/Vorleseapp/**

## Was lokal bleibt

Textauszug, Bereinigung, Sprachsynthese und MP3-Erzeugung laufen im Browser auf deinem Gerät. Es gibt keinen eigenen Server, keine KI-API, keine Statistik und keine Skripte von fremden Seiten.

Ins Netz geht die App nur für zwei Dinge.

1. Der einmalige Download einer Stimme von Hugging Face (`rhasspy/piper-voices` und für die Kokoro-Stimme `Godelaune/Kokoro-82M-ONNX-German-Martin`). Hugging Face leitet dabei auf `*.hf.co` um.
2. Der freiwillige Abgleich mit einem privaten GitHub-Repo, falls du ihn einrichtest.

Die Content-Security-Policy erlaubt keine anderen Ziele.

## Bedienung

1. Unter **Neu** Text einfügen oder eine PDF, DOCX, TXT oder MD wählen. Zeilen mit `#` werden zu Kapiteln.
2. In der Kontrollansicht den Text prüfen. Durchgestrichene Zitate holst du durch Antippen zurück. Weggelassene Absätze lassen sich wieder mitlesen, Kapitel abwählen, Absätze bearbeiten.
3. Stimme und Tempo wählen und **Umwandeln**. Nach dem ersten fertigen Kapitel kannst du schon zuhören.
4. Unter **Ganzen Text speichern** gibt es alles als eine MP3, ein ZIP mit einer MP3 je Kapitel, WAV oder den bereinigten Text. Auf dem iPhone wählst du danach „Teilen“ und „In Dateien sichern“.

Lass den Bildschirm an, solange umgewandelt wird. Das Abspielen danach funktioniert auch bei gesperrtem Gerät.

## Installieren

**Windows (Chrome oder Edge)** Seite öffnen und in der Adresszeile auf das Installationssymbol klicken. Firefox kann keine Web-Apps installieren, die App läuft dort im normalen Tab.

**Android (Chrome)** Seite öffnen, Menü mit den drei Punkten, „App installieren“. Danach taucht Vorleser auch im Teilen-Menü anderer Apps auf.

**iPhone und iPad (Safari)** Seite öffnen, Teilen-Symbol, „Zum Home-Bildschirm“. Bitte mach das, sonst kann iOS die gespeicherten Daten nach einigen Tagen ohne Besuch löschen. Die installierte App hat einen eigenen Speicher, lade Stimmen also erst dort.

## Natürlichere Stimme mit Kokoro

Neben den Piper-Stimmen gibt es **Martin (Kokoro)**, ein deutsches Modell mit deutlich natürlicherem Klang. Der Preis ist die Rechenzeit. Gemessen auf einem Laptop mit acht Kernen dauert die Umwandlung das Zwei- bis Dreifache der Spieldauer, ein Text von 30 Minuten braucht also etwa eine Stunde bis anderthalb. Das Modell ist 327 MB groß und braucht beim Rechnen gut 1 GB Arbeitsspeicher. Auf dem iPhone ist es deshalb gesperrt.

Der Weg für unterwegs ist daher so. Am Laptop mit Martin umwandeln, das Audio über den Abgleich aufs Handy holen und dort hören. Texte und Audio müssen dafür in beiden Geräten im selben Repo-Abgleich hängen (siehe unten).

## Abgleich zwischen Laptop und Handy

Texte, Kapitelauswahl, Hörpositionen und auf Wunsch das fertige Audio lassen sich über ein eigenes GitHub-Repo abgleichen. Stimmen werden nicht übertragen. Audio wandert kapitelweise als MP3 ins Repo und wird nur übernommen, wenn es zum aktuellen Text passt. Eine halbe Stunde Audio sind etwa 14 MB. Jede neue Fassung bleibt im Verlauf des Repos erhalten, das Repo wächst also mit. Den Audio-Abgleich schaltest du in den Einstellungen ab.

1. Ein **privates** Repo mit README anlegen. In öffentliche Repos schreibt die App nicht.
2. Unter [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new) einen Token nur für dieses Repo erstellen, mit „Contents“ auf „Read and write“.
3. Repo und Token auf jedem Gerät unter **Einstellungen** eintragen.

Abgeglichen wird beim Öffnen, nach Änderungen und beim Pausieren. Haben zwei Geräte denselben Text geändert, gewinnt die neuere Änderung.

Der Token liegt unverschlüsselt im Speicher des Browsers. Alle Seiten unter `woodyfh.github.io` teilen sich diesen Speicher. Veröffentliche dort also nichts, dem du nicht traust, und beschränke den Token auf das eine Repo.

## Lokal entwickeln

Du brauchst Node.js 24.

```sh
npm ci
npm run dev       # Entwicklungsserver
npm test          # Tests, inklusive Test-PDFs
npm run check     # Typprüfung
npm run build     # Ergebnis in dist/
npm run preview   # fertigen Build mit Service Worker ansehen
```

Eigene PDFs zum Prüfen der Bereinigung beschreibt [test-fixtures/README.md](test-fixtures/README.md).

## Veröffentlichen

Jeder Push auf `main` startet `.github/workflows/deploy.yml`. Der Ablauf prüft, testet, baut und veröffentlicht auf GitHub Pages. Einmalig muss unter **Settings → Pages** als Quelle „GitHub Actions“ eingestellt sein. Der Basispfad ergibt sich aus dem Repo-Namen (`BASE_PATH`).

## Aufbau

| Ordner | Inhalt |
|---|---|
| `src/import` | Text, PDF, DOCX |
| `src/cleaning` | einzelne Bereinigungsschritte, Sprachnormalisierung, Satzzerlegung |
| `src/tts` | Web Worker, Phonemizer, Inferenz, Stimmen |
| `src/audio` | MP3, WAV, ID3, Export |
| `src/storage` | IndexedDB und Einstellungen |
| `src/sync` | Abgleich über GitHub |
| `src/player`, `src/ui` | Wiedergabe und Oberfläche |

Zwei Entscheidungen weichen vom ersten Entwurf ab.

- **Eigene Piper-Anbindung** statt eines fertigen Pakets. Die verfügbaren Pakete laden Dateien von CDNs oder werden kaum gepflegt.
- **onnxruntime-web 1.18.0** mit einem Thread. Neuere Versionen gibt es nur als Build für mehrere Threads, der auf iOS Berichten zufolge am Speicher scheitert.

## Bekannte Einschränkungen

- Die Bereinigung arbeitet mit Regeln. Ungewöhnliche Layouts, Tabellen ohne klare Spalten oder Formeln im Fließtext rutschen manchmal durch. Dafür gibt es die Kontrollansicht.
- Gescannte PDFs ohne Textebene kann die App nicht lesen.
- iOS hält JavaScript im Hintergrund an. Umwandeln geht deshalb nur bei geöffneter App und eingeschaltetem Bildschirm.
- Der Sperrbildschirm von iOS zeigt entweder Sekundensprünge oder Kapiteltasten. Die App nutzt dort 15 Sekunden zurück und 30 vor.
- Stimmen in hoher Qualität rechnen deutlich länger und brauchen mehr Speicher. Auf dem Handy sind die mittleren die bessere Wahl.
- Kokoro läuft nur mit einem Thread. Mehrere Threads scheitern an der Sicherheitsrichtlinie der App, und die kleine, komprimierte Fassung des Modells war im Browser nicht schneller.
- Ich habe die Kokoro-Stimme technisch geprüft (Ausgabe, Dauer, Pegel), aber nicht angehört. Ob dir der Klang gefällt, hörst du selbst am besten.
- Das Teilen-Menü (Web Share Target) gibt es nur auf Android.

## Stimmen und ihre Lizenzen

Die App liefert keine Stimmen mit. Beim Weitergeben erzeugter Audiodateien gilt die Lizenz der Stimme.

| Stimme | Lizenz |
|---|---|
| Thorsten (mittel, hoch, emotional), Kerstin | CC0 |
| Martin (Kokoro) | Apache-2.0 |
| Lessac | [Blizzard 2013, nur Forschung](https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/license.html) |
| Ryan | CC BY-NC-SA 4.0 (nicht kommerziell) |
| Alba | CC BY 4.0 |
| Cori | Public Domain |

## Lizenz

Vorleser steht unter der [GPL-3.0](LICENSE), weil espeak-ng und Piper unter der GPL stehen.

### In der App enthaltene Bibliotheken

| Bibliothek | Zweck | Lizenz |
|---|---|---|
| [espeak-phonemizer](https://github.com/bernardoviotti/espeak-phonemizer) 0.2.0 mit [eSpeak NG](https://github.com/espeak-ng/espeak-ng) | Phoneme | GPL-3.0 |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Vokabular, Architektur) mit den deutschen Feinabstimmungen von [kikiri-tts](https://github.com/semidark/kikiri-tts) und der ONNX-Fassung von [Godelaune](https://huggingface.co/Godelaune/Kokoro-82M-ONNX-German-Martin) | Stimme Martin | Apache-2.0 |
| [onnxruntime-web](https://github.com/microsoft/onnxruntime) 1.18.0 (mit protobufjs, flatbuffers, long, guid-typescript, platform) | Inferenz | MIT (Abhängigkeiten BSD-3-Clause, Apache-2.0, ISC, MIT) |
| [pdf.js](https://github.com/mozilla/pdf.js) | PDF | Apache-2.0 |
| [mammoth](https://github.com/mwilliamson/mammoth.js) (mit JSZip, pako, xmlbuilder, underscore, @xmldom/xmldom und weiteren) | DOCX | BSD-2-Clause (Abhängigkeiten MIT, BSD, Zlib) |
| [@breezystack/lamejs](https://github.com/shijinyu/lamejs) | MP3 | LGPL-3.0 |
| [Svelte](https://svelte.dev) | Oberfläche | MIT |
| [idb](https://github.com/jakearchibald/idb) | IndexedDB | ISC |
| [fflate](https://github.com/101arrowz/fflate) | ZIP | MIT |
| [Lucide](https://lucide.dev) | Icons | ISC |
| [Source Serif 4](https://github.com/adobe-fonts/source-serif) über Fontsource | Schrift | OFL-1.1 |
| [Workbox](https://github.com/GoogleChrome/workbox) | Service Worker | MIT |

[Piper](https://github.com/OHF-Voice/piper1-gpl) (GPL-3.0) war Vorlage für die Umwandlung von Phonemen in Modell-Eingaben.

### Nur zum Bauen und Testen

Vite (MIT), vite-plugin-pwa (MIT), TypeScript (Apache-2.0), Vitest (MIT), svelte-check (MIT), happy-dom (MIT), sharp (Apache-2.0).
