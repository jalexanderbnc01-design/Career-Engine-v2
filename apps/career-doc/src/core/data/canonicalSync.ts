import {
  readMainUiWorkspace,
  ShellStorageBridge,
  writeMainUiWorkspace,
} from '../shared/mainUiStorage';
import type {
  CanonicalSyncComparison,
  DiffLine,
  FieldSelectionMap,
  SyncFieldChoice,
  SyncFieldComparison,
} from '../types';
import { readCanonicalRaw, readCompiledRaw } from './identityAndEmployment';
import { asRecord, asString, asStringArray, KEYS } from './storageKeys';

function previewText(val: string, maxLen = 76): string {
  const clean = val.replace(/\s+/g, ' ').trim();
  if (!clean) return '(empty)';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function extractCanonicalSkillNames(canonical: Record<string, unknown> | null): string[] {
  const raw = Array.isArray(canonical?.skills) ? canonical.skills : [];
  return raw
    .map((s) => (typeof s === 'string' ? s.trim() : asString(asRecord(s)?.name)))
    .filter(Boolean);
}

function sameStringList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = a.map((x) => x.toLowerCase()).sort();
  const sb = b.map((x) => x.toLowerCase()).sort();
  return sa.every((v, i) => v === sb[i]);
}

function compareScalarField(
  fieldKey: string,
  label: string,
  target: 'legacy-mirror' | 'compiled-profile',
  canonicalVal: string,
  targetVal: string
): SyncFieldComparison {
  const c = canonicalVal.trim();
  const t = targetVal.trim();
  if (c === t) {
    return {
      fieldKey,
      label,
      target,
      authority: 'canonical',
      status: 'aligned',
      canonicalPreview: previewText(c),
      targetPreview: previewText(t),
      recommendedChoice: 'skip',
      note: 'Values match.',
    };
  }
  if (c && !t) {
    return {
      fieldKey,
      label,
      target,
      authority: 'canonical',
      status: 'missing-in-target',
      canonicalPreview: previewText(c),
      targetPreview: '(empty)',
      recommendedChoice: 'canonical',
      note: 'Present in canonical profile; missing in mirror.',
    };
  }
  if (!c && t) {
    return {
      fieldKey,
      label,
      target,
      authority: 'canonical',
      status: 'missing-in-canonical',
      canonicalPreview: '(empty)',
      targetPreview: previewText(t),
      recommendedChoice: 'keep-legacy',
      note: 'Only populated in target store; preserved by default unless overridden.',
    };
  }
  return {
    fieldKey,
    label,
    target,
    authority: 'canonical',
    status: 'drifted',
    canonicalPreview: previewText(c),
    targetPreview: previewText(t),
    recommendedChoice: 'canonical',
    note: 'Canonical master profile wins by default; toggle to keep legacy or skip.',
  };
}

/**
 * Computes field-level comparisons between the canonical master profile,
 * the legacy shell workspace mirror, and the derived compiled profile context.
 */
