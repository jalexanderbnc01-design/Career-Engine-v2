import { makeCoreId, safeJsonParse } from '../shared/safeJson';
import {
  DEFAULT_FOLLOW_UP_THRESHOLDS,
  DEFAULT_JOB_RANKING_WEIGHTS,
  type CanonicalIdentityPatch,
  type CareerRouteSummary,
  type CoverLetterDraftRecord,
  type CoverLetterRevision,
  type CoverLetterStatus,
  type EvidenceLinkRecord,
  type FollowUpThresholds,
  type InterviewSessionSummary,
  type JobRankingWeights,
  type JobSearchPreferences,
  type ParsedJobImportRow,
  type RecordLinkRecord,
  type ResumeVersionContent,
  type ResumeVersionRecord,
  type ResumeVersionStatus,
} from '../types';
import { readCanonicalRaw } from './identityAndEmployment';
import { asRecord, asString, KEYS } from './storageKeys';

export const CORE_RESUME_VERSIONS_KEY = 'career_engine_core_resume_versions_v1';
export const CORE_EVIDENCE_LINKS_KEY = 'career_engine_core_evidence_links_v1';
export const CORE_COVER_LETTERS_KEY = 'career_engine_core_cover_letters_v1';
export const CORE_JOB_PREFS_KEY = 'career_engine_core_job_prefs_v1';
export const CORE_RECORD_LINKS_KEY = 'career_engine_core_record_links_v1';

const MAX_RESUME_VERSIONS = 60;
const MAX_EVIDENCE_LINKS = 250;
const MAX_COVER_LETTERS = 80;
const MAX_LETTER_REVISIONS = 25;
const MAX_RECORD_LINKS = 400;

function readArray<T>(key: string, limit: number): T[] {
  if (typeof window === 'undefined') return [];
  const parsed = safeJsonParse<unknown>(window.localStorage.getItem(key));
  return Array.isArray(parsed) ? (parsed.slice(0, limit) as T[]) : [];
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(key, JSON.stringify(value));
}

