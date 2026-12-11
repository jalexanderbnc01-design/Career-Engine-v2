import {
  readMainUiWorkspace,
  ShellStorageBridge,
  writeMainUiWorkspace,
} from '../shared/mainUiStorage';
import { safeJsonParse } from '../shared/safeJson';
import type {
  LegacyProfileProposalSummary,
  NormalizedEmploymentRecord,
  NormalizedIdentity,
} from '../types';
import { asRecord, asString, asStringArray, KEYS } from './storageKeys';

export function readCanonicalRaw(): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  return safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.canonicalProfile));
}

export function readCompiledRaw(): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  return safeJsonParse<Record<string, unknown>>(window.localStorage.getItem(KEYS.compiledProfile));
}

export const identityRepository = {
  read(bridge?: ShellStorageBridge): NormalizedIdentity {
    const canonical = readCanonicalRaw();
    const compiled = readCompiledRaw();
    const mainWs = readMainUiWorkspace(bridge);
    const idObj = asRecord(canonical?.identity) || {};
    const legacyProfile = asRecord(mainWs?.profile) || {};

    const fullName = asString(idObj.fullName) || asString(legacyProfile.name);
    const headline = asString(idObj.headline) || asString(legacyProfile.title);
    const location = asString(idObj.location) || asString(legacyProfile.location);
    const email = asString(idObj.email) || asString(legacyProfile.email);
    const phone = asString(idObj.phone) || asString(legacyProfile.phone);
    const bio = asString(idObj.bio) || asString(legacyProfile.summary);
    const updatedAt = asString(canonical?.updatedAt) || null;

    const legacyName = asString(legacyProfile.name);
    const legacyTitle = asString(legacyProfile.title);
    const legacyLocation = asString(legacyProfile.location);
    const legacyExists = Object.keys(legacyProfile).length > 0;

    const legacyMirroredFieldsDrifted: string[] = [];
    if (canonical && legacyExists) {
      if (asString(idObj.fullName) && legacyName !== asString(idObj.fullName)) {
        legacyMirroredFieldsDrifted.push('name');
      }
      if (asString(idObj.headline) && legacyTitle !== asString(idObj.headline)) {
        legacyMirroredFieldsDrifted.push('title');
      }
      if (asString(idObj.location) && legacyLocation !== asString(idObj.location)) {
        legacyMirroredFieldsDrifted.push('location');
      }
      if (!Array.isArray(legacyProfile.skills)) {
        legacyMirroredFieldsDrifted.push('skills[]');
      }
      if (!Array.isArray(legacyProfile.software)) {
        legacyMirroredFieldsDrifted.push('software[]');
      }
    }

    let compiledStale = false;
    if (canonical && !compiled) {
      compiledStale = true;
    } else if (canonical && compiled) {
      const compiledIdentity = asRecord(compiled.identity) || compiled;
      const compName = asString(compiledIdentity.fullName) || asString(compiled.name);
      const compHeadline = asString(compiledIdentity.headline) || asString(compiled.title);
      if (
        (asString(idObj.fullName) && compName && compName !== asString(idObj.fullName)) ||
        (asString(idObj.headline) && compHeadline && compHeadline !== asString(idObj.headline))
      ) {
        compiledStale = true;
      } else if (updatedAt) {
        const compTs = asString(compiled.compiledAt) || asString(compiled.updatedAt);
        if (!compTs || Date.parse(updatedAt) > Date.parse(compTs) + 1000) {
          compiledStale = true;
        }
      }
    }

    return {
      fullName,
      headline,
      location,
      email,
      phone,
      bio,
      updatedAt,
      hasCanonical: Boolean(canonical),
      hasCompiled: Boolean(compiled),
      compiledStale,
      legacyName,
      legacyTitle,
      legacyLocation,
      legacyExists,
      legacyMirroredFieldsDrifted,
    };
  },

  syncLegacyMirror(bridge?: ShellStorageBridge): { before: string; after: string; roleCount: number } {
    const canonical = readCanonicalRaw();
    const mainWs = readMainUiWorkspace(bridge) || {};
    const prevProfile = asRecord(mainWs.profile) || {};
    const prevExp = Array.isArray(prevProfile.experience) ? prevProfile.experience : [];
    const prevMissing = prevExp.filter((e) => !Array.isArray(asRecord(e)?.bullets)).length;

    if (canonical) {
      const idObj = asRecord(canonical.identity) || {};
      const skillsRaw = Array.isArray(canonical.skills) ? canonical.skills : [];
      const skillNames = skillsRaw
        .map((s) => (typeof s === 'string' ? s.trim() : asString(asRecord(s)?.name)))
        .filter(Boolean);
      const workExp = Array.isArray(canonical.workExperience) ? canonical.workExperience : [];

      const mirroredExperience = workExp.map((entry) => {
        const r = asRecord(entry) || {};
        const items = asStringArray(r.responsibilities).length
          ? asStringArray(r.responsibilities)
          : asStringArray(r.bullets).length
          ? asStringArray(r.bullets)
          : asStringArray(r.highlights);
        return {
          company: asString(r.company, 'Organization'),
          role: asString(r.role) || asString(r.title, 'Role'),
          title: asString(r.title) || asString(r.role, 'Role'),
          dates: [asString(r.startDate), asString(r.endDate)].filter(Boolean).join(' – '),
          location: asString(r.location),
          highlights: items,
          bullets: items,
        };
      });

      mainWs.profile = {
        ...prevProfile,
        name: asString(idObj.fullName) || asString(prevProfile.name),
        title: asString(idObj.headline) || asString(prevProfile.title),
        location: asString(idObj.location) || asString(prevProfile.location),
        email: asString(idObj.email) || asString(prevProfile.email),
        phone: asString(idObj.phone) || asString(prevProfile.phone),
        summary: asString(idObj.bio) || asString(prevProfile.summary),
        skills: skillNames.length ? skillNames : asStringArray(prevProfile.skills),
        software: skillNames.length ? skillNames : asStringArray(prevProfile.software),
        experience: mirroredExperience.length
          ? mirroredExperience
          : prevExp.map((e) => {
              const r = asRecord(e) || {};
              const items = asStringArray(r.bullets).length
                ? asStringArray(r.bullets)
                : asStringArray(r.highlights);
              return { ...r, bullets: items, highlights: items };
            }),
      };
      writeMainUiWorkspace(mainWs, bridge);
      return {
        before: `${asString(prevProfile.name, 'Unset')} · ${prevExp.length} roles (${prevMissing} missing bullets[])`,
        after: `${asString(asRecord(mainWs.profile)?.name, 'Unset')} · ${(asRecord(mainWs.profile)?.experience as unknown[]).length} roles (0 missing bullets[])`,
        roleCount: (asRecord(mainWs.profile)?.experience as unknown[]).length,
      };
    }

    // No canonical profile yet: safely backfill missing arrays in legacy mirror only
    const repairedExp = prevExp.map((e) => {
      const r = asRecord(e) || {};
      const items = asStringArray(r.bullets).length
        ? asStringArray(r.bullets)
        : asStringArray(r.highlights);
      return { ...r, bullets: items, highlights: items };
    });
    mainWs.profile = {
      ...prevProfile,
      skills: asStringArray(prevProfile.skills),
      software: asStringArray(prevProfile.software),
      experience: repairedExp,
    };
    writeMainUiWorkspace(mainWs, bridge);
    return {
      before: `${prevExp.length} legacy roles (${prevMissing} missing bullets[])`,
      after: `${repairedExp.length} legacy roles normalized with valid arrays`,
      roleCount: repairedExp.length,
    };
  },

  refreshCompiledProfile(): { before: string; after: string } {
    const canonical = readCanonicalRaw();
    if (!canonical) {
      throw new Error('No canonical profile record exists to compile.');
    }
    const prev = readCompiledRaw();
    const idObj = asRecord(canonical.identity) || {};
    const skillsRaw = Array.isArray(canonical.skills) ? canonical.skills : [];
    const skillNames = skillsRaw
      .map((s) => (typeof s === 'string' ? s.trim() : asString(asRecord(s)?.name)))
      .filter(Boolean);
    const workExp = Array.isArray(canonical.workExperience) ? canonical.workExperience : [];
    const portfolio = Array.isArray(canonical.portfolio) ? canonical.portfolio : [];
    const now = new Date().toISOString();

    const nextCompiled = {
      ...(prev || {}),
      fullName: asString(idObj.fullName),
      headline: asString(idObj.headline),
      location: asString(idObj.location),
      email: asString(idObj.email),
      summary: asString(idObj.bio),
      identity: {
        fullName: asString(idObj.fullName),
        headline: asString(idObj.headline),
        location: asString(idObj.location),
      },
      skills: skillNames,
      experienceCount: workExp.length,
      portfolioCount: portfolio.length,
      compiledAt: now,
      updatedAt: now,
      compiledBy: 'career-engine-core-executor',
    };
    window.localStorage.setItem(KEYS.compiledProfile, JSON.stringify(nextCompiled));
    return {
      before: prev ? `Compiled ${asString(prev.compiledAt, 'unknown timestamp')}` : 'Missing compiled profile snapshot',
      after: `Compiled ${now} (${skillNames.length} skills, ${workExp.length} roles)`,
    };
  },
};