export function buildCanonicalSyncComparison(
  bridge?: ShellStorageBridge
): CanonicalSyncComparison {
  const canonical = readCanonicalRaw();
  const compiled = readCompiledRaw();
  const mainWs = readMainUiWorkspace(bridge);
  const idObj = asRecord(canonical?.identity) || {};
  const legacyProfile = asRecord(mainWs?.profile) || {};

  const canonicalPresent = Boolean(canonical);
  const legacyPresent = Object.keys(legacyProfile).length > 0;
  const compiledPresent = Boolean(compiled);
  const canonicalUpdatedAt = asString(canonical?.updatedAt) || null;
  const compiledAt = asString(compiled?.compiledAt) || asString(compiled?.updatedAt) || null;

  const canonicalSkills = extractCanonicalSkillNames(canonical);
  const canonicalExp = Array.isArray(canonical?.workExperience) ? canonical.workExperience : [];
  const legacyExp = Array.isArray(legacyProfile.experience) ? legacyProfile.experience : [];
  const legacyMissingBullets = legacyExp.filter((e) => !Array.isArray(asRecord(e)?.bullets)).length;
  const legacySkillsValid = Array.isArray(legacyProfile.skills);
  const legacySoftwareValid = Array.isArray(legacyProfile.software);
  const legacySkills = asStringArray(legacyProfile.skills);
  const legacySoftware = asStringArray(legacyProfile.software);

  const legacyFields: SyncFieldComparison[] = [];
  if (canonicalPresent || legacyPresent) {
    legacyFields.push(
      compareScalarField('name', 'Full name', 'legacy-mirror', asString(idObj.fullName), asString(legacyProfile.name)),
      compareScalarField('title', 'Headline / title', 'legacy-mirror', asString(idObj.headline), asString(legacyProfile.title)),
      compareScalarField('location', 'Location', 'legacy-mirror', asString(idObj.location), asString(legacyProfile.location)),
      compareScalarField('email', 'Email', 'legacy-mirror', asString(idObj.email), asString(legacyProfile.email)),
      compareScalarField('phone', 'Phone', 'legacy-mirror', asString(idObj.phone), asString(legacyProfile.phone)),
      compareScalarField('summary', 'Bio / summary', 'legacy-mirror', asString(idObj.bio), asString(legacyProfile.summary)),
      {
        fieldKey: 'skills',
        label: 'Skills list',
        target: 'legacy-mirror',
        authority: legacySkillsValid ? 'canonical' : 'derived-schema',
        status: !legacySkillsValid
          ? 'schema-risk'
          : canonicalPresent && canonicalSkills.length > 0 && !sameStringList(canonicalSkills, legacySkills)
          ? 'drifted'
          : 'aligned',
        canonicalPreview: `${canonicalSkills.length} skill(s)`,
        targetPreview: legacySkillsValid ? `${legacySkills.length} skill(s)` : 'missing skills[] array',
        recommendedChoice:
          !legacySkillsValid || (canonicalPresent && canonicalSkills.length > 0 && !sameStringList(canonicalSkills, legacySkills))
            ? 'canonical'
            : 'skip',
        requiredForSafety: !legacySkillsValid,
        note: legacySkillsValid
          ? 'Array schema intact.'
          : 'Legacy skills field is not an array; repairing prevents render crashes.',
      },
      {
        fieldKey: 'software',
        label: 'Software list',
        target: 'legacy-mirror',
        authority: legacySoftwareValid ? 'canonical' : 'derived-schema',
        status: !legacySoftwareValid
          ? 'schema-risk'
          : canonicalPresent && canonicalSkills.length > 0 && !sameStringList(canonicalSkills, legacySoftware)
          ? 'drifted'
          : 'aligned',
        canonicalPreview: `${canonicalSkills.length} item(s)`,
        targetPreview: legacySoftwareValid ? `${legacySoftware.length} item(s)` : 'missing software[] array',
        recommendedChoice:
          !legacySoftwareValid || (canonicalPresent && canonicalSkills.length > 0 && !sameStringList(canonicalSkills, legacySoftware))
            ? 'canonical'
            : 'skip',
        requiredForSafety: !legacySoftwareValid,
        note: legacySoftwareValid
          ? 'Array schema intact.'
          : 'Legacy software field is not an array; repairing prevents render crashes.',
      },
      {
        fieldKey: 'experience',
        label: 'Employment roles & bullets[]',
        target: 'legacy-mirror',
        authority: legacyMissingBullets > 0 ? 'derived-schema' : 'canonical',
        status:
          legacyMissingBullets > 0
            ? 'schema-risk'
            : canonicalPresent && canonicalExp.length !== legacyExp.length
            ? 'drifted'
            : 'aligned',
        canonicalPreview: `${canonicalExp.length} role(s)`,
        targetPreview: `${legacyExp.length} role(s) (${legacyMissingBullets} missing bullets[])`,
        recommendedChoice:
          legacyMissingBullets > 0 || (canonicalPresent && canonicalExp.length !== legacyExp.length)
            ? 'canonical'
            : 'skip',
        requiredForSafety: legacyMissingBullets > 0,
        note:
          legacyMissingBullets > 0
            ? 'Required bullets[] array missing on legacy role entry (known XELIME crash risk).'
            : canonicalPresent && canonicalExp.length !== legacyExp.length
            ? 'Role count differs from canonical employment history.'
            : 'Role count and bullets[] arrays are valid.',
      }
    );
  }

  const compiledFields: SyncFieldComparison[] = [];
  if (canonicalPresent) {
    const compId = asRecord(compiled?.identity) || compiled || {};
    const compSkills = asStringArray(compiled?.skills);
    const compExpCount = typeof compiled?.experienceCount === 'number' ? compiled.experienceCount : -1;
    const isTimestampOlder = Boolean(
      canonicalUpdatedAt && (!compiledAt || Date.parse(canonicalUpdatedAt) > Date.parse(compiledAt) + 1000)
    );
    compiledFields.push(
      compareScalarField('fullName', 'Compiled full name', 'compiled-profile', asString(idObj.fullName), asString(compId.fullName) || asString(compiled?.name)),
      compareScalarField('headline', 'Compiled headline', 'compiled-profile', asString(idObj.headline), asString(compId.headline) || asString(compiled?.title)),
      compareScalarField('location', 'Compiled location', 'compiled-profile', asString(idObj.location), asString(compId.location)),
      compareScalarField('summary', 'Compiled summary', 'compiled-profile', asString(idObj.bio), asString(compiled?.summary)),
      {
        fieldKey: 'skills',
        label: 'Compiled skills',
        target: 'compiled-profile',
        authority: 'canonical',
        status: !compiledPresent
          ? 'missing-in-target'
          : !sameStringList(canonicalSkills, compSkills)
          ? 'drifted'
          : 'aligned',
        canonicalPreview: `${canonicalSkills.length} skill(s)`,
        targetPreview: compiledPresent ? `${compSkills.length} skill(s)` : '(missing)',
        recommendedChoice: !compiledPresent || !sameStringList(canonicalSkills, compSkills) ? 'canonical' : 'skip',
        note: 'Derived context read by downstream prompt builders.',
      },
      {
        fieldKey: 'experienceCount',
        label: 'Compiled experience count',
        target: 'compiled-profile',
        authority: 'canonical',
        status: !compiledPresent
          ? 'missing-in-target'
          : compExpCount !== canonicalExp.length
          ? 'drifted'
          : 'aligned',
        canonicalPreview: `${canonicalExp.length} role(s)`,
        targetPreview: compiledPresent ? `${compExpCount >= 0 ? compExpCount : 'unset'} role(s)` : '(missing)',
        recommendedChoice: !compiledPresent || compExpCount !== canonicalExp.length ? 'canonical' : 'skip',
        note: 'Derived counter synced from canonical workExperience.',
      },
      {
        fieldKey: 'compiledAt',
        label: 'Freshness timestamp',
        target: 'compiled-profile',
        authority: 'derived-schema',
        status: !compiledPresent ? 'missing-in-target' : isTimestampOlder ? 'drifted' : 'aligned',
        canonicalPreview: canonicalUpdatedAt || 'present',
        targetPreview: compiledAt || '(missing)',
        recommendedChoice: !compiledPresent || isTimestampOlder ? 'canonical' : 'skip',
        note: isTimestampOlder ? 'Canonical profile was saved more recently.' : 'Snapshot timestamp is current.',
      }
    );
  }

  const countDrift = (rows: SyncFieldComparison[]) =>
    rows.filter((r) => r.status !== 'aligned' && !(r.status === 'missing-in-canonical')).length;

  return {
    capturedAt: new Date().toISOString(),
    canonicalPresent,
    legacyPresent,
    compiledPresent,
    canonicalUpdatedAt,
    compiledAt,
    legacyFields,
    compiledFields,
    legacyDriftCount: countDrift(legacyFields),
    compiledDriftCount: countDrift(compiledFields),
    hasSchemaRisk: legacyFields.some((r) => r.status === 'schema-risk'),
  };
}

