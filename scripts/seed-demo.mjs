// Generates a standalone demo database file (out/microflow-demo.mfdb) that can be restored via
// Settings → Backup & Restore on any device. The apps also seed themselves automatically on first launch.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const dir = join(process.cwd(), 'out', '.seed');
mkdirSync(dir, { recursive: true });
const outfile = join(dir, 'seed.mjs');
await build({ entryPoints: ['scripts/seed-demo-entry.ts'], bundle: true, platform: 'node', format: 'esm', outfile, external: ['sql.js'], logLevel: 'error', banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" } });
const { run } = await import(pathToFileURL(outfile).href);
await run(process.argv[2] ?? 'out/microflow-demo.mfdb');
