/**
 * P3-12 — Strictly read-only Cross-Workspace Typed Record Graph resolver.
 *
 * Assembles the ordered 8-node progression chain:
 * Job Opportunity -> Job Analysis -> Application -> Resume Version ->
 * Cover Letter -> Application Package -> Interview -> Career Route
 *
 * Explicitly labels each node as either `'user-approved'` (persisted link edge
 * or foreign ID) or `'detected-match'` (deterministic employer/role match).
 */
import {
  DEFAULT_PROPOSAL_TTL_MS,
  type AnalyzedOpportunity,
  type ApplicationPrepPackage,
  type CareerRouteSummary,
  type CoverLetterDraftRecord,
  type InterviewSessionSummary,
  type LineageNodeSlot,
  type NormalizedApplicationRecord,
  type ProposalDraft,
  type RecordEntityType,
  type RecordLinkRecord,
  type ResumeVersionRecord,
  type WorkspaceLineageChain,
} from '../types';

const RECORD_LINKS_KEY = 'career_engine_core_record_links_v1';

const ORDERED_SLOTS: Array<{ type: RecordEntityType; label: string }> = [
  { type: 'opportunity', label: 'Job Opportunity' },
  { type: 'analysis', label: 'Job Analysis' },
  { type: 'application', label: 'Application' },
  { type: 'resume-version', label: 'Resume Version' },
  { type: 'cover-letter', label: 'Cover Letter' },
  { type: 'package', label: 'App Package' },
  { type: 'interview', label: 'Interview' },
  { type: 'career-route', label: 'Career Route' },
];

export interface LineageResolutionContext {
  opportunities: readonly AnalyzedOpportunity[];
  applications: readonly NormalizedApplicationRecord[];
  resumeVersions: readonly ResumeVersionRecord[];
  coverLetters: readonly CoverLetterDraftRecord[];
  packages: readonly ApplicationPrepPackage[];
  interviews: readonly InterviewSessionSummary[];
  routes: readonly CareerRouteSummary[];
  links: readonly RecordLinkRecord[];
}

function samePair(companyA: string, roleA: string, companyB: string, roleB: string): boolean {
  const ca = (companyA || '').toLowerCase().trim();
  const ra = (roleA || '').toLowerCase().trim();
  const cb = (companyB || '').toLowerCase().trim();
  const rb = (roleB || '').toLowerCase().trim();
  return Boolean(ca && ra && ca === cb && ra === rb);
}

function findDirectEdge(
  links: readonly RecordLinkRecord[],
  seedType: RecordEntityType,
  seedId: string,
  targetType: RecordEntityType
): { id: string; label: string; linkId: string } | undefined {
  for (const l of links) {
    if (l.fromType === seedType && l.fromId === seedId && l.toType === targetType) {
      return { id: l.toId, label: l.toLabel, linkId: l.id };
    }
    if (l.toType === seedType && l.toId === seedId && l.fromType === targetType) {
      return { id: l.fromId, label: l.fromLabel, linkId: l.id };
    }
  }
  return undefined;
}