export function buildDefaultFieldSelections(rows: SyncFieldComparison[]): FieldSelectionMap {
  const map: FieldSelectionMap = {};
  for (const row of rows) {
    if (row.status !== 'aligned') {
      map[row.fieldKey] = row.recommendedChoice;
    }
  }
  return map;
}

export function buildDiffLinesFromFieldSelections(
  rows: SyncFieldComparison[],
  selections?: FieldSelectionMap
): DiffLine[] {
  const active = selections || buildDefaultFieldSelections(rows);
  const lines: DiffLine[] = [];
  for (const row of rows) {
    const choice: SyncFieldChoice = active[row.fieldKey] || (row.status === 'aligned' ? 'skip' : row.recommendedChoice);
    if (row.status === 'aligned' && choice === 'skip') continue;
    if (choice === 'canonical') {
      lines.push({
        field: row.label,
        before: row.targetPreview,
        after: `${row.canonicalPreview} (canonical)`,
      });
    } else if (choice === 'keep-legacy') {
      lines.push({
        field: row.label,
        before: row.targetPreview,
        after: `Retain target value (${row.targetPreview})`,
      });
    } else {
      lines.push({
        field: row.label,
        before: row.targetPreview,
        after: 'Skipped in this revision',
      });
    }
  }
  if (lines.length === 0) {
    lines.push({ field: 'Selection', before: 'No fields selected', after: 'No changes will be written' });
  }
  return lines;
}

