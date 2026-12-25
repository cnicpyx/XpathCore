import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { zipSync } from 'fflate';
import { join, relative, sep } from 'node:path';
const files = {};
for (const name of await readdir('dist', {recursive:true, withFileTypes:true})) {
  if (!name.isFile()) continue;
  const path = join(name.parentPath, name.name);
  const filename = relative('dist',path).split(sep).join('/');
  files[filename] = new Uint8Array(await readFile(path));
}
const { version } = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
const output = 'release/XpathCore-' + version + '.zip';
await mkdir('release', {recursive:true});
await writeFile(output, zipSync(Object.fromEntries(Object.keys(files).sort().map(k => [k,files[k]])), {level:9, mtime:new Date(2000,0,1)}));
console.log(output);
