// Copies the built web shell into the Electron app as its renderer.
import { cpSync, rmSync } from 'node:fs';
rmSync('apps/desktop/renderer', { recursive: true, force: true });
cpSync('apps/web-shell/dist', 'apps/desktop/renderer', { recursive: true });
console.log('renderer copied');
