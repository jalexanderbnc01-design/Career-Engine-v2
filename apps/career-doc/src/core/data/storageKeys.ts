export const KEYS = {
  canonicalProfile: 'career_engine_canonical_profile_v1',
  compiledProfile: 'career_engine_compiled_profile_v1',
  legacyAiProposals: 'career_engine_ai_proposals_v1',
  careerDocWorkspace: 'career_engine_workspace_v1',
  mainUiWorkspace: 'xelime-career-workspace-v2',
  standaloneEnvelope: 'career_engine_standalone_store_v1',
  skillsDb: 'career_launch_system_db_v2',
  primarySavedJobs: 'career_engine_saved_jobs_v1',
  savedJobsAll: [
    'career_engine_saved_jobs_v1',
    'career_engine_columbus_saved_jobs_v1',
    'columbus_jobs_saved_v1',
    'xelime-saved-jobs-v1',
  ],
  interviewSessions: 'career_engine_interview_sessions_v1',
  interviewAnalytics: 'career_engine_interview_analytics_v1',
  interviewTasks: 'career_engine_interview_tasks_v1',
  careerPlanState: 'career-progression-workspace-v1',
  careerPlanSummary: 'career_engine_career_plan_summary_v1',
  careerPlanJobRoutes: 'career_engine_career_plan_job_routes_v1',
  careerPlanTasks: 'career_engine_career_plan_tasks_v1',
} as const;

export function hasStorageKey(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const direct = window.localStorage.getItem(key);
    if (direct !== null && direct.trim().length > 0) return true;
    if (key === KEYS.mainUiWorkspace) {
      const env = window.localStorage.getItem(KEYS.standaloneEnvelope);
      if (env && env.includes(key)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v.trim() : fallback;
}

export function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

export function captureRawStorageSnapshot(keys: string[]): Record<string, string | null> {
  const snap: Record<string, string | null> = {};
  if (typeof window === 'undefined') return snap;
  const expanded = new Set(keys);
  if (expanded.has(KEYS.mainUiWorkspace)) {
    expanded.add(KEYS.standaloneEnvelope);
  }
  for (const key of expanded) {
    try {
      snap[key] = window.localStorage.getItem(key);
    } catch {
      snap[key] = null;
    }
  }
  return snap;
}

export function restoreRawStorageSnapshot(snapshot: Record<string, string | null>): void {
  if (typeof window === 'undefined') return;
  for (const [key, value] of Object.entries(snapshot)) {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  }
}
