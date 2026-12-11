import { safeJsonParse } from '../shared/safeJson';
import type { ApplicationPrepPackage } from '../types';

export const CORE_APP_PACKAGES_KEY = 'career_engine_core_app_packages_v1';
const MAX_PACKAGES = 40;

export const applicationPackagesRepository = {
  list(): ApplicationPrepPackage[] {
    if (typeof window === 'undefined') return [];
    const parsed = safeJsonParse<ApplicationPrepPackage[]>(
      window.localStorage.getItem(CORE_APP_PACKAGES_KEY)
    );
    return Array.isArray(parsed)
      ? parsed.slice(0, MAX_PACKAGES).map((pkg) => ({
          ...pkg,
          schemaVersion: 2,
          status: pkg.status || 'draft',
          exportHistory: Array.isArray(pkg.exportHistory) ? pkg.exportHistory : [],
          submissionMode: 'manual-only',
          savedInStore: true,
        }))
      : [];
  },

  getByOpportunityId(opportunityId: string): ApplicationPrepPackage | undefined {
    return this.list().find((p) => p.opportunityId === opportunityId);
  },

  /**
   * Executor-only write handler saving a grounded manual-only draft package.
   */
  upsert(pkg: ApplicationPrepPackage): { before: string; after: string; id: string } {
    if (pkg.submissionMode !== 'manual-only') {
      throw new Error(
        `Refused to save application preparation package: submissionMode must be "manual-only" (received "${String(pkg.submissionMode)}").`
      );
    }
    const current = this.list();
    const existingIdx = current.findIndex(
      (p) => p.id === pkg.id || p.opportunityId === pkg.opportunityId
    );
    const now = new Date().toISOString();
    const safeRecord: ApplicationPrepPackage = {
      ...pkg,
      schemaVersion: 2,
      status: pkg.status || current[existingIdx]?.status || 'draft',
      exportHistory: Array.isArray(pkg.exportHistory)
        ? pkg.exportHistory
        : current[existingIdx]?.exportHistory || [],
      submissionMode: 'manual-only',
      savedInStore: true,
      updatedAt: now,
      createdAt: existingIdx >= 0 ? current[existingIdx].createdAt : pkg.createdAt || now,
      manualSubmittedAt:
        pkg.status === 'submitted-manually'
          ? pkg.manualSubmittedAt || now
          : pkg.manualSubmittedAt ?? current[existingIdx]?.manualSubmittedAt ?? null,
    };
    const next =
      existingIdx >= 0
        ? [safeRecord, ...current.filter((_, i) => i !== existingIdx)]
        : [safeRecord, ...current];
    window.localStorage.setItem(CORE_APP_PACKAGES_KEY, JSON.stringify(next.slice(0, MAX_PACKAGES)));
    return {
      before:
        existingIdx >= 0
          ? `Existing draft for ${pkg.roleTitle} @ ${pkg.company} (${current[existingIdx].updatedAt})`
          : `No saved draft package for ${pkg.roleTitle} @ ${pkg.company}`,
      after: `Saved manual-only draft package (${safeRecord.verifiedRequirements.length} verified reqs, ${safeRecord.unverifiedRequirements.length} unverified)`,
      id: safeRecord.id,
    };
  },
};
