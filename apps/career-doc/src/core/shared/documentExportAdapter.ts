/**
 * Shared Document Export Adapter reusing Career Doc's existing DOCX and PDF
 * generators (`services/resumeExport.ts` and `services/coverLetterExport.ts`)
 * alongside Markdown, JSON, and printable HTML manual exports.
 */
import { exportCoverLetterToDocx, exportCoverLetterToPdf } from '../../services/coverLetterExport';
import { sanitizeFilename, triggerBlobDownload } from '../../services/exportHelpers';
import { exportResumeToDocx, exportResumeToPdf } from '../../services/resumeExport';
import type {
  CoverLetterDocument,
  ResumeDocument,
  ResumeSectionConfig,
} from '../../types/career';
import type {
  CoverLetterDraftRecord,
  CoverLetterRevision,
  ResumeVersionContent,
  ResumeVersionRecord,
} from '../types';

const DEFAULT_SECTIONS: ResumeSectionConfig[] = [
  { id: 'summary', label: 'Professional Summary', enabled: true },
  { id: 'experience', label: 'Experience', enabled: true },
  { id: 'skills', label: 'Skills', enabled: true },
  { id: 'projects', label: 'Projects', enabled: true },
  { id: 'education', label: 'Education', enabled: true },
  { id: 'certifications', label: 'Certifications', enabled: true },
  { id: 'awards', label: 'Awards', enabled: false },
  { id: 'volunteer', label: 'Volunteer', enabled: false },
  { id: 'languages', label: 'Languages', enabled: false },
  { id: 'publications', label: 'Publications', enabled: false },
];

export function mapResumeContentToResumeDocument(
  content: ResumeVersionContent,
  meta?: { id?: string; name?: string; version?: number; linkedJobId?: string }
): ResumeDocument {
  const now = new Date().toISOString();
  return {
    id: meta?.id || 'export-resume',
    name: meta?.name || `${content.fullName || 'Resume'} — ${content.headline || 'Snapshot'}`,
    version: meta?.version || 1,
    isMaster: false,
    linkedJobId: meta?.linkedJobId,
    documentProfile: 'modern-professional',
    personal: {
      fullName: content.fullName || '',
      title: content.headline || '',
      email: content.email || '',
      phone: content.phone || '',
      location: content.location || '',
      linkedin: '',
      portfolio: content.projects[0]?.url || '',
      website: '',
    },
    summary: {
      headline: content.headline || '',
      summary: content.summary || '',
      careerObjectives: '',
    },
    workExperience: content.roles.map((r, idx) => ({
      id: r.id || `role-${idx}`,
      company: r.company || 'Employer',
      position: r.title || 'Role',
      location: r.location || '',
      employmentType: 'Full-time',
      startDate: r.startDate || '',
      endDate: r.endDate || '',
      isCurrent: /^(present|current|now)$/i.test((r.endDate || '').trim()),
      responsibilities: [...r.bullets],
      achievements: [],
      technologies: [],
    })),
    education: content.education.map((e, idx) => ({
      id: `edu-${idx}`,
      institution: e.institution,
      degree: e.degree,
      fieldOfStudy: e.fieldOfStudy,
      startDate: '',
      graduationDate: e.dates,
      details: '',
    })),
    skills: {
      technical: [...content.skills],
      software: [],
      professional: [],
      industry: [],
    },
    projects: content.projects.map((p, idx) => ({
      id: `proj-${idx}`,
      name: p.name,
      role: '',
      url: p.url,
      startDate: '',
      endDate: '',
      description: p.summary,
      technologies: [],
    })),
    certifications: content.certifications.map((c, idx) => ({
      id: `cert-${idx}`,
      name: c.name,
      issuer: c.issuer,
      date: c.date,
      credentialId: '',
      url: '',
    })),
    awards: [],
    volunteer: [],
    languages: [],
    publications: [],
    sections: DEFAULT_SECTIONS.map((s) => ({
      ...s,
      enabled:
        s.id === 'summary'
          ? Boolean(content.summary.trim())
          : s.id === 'experience'
          ? content.roles.length > 0
          : s.id === 'skills'
          ? content.skills.length > 0
          : s.id === 'projects'
          ? content.projects.length > 0
          : s.id === 'education'
          ? content.education.length > 0
          : s.id === 'certifications'
          ? content.certifications.length > 0
          : false,
    })),
    template: 'professional',
    formatting: {
      fontFamily: 'sans',
      fontSize: 10.5,
      headingSize: 13,
      accentColor: '#0F172A',
      sectionSpacing: 14,
      pageMargins: 0.65,
      lineSpacing: 1.25,
      headerAlignment: 'left',
    },
    createdAt: now,
    updatedAt: now,
  };
}

