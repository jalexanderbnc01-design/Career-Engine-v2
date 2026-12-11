import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const required = ['package.json', 'server.mjs', 'public/apps/career-engine/index.html', 'apps/career-doc/package.json', 'apps/career-doc/src/main.tsx'];
const missing = required.filter((file) => !existsSync(resolve(root, file)));
if (missing.length) { console.error(`Missing required portable dependencies: ${missing.join(', ')}`); process.exit(1); }
console.log(`Dependency inventory boundary verified (${required.length} required paths).`);
