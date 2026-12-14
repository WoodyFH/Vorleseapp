/**
 * Liest jede PDF in test-fixtures/ (auch in private/) wie die App und schreibt
 * daneben einen Bericht mit dem vorzulesenden Text und allem Weggelassenen.
 */
// @vitest-environment node
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { chapters, cleanBlocks, effectiveText } from '../src/cleaning/pipeline';
import { extractPages } from '../src/import/pdf-extract';
import { analyzePages } from '../src/import/pdf-layout';

const folders = ['test-fixtures', 'test-fixtures/private'];
const files = folders
  .filter((f) => existsSync(f))
  .flatMap((f) => readdirSync(f).filter((n) => n.toLowerCase().endsWith('.pdf')).map((n) => join(f, n)));

async function read(path: string) {
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 });
  const pages = await extractPages(await task.promise, pdfjs.Util);
  await task.destroy();
  return cleanBlocks(analyzePages(pages));
}

describe('Test-PDFs', () => {
  it.each(files)('%s', async (path) => {
    const result = await read(path);
    const spoken = chapters({ ...result, title: path })
      .map((c) => {
        const text = c.blocks.filter((b) => !b.removed && b.kind === 'paragraph').map(effectiveText).join('\n\n');
        return `## ${c.title}${c.included ? '' : ' (ausgeschlossen)'}\n\n${text}`;
      })
      .join('\n\n');
    const removed = result.blocks.filter((b) => b.removed).map((b) => `[${b.removed}] ${b.text}`).join('\n');
    writeFileSync(`${path}.report.txt`, `Sprache ${result.lang}, ${result.words} Wörter\n\n${spoken}\n\n# Weggelassen\n\n${removed}\n`);
    expect(result.words).toBeGreaterThan(0);
  });

  it('bereinigt das Beispiel-Paper', async () => {
    const result = await read('test-fixtures/beispiel.pdf');
    const all = result.blocks.filter((b) => !b.removed).map(effectiveText).join(' ');
    expect(all).toContain('wait until a machine fails.');
    expect(all).toContain('According to Lee (2019)');
    for (const gone of ['Journal of', 'jane.doe', 'Figure 1', 'Footnote', 'Publisher', '[3]']) expect(all).not.toContain(gone);
    expect(result.lang).toBe('en');
  });
});