export function resolveWorkspaceLineage(
  anchor: { type: RecordEntityType; id: string; company?: string; roleTitle?: string; title?: string },
  ctx: LineageResolutionContext
): WorkspaceLineageChain {
  const findEdgeFromAny = (
    known: Array<[RecordEntityType, string | undefined]>,
    targetType: RecordEntityType
  ) => {
    for (const [kType, kId] of known) {
      if (!kId) continue;
      const hit = findDirectEdge(ctx.links, kType, kId, targetType);
      if (hit) return hit;
    }
    return undefined;
  };

  let opp =
    anchor.type === 'opportunity' || anchor.type === 'analysis'
      ? ctx.opportunities.find((o) => o.id === anchor.id)
      : undefined;
  let pkg =
    anchor.type === 'package' ? ctx.packages.find((p) => p.id === anchor.id) : undefined;
  let app =
    anchor.type === 'application' ? ctx.applications.find((a) => a.id === anchor.id) : undefined;
  let rver =
    anchor.type === 'resume-version' ? ctx.resumeVersions.find((v) => v.id === anchor.id) : undefined;
  let clet =
    anchor.type === 'cover-letter' ? ctx.coverLetters.find((c) => c.id === anchor.id) : undefined;
  let interview =
    anchor.type === 'interview' ? ctx.interviews.find((i) => i.id === anchor.id) : undefined;
  let route =
    anchor.type === 'career-route' ? ctx.routes.find((r) => r.id === anchor.id) : undefined;

  const linkIds = new Map<RecordEntityType, string>();
  const origins = new Map<RecordEntityType, 'user-approved' | 'detected-match'>();
  origins.set(anchor.type, 'user-approved');

  const company = anchor.company || opp?.company || pkg?.company || app?.company || clet?.company || interview?.company || '';
  const roleTitle = anchor.roleTitle || opp?.title || pkg?.roleTitle || app?.role || clet?.roleTitle || interview?.position || rver?.targetRole || '';

  const knownPairs = (): Array<[RecordEntityType, string | undefined]> => [
    [anchor.type, anchor.id],
    ['opportunity', opp?.id],
    ['package', pkg?.id],
    ['application', app?.id],
    ['resume-version', rver?.id],
    ['cover-letter', clet?.id],
    ['interview', interview?.id],
    ['career-route', route?.id],
  ];

  // Opportunity resolution
  if (!opp) {
    const edge = findEdgeFromAny(knownPairs(), 'opportunity');
    const byId = edge?.id || pkg?.opportunityId || clet?.opportunityId || rver?.targetOpportunityId;
    if (byId) {
      opp = ctx.opportunities.find((o) => o.id === byId);
      if (opp) {
        origins.set('opportunity', 'user-approved');
        if (edge) linkIds.set('opportunity', edge.linkId);
      }
    }
    if (!opp && company && roleTitle) {
      opp = ctx.opportunities.find((o) => samePair(o.company, o.title, company, roleTitle));
      if (opp) origins.set('opportunity', 'detected-match');
    }
  }

  // Package resolution
  if (!pkg) {
    const edge = findEdgeFromAny(knownPairs(), 'package');
    if (edge) {
      pkg = ctx.packages.find((p) => p.id === edge.id);
      if (pkg) {
        origins.set('package', 'user-approved');
        linkIds.set('package', edge.linkId);
      }
    }
    if (!pkg && opp) {
      pkg = ctx.packages.find((p) => p.opportunityId === opp!.id);
      if (pkg) origins.set('package', 'user-approved');
    }
    if (!pkg && company && roleTitle) {
      pkg = ctx.packages.find((p) => samePair(p.company, p.roleTitle, company, roleTitle));
      if (pkg) origins.set('package', 'detected-match');
    }
  }

  // Application resolution
  if (!app) {
    const edge = findEdgeFromAny(knownPairs(), 'application');
    const byId = edge?.id || pkg?.linkedApplicationId || clet?.applicationId || opp?.linkedApplicationId;
    if (byId) {
      app = ctx.applications.find((a) => a.id === byId);
      if (app) {
        origins.set('application', edge || pkg?.linkedApplicationId || clet?.applicationId ? 'user-approved' : 'detected-match');
        if (edge) linkIds.set('application', edge.linkId);
      }
    }
    if (!app && company && roleTitle) {
      app = ctx.applications.find((a) => samePair(a.company, a.role, company, roleTitle));
      if (app) origins.set('application', 'detected-match');
    }
  }

  // Resume version resolution
  if (!rver) {
    const edge = findEdgeFromAny(knownPairs(), 'resume-version');
    const byId = edge?.id || pkg?.tailoredResumeVersionId;
    if (byId) {
      rver = ctx.resumeVersions.find((v) => v.id === byId);
      if (rver) {
        origins.set('resume-version', 'user-approved');
        if (edge) linkIds.set('resume-version', edge.linkId);
      }
    }
    if (!rver && opp) {
      rver = ctx.resumeVersions.find((v) => v.targetOpportunityId === opp!.id);
      if (rver) origins.set('resume-version', 'user-approved');
    }
  }

  // Cover letter resolution
  if (!clet) {
    const edge = findEdgeFromAny(knownPairs(), 'cover-letter');
    const byId = edge?.id || pkg?.coverLetterId;
    if (byId) {
      clet = ctx.coverLetters.find((c) => c.id === byId);
      if (clet) {
        origins.set('cover-letter', 'user-approved');
        if (edge) linkIds.set('cover-letter', edge.linkId);
      }
    }
    if (!clet && opp) {
      clet = ctx.coverLetters.find((c) => c.opportunityId === opp!.id);
      if (clet) origins.set('cover-letter', 'user-approved');
    }
    if (!clet && company && roleTitle) {
      clet = ctx.coverLetters.find((c) => samePair(c.company, c.roleTitle, company, roleTitle));
      if (clet) origins.set('cover-letter', 'detected-match');
    }
  }

  // Interview resolution
  if (!interview) {
    const edge = findEdgeFromAny(knownPairs(), 'interview');
    const byId = edge?.id || pkg?.linkedInterviewId || app?.interviewSessionId || opp?.interviewSessionId;
    if (byId) {
      interview = ctx.interviews.find((i) => i.id === byId);
      if (interview) {
        origins.set('interview', edge || pkg?.linkedInterviewId ? 'user-approved' : 'detected-match');
        if (edge) linkIds.set('interview', edge.linkId);
      }
    }
    if (!interview && company && roleTitle) {
      interview = ctx.interviews.find((i) => samePair(i.company, i.position, company, roleTitle));
      if (interview) origins.set('interview', 'detected-match');
    }
  }

  // Career route resolution
  if (!route) {
    const edge = findEdgeFromAny(knownPairs(), 'career-route');
    const byId = edge?.id || pkg?.linkedRouteId || app?.careerRouteId || opp?.careerRouteId;
    if (byId) {
      route = ctx.routes.find((r) => r.id === byId);
      if (route) {
        origins.set('career-route', 'user-approved');
        if (edge) linkIds.set('career-route', edge.linkId);
      }
    }
  }

  const slots: LineageNodeSlot[] = ORDERED_SLOTS.map(({ type, label }) => {
    switch (type) {
      case 'opportunity':
        return opp
          ? {
              entityType: type,
              label,
              linked: true,
              recordId: opp.id,
              recordTitle: `${opp.title} @ ${opp.company}`,
              detail: opp.location,
              origin: origins.get(type) || 'detected-match',
              stewardView: 'readiness',
              stewardItemId: `job:${opp.id}`,
              linkId: linkIds.get(type),
            }
          : { entityType: type, label, linked: false };
      case 'analysis':
        return opp
          ? {
              entityType: type,
              label,
              linked: true,
              recordId: opp.id,
              recordTitle:
                opp.compatibilityStatus === 'scored'
                  ? `${opp.rankScore} pts (${opp.matchedSkills.length}/${opp.extractedRequirements.length} matched)`
                  : opp.hasPostingText
                  ? 'Text saved · no keywords'
                  : 'Posting text unavailable',
              origin: 'detected-match',
              stewardView: 'readiness',
              stewardItemId: `job:${opp.id}`,
            }
          : { entityType: type, label, linked: false };
      case 'application':
        return app
          ? {
              entityType: type,
              label,
              linked: true,
              recordId: app.id,
              recordTitle: `${app.status} · ${app.company}`,
              detail: app.source,
              origin: origins.get(type) || 'detected-match',
              stewardView: 'readiness',
              stewardItemId: `followup:${app.id}`,
              linkId: linkIds.get(type),
            }
          : { entityType: type, label, linked: false };
      case 'resume-version':
        return rver
          ? {
              entityType: type,
              label,
              linked: true,
              recordId: rver.id,
              recordTitle: `${rver.label} (v${rver.versionNumber})`,
              detail: rver.status,
              origin: origins.get(type) || 'user-approved',
              stewardView: 'readiness',
              stewardItemId: `rver:${rver.id}`,
              linkId: linkIds.get(type),
            }
          : { entityType: type, label, linked: false };
      case 'cover-letter':
        return clet
          ? {
              entityType: type,
              label,
              linked: true,
              recordId: clet.id,
              recordTitle: `${clet.title} (rev ${clet.activeRevision})`,
              detail: clet.status,
              origin: origins.get(type) || 'user-approved',
              stewardView: 'readiness',
              stewardItemId: `clet:${clet.id}`,
              linkId: linkIds.get(type),
            }
          : { entityType: type, label, linked: false };
      case 'package':
        return pkg
          ? {
              entityType: type,
              label,
              linked: true,
              recordId: pkg.id,
              recordTitle: `${pkg.roleTitle} (${pkg.status || 'draft'})`,
              detail: 'manual-only',
              origin: origins.get(type) || 'user-approved',
              stewardView: 'readiness',
              stewardItemId: `pkg:${pkg.id}`,
              linkId: linkIds.get(type),
            }
          : { entityType: type, label, linked: false };
      case 'interview':
        return interview
          ? {
              entityType: type,
              label,
              linked: true,
              recordId: interview.id,
              recordTitle: `${interview.position} @ ${interview.company}`,
              origin: origins.get(type) || 'detected-match',
              workspaceTabId: 'interview',
              linkId: linkIds.get(type),
            }
          : { entityType: type, label, linked: false };
      case 'career-route':
        return route
          ? {
              entityType: type,
              label,
              linked: true,
              recordId: route.id,
              recordTitle: route.name,
              detail: route.isActive ? 'active route' : 'route',
              origin: origins.get(type) || 'user-approved',
              workspaceTabId: 'careerPlan',
              linkId: linkIds.get(type),
            }
          : { entityType: type, label, linked: false };
    }
  });

  return {
    anchorType: anchor.type,
    anchorId: anchor.id,
    anchorTitle: anchor.title || (roleTitle && company ? `${roleTitle} @ ${company}` : anchor.id),
    connectedCount: slots.filter((s) => s.linked).length,
    totalSlots: ORDERED_SLOTS.length,
    slots,
  };
}

