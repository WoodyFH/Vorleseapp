# Eigene Test-PDFs

So prüfst du, was die Bereinigung aus deinen Papern macht.

1. Lege PDFs in den Ordner `test-fixtures/private/`. Er steht in `.gitignore`, deine Dateien landen also nicht im öffentlichen Repo.
2. Starte im Projektordner `npm test`.
3. Neben jeder PDF liegt danach eine Datei `…pdf.report.txt`. Oben steht der Text, den die App vorlesen würde, nach Kapiteln sortiert. Unten steht alles Weggelassene mit Grund.

`beispiel.pdf` ist ein selbst geschriebenes Mini-Paper (erzeugt mit `node scripts/sample-pdf.mjs`) und wird bei jedem Testlauf mitgeprüft.

Findest du einen Fehler, kopiere die betroffene Stelle in einen Test in `tests/`. Dann lässt sich die Regel gezielt nachbessern.
