import { defineConfig } from 'tsdown';
import raw from 'unplugin-raw/rolldown';

/**
 * One output file per source file, as `tsc` emitted, so the `exports` in
 * package.json keep their paths. `?raw` imports (the markdown prompts) are
 * inlined as strings; Vitest reads them natively.
 */
export default defineConfig({
  entry: ['src/index.ts', 'src/providers/*/index.ts'],
  unbundle: true,
  format: 'esm',
  // `.js` and `.d.ts`, as package.json `exports` name them.
  fixedExtension: false,
  platform: 'node',
  dts: true,
  sourcemap: true,
  plugins: [raw()],
});
