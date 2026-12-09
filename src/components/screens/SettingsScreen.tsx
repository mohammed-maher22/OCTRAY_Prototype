import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, SlidersHorizontal, Stethoscope } from 'lucide-react';
import { OctraySettings, ReportTemplate } from '../../types/octray';
import { Organization, UserProfile } from '../../lib/supabase';
import { DoctorsPanel } from '../settings/DoctorsPanel';

interface SettingsScreenProps {
  settings: OctraySettings;
  templates: ReportTemplate[];
  profile: UserProfile;
  organization: Organization;
  onSaveSettings: (next: OctraySettings) => void;
  onRequestResetPreferences: () => void;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

type SettingsTab = 'general' | 'doctors';

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  templates,
  profile,
  organization,
  onSaveSettings,
  onRequestResetPreferences,
  onNotify,
}) => {
  const isAdmin = profile.role === 'admin';
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [form, setForm] = useState<OctraySettings>(settings);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    if (!isAdmin && activeTab === 'doctors') {
      setActiveTab('general');
    }
  }, [isAdmin, activeTab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(form);
    onNotify('Settings saved', 'Local workstation preferences updated.', 'success');
  };

  return (
    <div className="p-6 space-y-6 max-w-[1040px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17212D]">Settings</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            {organization.name} · Signed in as {profile.full_name} (
            {isAdmin ? 'Institution Admin' : 'Radiologist'})
          </p>
        </div>

        <button
          type="button"
          onClick={onRequestResetPreferences}
          className="inline-flex items-center gap-2 rounded-lg border border-[#DCE2EA] bg-white px-3.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] hover:border-[#FECACA] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Reset Preferences</span>
        </button>
      </div>

      {isAdmin && (
        <div
          className="flex items-center gap-1 border-b border-[#DCE2EA]"
          role="tablist"
          aria-label="Settings sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            onClick={() => setActiveTab('general')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
              activeTab === 'general'
                ? 'border-[#0F766E] text-[#0F766E]'
                : 'border-transparent text-[#64748B] hover:text-[#17212D]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            <span>General</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'doctors'}
            onClick={() => setActiveTab('doctors')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
              activeTab === 'doctors'
                ? 'border-[#0F766E] text-[#0F766E]'
                : 'border-transparent text-[#64748B] hover:text-[#17212D]'
            }`}
          >
            <Stethoscope className="w-4 h-4" aria-hidden="true" />
            <span>Doctors</span>
          </button>
        </div>
      )}

      {isAdmin && activeTab === 'doctors' ? (
        <DoctorsPanel profile={profile} onNotify={onNotify} />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* User Profile */}
          <section className="rounded-lg border border-[#DCE2EA] bg-white p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#17212D]">
              Radiologist Profile
            </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#17212D] mb-1">
                Display name
              </label>
              <input
                type="text"
                value={form.radiologistName}
                onChange={(e) => setForm({ ...form, radiologistName: e.target.value })}
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#17212D] mb-1">
                Credentials / Title
              </label>
              <input
                type="text"
                value={form.credentials}
                onChange={(e) => setForm({ ...form, credentials: e.target.value })}
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#17212D] mb-1">
                Identifier / License ID
              </label>
              <input
                type="text"
                value={form.licenseId}
                onChange={(e) => setForm({ ...form, licenseId: e.target.value })}
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm font-mono text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#17212D] mb-1">
                Electronic signature line
              </label>
              <input
                type="text"
                value={form.signatureLine}
                onChange={(e) => setForm({ ...form, signatureLine: e.target.value })}
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* Department Info */}
        <section className="rounded-lg border border-[#DCE2EA] bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#17212D]">
            Department & Facility Information
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#17212D] mb-1">
                Hospital or imaging center name
              </label>
              <input
                type="text"
                value={form.institutionName}
                onChange={(e) => setForm({ ...form, institutionName: e.target.value })}
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#17212D] mb-1">
                Workstation ID
              </label>
              <input
                type="text"
                value={form.workstationId}
                onChange={(e) => setForm({ ...form, workstationId: e.target.value })}
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm font-mono text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#17212D] mb-1">
                Department name
              </label>
              <input
                type="text"
                value={form.departmentName}
                onChange={(e) => setForm({ ...form, departmentName: e.target.value })}
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* Reporting & Workspace Preferences */}
        <section className="rounded-lg border border-[#DCE2EA] bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#17212D]">
            Reporting & Workspace Preferences
          </h2>

          <div>
            <label className="block text-xs font-medium text-[#17212D] mb-1">
              Default report template
            </label>
            <select
              value={form.defaultTemplateId}
              onChange={(e) => setForm({ ...form, defaultTemplateId: e.target.value })}
              className="w-full max-w-md rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
            >
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}{tpl.isDefault ? ' (Default)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-3 pt-2">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.autosaveEnabled}
                onChange={(e) => setForm({ ...form, autosaveEnabled: e.target.checked })}
                className="mt-0.5 rounded accent-[#0F766E]"
              />
              <div>
                <p className="text-sm font-medium text-[#17212D]">
                  Enable automatic draft saving
                </p>
                <p className="text-xs text-[#64748B]">
                  Saves report edits automatically to local prototype storage during editing.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.showAiAttributionBanner}
                onChange={(e) =>
                  setForm({ ...form, showAiAttributionBanner: e.target.checked })
                }
                className="mt-0.5 rounded accent-[#0F766E]"
              />
              <div>
                <p className="text-sm font-medium text-[#17212D]">
                  Display AI draft attribution indicators
                </p>
                <p className="text-xs text-[#64748B]">
                  Clearly labels simulated AI-generated sections until reviewed by the radiologist.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.compactTableRows}
                onChange={(e) => setForm({ ...form, compactTableRows: e.target.checked })}
                className="mt-0.5 rounded accent-[#0F766E]"
              />
              <div>
                <p className="text-sm font-medium text-[#17212D]">
                  Compact worklist row density
                </p>
                <p className="text-xs text-[#64748B]">
                  Reduces vertical padding in the examination worklist for high-volume monitors.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.notificationsEnabled}
                onChange={(e) =>
                  setForm({ ...form, notificationsEnabled: e.target.checked })
                }
                className="mt-0.5 rounded accent-[#0F766E]"
              />
              <div>
                <p className="text-sm font-medium text-[#17212D]">
                  Worklist toast feedback notifications
                </p>
                <p className="text-xs text-[#64748B]">
                  Displays confirmation toasts when drafts save, reports finalize, or PDFs export.
                </p>
              </div>
            </label>
          </div>
        </section>

        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-[#64748B]">
            Workstation preferences, templates, and smart presets are stored locally in this browser.
          </p>
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] transition-colors"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>Save preferences</span>
          </button>
        </div>
      </form>
      )}
    </div>
  );
};
