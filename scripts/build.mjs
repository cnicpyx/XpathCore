import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { makeIcons } from './icons.mjs';

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await cp('public', 'dist', {recursive:true});
await cp("LICENSE", "dist/LICENSE");
await makeIcons();
await build({
  entryPoints: ['src/background.js', 'src/content.js', 'src/options.js'],
  bundle: true, format: 'iife', target: 'chrome110', outdir: 'dist',
  loader: { '.css': 'text' }, charset: 'utf8', legalComments: 'none'
});
