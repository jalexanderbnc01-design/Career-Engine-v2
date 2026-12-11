import { readMainUiWorkspace, ShellStorageBridge } from '../shared/mainUiStorage';
import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import type { NormalizedOpportunityRecord, NormalizedSkillRecord } from '../types';
import { readCanonicalRaw } from './identityAndEmployment';
import { asRecord, asString, KEYS } from './storageKeys';

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function extractSkillEntries(container: unknown): Array<{ name: string; level: string; category: string }> {
  const out: Array<{ name: string; level: string; category: string }> = [];
  if (Array.isArray(container)) {
    for (const item of container) {
      if (typeof item === 'string' && item.trim()) {
        out.push({ name: item.trim(), level: 'listed', category: 'General' });
      } else {
        const r = asRecord(item);
        const name = asString(r?.name) || asString(r?.label) || asString(r?.title);
        if (name) {
          out.push({
            name,
            level: asString(r?.level) || asString(r?.proficiency) || 'listed',
            category: asString(r?.category) || asString(r?.group) || 'General',
          });
        }
      }
    }
  } else {
    const rec = asRecord(container);
    if (rec) {
      if (Array.isArray(rec.skills)) return extractSkillEntries(rec.skills);
      if (Array.isArray(rec.nodes)) return extractSkillEntries(rec.nodes);
      for (const value of Object.values(rec)) {
        const inner = asRecord(value);
        const name = asString(inner?.name) || asString(inner?.title);
        if (name) {
          out.push({
            name,
            level: asString(inner?.level) || 'listed',
            category: asString(inner?.category) || 'General',
          });
        }
      }
    }
  }
  return out;
}

export const skillsRepository = {
  read(bridge?: ShellStorageBridge): {
    items: NormalizedSkillRecord[];
    graphCount: number;
    canonicalCount: number;
    legacyCount: number;
    missingFromCanonical: string[];
  } {
    const map = new Map<string, NormalizedSkillRecord>();
    const add = (entry: { name: string; level: string; category: string }, source: string) => {
      const normalized = normalizeKey(entry.name);
      if (!normalized) return;
      const existing = map.get(normalized);
      if (existing) {
        if (!existing.sources.includes(source)) existing.sources.push(source);
        if (existing.level === 'listed' && entry.level !== 'listed') existing.level = entry.level;
        if (existing.category === 'General' && entry.category !== 'General') {
          existing.category = entry.category;
        }
      } else {
        map.set(normalized, {
          name: entry.name,
          normalized,
          level: entry.level,
          category: entry.category,
          sources: [source],
        });
      }
    };

    const graphRaw =
      typeof window !== 'undefined'
        ? safeJsonParse<unknown>(window.localStorage.getItem(KEYS.skillsDb))
        : null;
    const graphEntries = extractSkillEntries(graphRaw);
    for (const e of graphEntries) add(e, 'skills-graph');

    const canonical = readCanonicalRaw();
    const canonicalEntries = extractSkillEntries(canonical?.skills);
    for (const e of canonicalEntries) add(e, 'canonical-profile');

    const docRaw =
      typeof window !== 'undefined'
        ? safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.careerDocWorkspace))
        : null;
    for (const e of extractSkillEntries(docRaw?.skills)) add(e, 'career-doc');

    const mainWs = readMainUiWorkspace(bridge);
    const legacyProfile = asRecord(mainWs?.profile);
    const legacyEntries = [
      ...extractSkillEntries(legacyProfile?.skills),
      ...extractSkillEntries(legacyProfile?.software),
    ];
    for (const e of legacyEntries) add(e, 'legacy-mirror');

    const canonicalSet = new Set(canonicalEntries.map((e) => normalizeKey(e.name)));
    const missingFromCanonical = canonical
      ? graphEntries
          .filter((e) => !canonicalSet.has(normalizeKey(e.name)))
          .map((e) => e.name)
      : [];

    return {
      items: Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name)),
      graphCount: graphEntries.length,
      canonicalCount: canonicalEntries.length,
      legacyCount: new Set(legacyEntries.map((e) => normalizeKey(e.name))).size,
      missingFromCanonical: Array.from(new Set(missingFromCanonical)),
    };
  },

  syncGraphIntoCanonical(): { before: string; after: string; addedCount: number } {
    const canonical = readCanonicalRaw();
    if (!canonical) {
      throw new Error('Canonical profile store does not exist yet.');
    }
    const graphRaw = safeJsonParse<unknown>(window.localStorage.getItem(KEYS.skillsDb));
    const graphEntries = extractSkillEntries(graphRaw);
    const existingList = Array.isArray(canonical.skills) ? [...canonical.skills] : [];
    const existingKeys = new Set(
      existingList
        .map((s) => (typeof s === 'string' ? normalizeKey(s) : normalizeKey(asString(asRecord(s)?.name))))
        .filter(Boolean)
    );
    const beforeCount = existingList.length;
    let addedCount = 0;

    for (const entry of graphEntries) {
      const k = normalizeKey(entry.name);
      if (!k || existingKeys.has(k)) continue;
      existingKeys.add(k);
      existingList.push({
        id: makeCoreId('sk'),
        name: entry.name,
        category: entry.category || 'Technical',
        level: entry.level === 'listed' ? 'proficient' : entry.level,
        source: 'skills-graph',
      });
      addedCount += 1;
    }
    canonical.skills = existingList;
    canonical.updatedAt = new Date().toISOString();
    window.localStorage.setItem(KEYS.canonicalProfile, JSON.stringify(canonical));
    return {
      before: `${beforeCount} skills in canonical profile`,
      after: `${existingList.length} skills in canonical profile (+${addedCount} from Skills Graph)`,
      addedCount,
    };
  },
};

