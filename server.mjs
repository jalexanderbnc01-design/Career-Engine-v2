import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT || 3000);
const mode = process.env.CAREER_ENGINE_MODE || 'standalone';
const publicRoot = fs.existsSync(path.join(root, 'dist')) ? path.join(root, 'dist') : path.join(root, 'public');
const dataFile = path.join(root, 'data', 'career-workspace.json');

function readWorkspace() {
  try { return JSON.parse(fs.readFileSync(dataFile, 'utf8')); } catch { return { schema: 'career-engine.workspace/1', updatedAt: null, workspace: null }; }
}
function writeWorkspace(workspace) {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  const record = { schema: 'career-engine.workspace/1', updatedAt: new Date().toISOString(), workspace };
  fs.writeFileSync(dataFile, JSON.stringify(record, null, 2));
  return record;
}

app.use(express.json({ limit: '4mb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true, mode, storage: mode === 'standalone' ? 'local-json' : 'slate-adapter' }));
app.get('/api/career/workspace', (_req, res) => res.json(readWorkspace()));
app.post('/api/career/workspace', (req, res) => {
  if (mode !== 'standalone') return res.status(501).json({ error: 'Slate mode requires a configured Slate adapter.' });
  return res.json(writeWorkspace(req.body?.workspace ?? req.body));
});
app.get('/api/ai/selection', (_req, res) => res.json({
  provider: process.env.GEMINI_API_KEY ? 'gemini' : process.env.OPENAI_COMPATIBLE_BASE_URL ? 'openai-compatible' : process.env.OLLAMA_BASE_URL ? 'ollama' : 'unconfigured',
  available: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_COMPATIBLE_BASE_URL || process.env.OLLAMA_BASE_URL),
  mode,
}));
app.use(express.static(publicRoot));
app.get('*', (_req, res) => res.sendFile(path.join(publicRoot, 'apps', 'career-engine', 'index.html')));
app.listen(port, () => console.log(`Career Engine V2 (${mode}) listening on http://127.0.0.1:${port}`));
