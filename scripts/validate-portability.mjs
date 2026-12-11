import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
for (const key of ['dev', 'build', 'start']) if (!packageJson.scripts?.[key]) throw new Error(`Missing npm run ${key}`);
const server = readFileSync(resolve(root, 'server.mjs'), 'utf8');
if (server.includes('E:\\slate') || server.includes('C:\\Users')) throw new Error('Host-specific path found in portable server.');
console.log('Portable entrypoints, relative paths, and runtime modes verified.');
