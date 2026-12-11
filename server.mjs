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

const JOB_CACHE_TTL_MS = 5 * 60 * 1000;
const JOB_CACHE_MAX_ENTRIES = 50;
const FETCH_TIMEOUT_MS = 8000;
const USER_AGENT = 'CareerEngineStandalone/2.0';
const SLUG_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

const JOB_SOURCES = [
  { id: 'auto', name: 'Auto Multi-Feed', requiresKey: false, configured: true },
  { id: 'remotive', name: 'Remotive (Free)', requiresKey: false, configured: true },
  { id: 'jobicy', name: 'Jobicy (Free)', requiresKey: false, configured: true },
  { id: 'himalayas', name: 'Himalayas (Free)', requiresKey: false, configured: true },
  { id: 'arbeitnow', name: 'Arbeitnow (Free)', requiresKey: false, configured: true },
];
const ALLOWED_JOB_SOURCES = new Set(JOB_SOURCES.map((s) => s.id));
const ALLOWED_ATS_PROVIDERS = new Set(['greenhouse', 'lever', 'ashby']);

const STOPWORDS = new Set([
  'and', 'the', 'for', 'with', 'from', 'that', 'this', 'your', 'our', 'are',
  'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one', 'out', 'day',
  'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now', 'old', 'see', 'two',
  'way', 'who', 'did', 'its', 'let', 'put', 'say', 'she', 'too', 'use', 'job',
  'jobs', 'role', 'roles', 'position', 'positions', 'work',
]);

const ENTITY_MAP = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  bull: '·',
};

const jobCache = new Map();

function getCached(key) {
  const entry = jobCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    jobCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  if (jobCache.size >= JOB_CACHE_MAX_ENTRIES) {
    const oldestKey = jobCache.keys().next().value;
    if (oldestKey !== undefined) jobCache.delete(oldestKey);
  }
  jobCache.set(key, { value, expiresAt: Date.now() + JOB_CACHE_TTL_MS });
}

function stripHtml(raw, maxLen = 2000) {
  if (typeof raw !== 'string' || !raw) return '';
  const noTags = raw.replace(/<[^>]*>/g, ' ');
  const decoded = noTags.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (_match, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }
    return ENTITY_MAP[entity.toLowerCase()] ?? ' ';
  });
  const collapsed = decoded.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return collapsed.length > maxLen ? `${collapsed.slice(0, maxLen - 1).trimEnd()}…` : collapsed;
}

function safeHttpUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function tokenizeQuery(query) {
  return [...new Set(
    query
      .toLowerCase()
      .split(/[\s,;/|]+/)
      .map((t) => t.replace(/[^a-z0-9+#.-]/g, ''))
      .filter((t) => t.length >= 2 && !STOPWORDS.has(t))
  )].slice(0, 16);
}

function inferRemoteType(location, explicitlyRemote) {
  const loc = String(location || '').toLowerCase();
  if (loc.includes('hybrid')) return 'hybrid';
  if (explicitlyRemote || loc.includes('remote') || loc.includes('worldwide') || loc.includes('anywhere') || !loc.trim()) {
    return 'remote';
  }
  return 'onsite';
}

function estimateScores(title, description, salary) {
  const text = `${title} ${description}`.toLowerCase();
  const creative = /design|graphic|print|sign|brand|creative|visual|ui|ux|3d|blender|motion|illustr|video/.test(text) ? 4 : 3;
  const skill = /cad|autocad|revit|draft|blender|3d|figma|photoshop|illustrator|bim|sketchup|spatial|support/.test(text) ? 4 : 3;
  const future = /3d|cad|revit|bim|ux|ui|product|frontend|ai|automation|spatial|motion|systems/.test(text) ? 4 : 3;
  const risky = /cdl|drug test|drug screen|dot |safety-sensitive|forklift|heavy machinery/.test(text);
  const thcRisk = risky ? 1 : 4;
  const stress = /high-volume|quota|cold call|warehouse|heavy lifting|24\/7|on-call/.test(text) ? 2 : 4;
  let money = 3;
  const salaryMatch = String(salary || '').replace(/,/g, '').match(/(\d{2,3})\s*k|\$\s*(\d{5,6})/i);
  if (salaryMatch) {
    const annual = salaryMatch[1] ? Number(salaryMatch[1]) * 1000 : Number(salaryMatch[2]);
    if (annual >= 75000) money = 5;
    else if (annual >= 52000) money = 4;
  }
  return { money, creative, thcRisk, stress, skill, future };
}

function formatSalaryRange(min, max, currency = 'USD', period = 'year') {
  const lo = typeof min === 'number' && Number.isFinite(min) && min > 0 ? min : null;
  const hi = typeof max === 'number' && Number.isFinite(max) && max > 0 ? max : null;
  if (!lo && !hi) return 'Compensation listed on source';
  const symbol = currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  const unit = period ? ` / ${String(period).toLowerCase()}` : '';
  if (lo && hi && lo !== hi) return `${symbol}${Math.round(lo).toLocaleString('en-US')} - ${symbol}${Math.round(hi).toLocaleString('en-US')}${unit}`;
  return `${symbol}${Math.round(lo ?? hi).toLocaleString('en-US')}${unit}`;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function fetchRemotive() {
  const data = await fetchJson('https://remotive.com/api/remote-jobs?limit=60');
  const rows = Array.isArray(data?.jobs) ? data.jobs : [];
  return rows.map((job) => {
    const description = stripHtml(job.description, 2200);
    const title = String(job.title || 'Untitled Position').trim();
    const location = String(job.candidate_required_location || 'Remote').trim();
    const salary = String(job.salary || '').trim() || 'Compensation listed on source';
    const skills = Array.isArray(job.tags) ? job.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : [];
    return {
      id: `rem-${job.id ?? Math.random().toString(36).slice(2, 10)}`,
      title,
      company: String(job.company_name || 'Employer').trim(),
      location,
      salary,
      experienceLevel: String(job.job_type || 'Remote').replace(/_/g, ' '),
      skills: skills.length ? skills : [String(job.category || 'Remote Role')],
      summary: description.slice(0, 240) || 'View the full listing on Remotive.',
      description: description || 'Detailed description is available on the source listing.',
      scores: estimateScores(title, description, salary),
      remoteType: inferRemoteType(location, true),
      applyUrl: safeHttpUrl(job.url),
      source: 'Remotive',
      postedAt: typeof job.publication_date === 'string' ? job.publication_date : undefined,
    };
  });
}

async function fetchJobicy() {
  const data = await fetchJson('https://jobicy.com/api/v2/remote-jobs?count=40');
  const rows = Array.isArray(data?.jobs) ? data.jobs : [];
  return rows.map((job) => {
    const description = stripHtml(job.jobDescription || job.jobExcerpt, 2200);
    const summary = stripHtml(job.jobExcerpt, 240) || description.slice(0, 240);
    const title = stripHtml(job.jobTitle, 140) || 'Untitled Position';
    const location = String(job.jobGeo || 'Remote').trim();
    const salary = 'Compensation listed on source';
    const skills = [
      ...(Array.isArray(job.jobIndustry) ? job.jobIndustry : []),
      ...(Array.isArray(job.jobType) ? job.jobType : []),
    ].map((t) => stripHtml(String(t), 40)).filter(Boolean).slice(0, 8);
    return {
      id: `jcy-${job.id ?? Math.random().toString(36).slice(2, 10)}`,
      title,
      company: stripHtml(job.companyName, 100) || 'Employer',
      location,
      salary,
      experienceLevel: String(job.jobLevel || 'Any level').trim(),
      skills: skills.length ? skills : ['Remote Role'],
      summary: summary || 'View the full listing on Jobicy.',
      description: description || 'Detailed description is available on the source listing.',
      scores: estimateScores(title, description, salary),
      remoteType: inferRemoteType(location, true),
      applyUrl: safeHttpUrl(job.url),
      source: 'Jobicy',
      postedAt: typeof job.pubDate === 'string' ? job.pubDate : undefined,
    };
  });
}

async function fetchHimalayas() {
  const data = await fetchJson('https://himalayas.app/jobs/api?limit=50');
  const rows = Array.isArray(data?.jobs) ? data.jobs : [];
  return rows.map((job, index) => {
    const description = stripHtml(job.description || job.excerpt, 2200);
    const summary = stripHtml(job.excerpt, 240) || description.slice(0, 240);
    const title = String(job.title || 'Untitled Position').trim();
    const restrictions = Array.isArray(job.locationRestrictions) ? job.locationRestrictions.filter(Boolean) : [];
    const location = restrictions.length ? `Remote (${restrictions.slice(0, 2).join(', ')})` : 'Remote (Worldwide)';
    const salary = formatSalaryRange(job.minSalary, job.maxSalary, job.currency, job.salaryPeriod);
    const skills = (Array.isArray(job.categories) ? job.categories : []).map((t) => String(t).replace(/-/g, ' ').trim()).filter(Boolean).slice(0, 8);
    const seniority = Array.isArray(job.seniority) && job.seniority.length ? job.seniority.join(', ') : String(job.employmentType || 'Remote');
    const postedAt = typeof job.pubDate === 'number'
      ? new Date(job.pubDate * 1000).toISOString()
      : typeof job.pubDate === 'string' ? job.pubDate : undefined;
    return {
      id: `him-${String(job.guid || index).slice(-16).replace(/[^a-zA-Z0-9_-]/g, '') || index}`,
      title,
      company: String(job.companyName || 'Employer').trim(),
      location,
      salary,
      experienceLevel: seniority,
      skills: skills.length ? skills : ['Remote Role'],
      summary: summary || 'View the full listing on Himalayas.',
      description: description || 'Detailed description is available on the source listing.',
      scores: estimateScores(title, description, salary),
      remoteType: inferRemoteType(location, true),
      applyUrl: safeHttpUrl(job.applicationLink),
      source: 'Himalayas',
      postedAt,
    };
  });
}

async function fetchArbeitnow() {
  const data = await fetchJson('https://www.arbeitnow.com/api/job-board-api');
  const rows = Array.isArray(data?.data) ? data.data.slice(0, 50) : [];
  return rows.map((job, index) => {
    const description = stripHtml(job.description, 2200);
    const title = String(job.title || 'Untitled Position').trim();
    const location = String(job.location || (job.remote ? 'Remote' : 'Unspecified')).trim();
    const salary = 'Compensation listed on source';
    const skills = Array.isArray(job.tags) ? job.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : [];
    const postedAt = typeof job.created_at === 'number' ? new Date(job.created_at * 1000).toISOString() : undefined;
    return {
      id: `arb-${String(job.slug || index).slice(-20).replace(/[^a-zA-Z0-9_-]/g, '') || index}`,
      title,
      company: String(job.company_name || 'Employer').trim(),
      location,
      salary,
      experienceLevel: Array.isArray(job.job_types) && job.job_types.length ? job.job_types.join(', ') : 'Full-time',
      skills: skills.length ? skills : ['General'],
      summary: description.slice(0, 240) || 'View the full listing on Arbeitnow.',
      description: description || 'Detailed description is available on the source listing.',
      scores: estimateScores(title, description, salary),
      remoteType: inferRemoteType(location, Boolean(job.remote)),
      applyUrl: safeHttpUrl(job.url),
      source: 'Arbeitnow',
      postedAt,
    };
  });
}

const PROVIDER_FETCHERS = {
  remotive: { label: 'Remotive', fn: fetchRemotive },
  jobicy: { label: 'Jobicy', fn: fetchJobicy },
  himalayas: { label: 'Himalayas', fn: fetchHimalayas },
  arbeitnow: { label: 'Arbeitnow', fn: fetchArbeitnow },
};

function rankAndFilterJobs(jobs, query, remoteOnly) {
  const tokens = tokenizeQuery(query);
  const seen = new Set();
  const deduped = [];
  for (const job of jobs) {
    if (remoteOnly && job.remoteType !== 'remote') continue;
    const key = `${job.title.toLowerCase()}|${job.company.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(job);
  }

  if (!tokens.length) return deduped.slice(0, 40);

  const scored = deduped.map((job) => {
    const titleLower = job.title.toLowerCase();
    const skillsLower = job.skills.join(' ').toLowerCase();
    const companyLower = job.company.toLowerCase();
    const descLower = job.description.toLowerCase();
    let relevance = 0;
    for (const token of tokens) {
      if (titleLower.includes(token)) relevance += 5;
      if (skillsLower.includes(token)) relevance += 3;
      if (companyLower.includes(token)) relevance += 2;
      if (descLower.includes(token)) relevance += 1;
    }
    const ts = job.postedAt ? Date.parse(job.postedAt) || 0 : 0;
    return { job, relevance, ts };
  });

  const matched = scored.filter((item) => item.relevance > 0);
  matched.sort((a, b) => b.relevance - a.relevance || b.ts - a.ts);
  return matched.slice(0, 40).map((item) => item.job);
}

async function fetchAtsBoard(provider, slug) {
  const safeSlug = encodeURIComponent(slug);
  if (provider === 'greenhouse') {
    const data = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${safeSlug}/jobs?content=true`);
    const rows = Array.isArray(data?.jobs) ? data.jobs : [];
    return rows.map((job) => {
      const description = stripHtml(job.content, 2200);
      const title = String(job.title || 'Untitled Position').trim();
      const location = String(job.location?.name || 'Remote / Unspecified').trim();
      const departments = Array.isArray(job.departments) ? job.departments.map((d) => String(d?.name || '').trim()).filter(Boolean) : [];
      return {
        id: `gh-${job.id ?? Math.random().toString(36).slice(2, 10)}`,
        title,
        company: slug,
        location,
        salary: 'Compensation listed on source',
        experienceLevel: departments[0] || 'Open Role',
        skills: departments.length ? departments.slice(0, 6) : ['Greenhouse Board'],
        summary: description.slice(0, 240) || `Open position at ${slug}.`,
        description: description || 'View full job details on Greenhouse.',
        scores: estimateScores(title, description, ''),
        remoteType: inferRemoteType(location, false),
        applyUrl: safeHttpUrl(job.absolute_url),
        source: `Greenhouse:${slug}`,
        postedAt: typeof job.updated_at === 'string' ? job.updated_at : undefined,
      };
    });
  }

  if (provider === 'lever') {
    const rows = await fetchJson(`https://api.lever.co/v0/postings/${safeSlug}?mode=json`);
    const list = Array.isArray(rows) ? rows : [];
    return list.map((job) => {
      const description = stripHtml(job.descriptionPlain || job.description, 2200);
      const title = String(job.text || 'Untitled Position').trim();
      const location = String(job.categories?.location || 'Remote / Unspecified').trim();
      const tags = [job.categories?.department, job.categories?.team, job.categories?.commitment].filter(Boolean).map(String);
      return {
        id: `lv-${String(job.id || Math.random().toString(36).slice(2, 10))}`,
        title,
        company: slug,
        location,
        salary: 'Compensation listed on source',
        experienceLevel: String(job.categories?.commitment || 'Open Role'),
        skills: tags.length ? tags : ['Lever Board'],
        summary: description.slice(0, 240) || `Open position at ${slug}.`,
        description: description || 'View full job details on Lever.',
        scores: estimateScores(title, description, ''),
        remoteType: inferRemoteType(location, job.workplaceType === 'remote'),
        applyUrl: safeHttpUrl(job.hostedUrl || job.applyUrl),
        source: `Lever:${slug}`,
        postedAt: typeof job.createdAt === 'number' ? new Date(job.createdAt).toISOString() : undefined,
      };
    });
  }

  const data = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${safeSlug}`);
  const rows = Array.isArray(data?.jobs) ? data.jobs : [];
  return rows.map((job, index) => {
    const description = stripHtml(job.descriptionPlain || job.descriptionHtml, 2200);
    const title = String(job.title || 'Untitled Position').trim();
    const location = String(job.location || 'Remote / Unspecified').trim();
    const tags = [job.department, job.team, job.employmentType].filter(Boolean).map(String);
    return {
      id: `ash-${String(job.id || index)}`,
      title,
      company: slug,
      location,
      salary: 'Compensation listed on source',
      experienceLevel: String(job.employmentType || 'Open Role'),
      skills: tags.length ? tags : ['Ashby Board'],
      summary: description.slice(0, 240) || `Open position at ${slug}.`,
      description: description || 'View full job details on Ashby.',
      scores: estimateScores(title, description, ''),
      remoteType: inferRemoteType(location, Boolean(job.isRemote)),
      applyUrl: safeHttpUrl(job.jobUrl || job.applyUrl),
      source: `Ashby:${slug}`,
      postedAt: typeof job.publishedAt === 'string' ? job.publishedAt : undefined,
    };
  });
}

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

app.get('/api/ce/job-sources', (_req, res) => {
  res.json({ sources: JOB_SOURCES, cache: { entries: jobCache.size, ttlMs: JOB_CACHE_TTL_MS } });
});

app.post('/api/ce/search-jobs', async (req, res) => {
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 200) : '';
  const rawSource = typeof req.body?.source === 'string' ? req.body.source.trim().toLowerCase() : 'auto';
  const remoteOnly = Boolean(req.body?.remoteOnly);

  if (!ALLOWED_JOB_SOURCES.has(rawSource)) {
    return res.status(400).json({ error: 'Selected job feed source is not supported in standalone mode.' });
  }

  const providerKeys = rawSource === 'auto' ? Object.keys(PROVIDER_FETCHERS) : [rawSource];
  const cacheKey = `search:${rawSource}:${remoteOnly ? '1' : '0'}:${rawQuery.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return res.json({ jobs: cached.jobs, meta: { ...cached.meta, cached: true } });
  }

  const feedPromises = providerKeys.map(async (key) => {
    const feedCacheKey = `feed:${key}`;
    const cachedFeed = getCached(feedCacheKey);
    if (cachedFeed) return { label: PROVIDER_FETCHERS[key].label, jobs: cachedFeed };
    const jobs = await PROVIDER_FETCHERS[key].fn();
    setCached(feedCacheKey, jobs);
    return { label: PROVIDER_FETCHERS[key].label, jobs };
  });

  const settled = await Promise.allSettled(feedPromises);
  const combined = [];
  const providersUsed = [];
  const errors = [];

  settled.forEach((result, idx) => {
    const label = PROVIDER_FETCHERS[providerKeys[idx]].label;
    if (result.status === 'fulfilled') {
      providersUsed.push(result.value.label);
      combined.push(...result.value.jobs);
    } else {
      errors.push(`${label} unavailable`);
    }
  });

  if (providersUsed.length === 0) {
    return res.status(502).json({ error: 'Unable to reach external job feeds right now. Please try again shortly.' });
  }

  const jobs = rankAndFilterJobs(combined, rawQuery, remoteOnly);
  const payload = { jobs, meta: { providersUsed, cached: false, errors } };
  setCached(cacheKey, payload);
  return res.json(payload);
});

app.post('/api/ce/ats-jobs', async (req, res) => {
  const provider = typeof req.body?.provider === 'string' ? req.body.provider.trim().toLowerCase() : '';
  const boardSlug = typeof req.body?.boardSlug === 'string' ? req.body.boardSlug.trim() : '';
  const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 200) : '';

  if (!ALLOWED_ATS_PROVIDERS.has(provider)) {
    return res.status(400).json({ error: 'Unsupported ATS provider. Choose greenhouse, lever, or ashby.' });
  }
  if (!SLUG_PATTERN.test(boardSlug)) {
    return res.status(400).json({ error: 'Board slug may only contain letters, numbers, hyphens, and underscores.' });
  }

  const cacheKey = `ats:${provider}:${boardSlug.toLowerCase()}`;
  try {
    let boardJobs = getCached(cacheKey);
    const fromCache = Boolean(boardJobs);
    if (!boardJobs) {
      boardJobs = await fetchAtsBoard(provider, boardSlug);
      setCached(cacheKey, boardJobs);
    }
    const jobs = query ? rankAndFilterJobs(boardJobs, query, false) : boardJobs.slice(0, 40);
    return res.json({ jobs, meta: { providersUsed: [`${provider}:${boardSlug}`], cached: fromCache } });
  } catch {
    return res.status(502).json({ error: `Could not load open roles from ${provider} board "${boardSlug}".` });
  }
});

app.get('/api/ce/maps-config', (_req, res) => {
  const apiKey = (process.env.GOOGLE_MAPS_PLATFORM_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  res.json({ apiKey });
});

app.post('/api/ce/maps/geocode', async (req, res) => {
  const apiKey = (process.env.GOOGLE_MAPS_PLATFORM_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const addresses = Array.isArray(req.body?.addresses)
    ? req.body.addresses.filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim().slice(0, 200)).slice(0, 25)
    : [];
  if (!apiKey || addresses.length === 0) {
    return res.json({ results: {} });
  }

  const results = {};
  for (const address of addresses) {
    const cacheKey = `geo:${address.toLowerCase()}`;
    const cached = getCached(cacheKey);
    if (cached !== null) {
      if (cached) results[address] = cached;
      continue;
    }
    try {
      const params = new URLSearchParams({ address, key: apiKey });
      const data = await fetchJson(`https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`);
      if (data?.status === 'OVER_QUERY_LIMIT') {
        return res.status(429).json({ error: { status: 'RESOURCE_EXHAUSTED', message: 'Google Maps geocoding quota reached.' } });
      }
      const loc = data?.results?.[0]?.geometry?.location;
      if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
        const coords = { lat: loc.lat, lng: loc.lng };
        results[address] = coords;
        setCached(cacheKey, coords);
      } else {
        setCached(cacheKey, false);
      }
    } catch {
      // Skip individual failed address lookup without failing the batch
    }
  }
  return res.json({ results });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not available in standalone mode.' }));
app.use(express.static(path.join(publicRoot, 'apps', 'career-engine')));
app.use(express.static(publicRoot));
app.get('*', (_req, res) => res.sendFile(path.join(publicRoot, 'apps', 'career-engine', 'index.html')));
app.listen(port, '0.0.0.0', () => console.log(`Career Engine V2 (${mode}) listening on http://0.0.0.0:${port}`));