function computeSimpleChecksum(value: unknown): string {
  const str = JSON.stringify(value);
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function clampWeight(n: unknown, fallback: number): number {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function clampDays(n: unknown, fallback: number, min = 1, max = 90): number {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeJobSearchPreferences(raw?: Partial<JobSearchPreferences> | null): JobSearchPreferences {
  const rw = (raw?.weights || {}) as Partial<JobRankingWeights>;
  const rt = (raw?.thresholds || {}) as Partial<FollowUpThresholds>;
  const initialFollowUpDays = clampDays(
    rt.initialFollowUpDays,
    DEFAULT_FOLLOW_UP_THRESHOLDS.initialFollowUpDays,
    1,
    60
  );
  const overdueRaw = clampDays(
    rt.overdueFollowUpDays,
    DEFAULT_FOLLOW_UP_THRESHOLDS.overdueFollowUpDays,
    2,
    90
  );
  return {
    schemaVersion: 1,
    weights: {
      skillOverlap: clampWeight(rw.skillOverlap, DEFAULT_JOB_RANKING_WEIGHTS.skillOverlap),
      evidenceDepth: clampWeight(rw.evidenceDepth, DEFAULT_JOB_RANKING_WEIGHTS.evidenceDepth),
      locationMatch: clampWeight(rw.locationMatch, DEFAULT_JOB_RANKING_WEIGHTS.locationMatch),
      careerRoute: clampWeight(rw.careerRoute, DEFAULT_JOB_RANKING_WEIGHTS.careerRoute),
      interviewActivity: clampWeight(rw.interviewActivity, DEFAULT_JOB_RANKING_WEIGHTS.interviewActivity),
      packageProgress: clampWeight(rw.packageProgress, DEFAULT_JOB_RANKING_WEIGHTS.packageProgress),
    },
    thresholds: {
      initialFollowUpDays,
      overdueFollowUpDays: Math.max(initialFollowUpDays + 1, overdueRaw),
      postInterviewDays: clampDays(
        rt.postInterviewDays,
        DEFAULT_FOLLOW_UP_THRESHOLDS.postInterviewDays,
        1,
        30
      ),
    },
    updatedAt: typeof raw?.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
  };
}

// --- P3-02 Resume Version Repository ---

export const resumeVersionsRepository = {
  list(): ResumeVersionRecord[] {
    return readArray<ResumeVersionRecord>(CORE_RESUME_VERSIONS_KEY, MAX_RESUME_VERSIONS).map((r) => ({
      ...r,
      schemaVersion: 1,
    }));
  },

  getById(id: string): ResumeVersionRecord | undefined {
    return this.list().find((r) => r.id === id);
  },

  /**
   * Executor-only write: inserts a new immutable resume snapshot or updates a draft snapshot.
   * Refuses silent in-place overwriting of an approved resume version — callers must supply
   * a new version ID linked via `parentVersionId`.
   */
  save(input: {
    id?: string;
    label: string;
    sourceResumeId: string;
    sourceWorkspace: ResumeVersionRecord['sourceWorkspace'];
    targetRole: string;
    targetOpportunityId?: string;
    parentVersionId?: string;
    notes?: string;
    status?: ResumeVersionStatus;
    content: ResumeVersionContent;
    alsoCreateCareerDocDraft?: boolean;
  }): { before: string; after: string; record: ResumeVersionRecord } {
    const current = this.list();
    const existing = input.id ? current.find((r) => r.id === input.id) : undefined;
    if (existing && existing.status === 'approved') {
      throw new Error(
        `Approved resume version "${existing.label}" (v${existing.versionNumber}) cannot be overwritten in place. Save a new draft snapshot instead.`
      );
    }
    const now = new Date().toISOString();
    const highestNum = current.reduce((max, r) => Math.max(max, r.versionNumber || 0), 0);
    const record: ResumeVersionRecord = {
      schemaVersion: 1,
      id: existing ? existing.id : input.id || makeCoreId('rver'),
      label: input.label.trim() || `Resume Snapshot v${highestNum + 1}`,
      versionNumber: existing ? existing.versionNumber : highestNum + 1,
      sourceResumeId: input.sourceResumeId || 'canonical-master',
      sourceWorkspace: input.sourceWorkspace || 'readiness-hub',
      targetRole: input.targetRole.trim(),
      targetOpportunityId: input.targetOpportunityId,
      status: input.status === 'approved' ? 'approved' : input.status === 'archived' ? 'archived' : 'draft',
      parentVersionId: input.parentVersionId,
      notes: (input.notes || '').trim(),
      checksum: computeSimpleChecksum(input.content),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      approvedAt: input.status === 'approved' ? now : existing?.approvedAt ?? null,
      content: input.content,
    };

    const next = existing
      ? [record, ...current.filter((r) => r.id !== existing.id)]
      : [record, ...current];
    writeJson(CORE_RESUME_VERSIONS_KEY, next.slice(0, MAX_RESUME_VERSIONS));

    let careerDocSuffix = '';
    if (input.alsoCreateCareerDocDraft && typeof window !== 'undefined') {
      const wsRaw = safeJsonParse<Record<string, unknown>>(
        window.localStorage.getItem(KEYS.careerDocWorkspace)
      );
      if (wsRaw && Array.isArray(wsRaw.resumes)) {
        const templateBase = asRecord(wsRaw.resumes[0]) || {};
        const draftId = makeCoreId('res');
        const restoredDoc = {
          ...templateBase,
          id: draftId,
          name: `${record.label} (Draft Copy)`,
          version: record.versionNumber,
          isMaster: false,
          linkedJobId: record.targetOpportunityId,
          personal: {
            ...(asRecord(templateBase.personal) || {}),
            fullName: record.content.fullName,
            title: record.content.headline,
            email: record.content.email,
            phone: record.content.phone,
            location: record.content.location,
            linkedin: asString(asRecord(templateBase.personal)?.linkedin),
            portfolio: asString(asRecord(templateBase.personal)?.portfolio),
            website: asString(asRecord(templateBase.personal)?.website),
          },
          summary: {
            ...(asRecord(templateBase.summary) || {}),
            headline: record.content.headline,
            summary: record.content.summary,
            careerObjectives: asString(asRecord(templateBase.summary)?.careerObjectives),
          },
          workExperience: record.content.roles.map((role) => ({
            id: role.id || makeCoreId('exp'),
            company: role.company,
            position: role.title,
            location: role.location || '',
            employmentType: 'Full-time',
            startDate: role.startDate,
            endDate: role.endDate,
            isCurrent: /^present|current$/i.test(role.endDate.trim()),
            responsibilities: [...role.bullets],
            achievements: [],
            technologies: [],
          })),
          skills: {
            technical: [...record.content.skills],
            software: [],
            professional: [],
            industry: [],
          },
          createdAt: now,
          updatedAt: now,
        };
        wsRaw.resumes = [restoredDoc, ...wsRaw.resumes];
        wsRaw.activeResumeId = draftId;
        wsRaw.updatedAt = now;
        writeJson(KEYS.careerDocWorkspace, wsRaw);
        careerDocSuffix = ' · added non-destructive draft copy in Career Doc';
      }
    }

    return {
      before: existing
        ? `Draft "${existing.label}" (v${existing.versionNumber})`
        : `${current.length} saved resume version(s)`,
      after: `Saved ${record.status} snapshot "${record.label}" (v${record.versionNumber}, ${record.content.roles.length} role(s))${careerDocSuffix}`,
      record,
    };
  },

  updateStatus(
    id: string,
    status: ResumeVersionStatus
  ): { before: string; after: string; record: ResumeVersionRecord } {
    const current = this.list();
    const existing = current.find((r) => r.id === id);
    if (!existing) {
      throw new Error(`Resume version ${id} was not found.`);
    }
    if (existing.status === 'approved' && status === 'draft') {
      throw new Error(
        `Approved resume version "${existing.label}" stays immutable. Use Restore as Draft to fork a new draft version.`
      );
    }
    const now = new Date().toISOString();
    const updated: ResumeVersionRecord = {
      ...existing,
      status,
      updatedAt: now,
      approvedAt: status === 'approved' ? now : existing.approvedAt ?? null,
    };
    writeJson(
      CORE_RESUME_VERSIONS_KEY,
      current.map((r) => (r.id === id ? updated : r))
    );
    return {
      before: `"${existing.label}" (v${existing.versionNumber}) status: ${existing.status}`,
      after: `"${updated.label}" (v${updated.versionNumber}) status: ${updated.status}`,
      record: updated,
    };
  },
};

// --- P3-03 Evidence Relationship Repository ---

export const evidenceLinksRepository = {
  list(): EvidenceLinkRecord[] {
    return readArray<EvidenceLinkRecord>(CORE_EVIDENCE_LINKS_KEY, MAX_EVIDENCE_LINKS).map((e) => ({
      ...e,
      schemaVersion: 1,
    }));
  },

  upsert(input: Omit<EvidenceLinkRecord, 'schemaVersion' | 'id' | 'createdAt'> & { id?: string }): {
    before: string;
    after: string;
    record: EvidenceLinkRecord;
  } {
    const current = this.list();
    const dup = current.find(
      (e) =>
        e.fromKind === input.fromKind &&
        e.fromId.toLowerCase() === input.fromId.toLowerCase() &&
        e.toKind === input.toKind &&
        e.toId.toLowerCase() === input.toId.toLowerCase()
    );
    const now = new Date().toISOString();
    const record: EvidenceLinkRecord = {
      schemaVersion: 1,
      id: dup?.id || input.id || makeCoreId('evl'),
      fromKind: input.fromKind,
      fromId: input.fromId.trim(),
      fromLabel: input.fromLabel.trim(),
      toKind: input.toKind,
      toId: input.toId.trim(),
      toLabel: input.toLabel.trim(),
      toRef: input.toRef.trim(),
      note: (input.note || '').trim(),
      verified: Boolean(input.verified),
      createdAt: dup?.createdAt || now,
    };
    const next = dup
      ? [record, ...current.filter((e) => e.id !== dup.id)]
      : [record, ...current];
    writeJson(CORE_EVIDENCE_LINKS_KEY, next.slice(0, MAX_EVIDENCE_LINKS));
    return {
      before: `${current.length} evidence link(s)`,
      after: dup
        ? `Updated evidence link: ${record.fromLabel} → ${record.toLabel}`
        : `Linked ${record.fromLabel} → ${record.toLabel} (${next.length} total)`,
      record,
    };
  },

  remove(id: string): { before: string; after: string; removed: boolean } {
    const current = this.list();
    const target = current.find((e) => e.id === id);
    if (!target) {
      return { before: `${current.length} evidence link(s)`, after: 'Link not found', removed: false };
    }
    const next = current.filter((e) => e.id !== id);
    writeJson(CORE_EVIDENCE_LINKS_KEY, next);
    return {
      before: `${current.length} evidence link(s)`,
      after: `Removed evidence link: ${target.fromLabel} → ${target.toLabel} (${next.length} remaining)`,
      removed: true,
    };
  },
};

// --- P3-10 Cover Letter Draft & Revision Repository ---

export const coverLettersRepository = {
  list(): CoverLetterDraftRecord[] {
    return readArray<CoverLetterDraftRecord>(CORE_COVER_LETTERS_KEY, MAX_COVER_LETTERS).map((c) => ({
      ...c,
      schemaVersion: 1,
    }));
  },

  getById(id: string): CoverLetterDraftRecord | undefined {
    return this.list().find((c) => c.id === id);
  },

  saveRevision(input: {
    id?: string;
    title: string;
    company: string;
    roleTitle: string;
    opportunityId?: string;
    applicationId?: string;
    sourceCoverLetterId?: string;
    status?: CoverLetterStatus;
    revision: Omit<CoverLetterRevision, 'revision' | 'createdAt'>;
  }): { before: string; after: string; record: CoverLetterDraftRecord } {
    const current = this.list();
    const existing = input.id ? current.find((c) => c.id === input.id) : undefined;
    const now = new Date().toISOString();
    const nextRevNum = existing ? existing.revisions.reduce((m, r) => Math.max(m, r.revision), 0) + 1 : 1;
    const revEntry: CoverLetterRevision = {
      ...input.revision,
      revision: nextRevNum,
      bodyParagraphs: input.revision.bodyParagraphs.map((p) => p.trim()).filter(Boolean),
      citedBulletIds: Array.from(new Set(input.revision.citedBulletIds || [])),
      createdAt: now,
    };
    const status: CoverLetterStatus =
      input.status === 'approved'
        ? 'approved'
        : input.status === 'archived'
        ? 'archived'
        : 'draft';

    const record: CoverLetterDraftRecord = existing
      ? {
          ...existing,
          schemaVersion: 1,
          title: input.title.trim() || existing.title,
          company: input.company.trim() || existing.company,
          roleTitle: input.roleTitle.trim() || existing.roleTitle,
          opportunityId: input.opportunityId ?? existing.opportunityId,
          applicationId: input.applicationId ?? existing.applicationId,
          sourceCoverLetterId: input.sourceCoverLetterId ?? existing.sourceCoverLetterId,
          status,
          activeRevision: nextRevNum,
          revisions: [revEntry, ...existing.revisions].slice(0, MAX_LETTER_REVISIONS),
          updatedAt: now,
          approvedAt: status === 'approved' ? now : existing.approvedAt ?? null,
        }
      : {
          schemaVersion: 1,
          id: input.id || makeCoreId('clet'),
          title: input.title.trim() || `Cover Letter — ${input.roleTitle || 'Role'} @ ${input.company || 'Employer'}`,
          company: input.company.trim() || 'Employer',
          roleTitle: input.roleTitle.trim() || 'Role',
          opportunityId: input.opportunityId,
          applicationId: input.applicationId,
          sourceCoverLetterId: input.sourceCoverLetterId,
          status,
          activeRevision: 1,
          revisions: [revEntry],
          createdAt: now,
          updatedAt: now,
          approvedAt: status === 'approved' ? now : null,
        };

    const next = existing
      ? [record, ...current.filter((c) => c.id !== existing.id)]
      : [record, ...current];
    writeJson(CORE_COVER_LETTERS_KEY, next.slice(0, MAX_COVER_LETTERS));

    return {
      before: existing
        ? `"${existing.title}" rev ${existing.activeRevision} (${existing.status})`
        : `${current.length} saved cover letter draft(s)`,
      after: `Saved "${record.title}" rev ${record.activeRevision} (${record.status}, prior revisions preserved)`,
      record,
    };
  },
};

// --- P3-06/P3-07 Job Ranking Criteria & Follow-Up Cadence Preferences ---

export const jobSearchPrefsRepository = {
  read(): JobSearchPreferences {
    if (typeof window === 'undefined') return normalizeJobSearchPreferences(null);
    const parsed = safeJsonParse<Partial<JobSearchPreferences>>(
      window.localStorage.getItem(CORE_JOB_PREFS_KEY)
    );
    return normalizeJobSearchPreferences(parsed);
  },

  save(prefs: Partial<JobSearchPreferences>): { before: string; after: string; prefs: JobSearchPreferences } {
    const prev = this.read();
    const next = normalizeJobSearchPreferences({ ...prefs, updatedAt: new Date().toISOString() });
    writeJson(CORE_JOB_PREFS_KEY, next);
    return {
      before: `Follow-ups ${prev.thresholds.initialFollowUpDays}d/${prev.thresholds.overdueFollowUpDays}d · skill weight ${prev.weights.skillOverlap}`,
      after: `Follow-ups ${next.thresholds.initialFollowUpDays}d/${next.thresholds.overdueFollowUpDays}d · skill weight ${next.weights.skillOverlap}`,
      prefs: next,
    };
  },
};

// --- P3-12 Cross-Workspace Record Link Graph ---

export const recordLinksRepository = {
  list(): RecordLinkRecord[] {
    return readArray<RecordLinkRecord>(CORE_RECORD_LINKS_KEY, MAX_RECORD_LINKS).map((l) => ({
      ...l,
      schemaVersion: 1,
    }));
  },

  upsert(input: Omit<RecordLinkRecord, 'schemaVersion' | 'id' | 'createdAt' | 'origin'> & { id?: string }): {
    before: string;
    after: string;
    record: RecordLinkRecord;
  } {
    const current = this.list();
    const dup = current.find(
      (l) =>
        (l.fromType === input.fromType &&
          l.fromId === input.fromId &&
          l.toType === input.toType &&
          l.toId === input.toId) ||
        (l.fromType === input.toType &&
          l.fromId === input.toId &&
          l.toType === input.fromType &&
          l.toId === input.fromId)
    );
    const now = new Date().toISOString();
    const record: RecordLinkRecord = {
      schemaVersion: 1,
      id: dup?.id || input.id || makeCoreId('lnk'),
      fromType: input.fromType,
      fromId: input.fromId.trim(),
      fromLabel: input.fromLabel.trim(),
      toType: input.toType,
      toId: input.toId.trim(),
      toLabel: input.toLabel.trim(),
      relation: input.relation.trim() || 'linked-to',
      origin: 'user-approved',
      createdAt: dup?.createdAt || now,
    };
    const next = dup
      ? [record, ...current.filter((l) => l.id !== dup.id)]
      : [record, ...current];
    writeJson(CORE_RECORD_LINKS_KEY, next.slice(0, MAX_RECORD_LINKS));
    return {
      before: `${current.length} workspace record link(s)`,
      after: dup
        ? `Confirmed link ${record.fromLabel} → ${record.toLabel}`
        : `Linked ${record.fromType} (${record.fromLabel}) → ${record.toType} (${record.toLabel})`,
      record,
    };
  },

  remove(id: string): { before: string; after: string; removed: boolean } {
    const current = this.list();
    const target = current.find((l) => l.id === id);
    if (!target) {
      return { before: `${current.length} workspace record link(s)`, after: 'Link not found', removed: false };
    }
    const next = current.filter((l) => l.id !== id);
    writeJson(CORE_RECORD_LINKS_KEY, next);
    return {
      before: `${current.length} workspace record link(s)`,
      after: `Removed link ${target.fromLabel} → ${target.toLabel}`,
      removed: true,
    };
  },
};

// --- Executor-only writers against preserved existing stores ---

export function patchCanonicalIdentityFields(patch: CanonicalIdentityPatch): {
  before: string;
  after: string;
  updatedFields: string[];
} {
  const existing = readCanonicalRaw() || {
    identity: {},
    skills: [],
    workExperience: [],
    portfolio: [],
  };
  const idObj = { ...(asRecord(existing.identity) || {}) };
  const keys: Array<keyof CanonicalIdentityPatch> = [
    'fullName',
    'headline',
    'location',
    'email',
    'phone',
    'bio',
  ];
  const updatedFields: string[] = [];
  for (const key of keys) {
    if (typeof patch[key] === 'string') {
      const nextVal = patch[key]!.trim();
      if (nextVal !== asString(idObj[key])) {
        idObj[key] = nextVal;
        updatedFields.push(key);
      }
    }
  }
  const now = new Date().toISOString();
  const nextDoc = {
    ...existing,
    identity: idObj,
    updatedAt: now,
  };
  writeJson(KEYS.canonicalProfile, nextDoc);
  return {
    before: `${asString(asRecord(existing.identity)?.fullName) || 'Unnamed profile'} · ${asString(asRecord(existing.identity)?.headline) || 'No headline'}`,
    after:
      updatedFields.length > 0
        ? `Updated canonical identity field(s): ${updatedFields.join(', ')}`
        : 'Canonical identity already matched supplied fields',
    updatedFields,
  };
}

export function importOpportunitiesIntoPrimary(rows: ParsedJobImportRow[]): {
  before: string;
  after: string;
  addedCount: number;
  updatedCount: number;
} {
  const raw =
    typeof window !== 'undefined'
      ? safeJsonParse<unknown>(window.localStorage.getItem(KEYS.primarySavedJobs))
      : null;
  const list: Record<string, unknown>[] = Array.isArray(raw)
    ? raw.map((x) => ({ ...(asRecord(x) || {}) }))
    : Array.isArray(asRecord(raw)?.jobs)
    ? (asRecord(raw)!.jobs as unknown[]).map((x) => ({ ...(asRecord(x) || {}) }))
    : [];
  const beforeCount = list.length;
  const now = new Date().toISOString();
  let addedCount = 0;
  let updatedCount = 0;

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const row of rows) {
    const rowUrl = row.url.trim().toLowerCase().replace(/\/+$/, '');
    const existingIdx = list.findIndex((item) => {
      const itemUrl = (asString(item.url) || asString(item.applyUrl) || asString(item.link))
        .toLowerCase()
        .replace(/\/+$/, '');
      if (rowUrl && itemUrl && rowUrl === itemUrl) return true;
      const it = norm(asString(item.title) || asString(item.position) || asString(item.role));
      const ic = norm(asString(item.company) || asString(item.companyName));
      return Boolean(it && ic && it === norm(row.title) && ic === norm(row.company));
    });

    if (existingIdx >= 0) {
      const prev = list[existingIdx];
      const prevDesc = asString(prev.description);
      list[existingIdx] = {
        ...prev,
        ...(row.location && row.location !== 'Unknown' ? { location: row.location } : {}),
        ...(row.workMode !== 'unknown' ? { workMode: row.workMode } : {}),
        ...(row.salaryText ? { salary: row.salaryText } : {}),
        ...(row.url ? { url: row.url } : {}),
        ...(row.description.trim().length > prevDesc.length ? { description: row.description.trim() } : {}),
        updatedAt: now,
      };
      updatedCount += 1;
    } else {
      list.unshift({
        id: makeCoreId('job'),
        title: row.title.trim(),
        company: row.company.trim(),
        location: row.location.trim() === 'Unknown' ? '' : row.location.trim(),
        workMode: row.workMode,
        ...(row.salaryText ? { salary: row.salaryText } : {}),
        status: row.status.trim() || 'Saved',
        url: row.url.trim(),
        description: row.description.trim(),
        importSource: row.sourceMode,
        savedAt: now,
        updatedAt: now,
      });
      addedCount += 1;
    }
  }

  writeJson(KEYS.primarySavedJobs, list);
  return {
    before: `${beforeCount} saved job(s) in ${KEYS.primarySavedJobs}`,
    after: `${list.length} saved job(s) (+${addedCount} added, ${updatedCount} merged/enriched)`,
    addedCount,
    updatedCount,
  };
}

export function enrichOpportunityDescription(input: {
  opportunityId: string;
  title: string;
  company: string;
  location?: string;
  url?: string;
  description: string;
  salaryText?: string | null;
  workMode?: 'remote' | 'hybrid' | 'onsite' | 'unknown';
}): { before: string; after: string } {
  const res = importOpportunitiesIntoPrimary([
    {
      title: input.title,
      company: input.company,
      location: input.location || '',
      workMode: input.workMode || 'unknown',
      salaryText: input.salaryText ?? null,
      url: input.url || '',
      status: 'Saved',
      description: input.description,
      sourceMode: 'paste',
      unknownFields: [],
    },
  ]);
  return {
    before: `Opportunity "${input.title} @ ${input.company}" (${res.before})`,
    after: `Saved ${input.description.trim().length} character(s) of posting text for "${input.title} @ ${input.company}"`,
  };
}

export function assignOpportunityToCareerRoute(input: {
  jobId: string;
  title: string;
  company: string;
  routeId: string;
  routeName: string;
  source?: string;
}): { before: string; after: string } {
  const existingRaw =
    typeof window !== 'undefined'
      ? safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.careerPlanJobRoutes))
      : null;
  const map: Record<string, Record<string, unknown>> = {};
  if (existingRaw) {
    for (const [k, v] of Object.entries(existingRaw)) {
      const rec = asRecord(v);
      if (rec) map[k] = { ...rec };
    }
  }
  const prevEntry = map[input.jobId];
  const prevRoutes = Array.isArray(prevEntry?.routeIds)
    ? prevEntry.routeIds.filter((x): x is string => typeof x === 'string')
    : [];
  const nextRoutes = Array.from(new Set([...prevRoutes, input.routeId]));
  map[input.jobId] = {
    ...(prevEntry || {}),
    jobId: input.jobId,
    title: input.title,
    company: input.company,
    source: input.source || 'saved',
    routeIds: nextRoutes,
    updatedAt: new Date().toISOString(),
  };
  writeJson(KEYS.careerPlanJobRoutes, map);
  return {
    before: `${prevRoutes.length} route assignment(s) for ${input.title} @ ${input.company}`,
    after: `Assigned "${input.title} @ ${input.company}" to Career Plan route "${input.routeName}"`,
  };
}

