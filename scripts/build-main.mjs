// Bundles the Electron main + preload (including @microflow/core and @microflow/data) with esbuild.
import { build } from 'esbuild';
const common = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', sourcemap: false, minify: true, logLevel: 'info' };
await build({ ...common, entryPoints: ['apps/desktop/src/main.ts'], outfile: 'apps/desktop/out/main.cjs', external: ['electron', 'better-sqlite3', 'electron-updater'] });
await build({ ...common, entryPoints: ['apps/desktop/src/preload.ts'], outfile: 'apps/desktop/out/preload.cjs', external: ['electron'] });