/**
 * Executor-only selective legacy profile mirror synchronization supporting
 * user-approved per-field overrides (`canonical` | `keep-legacy` | `skip`).
 * Always protects required array types when `experience`, `skills`, or
 * `software` is included with `canonical` (or schema-repair).
 */
export function applySelectiveLegacyMirrorSync(
  fieldSelections?: FieldSelectionMap,
  bridge?: ShellStorageBridge
): { before: string; after: string; updatedFields: string[]; keptLegacyFields: string[] } {
  const canonical = readCanonicalRaw();
  const mainWs = readMainUiWorkspace(bridge) || {};
  const prevProfile = asRecord(mainWs.profile) || {};
  const nextProfile: Record<string, unknown> = { ...prevProfile };
  const idObj = asRecord(canonical?.identity) || {};
  const canonicalSkills = extractCanonicalSkillNames(canonical);
  const canonicalExp = Array.isArray(canonical?.workExperience) ? canonical.workExperience : [];
  const prevExp = Array.isArray(prevProfile.experience) ? prevProfile.experience : [];

  const comparison = buildCanonicalSyncComparison(bridge);
  const effective: FieldSelectionMap = {
    ...buildDefaultFieldSelections(comparison.legacyFields),
    ...(fieldSelections || {}),
  };

  const updatedFields: string[] = [];
  const keptLegacyFields: string[] = [];

  const scalarMap: Array<[string, string]> = [
    ['name', 'fullName'],
    ['title', 'headline'],
    ['location', 'location'],
    ['email', 'email'],
    ['phone', 'phone'],
    ['summary', 'bio'],
  ];

  for (const [legacyKey, canonicalKey] of scalarMap) {
    const choice = effective[legacyKey] || 'skip';
    if (choice === 'canonical' && canonical) {
      const nextVal = asString(idObj[canonicalKey]);
      if (nextVal !== asString(prevProfile[legacyKey])) {
        nextProfile[legacyKey] = nextVal;
        updatedFields.push(legacyKey);
      }
    } else if (choice === 'keep-legacy') {
      keptLegacyFields.push(legacyKey);
    }
  }

  const normalizeExpEntries = (entries: unknown[]) =>
    entries.map((entry) => {
      const r = asRecord(entry) || {};
      const items = asStringArray(r.responsibilities).length
        ? asStringArray(r.responsibilities)
        : asStringArray(r.bullets).length
        ? asStringArray(r.bullets)
        : asStringArray(r.highlights);
      return {
        ...r,
        company: asString(r.company, 'Organization'),
        role: asString(r.role) || asString(r.title, 'Role'),
        title: asString(r.title) || asString(r.role, 'Role'),
        dates: asString(r.dates) || [asString(r.startDate), asString(r.endDate)].filter(Boolean).join(' – '),
        location: asString(r.location),
        highlights: items,
        bullets: items,
      };
    });

  if (effective.skills === 'canonical' || !Array.isArray(prevProfile.skills)) {
    nextProfile.skills =
      effective.skills === 'canonical' && canonicalSkills.length
        ? canonicalSkills
        : asStringArray(prevProfile.skills);
    updatedFields.push('skills');
  } else if (effective.skills === 'keep-legacy') {
    keptLegacyFields.push('skills');
  }

  if (effective.software === 'canonical' || !Array.isArray(prevProfile.software)) {
    nextProfile.software =
      effective.software === 'canonical' && canonicalSkills.length
        ? canonicalSkills
        : asStringArray(prevProfile.software);
    updatedFields.push('software');
  } else if (effective.software === 'keep-legacy') {
    keptLegacyFields.push('software');
  }

  const missingBullets = prevExp.some((e) => !Array.isArray(asRecord(e)?.bullets));
  if (effective.experience === 'canonical' || missingBullets) {
    nextProfile.experience =
      effective.experience === 'canonical' && canonical && canonicalExp.length > 0
        ? normalizeExpEntries(canonicalExp)
        : normalizeExpEntries(prevExp);
    updatedFields.push('experience');
  } else if (effective.experience === 'keep-legacy') {
    keptLegacyFields.push('experience');
  }

  // Optional reverse backfill only if canonical exists & user left explicit mirror intact:
  // Canonical authority is NEVER silently overwritten during a mirror sync.
  mainWs.profile = nextProfile;
  writeMainUiWorkspace(mainWs, bridge);

  return {
    before: `${comparison.legacyDriftCount} drifted mirror field(s), ${prevExp.filter((e) => !Array.isArray(asRecord(e)?.bullets)).length} missing bullets[]`,
    after:
      updatedFields.length > 0
        ? `Synced [${updatedFields.join(', ')}]${keptLegacyFields.length ? ` · kept legacy [${keptLegacyFields.join(', ')}]` : ''}`
        : `No target fields altered${keptLegacyFields.length ? ` · kept legacy [${keptLegacyFields.join(', ')}]` : ''}`,
    updatedFields,
    keptLegacyFields,
  };
}

