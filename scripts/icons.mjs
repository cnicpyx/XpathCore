import { Resvg } from '@resvg/resvg-js';
import { mkdir, writeFile } from 'node:fs/promises';
import { logo } from '../src/icons.js';

export async function makeIcons() {
  await mkdir('dist/icons', { recursive:true });
  for (const size of [16, 32, 48, 128]) {
    const image = new Resvg(logo, {fitTo:{mode:'width', value:size}}).render();
    await writeFile('dist/icons/' + size + '.png', image.asPng());
  }
}