export function buildSaveRecordLinkProposal(input: {
  fromType: RecordEntityType;
  fromId: string;
  fromLabel: string;
  toType: RecordEntityType;
  toId: string;
  toLabel: string;
  relation?: string;
}): ProposalDraft {
  const relation = input.relation || `${input.fromType}-to-${input.toType}`;
  return {
    fingerprint: `save-record-link:${input.fromType}:${input.fromId}:${input.toType}:${input.toId}`,
    title: `Link ${input.fromType} to ${input.toType}: ${input.toLabel}`,
    rationale: 'Stores a stable typed cross-workspace edge connecting existing Career Engine records without duplicating ownership.',
    originAgent: 'career-strategist',
    domain: input.toType === 'career-route' ? 'careerPlans' : 'applications',
    actionType: 'save-record-link',
    riskTier: 'low',
    reversible: true,
    targetKeys: [RECORD_LINKS_KEY],
    diff: [
      { field: 'From', before: 'Unlinked', after: `${input.fromLabel} (${input.fromType})` },
      { field: 'To', before: '—', after: `${input.toLabel} (${input.toType})` },
      { field: 'Relation', before: '—', after: relation },
    ],
    payload: {
      link: {
        fromType: input.fromType,
        fromId: input.fromId,
        fromLabel: input.fromLabel,
        toType: input.toType,
        toId: input.toId,
        toLabel: input.toLabel,
        relation,
      },
    },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}

export function buildRemoveRecordLinkProposal(link: RecordLinkRecord): ProposalDraft {
  return {
    fingerprint: `remove-record-link:${link.id}`,
    title: `Unlink ${link.fromLabel} from ${link.toLabel}`,
    rationale: 'Removes this typed cross-workspace edge while leaving both source workspace records untouched.',
    originAgent: 'career-strategist',
    domain: 'applications',
    actionType: 'remove-record-link',
    riskTier: 'low',
    reversible: true,
    targetKeys: [RECORD_LINKS_KEY],
    diff: [{ field: 'Record link', before: `${link.fromLabel} → ${link.toLabel}`, after: '(removed)' }],
    payload: { linkId: link.id },
    ttlMs: DEFAULT_PROPOSAL_TTL_MS,
  };
}