export function mapCoverLetterDraftToDocument(input: {
  letter?: CoverLetterDraftRecord | null;
  revision: CoverLetterRevision;
  company: string;
  roleTitle: string;
  applicant: { fullName: string; email: string; phone: string; location: string };
}): CoverLetterDocument {
  const now = new Date().toISOString();
  const { letter, revision, company, roleTitle, applicant } = input;
  return {
    id: letter?.id || 'export-letter',
    title: letter?.title || `Cover Letter — ${roleTitle} @ ${company}`,
    version: revision.revision || 1,
    linkedJobId: letter?.opportunityId,
    documentProfile: 'modern-professional',
    applicant: {
      fullName: applicant.fullName || revision.signatureName || '',
      email: applicant.email || '',
      phone: applicant.phone || '',
      location: applicant.location || '',
      linkedin: '',
      portfolio: '',
      website: '',
    },
    employer: {
      companyName: company || 'Employer',
      hiringManager: '',
      jobTitle: roleTitle || 'Role',
      department: '',
      companyAddress: '',
      applicationDate: now.slice(0, 10),
    },
    jobInfo: {
      jobDescription: '',
      requiredQualifications: [],
      preferredQualifications: [],
      responsibilities: [],
      technicalRequirements: [],
    },
    content: {
      salutation: revision.greeting || `Dear Hiring Team at ${company || 'Employer'},`,
      paragraphs: [
        { id: 'p-open', label: 'Opening', text: revision.opening },
        ...revision.bodyParagraphs.map((text, idx) => ({
          id: `p-body-${idx}`,
          label: `Body ${idx + 1}`,
          text,
        })),
        { id: 'p-close', label: 'Closing', text: revision.closing },
      ].filter((p) => p.text.trim().length > 0),
      closingSignOff: revision.signOff || 'Sincerely,',
      signatureName: revision.signatureName || applicant.fullName || '',
    },
    writingStyle: revision.tone === 'analytical' ? 'Technical' : revision.tone === 'collaborative' ? 'Conversational' : 'Professional',
    length: 'Standard',
    template: 'modern',
    formatting: {
      fontFamily: 'sans',
      fontSize: 10.5,
      headingSize: 14,
      textAlignment: 'left',
      pageMargins: 0.75,
      lineSpacing: 1.3,
      paragraphSpacing: 12,
      accentColor: '#0F172A',
    },
    createdAt: letter?.createdAt || now,
    updatedAt: letter?.updatedAt || now,
  };
}

export async function downloadResumeVersionDocx(version: ResumeVersionRecord): Promise<void> {
  const doc = mapResumeContentToResumeDocument(version.content, {
    id: version.id,
    name: `${version.label}_v${version.versionNumber}`,
    version: version.versionNumber,
    linkedJobId: version.targetOpportunityId,
  });
  await exportResumeToDocx(doc);
}

export function downloadResumeVersionPdf(version: ResumeVersionRecord): void {
  const doc = mapResumeContentToResumeDocument(version.content, {
    id: version.id,
    name: `${version.label}_v${version.versionNumber}`,
    version: version.versionNumber,
    linkedJobId: version.targetOpportunityId,
  });
  exportResumeToPdf(doc);
}

export async function downloadResumeContentDocx(content: ResumeVersionContent, name: string): Promise<void> {
  await exportResumeToDocx(mapResumeContentToResumeDocument(content, { name }));
}

export function downloadResumeContentPdf(content: ResumeVersionContent, name: string): void {
  exportResumeToPdf(mapResumeContentToResumeDocument(content, { name }));
}

export async function downloadCoverLetterDocx(
  input: Parameters<typeof mapCoverLetterDraftToDocument>[0]
): Promise<void> {
  await exportCoverLetterToDocx(mapCoverLetterDraftToDocument(input));
}

export function downloadCoverLetterPdf(
  input: Parameters<typeof mapCoverLetterDraftToDocument>[0]
): void {
  exportCoverLetterToPdf(mapCoverLetterDraftToDocument(input));
}

export function downloadTextAsset(baseName: string, ext: 'md' | 'json' | 'html', content: string): void {
  const mime =
    ext === 'json'
      ? 'application/json;charset=utf-8'
      : ext === 'html'
      ? 'text/html;charset=utf-8'
      : 'text/markdown;charset=utf-8';
  const blob = new Blob([content], { type: mime });
  triggerBlobDownload(blob, `${sanitizeFilename(baseName, 'career-engine-export')}.${ext}`);
}