export const employmentRepository = {
  read(bridge?: ShellStorageBridge): {
    canonicalRoles: NormalizedEmploymentRecord[];
    legacyRoles: NormalizedEmploymentRecord[];
    legacyMissingBulletsCount: number;
    rolesMissingDates: string[];
    rolesMissingBullets: string[];
  } {
    const canonical = readCanonicalRaw();
    const mainWs = readMainUiWorkspace(bridge);
    const legacyProfile = asRecord(mainWs?.profile);

    const rawCanonical = Array.isArray(canonical?.workExperience) ? canonical.workExperience : [];
    const canonicalRoles: NormalizedEmploymentRecord[] = rawCanonical.map((entry, idx) => {
      const r = asRecord(entry) || {};
      const bullets = asStringArray(r.responsibilities).length
        ? asStringArray(r.responsibilities)
        : asStringArray(r.bullets).length
        ? asStringArray(r.bullets)
        : asStringArray(r.highlights);
      return {
        id: asString(r.id, `can-role-${idx}`),
        company: asString(r.company, 'Unnamed employer'),
        title: asString(r.role) || asString(r.title, 'Untitled role'),
        startDate: asString(r.startDate),
        endDate: asString(r.endDate),
        bullets,
        source: 'canonical',
      };
    });

    const rawLegacy = Array.isArray(legacyProfile?.experience) ? legacyProfile.experience : [];
    let legacyMissingBulletsCount = 0;
    const legacyRoles: NormalizedEmploymentRecord[] = rawLegacy.map((entry, idx) => {
      const r = asRecord(entry) || {};
      const hasBulletsArray = Array.isArray(r.bullets);
      if (!hasBulletsArray) legacyMissingBulletsCount += 1;
      const datesRaw = asString(r.dates);
      const parts = datesRaw.split(/\s*[–—-]\s*/);
      return {
        id: asString(r.id, `leg-role-${idx}`),
        company: asString(r.company, 'Unnamed employer'),
        title: asString(r.role) || asString(r.title, 'Untitled role'),
        startDate: asString(r.startDate) || (parts[0] || ''),
        endDate: asString(r.endDate) || (parts[1] || ''),
        bullets: hasBulletsArray ? asStringArray(r.bullets) : asStringArray(r.highlights),
        source: 'legacy-mirror',
        missingBulletsArrayInLegacy: !hasBulletsArray,
      };
    });

    const activeSet = canonicalRoles.length ? canonicalRoles : legacyRoles;
    const rolesMissingDates = activeSet
      .filter((r) => !r.startDate)
      .map((r) => `${r.title} @ ${r.company}`);
    const rolesMissingBullets = activeSet
      .filter((r) => r.bullets.length === 0)
      .map((r) => `${r.title} @ ${r.company}`);

    return {
      canonicalRoles,
      legacyRoles,
      legacyMissingBulletsCount,
      rolesMissingDates,
      rolesMissingBullets,
    };
  },
};

