// Erzeugt test-fixtures/beispiel.pdf, ein selbst geschriebenes zweispaltiges Mini-Paper.
import { writeFileSync } from 'node:fs';

const esc = (s) => s.replace(/[\\()]/g, (m) => `\\${m}`);
const t = (font, size, x, y, s) => `BT /${font} ${size} Tf ${x} ${842 - y} Td (${esc(s)}) Tj ET\n`;

function page(n) {
  let c = t('F1', 8, 60, 30, 'Journal of Example Maintenance, Vol. 4') + t('F1', 8, 295, 800, String(n));
  if (n === 1) {
    c += t('F2', 17, 60, 80, 'Predictive Maintenance in Small Plants');
    c += t('F1', 8, 60, 98, 'jane.doe@example.org') + t('F2', 12, 60, 125, '1 Introduction');
  }
  const left = [
    'This study looks at how small plants',
    'plan their maintenance work and why',
    'many of them still wait until a mach-',
    'ine fails (Smith et al., 2021). The',
    'results show a clear pattern [3] for',
    'pumps and compressors in daily use.',
  ];
  let right = [
    'According to Lee (2019), planning',
    'saves money in the long run, e.g. by',
    'reducing night shifts. We found the',
    `same effect on page ${n} of this text`,
    'across all of the plants we visited',
    'during the second year of the work.',
  ];
  // Auf der letzten Seite läuft das Literaturverzeichnis in der rechten Spalte weiter.
  if (n === 2) right = [
    'Lee, K. (2019). Another title.',
    'Publisher of the second title.',
    'Meyer, A. (2018). Third title.',
    'Publisher of the third title.',
  ];
  left.forEach((s, i) => (c += t('F1', 10, 60, 150 + i * 12, s)));
  right.forEach((s, i) => (c += t('F1', 10, 320, 150 + i * 12, s)));
  if (n === 1) {
    c += t('F1', 8, 60, 240, 'Figure 1: Overview of the plants');
    c += t('F1', 7, 60, 760, '1 Footnote text that should be dropped.');
  }
  if (n === 2) c += t('F2', 12, 60, 260, 'References') + t('F1', 10, 60, 280, 'Smith, J. (2021). A title. Publisher.');
  return c;
}

const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [5 0 R 7 0 R] /Count 2 >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
];
[page(1), page(2)].forEach((stream, i) =>
  objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ),
);

let pdf = '%PDF-1.4\n';
const offsets = objects.map((object, i) => {
  const offset = pdf.length;
  pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  return offset;
});
const xref = pdf.length;
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync('test-fixtures/beispiel.pdf', pdf, 'latin1');
