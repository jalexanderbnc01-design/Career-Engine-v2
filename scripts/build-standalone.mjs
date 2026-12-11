import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const publicDir = resolve(root, 'public');

if (!existsSync(dist)) {
  mkdirSync(dist, { recursive: true });
}

// Copy public static assets into dist/ without wiping already-built Vite subapps (doc-studio, interview-workspace, career-plan, data-steward)
cpSync(publicDir, dist, { recursive: true, force: true });
console.log('Merged static public assets into dist/ preserving Vite subapp builds.');
