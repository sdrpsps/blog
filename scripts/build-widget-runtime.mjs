import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: ['src/runtime/widget-runtime.ts'],
  outfile: 'public/widget-runtime.js',
  write: false,
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
});

const [runtime] = outputFiles;
if (/<\/script|<!--/i.test(runtime.text)) throw new Error('Widget runtime contains unsafe HTML sequence');
await writeFile(runtime.path, runtime.contents);
