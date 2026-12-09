import { cp, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const directory = fileURLToPath(new URL('../', import.meta.url));
const out = new URL('../dist/', import.meta.url);
await mkdir(new URL('samples/', out), { recursive: true });
await cp(new URL('../app/samples/', import.meta.url), new URL('samples/', out), { recursive: true });
await cp(new URL('../app/desk/index.html', import.meta.url), new URL('desk/index.html', out));
const result = await build({
  absWorkingDir: directory,
  entryPoints: ['app/desk/main.js', 'app/desk/shell.css', 'app/desk/reading.css'],
  outbase: 'app',
  outdir: 'dist',
  entryNames: '[dir]/[name]',
  chunkNames: 'chunks/[name]-[hash]',
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  splitting: true,
  metafile: true,
  logLevel: 'info',
});
await writeFile(new URL('build.json', out), JSON.stringify(result.metafile, null, 2) + '\n');
