/** PDF lesen mit pdf.js (Legacy-Build für ältere Safari-Versionen). */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { RawBlock } from '../cleaning/pipeline';
import { extractPages } from './pdf-extract';
import { analyzePages } from './pdf-layout';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function parsePdf(file: Blob): Promise<{ blocks: RawBlock[]; title?: string }> {
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const pages = await extractPages(doc, pdfjs.Util);
    const blocks = analyzePages(pages);
    if (!blocks.some((b) => !b.removed)) {
      throw new Error('Diese PDF enthält keinen lesbaren Text. Gescannte Seiten ohne Textebene kann die App nicht lesen.');
    }
    const meta = await doc.getMetadata().catch(() => null);
    const metaTitle = (meta?.info as { Title?: string } | undefined)?.Title?.trim();
    const heading = blocks.find((b) => b.kind === 'heading' && !b.removed && b.level === 1)?.text;
    const usable = metaTitle && metaTitle.length > 8 && !/\.(docx?|tex|pdf|indd)$|^microsoft|^untitled/i.test(metaTitle);
    return { blocks, title: usable ? metaTitle : heading };
  } finally {
    await task.destroy();
  }
}