export function readInterviewSessionSummaries(): InterviewSessionSummary[] {
  if (typeof window === 'undefined') return [];
  const raw = safeJsonParse<Record<string, unknown>>(
    window.localStorage.getItem(KEYS.interviewSessions)
  );
  const list = Array.isArray(raw?.sessions) ? raw.sessions : [];
  return list
    .map((entry, idx) => {
      const r = asRecord(entry);
      if (!r) return null;
      return {
        id: asString(r.id, `int-${idx}`),
        company: asString(r.company, 'Employer'),
        position: asString(r.position, 'Role'),
        updatedAt: asString(r.updatedAt) || asString(r.createdAt) || null,
      };
    })
    .filter((x): x is InterviewSessionSummary => Boolean(x));
}

export function readCareerRouteSummaries(): CareerRouteSummary[] {
  if (typeof window === 'undefined') return [];
  const raw = safeJsonParse<Record<string, unknown>>(
    window.localStorage.getItem(KEYS.careerPlanState)
  );
  const activeId = asString(raw?.activeRouteId);
  const routes = Array.isArray(raw?.routes) ? raw.routes : [];
  return routes
    .map((entry) => {
      const r = asRecord(entry);
      if (!r) return null;
      const id = asString(r.id);
      if (!id) return null;
      return {
        id,
        name: asString(r.name, id),
        isActive: id === activeId,
      };
    })
    .filter((x): x is CareerRouteSummary => Boolean(x));
}
