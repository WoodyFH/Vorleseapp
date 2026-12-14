// Erzeugt die PNG-Icons aus public/icons/icon.svg
import sharp from 'sharp';

const source = 'public/icons/icon.svg';
for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  await sharp(source, { density: 300 }).resize(size, size).png().toFile(`public/icons/${name}`);
}
// Maskierbares Icon mit mehr Rand
const inner = await sharp(source, { density: 300 }).resize(400, 400).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#0b5d66' } })
  .composite([{ input: inner }])
  .png()
  .toFile('public/icons/maskable-512.png');
