import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const ignored = new Set(['.git', 'node_modules', 'dist']);
const forbiddenNames = /(^|[\\/])(?:\.env(?:\.(?!example$).*)?|firebase-applet-config\.json|career-workspace\.json)$/i;
const tokenPattern = /(?:AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,})/;
const findings = [];
function scan(dir) { for (const entry of readdirSync(dir, { withFileTypes: true })) { const full = join(dir, entry.name); const rel = relative(root, full); const content = entry.isFile() ? readFileSync(full, 'utf8') : ''; const safeBlankFirebaseConfig = /firebase-applet-config\.json$/i.test(rel) && content.trim() === '{}'; if (entry.isDirectory()) { if (!ignored.has(entry.name)) scan(full); } else if (forbiddenNames.test(rel) && !safeBlankFirebaseConfig) findings.push(`forbidden file: ${rel}`); else if (/\.(?:js|mjs|ts|tsx|json|html|md|css)$/i.test(entry.name) && tokenPattern.test(content)) findings.push(`token-like value: ${rel}`); } }
scan(root);
if (findings.length) { console.error(findings.join('\n')); process.exit(1); }
console.log('No tracked secret-patterns or excluded private data files found.');