function extractJobArray(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => asRecord(x)).filter((x): x is Record<string, unknown> => Boolean(x));
  }
  const obj = asRecord(raw);
  if (!obj) return [];
  for (const field of ['jobs', 'items', 'saved', 'savedJobs']) {
    if (Array.isArray(obj[field])) {
      return (obj[field] as unknown[])
        .map((x) => asRecord(x))
        .filter((x): x is Record<string, unknown> => Boolean(x));
    }
  }
  return [];
}

function buildJobDedupeKey(job: Record<string, unknown>): string {
  const url = asString(job.url) || asString(job.applyUrl) || asString(job.link);
  if (url) return `url:${url.toLowerCase().replace(/\/+$/, '')}`;
  const title = normalizeKey(asString(job.title) || asString(job.position) || asString(job.role));
  const company = normalizeKey(asString(job.company) || asString(job.companyName) || asString(job.organization));
  if (title || company) return `tc:${company}::${title}`;
  return `id:${asString(job.id, makeCoreId('job'))}`;
}

export const opportunitiesRepository = {
  read(): {
    unique: NormalizedOpportunityRecord[];
    duplicateEntryCount: number;
    fragmentedKeyCount: number;
    byKeyCounts: Record<string, number>;
    jobRouteLinkCount: number;
    duplicateClusters: Array<{
      dedupeKey: string;
      title: string;
      company: string;
      occurrences: number;
      sourceKeys: string[];
    }>;
  } {
    const byKeyCounts: Record<string, number> = {};
    const merged = new Map<string, NormalizedOpportunityRecord>();
    const occurrenceCount = new Map<string, number>();
    let totalRawEntries = 0;

    if (typeof window !== 'undefined') {
      for (const key of KEYS.savedJobsAll) {
        const parsed = safeJsonParse<unknown>(window.localStorage.getItem(key));
        const rows = extractJobArray(parsed);
        byKeyCounts[key] = rows.length;
        totalRawEntries += rows.length;
        for (const row of rows) {
          const dedupeKey = buildJobDedupeKey(row);
          occurrenceCount.set(dedupeKey, (occurrenceCount.get(dedupeKey) || 0) + 1);
          const description =
            asString(row.description) ||
            asString(row.summary) ||
            asString(row.jobPosting) ||
            asString(row.posting) ||
            asString(row.snippet);
          const existing = merged.get(dedupeKey);
          if (existing) {
            if (!existing.sourceKeys.includes(key)) existing.sourceKeys.push(key);
            if (description.length > existing.description.length) {
              existing.description = description;
            }
          } else {
            const title = asString(row.title) || asString(row.position) || asString(row.role, 'Saved Role');
            const company =
              asString(row.company) || asString(row.companyName) || asString(row.organization, 'Employer');
            merged.set(dedupeKey, {
              id: asString(row.id, makeCoreId('job')),
              dedupeKey,
              title,
              company,
              location: asString(row.location),
              status: asString(row.status, 'Saved'),
              url: asString(row.url) || asString(row.applyUrl) || asString(row.link),
              description,
              sourceKeys: [key],
              raw: { ...row },
            });
          }
        }
      }
    }

    const routesRaw =
      typeof window !== 'undefined'
        ? safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.careerPlanJobRoutes))
        : null;
    const jobRouteLinkCount = routesRaw ? Object.keys(routesRaw).length : 0;
    const fragmentedKeyCount = Object.values(byKeyCounts).filter((n) => n > 0).length;
    const unique = Array.from(merged.values());
    const duplicateEntryCount = Math.max(0, totalRawEntries - unique.length);
    const duplicateClusters = unique
      .filter((u) => (occurrenceCount.get(u.dedupeKey) || 1) > 1 || u.sourceKeys.length > 1)
      .map((u) => ({
        dedupeKey: u.dedupeKey,
        title: u.title,
        company: u.company,
        occurrences: occurrenceCount.get(u.dedupeKey) || u.sourceKeys.length,
        sourceKeys: [...u.sourceKeys],
      }));

    return {
      unique,
      duplicateEntryCount,
      fragmentedKeyCount,
      byKeyCounts,
      jobRouteLinkCount,
      duplicateClusters,
    };
  },

  consolidateIntoPrimary(): { before: string; after: string; uniqueCount: number } {
    const snapshot = this.read();
    const totalBefore = Object.values(snapshot.byKeyCounts).reduce((a, b) => a + b, 0);
    const primaryCountBefore = snapshot.byKeyCounts[KEYS.primarySavedJobs] || 0;
    const consolidated = snapshot.unique.map((u) => ({
      ...u.raw,
      id: u.id,
      title: u.title,
      company: u.company,
      location: u.location,
      status: u.status,
      ...(u.description ? { description: u.description } : {}),
      ...(u.url ? { url: u.url } : {}),
    }));
    window.localStorage.setItem(KEYS.primarySavedJobs, JSON.stringify(consolidated));
    return {
      before: `${totalBefore} total entries across ${snapshot.fragmentedKeyCount} keys (${primaryCountBefore} in primary list)`,
      after: `${consolidated.length} deduplicated unique roles saved in ${KEYS.primarySavedJobs}`,
      uniqueCount: consolidated.length,
    };
  },
};
