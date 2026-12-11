import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  RefreshCw,
  X,
} from 'lucide-react';
import { renderBriefingMarkdown } from '../../core/intelligence/proactiveAssistant';
import type {
  AnalyticsDistributionItem,
  AnalyticsRatioMetric,
  CareerAnalyticsReport,
  CareerBriefingRecord,
  CoreSeverity,
  ProactiveRecommendation,
  ProactiveTriggerCategory,
  StewardViewId,
} from '../../core/types';

const BAR_TONE_CLASS: Record<NonNullable<AnalyticsDistributionItem['tone']>, string> = {
  neutral: 'bg-[#64748B]',
  emerald: 'bg-[#10B981]',
  amber: 'bg-[#D97706]',
  red: 'bg-[#EF4444]',
  sky: 'bg-[#60A5FA]',
};

const SEVERITY_TEXT_CLASS: Record<CoreSeverity, string> = {
  high: 'text-[#EF4444] border-[#EF4444]/40 bg-[#EF4444]/10',
  medium: 'text-[#D97706] border-[#D97706]/40 bg-[#D97706]/10',
  info: 'text-[#60A5FA] border-[#60A5FA]/40 bg-[#60A5FA]/10',
};

const TRIGGER_CATEGORIES: Array<{ id: 'all' | ProactiveTriggerCategory; label: string }> = [
  { id: 'all', label: 'All (9 triggers)' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'applications', label: 'Applications' },
  { id: 'interviews', label: 'Interviews' },
  { id: 'resumes', label: 'Resumes' },
  { id: 'identity', label: 'Identity' },
  { id: 'skills', label: 'Skills' },
  { id: 'careerPlans', label: 'Career Plans' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'findings', label: 'Findings' },
];

function downloadTextFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function RatioMetricRow({ metric }: { metric: AnalyticsRatioMetric }) {
  return (
    <div className="border-b border-[#2B3038] last:border-b-0 py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12px] font-medium text-[#ECEFF4]">{metric.label}</span>
        <span
          className={`ds-mono tabular-nums text-[12px] font-semibold shrink-0 ${
            metric.sufficientData ? 'text-[#ECEFF4]' : 'text-[#7C8696]'
          }`}
        >
          {metric.displayValue}
        </span>
      </div>
      <div className="mt-1.5 h-[3px] w-full bg-[#242931] overflow-hidden">
        {metric.sufficientData && metric.pct !== null ? (
          <div
            className="h-full bg-[#2563EB]"
            style={{ width: `${Math.max(0, Math.min(100, metric.pct))}%` }}
          />
        ) : null}
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7C8696]">
        <span>{metric.detail}</span>
        <span className="ds-mono text-[10px] text-[#7C8696]">{metric.formula}</span>
      </div>
    </div>
  );
}