export const legacyProposalsRepository = {
  readPending(): LegacyProfileProposalSummary[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<unknown>(window.localStorage.getItem(KEYS.legacyAiProposals));
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(asRecord(parsed)?.proposals)
      ? (asRecord(parsed)?.proposals as unknown[])
      : [];
    const results: LegacyProfileProposalSummary[] = [];
    for (const item of list) {
      const r = asRecord(item);
      if (!r) continue;
      const status = asString(r.status, 'pending').toLowerCase();
      if (status !== 'pending' && status !== 'open') continue;
      const id = asString(r.id);
      const headline = asString(r.headline) || asString(r.title);
      if (!id || !headline) continue;
      results.push({
        id,
        headline,
        body: asString(r.body) || asString(r.summary),
        tags: asStringArray(r.tags),
        status,
        createdAt: asString(r.createdAt) || new Date().toISOString(),
        proposedPatch: asRecord(r.proposedPatch) || undefined,
      });
    }
    return results;
  },

  markAppliedAndPatchCanonical(legacyId: string): { before: string; after: string } {
    const raw = safeJsonParse<unknown>(window.localStorage.getItem(KEYS.legacyAiProposals));
    const isArray = Array.isArray(raw);
    const list: Record<string, unknown>[] = isArray
      ? raw.map((x) => asRecord(x) || {})
      : Array.isArray(asRecord(raw)?.proposals)
      ? (asRecord(raw)?.proposals as unknown[]).map((x) => asRecord(x) || {})
      : [];
    const target = list.find((item) => asString(item.id) === legacyId);
    if (!target) {
      throw new Error(`Legacy profile proposal ${legacyId} was no longer found.`);
    }
    const patch = asRecord(target.proposedPatch);
    const appliedFields: string[] = [];
    if (patch) {
      const canonical = readCanonicalRaw();
      if (canonical) {
        const idObj = asRecord(canonical.identity) || {};
        for (const field of ['headline', 'bio', 'location', 'statusBanner'] as const) {
          if (typeof patch[field] === 'string' && (patch[field] as string).trim()) {
            idObj[field] = (patch[field] as string).trim();
            appliedFields.push(field);
          }
        }
        canonical.identity = idObj;
        canonical.updatedAt = new Date().toISOString();
        window.localStorage.setItem(KEYS.canonicalProfile, JSON.stringify(canonical));
      }
    }
    target.status = 'approved';
    target.resolvedAt = new Date().toISOString();
    target.resolvedBy = 'data-steward';
    if (isArray) {
      window.localStorage.setItem(KEYS.legacyAiProposals, JSON.stringify(list));
    } else if (asRecord(raw)) {
      window.localStorage.setItem(
        KEYS.legacyAiProposals,
        JSON.stringify({ ...(asRecord(raw) || {}), proposals: list })
      );
    }
    return {
      before: `Legacy proposal ${legacyId} pending`,
      after:
        appliedFields.length > 0
          ? `Approved and updated canonical fields: ${appliedFields.join(', ')}`
          : `Approved and marked resolved in legacy proposal log`,
    };
  },
};
