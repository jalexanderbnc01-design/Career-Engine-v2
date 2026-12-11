import { useEffect, useState } from 'react';
import { Lock, Unlock, X } from 'lucide-react';
import type { CareerProfile, ResumeSectionKey } from '../types/career';
import type { CanonicalProfileState } from '../types/profile';
import { ResumeSectionsEditor } from './ResumeSectionsEditor';

interface ProfileEditDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  canonical: CanonicalProfileState;
  careerProfile: CareerProfile;
  onSaveIdentity: (
    patch: Partial<CanonicalProfileState['identity']>,
    locks: { headline: boolean; bio: boolean; location: boolean }
  ) => void;
  onUpdateCareerProfile: (updater: (prev: CareerProfile) => CareerProfile) => void;
}

const STRUCTURED_SECTIONS: Array<{ id: ResumeSectionKey; label: string }> = [
  { id: 'education', label: 'Education' },
  { id: 'projects', label: 'Projects' },
  { id: 'certifications', label: 'Certifications' },
  { id: 'awards', label: 'Awards' },
  { id: 'volunteer', label: 'Volunteer' },
  { id: 'languages', label: 'Languages' },
  { id: 'publications', label: 'Publications' },
];

export function ProfileEditDrawer({
  isOpen,
  onClose,
  canonical,
  careerProfile,
  onSaveIdentity,
  onUpdateCareerProfile,
}: ProfileEditDrawerProps) {
  const [drawerTab, setDrawerTab] = useState<'identity' | 'structured'>('identity');
  const [structuredSection, setStructuredSection] = useState<ResumeSectionKey>('education');

  const [fullName, setFullName] = useState('');
  const [handle, setHandle] = useState('');
  const [organizationLine, setOrganizationLine] = useState('');
  const [headline, setHeadline] = useState('');
  const [headlineLocked, setHeadlineLocked] = useState(true);
  const [location, setLocation] = useState('');
  const [locationLocked, setLocationLocked] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [bio, setBio] = useState('');
  const [bioLocked, setBioLocked] = useState(true);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [portfolio, setPortfolio] = useState('');
  const [website, setWebsite] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setFullName(canonical.identity.fullName);
    setHandle(canonical.identity.handle);
    setOrganizationLine(canonical.identity.organizationLine);
    setHeadline(canonical.identity.headline);
    setHeadlineLocked(canonical.fieldLocks.headline);
    setLocation(canonical.identity.location);
    setLocationLocked(canonical.fieldLocks.location);
    setStatusBanner(canonical.identity.statusBanner);
    setBio(canonical.identity.bio);
    setBioLocked(canonical.fieldLocks.bio);
    setEmail(canonical.identity.email);
    setPhone(canonical.identity.phone);
    setLinkedin(canonical.identity.linkedin);
    setPortfolio(canonical.identity.portfolio);
    setWebsite(canonical.identity.website);
  }, [isOpen, canonical]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSave = () => {
    onSaveIdentity(
      {
        fullName: fullName.trim() || canonical.identity.fullName,
        handle: handle.trim() || canonical.identity.handle,
        organizationLine: organizationLine.trim() || canonical.identity.organizationLine,
        headline: headline.trim() || canonical.identity.headline,
        location: location.trim() || canonical.identity.location,
        statusBanner: statusBanner.trim() || canonical.identity.statusBanner,
        bio: bio.trim() || canonical.identity.bio,
        email: email.trim(),
        phone: phone.trim(),
        linkedin: linkedin.trim(),
        portfolio: portfolio.trim(),
        website: website.trim(),
      },
      {
        headline: headlineLocked,
        bio: bioLocked,
        location: locationLocked,
      }
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-profile-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${
          drawerTab === 'structured' ? 'max-w-2xl' : 'max-w-md'
        } h-full bg-[#18191e] border-l border-[#282b34] flex flex-col transition-[max-width] duration-150`}
      >
        <div className="px-5 py-3.5 bg-[#202228] border-b border-[#282b34] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 id="edit-profile-drawer-title" className="text-sm font-bold text-[#f1f3f5]">
              Edit Canonical Profile &amp; L1 Locks
            </h2>
            <p className="font-mono-tabular text-[10.5px] text-[#949ba6] mt-0.5">
              L1 ground truth overrides lower-tier parsers
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile editor"
            className="p-1.5 rounded text-[#949ba6] hover:text-white hover:bg-[#272a32] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 bg-[#14161a] border-b border-[#282b34] flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setDrawerTab('identity')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
              drawerTab === 'identity'
                ? 'bg-[#2e6ff2] text-white font-semibold'
                : 'text-[#949ba6] hover:text-[#f1f3f5] hover:bg-[#202228]'
            }`}
          >
            Identity &amp; Locks
          </button>
          <button
            type="button"
            onClick={() => setDrawerTab('structured')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
              drawerTab === 'structured'
                ? 'bg-[#2e6ff2] text-white font-semibold'
                : 'text-[#949ba6] hover:text-[#f1f3f5] hover:bg-[#202228]'
            }`}
          >
            Structured Resume Record
          </button>
        </div>

        {drawerTab === 'identity' ? (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-mono-tabular text-[11px] text-[#949ba6] block">Full Name</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-2 text-[13px] text-[#f1f3f5] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-mono-tabular text-[11px] text-[#949ba6] block">Handle &amp; Studio</label>
                  <input
                    type="text"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-2 text-xs text-[#f1f3f5] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono-tabular text-[11px] text-[#949ba6] block">Affiliation</label>
                  <input
                    type="text"
                    value={organizationLine}
                    onChange={(e) => setOrganizationLine(e.target.value)}
                    className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-2 text-xs text-[#f1f3f5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-mono-tabular text-[11px] text-[#949ba6]">Headline</label>
                  <button
                    type="button"
                    onClick={() => setHeadlineLocked((v) => !v)}
                    className={`inline-flex items-center gap-1 font-mono-tabular text-[10px] px-2 py-0.5 rounded border cursor-pointer ${
                      headlineLocked
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                        : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    }`}
                  >
                    {headlineLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    {headlineLocked ? 'L1 LOCKED' : 'UNLOCKED'}
                  </button>
                </div>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-2 text-xs text-[#f1f3f5] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-mono-tabular text-[11px] text-[#949ba6]">Location &amp; Work Mode</label>
                  <button
                    type="button"
                    onClick={() => setLocationLocked((v) => !v)}
                    className={`inline-flex items-center gap-1 font-mono-tabular text-[10px] px-2 py-0.5 rounded border cursor-pointer ${
                      locationLocked
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                        : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    }`}
                  >
                    {locationLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    {locationLocked ? 'L1 LOCKED' : 'UNLOCKED'}
                  </button>
                </div>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-2 text-xs text-[#f1f3f5] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-mono-tabular text-[11px] text-[#949ba6] block">
                  Availability Status Banner
                </label>
                <input
                  type="text"
                  value={statusBanner}
                  onChange={(e) => setStatusBanner(e.target.value)}
                  className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-2 text-xs text-[#f1f3f5] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-mono-tabular text-[11px] text-[#949ba6]">Summary / Bio</label>
                  <button
                    type="button"
                    onClick={() => setBioLocked((v) => !v)}
                    className={`inline-flex items-center gap-1 font-mono-tabular text-[10px] px-2 py-0.5 rounded border cursor-pointer ${
                      bioLocked
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                        : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    }`}
                  >
                    {bioLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    {bioLocked ? 'L1 LOCKED' : 'UNLOCKED'}
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-3 py-2 text-xs text-[#f1f3f5] leading-relaxed resize-y focus:outline-none"
                />
              </div>

              <div className="pt-2 border-t border-[#282b34] space-y-2.5">
                <div className="font-mono-tabular text-[10.5px] uppercase tracking-wider text-[#949ba6]">
                  Contact &amp; Links (Synced to Resume Builder)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-2.5 py-1.5 text-xs text-[#f1f3f5] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Phone number"
                    className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-2.5 py-1.5 text-xs text-[#f1f3f5] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={linkedin}
                    onChange={(e) => setLinkedin(e.target.value)}
                    placeholder="linkedin.com/in/..."
                    className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-2.5 py-1.5 text-xs text-[#f1f3f5] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={portfolio}
                    onChange={(e) => setPortfolio(e.target.value)}
                    placeholder="Portfolio URL"
                    className="bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-2.5 py-1.5 text-xs text-[#f1f3f5] focus:outline-none"
                  />
                </div>
                <input
                  type="text"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="Website or GitHub URL"
                  className="w-full bg-[#111215] border border-[#282b34] focus:border-[#2e6ff2] rounded-md px-2.5 py-1.5 text-xs text-[#f1f3f5] focus:outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-[#202228] border-t border-[#282b34] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium bg-[#18191e] hover:bg-[#272a32] border border-[#282b34] text-[#d0d5dd] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer"
              >
                Save &amp; Recompile
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="px-5 py-2.5 border-b border-[#282b34] flex items-center gap-1.5 overflow-x-auto shrink-0 bg-[#18191e]">
              {STRUCTURED_SECTIONS.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setStructuredSection(sec.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    structuredSection === sec.id
                      ? 'bg-[#272a32] text-[#f1f3f5] border border-[#3d4251]'
                      : 'text-[#949ba6] hover:text-[#f1f3f5] border border-transparent'
                  }`}
                >
                  {sec.label}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto p-4 bg-[#111215]">
              <div className="rounded-md bg-white text-slate-900 p-4 border border-[#282b34]">
                <ResumeSectionsEditor
                  activeSection={structuredSection}
                  data={careerProfile}
                  onChange={(updater) =>
                    onUpdateCareerProfile((prev) => ({
                      ...prev,
                      ...updater(prev),
                    }))
                  }
                  companionContext={{
                    documentType: 'career-profile',
                    documentId: 'master-profile',
                    documentTitle: 'Master Career Profile',
                    careerProfile,
                  }}
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-[#202228] border-t border-[#282b34] flex items-center justify-between gap-2 shrink-0">
              <span className="font-mono-tabular text-[11px] text-[#949ba6]">
                Changes auto-save into Career Doc builders
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-[#2e6ff2] hover:bg-[#3b82f6] text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