/**
 * Executor-only selective compiled profile snapshot refresh.
 */
export function applySelectiveCompiledProfileRefresh(
  fieldSelections?: FieldSelectionMap,
  bridge?: ShellStorageBridge
): { before: string; after: string; updatedFields: string[] } {
  const canonical = readCanonicalRaw();
  if (!canonical) {
    throw new Error('No canonical profile record exists to compile.');
  }
  const prev = readCompiledRaw() || {};
  const prevId = asRecord(prev.identity) || {};
  const idObj = asRecord(canonical.identity) || {};
  const canonicalSkills = extractCanonicalSkillNames(canonical);
  const canonicalExp = Array.isArray(canonical.workExperience) ? canonical.workExperience : [];
  const portfolio = Array.isArray(canonical.portfolio) ? canonical.portfolio : [];
  const comparison = buildCanonicalSyncComparison(bridge);
  const effective: FieldSelectionMap = {
    ...buildDefaultFieldSelections(comparison.compiledFields),
    ...(fieldSelections || {}),
  };
  const now = new Date().toISOString();
  const next: Record<string, unknown> = { ...prev };
  const nextId: Record<string, unknown> = { ...prevId };
  const updatedFields: string[] = [];

  const useCanonical = (key: string) =>
    !comparison.compiledPresent || (effective[key] ?? 'canonical') === 'canonical';

  if (useCanonical('fullName')) {
    next.fullName = asString(idObj.fullName);
    nextId.fullName = asString(idObj.fullName);
    updatedFields.push('fullName');
  }
  if (useCanonical('headline')) {
    next.headline = asString(idObj.headline);
    nextId.headline = asString(idObj.headline);
    updatedFields.push('headline');
  }
  if (useCanonical('location')) {
    next.location = asString(idObj.location);
    nextId.location = asString(idObj.location);
    updatedFields.push('location');
  }
  if (useCanonical('summary')) {
    next.summary = asString(idObj.bio);
    updatedFields.push('summary');
  }
  if (useCanonical('skills')) {
    next.skills = canonicalSkills;
    updatedFields.push('skills');
  }
  if (useCanonical('experienceCount')) {
    next.experienceCount = canonicalExp.length;
    next.portfolioCount = portfolio.length;
    updatedFields.push('experienceCount');
  }

  next.identity = nextId;
  next.compiledAt = now;
  next.updatedAt = now;
  next.compiledBy = 'career-engine-core-executor-v2';

  window.localStorage.setItem(KEYS.compiledProfile, JSON.stringify(next));
  return {
    before: comparison.compiledPresent
      ? `${comparison.compiledDriftCount} drifted compiled field(s) (${comparison.compiledAt || 'no timestamp'})`
      : 'Compiled profile snapshot missing',
    after: `Compiled snapshot updated (${updatedFields.join(', ') || 'timestamp refreshed'})`,
    updatedFields,
  };
}