function DistributionList({
  title,
  items,
  emptyLabel,
}: {
  title: string;
  items: AnalyticsDistributionItem[];
  emptyLabel: string;
}) {
  return (
    <div className="mt-3 pt-2.5 border-t border-[#2B3038]">
      <div className="text-[10px] uppercase tracking-[0.06em] font-semibold text-[#7C8696] mb-2">
        {title}
      </div>
      {items.length === 0 ? (
        <div className="text-[11px] text-[#7C8696]">{emptyLabel}</div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.label}>
              <div className="flex items-center justify-between text-[11px] gap-2">
                <span className="text-[#A6AFBC] truncate">{item.label}</span>
                <span className="ds-mono tabular-nums text-[#ECEFF4] shrink-0">
                  {item.count}
                  {item.sharePct !== null ? ` (${item.sharePct}%)` : ''}
                </span>
              </div>
              <div className="mt-1 h-[3px] w-full bg-[#242931] overflow-hidden">
                <div
                  className={`h-full ${BAR_TONE_CLASS[item.tone || 'neutral']}`}
                  style={{ width: `${Math.max(2, Math.min(100, item.sharePct ?? 0))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface CareerAnalyticsSectionProps {
  analytics: CareerAnalyticsReport | null;
  onNavigateSteward: (view: StewardViewId, itemId?: string) => void;
  onNavigateWorkspace: (tabId: string) => void;
}

export const CareerAnalyticsSection: React.FC<CareerAnalyticsSectionProps> = ({
  analytics,
  onNavigateSteward,
  onNavigateWorkspace,
}) => {
  if (!analytics) {
    return (
      <div className="border border-[#2B3038] bg-[#171A1F] p-5 text-[12px] text-[#A6AFBC]">
        No analytics report available yet. Run an inspection to compute record-backed metrics from local storage.
      </div>
    );
  }

  const {
    applicationPerformance: ap,
    opportunityAnalysis: oa,
    interviewConversion: ic,
    professionalReadiness: pr,
    careerPlanProgression: cp,
    qualificationGaps: qg,
    stewardFindings: sf,
    recommendedPriorities,
  } = analytics;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[#2B3038] bg-[#171A1F] px-3.5 py-2 text-[11px] text-[#A6AFBC]">
        <span>
          Every ratio below displays its literal numerator, denominator, and formula computed solely from stored browser records. Absent denominators show{' '}
          <span className="text-[#ECEFF4] font-medium">Insufficient data</span>.
        </span>
        <span className="ds-mono tabular-nums text-[10px] text-[#7C8696]">
          Computed {analytics.generatedAt.slice(0, 19).replace('T', ' ')}Z
        </span>
      </div>

      {/* Row 1: Application Performance & Opportunity Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="border border-[#2B3038] bg-[#171A1F] p-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
            <div>
              <h3 className="text-[13px] font-semibold text-[#ECEFF4]">1. Application Performance</h3>
              <p className="text-[11px] text-[#7C8696]">Tracked roles, freshness, dates, and linked packages</p>
            </div>
            <span className="ds-mono tabular-nums text-[12px] text-[#ECEFF4]">
              {ap.totalTracked} tracked
            </span>
          </div>
          <div className="grid grid-cols-4 border-b border-[#2B3038] text-center py-2">
            <div>
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#ECEFF4]">{ap.activeCount}</div>
              <div className="text-[10px] text-[#7C8696]">Active</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#D97706]">{ap.dueSoonCount}</div>
              <div className="text-[10px] text-[#7C8696]">Due soon</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#EF4444]">{ap.overdueCount}</div>
              <div className="text-[10px] text-[#7C8696]">Overdue</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#A6AFBC]">{ap.dateUnknownCount}</div>
              <div className="text-[10px] text-[#7C8696]">Date unknown</div>
            </div>
          </div>
          <RatioMetricRow metric={ap.staleRatio} />
          <RatioMetricRow metric={ap.dateCoverageRatio} />
          <RatioMetricRow metric={ap.packageCoverageRatio} />
          <DistributionList
            title="By status"
            items={ap.byStatus}
            emptyLabel="Insufficient data — no tracked applications found."
          />
        </section>

        <section className="border border-[#2B3038] bg-[#171A1F] p-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
            <div>
              <h3 className="text-[13px] font-semibold text-[#ECEFF4]">2. Opportunity Analysis</h3>
              <p className="text-[11px] text-[#7C8696]">Saved listings, posting coverage, and explainable overlap</p>
            </div>
            <span className="ds-mono tabular-nums text-[12px] text-[#ECEFF4]">
              {oa.totalUnique} unique
            </span>
          </div>
          <div className="grid grid-cols-4 border-b border-[#2B3038] text-center py-2">
            <div>
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#ECEFF4]">{oa.withPostingText}</div>
              <div className="text-[10px] text-[#7C8696]">With text</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#D97706]">{oa.missingPostingText}</div>
              <div className="text-[10px] text-[#7C8696]">No text</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#60A5FA]">{oa.scoredCount}</div>
              <div className="text-[10px] text-[#7C8696]">Scored</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#ECEFF4]">
                {oa.averageMatchPct !== null ? `${oa.averageMatchPct}%` : 'N/A'}
              </div>
              <div className="text-[10px] text-[#7C8696]">Mean fit</div>
            </div>
          </div>
          <RatioMetricRow metric={oa.postingCoverageRatio} />
          <div className="py-2 text-[11px] text-[#A6AFBC] border-b border-[#2B3038]">
            <span className="text-[#7C8696]">Average compatibility: </span>
            {oa.averageMatchNote}
            {oa.duplicateEntries > 0 ? (
              <span className="text-[#D97706] ml-1.5">
                ({oa.duplicateEntries} duplicate entry record{oa.duplicateEntries === 1 ? '' : 's'} detected)
              </span>
            ) : null}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <DistributionList
              title="By work mode"
              items={oa.byWorkMode}
              emptyLabel="No saved opportunities."
            />
            <DistributionList
              title="By readiness state"
              items={oa.byReadiness}
              emptyLabel="No saved opportunities."
            />
          </div>
        </section>
      </div>

      {/* Row 2: Interview Conversion & Career Plan Progression */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="border border-[#2B3038] bg-[#171A1F] p-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
            <div>
              <h3 className="text-[13px] font-semibold text-[#ECEFF4]">3. Interview Conversion</h3>
              <p className="text-[11px] text-[#7C8696]">Stage progression inferred from actual application statuses</p>
            </div>
            <span className="ds-mono tabular-nums text-[11px] text-[#A6AFBC]">
              {ic.interviewSessionsRecorded} practice session{ic.interviewSessionsRecorded === 1 ? '' : 's'}
            </span>
          </div>
          <div className="grid grid-cols-3 border-b border-[#2B3038] text-center py-2">
            <div>
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#ECEFF4]">{ic.totalApplications}</div>
              <div className="text-[10px] text-[#7C8696]">Total apps</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#60A5FA]">{ic.interviewStageApps}</div>
              <div className="text-[10px] text-[#7C8696]">Interview stage</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#10B981]">{ic.offerStageApps}</div>
              <div className="text-[10px] text-[#7C8696]">Offer stage</div>
            </div>
          </div>
          <RatioMetricRow metric={ic.applicationToInterviewRatio} />
          <RatioMetricRow metric={ic.interviewToOfferRatio} />
        </section>

        <section className="border border-[#2B3038] bg-[#171A1F] p-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
            <div>
              <h3 className="text-[13px] font-semibold text-[#ECEFF4]">5. Career Plan Progression</h3>
              <p className="text-[11px] text-[#7C8696]">
                {cp.hasCareerPlan
                  ? `Active route: ${cp.activeRouteName || 'Unnamed route'} (${cp.totalRoutes} route${cp.totalRoutes === 1 ? '' : 's'})`
                  : 'No saved Career Plan detected'}
              </p>
            </div>
            <span className="ds-mono tabular-nums text-[11px] text-[#A6AFBC]">
              {cp.routeAssignedJobs} linked job{cp.routeAssignedJobs === 1 ? '' : 's'}
            </span>
          </div>
          <div className="grid grid-cols-3 border-b border-[#2B3038] text-center py-2">
            <div>
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#ECEFF4]">
                {cp.completedBlocks}/{cp.totalBlocks}
              </div>
              <div className="text-[10px] text-[#7C8696]">Blocks complete</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#10B981]">{cp.trackedInterviewGaps}</div>
              <div className="text-[10px] text-[#7C8696]">Tracked gaps</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#D97706]">{cp.untrackedInterviewGaps}</div>
              <div className="text-[10px] text-[#7C8696]">Untracked gaps</div>
            </div>
          </div>
          <RatioMetricRow metric={cp.blockCompletionRatio} />
        </section>
      </div>

      {/* Row 3: Professional Readiness */}
      <section className="border border-[#2B3038] bg-[#171A1F] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
          <div>
            <h3 className="text-[13px] font-semibold text-[#ECEFF4]">4. Professional Readiness</h3>
            <p className="text-[11px] text-[#7C8696]">
              Canonical identity fields, role bullet hygiene, skill evidence links, and versioned artifacts
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="border border-[#2B3038] bg-[#191C21] px-2 py-0.5 text-[#ECEFF4] font-medium">
              {pr.readinessLabel}
            </span>
            <span className="ds-mono tabular-nums text-[#A6AFBC]">
              {pr.resumeSnapshotCount} snapshots ({pr.approvedSnapshotCount} approved) · {pr.coverLetterCount} letters
            </span>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
          <div>
            <RatioMetricRow metric={pr.profileCompletenessRatio} />
            <RatioMetricRow metric={pr.roleBulletCoverageRatio} />
            <RatioMetricRow metric={pr.skillEvidenceRatio} />
          </div>
          <div>
            <RatioMetricRow metric={pr.actionVerbRatio} />
            <RatioMetricRow metric={pr.quantifiedBulletRatio} />
          </div>
        </div>
      </section>

      {/* Row 4: Qualification Gaps & Data Steward Findings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="border border-[#2B3038] bg-[#171A1F] p-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
            <div>
              <h3 className="text-[13px] font-semibold text-[#ECEFF4]">6. Qualification Gaps</h3>
              <p className="text-[11px] text-[#7C8696]">Recurring unmatched terms across postings with full text</p>
            </div>
            <span className="ds-mono tabular-nums text-[11px] text-[#A6AFBC]">
              {qg.analyzedPostingsCount} analyzed
            </span>
          </div>
          {!qg.sufficientData ? (
            <div className="py-4 text-[12px] text-[#7C8696]">
              Insufficient data: {qg.insufficientReason || 'Add job posting text or interview notes to identify real gaps.'}
            </div>
          ) : (
            <div className="mt-2.5 space-y-3">
              {qg.topMissingJobSkills.length > 0 ? (
                <div>
                  <div className="text-[10px] uppercase tracking-[0.06em] font-semibold text-[#7C8696] mb-1.5">
                    Unmatched posting requirements
                  </div>
                  <div className="divide-y divide-[#2B3038] border border-[#2B3038]">
                    {qg.topMissingJobSkills.slice(0, 8).map((gap) => (
                      <div key={gap.skill} className="flex items-center justify-between px-3 py-1.5 text-[12px]">
                        <span className="text-[#ECEFF4]">{gap.skill}</span>
                        <span className="ds-mono tabular-nums text-[11px] text-[#D97706]">
                          {gap.count} posting{gap.count === 1 ? '' : 's'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-[#10B981]">
                  No recurring unmatched requirement terms across currently analyzed job postings.
                </div>
              )}
              {qg.untrackedInterviewGaps.length > 0 ? (
                <div>
                  <div className="text-[10px] uppercase tracking-[0.06em] font-semibold text-[#7C8696] mb-1.5">
                    Untracked interview practice gaps
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {qg.untrackedInterviewGaps.slice(0, 8).map((term) => (
                      <span
                        key={term}
                        className="border border-[#D97706]/40 bg-[#D97706]/10 px-2 py-0.5 text-[11px] text-[#D97706]"
                      >
                        {term}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </section>

        <section className="border border-[#2B3038] bg-[#171A1F] p-4">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
            <div>
              <h3 className="text-[13px] font-semibold text-[#ECEFF4]">7. Data Steward Findings</h3>
              <p className="text-[11px] text-[#7C8696]">Persistent integrity items across all 7 canonical domains</p>
            </div>
            <span className="ds-mono tabular-nums text-[11px] text-[#A6AFBC]">
              {sf.resolvedCount} resolved
            </span>
          </div>
          <div className="grid grid-cols-4 border-b border-[#2B3038] text-center py-2">
            <div>
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#ECEFF4]">{sf.openCount}</div>
              <div className="text-[10px] text-[#7C8696]">Open</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#EF4444]">{sf.highCount}</div>
              <div className="text-[10px] text-[#7C8696]">High</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#D97706]">{sf.mediumCount}</div>
              <div className="text-[10px] text-[#7C8696]">Medium</div>
            </div>
            <div className="border-l border-[#2B3038]">
              <div className="ds-mono tabular-nums text-[14px] font-semibold text-[#60A5FA]">{sf.infoCount}</div>
              <div className="text-[10px] text-[#7C8696]">Info</div>
            </div>
          </div>
          <DistributionList
            title="Open findings by domain"
            items={sf.byDomain}
            emptyLabel="Zero open Data Steward findings."
          />
        </section>
      </div>

      {/* Row 5: Recommended Priorities */}
      <section className="border border-[#2B3038] bg-[#171A1F] p-4">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2B3038]">
          <div>
            <h3 className="text-[13px] font-semibold text-[#ECEFF4]">8. Recommended Priorities</h3>
            <p className="text-[11px] text-[#7C8696]">Deterministic ranked queue derived strictly from current records</p>
          </div>
          <span className="ds-mono tabular-nums text-[11px] text-[#7C8696]">
            {recommendedPriorities.length} item{recommendedPriorities.length === 1 ? '' : 's'}
          </span>
        </div>
        {recommendedPriorities.length === 0 ? (
          <div className="py-4 text-[12px] text-[#7C8696]">
            No urgent gaps or drift priorities detected right now.
          </div>
        ) : (
          <div className="divide-y divide-[#2B3038]">
            {recommendedPriorities.map((item) => (
              <div key={item.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] ${SEVERITY_TEXT_CLASS[item.severity]}`}
                    >
                      {item.severity}
                    </span>
                    <span className="text-[10px] uppercase tracking-[0.05em] text-[#7C8696]">
                      {item.category}
                    </span>
                    <span className="text-[12.5px] font-medium text-[#ECEFF4]">{item.title}</span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-[#A6AFBC]">{item.rationale}</p>
                  <div className="mt-1 text-[10.5px] text-[#7C8696] ds-mono">{item.evidence}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (item.stewardView) {
                      onNavigateSteward(item.stewardView, item.stewardItemId);
                    } else if (item.workspaceTabId) {
                      onNavigateWorkspace(item.workspaceTabId);
                    }
                  }}
                  className="shrink-0 inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1.5 text-[11px] font-medium text-[#ECEFF4] cursor-pointer"
                >
                  {item.actionLabel}
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#7C8696]" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export interface BriefingsAndAssistantSectionProps {
  dailyBriefing: CareerBriefingRecord | null;
  weeklyBriefing: CareerBriefingRecord | null;
  recommendations: ProactiveRecommendation[];
  onRefreshBriefings: () => void;
  onQueueRecommendation: (rec: ProactiveRecommendation) => void;
  onDismissRecommendation: (fingerprint: string) => void;
  onNavigateSteward: (view: StewardViewId, itemId?: string) => void;
  onNavigateWorkspace: (tabId: string) => void;
}

export const BriefingsAndAssistantSection: React.FC<BriefingsAndAssistantSectionProps> = ({
  dailyBriefing,
  weeklyBriefing,
  recommendations,
  onRefreshBriefings,
  onQueueRecommendation,
  onDismissRecommendation,
  onNavigateSteward,
  onNavigateWorkspace,
}) => {
  const [period, setPeriod] = useState<'daily' | 'weekly'>('daily');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProactiveTriggerCategory>('all');
  const [copied, setCopied] = useState(false);

  const activeBriefing = period === 'daily' ? dailyBriefing : weeklyBriefing;

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { all: recommendations.length };
    for (const r of recommendations) {
      map[r.category] = (map[r.category] || 0) + 1;
    }
    return map;
  }, [recommendations]);

  const filteredRecs = useMemo(
    () =>
      categoryFilter === 'all'
        ? recommendations
        : recommendations.filter((r) => r.category === categoryFilter),
    [recommendations, categoryFilter]
  );

  const handleCopyMarkdown = () => {
    if (!activeBriefing) return;
    const md = renderBriefingMarkdown(activeBriefing);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(md).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }).catch(() => {});
    }
  };

  const handleExportMarkdown = () => {
    if (!activeBriefing) return;
    downloadTextFile(
      `career-briefing-${activeBriefing.period}-${activeBriefing.periodKey}.md`,
      renderBriefingMarkdown(activeBriefing)
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[#2B3038] bg-[#191C21] px-3.5 py-2 text-[11px] text-[#A6AFBC]">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
          <span>
            Briefings regenerate once per local day / ISO week when Data Steward opens, or on demand via{' '}
            <span className="text-[#ECEFF4]">Refresh briefing</span>. No background execution occurs while this tab is hidden or closed.
          </span>
        </div>
      </div>

      {/* Briefing Viewer */}
      <section className="border border-[#2B3038] bg-[#171A1F]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#2B3038] bg-[#191C21]">
          <div className="flex items-center gap-1 border border-[#2B3038] bg-[#111215] p-0.5">
            <button
              type="button"
              onClick={() => setPeriod('daily')}
              className={`px-3 py-1 text-[11.5px] font-medium cursor-pointer ${
                period === 'daily'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#A6AFBC] hover:text-[#ECEFF4]'
              }`}
            >
              Daily Briefing
            </button>
            <button
              type="button"
              onClick={() => setPeriod('weekly')}
              className={`px-3 py-1 text-[11.5px] font-medium cursor-pointer ${
                period === 'weekly'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#A6AFBC] hover:text-[#ECEFF4]'
              }`}
            >
              Weekly Briefing
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRefreshBriefings}
              className="inline-flex items-center gap-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] px-3 py-1.5 text-[11.5px] font-medium text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh briefing
            </button>
            <button
              type="button"
              onClick={handleCopyMarkdown}
              disabled={!activeBriefing}
              className="inline-flex items-center gap-1.5 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] disabled:opacity-40 px-2.5 py-1.5 text-[11.5px] text-[#ECEFF4] cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5 text-[#7C8696]" />}
              {copied ? 'Copied' : 'Copy Markdown'}
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              disabled={!activeBriefing}
              className="inline-flex items-center gap-1.5 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] disabled:opacity-40 px-2.5 py-1.5 text-[11.5px] text-[#ECEFF4] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#7C8696]" />
              Export .md
            </button>
          </div>
        </div>

        {!activeBriefing ? (
          <div className="p-5 text-[12px] text-[#A6AFBC]">
            No {period} briefing generated yet for the current period. Click{' '}
            <span className="text-[#ECEFF4] font-medium">Refresh briefing</span> to compile one from stored career records.
          </div>
        ) : (
          <div>
            <div className="px-4 py-3.5 border-b border-[#2B3038]">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[14px] font-semibold text-[#ECEFF4]">{activeBriefing.title}</h3>
                <span className="ds-mono tabular-nums text-[10.5px] text-[#7C8696]">
                  Period {activeBriefing.periodKey} · {activeBriefing.triggerMode === 'manual' ? 'Manual refresh' : 'On-open refresh'} ·{' '}
                  {activeBriefing.generatedAt.slice(0, 19).replace('T', ' ')}Z
                </span>
              </div>
              <p className="mt-1.5 text-[12.5px] text-[#A6AFBC]">{activeBriefing.headline}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border-b border-[#2B3038]">
              {activeBriefing.metricsSummary.map((m, idx) => (
                <div
                  key={m.label}
                  className={`px-3.5 py-2.5 ${idx > 0 ? 'border-l border-[#2B3038]' : ''}`}
                >
                  <div className="ds-mono tabular-nums text-[16px] font-semibold text-[#ECEFF4]">
                    {m.value}
                  </div>
                  <div className="text-[10px] uppercase tracking-[0.05em] text-[#7C8696] mt-0.5">
                    {m.label}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#2B3038]">
              {activeBriefing.sections.map((sec) => (
                <div key={sec.heading} className="p-4">
                  <h4 className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#7C8696] mb-2">
                    {sec.heading}
                  </h4>
                  {sec.items.length === 0 ? (
                    <p className="text-[11.5px] text-[#7C8696]">{sec.emptyNote}</p>
                  ) : (
                    <ul className="space-y-1.5 text-[12px] text-[#ECEFF4]">
                      {sec.items.map((line, i) => (
                        <li key={i} className="leading-snug text-[#A6AFBC]">
                          <span className="text-[#60A5FA] mr-1.5">·</span>
                          {line}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Proactive Recommendations Feed */}
      <section className="border border-[#2B3038] bg-[#171A1F] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#2B3038]">
          <div>
            <h3 className="text-[13px] font-semibold text-[#ECEFF4]">Proactive Recommendations</h3>
            <p className="text-[11px] text-[#7C8696]">
              Deduplicated event-driven guidance across all 9 authorized trigger categories; every write stays approval-gated.
            </p>
          </div>
          <span className="ds-mono tabular-nums text-[11px] text-[#A6AFBC]">
            {filteredRecs.length} shown / {recommendations.length} active
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5 py-2.5 border-b border-[#2B3038]">
          {TRIGGER_CATEGORIES.map((cat) => {
            const count = categoryCounts[cat.id] || 0;
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`border px-2 py-1 text-[11px] cursor-pointer ${
                  active
                    ? 'border-[#2563EB] bg-[#2563EB]/15 text-[#ECEFF4] font-medium'
                    : 'border-[#2B3038] bg-[#1B1E23] text-[#A6AFBC] hover:bg-[#22262C]'
                }`}
              >
                {cat.label}
                <span className="ds-mono tabular-nums text-[10px] text-[#7C8696] ml-1.5">{count}</span>
              </button>
            );
          })}
        </div>

        {filteredRecs.length === 0 ? (
          <div className="py-5 text-[12px] text-[#7C8696]">
            No active recommendations for this filter. Dismissed items automatically reappear tomorrow if the underlying record condition still holds.
          </div>
        ) : (
          <div className="divide-y divide-[#2B3038]">
            {filteredRecs.map((rec) => (
              <div key={rec.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] ${SEVERITY_TEXT_CLASS[rec.severity]}`}
                    >
                      {rec.severity}
                    </span>
                    <span className="text-[10px] uppercase tracking-[0.05em] text-[#7C8696]">
                      {rec.category}
                    </span>
                    <span className="text-[12.5px] font-medium text-[#ECEFF4]">{rec.title}</span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-[#A6AFBC]">{rec.rationale}</p>
                  <div className="mt-1 ds-mono text-[10.5px] text-[#7C8696]">{rec.triggerEvidence}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {rec.proposalDraft ? (
                    <button
                      type="button"
                      onClick={() => onQueueRecommendation(rec)}
                      className="bg-[#2563EB] hover:bg-[#1D4ED8] px-2.5 py-1.5 text-[11px] font-medium text-white cursor-pointer"
                    >
                      Queue proposal
                    </button>
                  ) : null}
                  {rec.stewardView || rec.workspaceTabId ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (rec.stewardView) onNavigateSteward(rec.stewardView, rec.stewardItemId);
                        else if (rec.workspaceTabId) onNavigateWorkspace(rec.workspaceTabId);
                      }}
                      className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#1B1E23] hover:bg-[#22262C] px-2.5 py-1.5 text-[11px] text-[#ECEFF4] cursor-pointer"
                    >
                      {rec.proposalDraft ? 'Inspect' : rec.actionLabel}
                      <ArrowUpRight className="w-3 h-3 text-[#7C8696]" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    title="Dismiss for today"
                    onClick={() => onDismissRecommendation(rec.fingerprint)}
                    className="inline-flex items-center gap-1 border border-[#2B3038] bg-[#111215] hover:bg-[#22262C] px-2 py-1.5 text-[11px] text-[#7C8696] hover:text-[#ECEFF4] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
