/** Holt Textstücke samt Position und Schrift aus einem geöffneten PDF. Ohne Vite-Eigenheiten, damit es auch in Node läuft. */
import type { Util } from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import type { Item, Page } from './pdf-layout';

export async function extractPages(doc: PDFDocumentProxy, util: typeof Util): Promise<Page[]> {
  const pages: Page[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    // Lädt die Schriften, damit ihre echten Namen (fett oder nicht) bekannt sind.
    await page.getOperatorList();
    const content = await page.getTextContent();
    const boldFonts = new Map<string, boolean>();
    const isBold = (fontName: string) => {
      let bold = boldFonts.get(fontName);
      if (bold === undefined) {
        const font = page.commonObjs.has(fontName) ? (page.commonObjs.get(fontName) as { name?: string; bold?: boolean }) : null;
        bold = !!font?.bold || /bold|black|heavy|semibold|demi|medi(?!um)|cmbx|\.b\b/i.test(font?.name ?? '');
        boldFonts.set(fontName, bold);
      }
      return bold;
    };

    const items: Item[] = [];
    for (const raw of content.items) {
      if (!('str' in raw) || !raw.str) continue;
      const [a, b, c, d, e, f] = util.transform(viewport.transform, raw.transform) as number[];
      // Gedrehte Texte (z. B. Randvermerke) überspringen.
      if (Math.abs(b!) > Math.abs(a!) * 0.2) continue;
      items.push({
        str: raw.str,
        x: e!,
        y: f!,
        width: raw.width,
        size: Math.hypot(c!, d!) || raw.height,
        bold: isBold(raw.fontName),
      });
    }
    pages.push({ width: viewport.width, height: viewport.height, items });
    page.cleanup();
  }
  return pages;
}
