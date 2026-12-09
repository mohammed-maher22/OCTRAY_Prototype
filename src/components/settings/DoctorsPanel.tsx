import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  extractFunctionError,
  supabase,
  UserProfile,
} from '../../lib/supabase';

interface DoctorsPanelProps {
  profile: UserProfile;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

export const DoctorsPanel: React.FC<DoctorsPanelProps> = ({
  profile,
  onNotify,
}) => {
  const [doctors, setDoctors] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create Doctor form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [fullName, setFullName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    fullName: string;
    loginId: string;
  } | null>(null);
  const [copiedLoginId, setCopiedLoginId] = useState(false);

  // Reset Password modal state
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetting, setResetting] = useState(false);

  // Row toggle busy state
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadDoctors = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, org_id, full_name, email, role, login_id, specialty, is_active')
        .eq('org_id', profile.org_id)
        .eq('role', 'radiologist')
        .order('login_id', { ascending: true });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      setDoctors((data as UserProfile[]) ?? []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load radiologists list.'
      );
    } finally {
      setLoading(false);
    }
  }, [profile.org_id]);

  useEffect(() => {
    void loadDoctors();
  }, [loadDoctors]);

  const handleCreateDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = fullName.trim();
    const cleanSpecialty = specialty.trim();
    if (!cleanName) {
      setErrorMsg('Please enter the radiologist’s full name.');
      return;
    }
    if (createPassword.length < 8) {
      setErrorMsg('Initial password must be at least 8 characters long.');
      return;
    }

    setCreating(true);
    try {
      const { data, error } = await supabase.functions.invoke('manage-doctors', {
        body: {
          action: 'create',
          full_name: cleanName,
          specialty: cleanSpecialty,
          password: createPassword,
        },
      });

      if (error || (data && typeof data === 'object' && 'error' in data)) {
        const msg = await extractFunctionError(error, data);
        setErrorMsg(msg);
        onNotify('Could not create radiologist', msg, 'error');
        return;
      }

      const loginId =
        data && typeof data === 'object' && 'login_id' in data
          ? String((data as { login_id: unknown }).login_id ?? '')
          : '';

      setCreatedResult({
        fullName: cleanName,
        loginId,
      });
      setCopiedLoginId(false);
      setFullName('');
      setSpecialty('');
      setCreatePassword('');
      setShowCreateForm(false);
      onNotify(
        'Radiologist account created',
        loginId ? `Assigned Doctor ID: ${loginId}` : undefined,
        'success'
      );
      await loadDoctors();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to create radiologist account.';
      setErrorMsg(msg);
      onNotify('Could not create radiologist', msg, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyLoginId = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedLoginId(true);
      window.setTimeout(() => setCopiedLoginId(false), 2000);
    } catch {
      onNotify('Clipboard unavailable', `Doctor ID: ${value}`, 'info');
    }
  };

  const handleToggleActive = async (doc: UserProfile) => {
    setErrorMsg(null);
    setTogglingId(doc.id);
    const nextActive = !doc.is_active;

    try {
      const { data, error } = await supabase.functions.invoke('manage-doctors', {
        body: {
          action: 'set_active',
          doctor_id: doc.id,
          is_active: nextActive,
        },
      });

      if (error || (data && typeof data === 'object' && 'error' in data)) {
        const msg = await extractFunctionError(error, data);
        setErrorMsg(msg);
        onNotify('Status update failed', msg, 'error');
        return;
      }

      setDoctors((prev) =>
        prev.map((item) =>
          item.id === doc.id ? { ...item, is_active: nextActive } : item
        )
      );
      onNotify(
        nextActive ? 'Radiologist activated' : 'Radiologist deactivated',
        `${doc.full_name} (${doc.login_id || doc.email})`,
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update doctor status.';
      setErrorMsg(msg);
      onNotify('Status update failed', msg, 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setErrorMsg(null);

    if (resetPasswordVal.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }

    setResetting(true);
    try {
      const { data, error } = await supabase.functions.invoke('manage-doctors', {
        body: {
          action: 'reset_password',
          doctor_id: resetTarget.id,
          password: resetPasswordVal,
        },
      });

      if (error || (data && typeof data === 'object' && 'error' in data)) {
        const msg = await extractFunctionError(error, data);
        setErrorMsg(msg);
        onNotify('Password reset failed', msg, 'error');
        return;
      }

      onNotify(
        'Password updated',
        `New password set for ${resetTarget.full_name} (${resetTarget.login_id || ''}).`,
        'success'
      );
      setResetTarget(null);
      setResetPasswordVal('');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reset doctor password.';
      setErrorMsg(msg);
      onNotify('Password reset failed', msg, 'error');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Add Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#17212D]">
            Radiologists
          </h2>
          <p className="text-xs text-[#64748B]">
            Provision radiologist Doctor IDs, manage active access, and reset passwords.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDoctors()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F8FAFC] disabled:opacity-50 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setShowCreateForm((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#115E59] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showCreateForm ? 'Cancel' : 'Add radiologist'}</span>
          </button>
        </div>
      </div>

      {/* Error Message Banner */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="rounded p-0.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Newly Created Doctor ID Banner with Copy Button */}
      {createdResult && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-xs text-[#15803D]">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-[#14532D]">
                Created account for {createdResult.fullName}
              </p>
              <p className="mt-0.5 text-[#166534]">
                Doctor ID:{' '}
                <span className="font-mono font-bold text-[#14532D]">
                  {createdResult.loginId}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyLoginId(createdResult.loginId)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#86EFAC] bg-white px-3 py-1.5 text-xs font-semibold text-[#15803D] hover:bg-[#DCFCE7] transition-colors"
            >
              {copiedLoginId ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy Doctor ID</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCreatedResult(null)}
              className="rounded p-1 text-[#15803D] hover:bg-[#DCFCE7]"
              aria-label="Dismiss created banner"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Create Radiologist Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateDoctor}
          className="rounded-lg border border-[#DCE2EA] bg-white p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-[#17212D]">
            New Radiologist Account
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="doc-create-name"
                className="block text-xs font-medium text-[#17212D] mb-1"
              >
                Full name
              </label>
              <input
                id="doc-create-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Dr. Nadia Al-Mansoor"
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                required
              />
            </div>

            <div>
              <label
                htmlFor="doc-create-specialty"
                className="block text-xs font-medium text-[#17212D] mb-1"
              >
                Specialty
              </label>
              <input
                id="doc-create-specialty"
                type="text"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                placeholder="e.g. Abdominal Imaging"
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="doc-create-password"
                className="block text-xs font-medium text-[#17212D] mb-1"
              >
                Initial password (8+ chars)
              </label>
              <input
                id="doc-create-password"
                type="password"
                value={createPassword}
                onChange={(e) => setCreatePassword(e.target.value)}
                minLength={8}
                placeholder="Minimum 8 characters"
                className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded-lg border border-[#DCE2EA] bg-white px-3.5 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
            >
              {creating ? 'Creating...' : 'Create radiologist'}
            </button>
          </div>
        </form>
      )}

      {/* Radiologists Table */}
      <div className="rounded-lg border border-[#DCE2EA] bg-white overflow-hidden">
        {loading ? (
          <div className="px-6 py-12 text-center text-xs text-[#64748B]">
            Loading radiologists...
          </div>
        ) : doctors.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-1">
            <p className="text-sm font-semibold text-[#17212D]">
              No radiologists registered yet
            </p>
            <p className="text-xs text-[#64748B]">
              Click “Add radiologist” above to generate a Doctor ID and password.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#DCE2EA] bg-[#F8FAFC] text-[12px] font-semibold text-[#64748B]">
                  <th className="px-4 py-3 whitespace-nowrap">Name</th>
                  <th className="px-4 py-3 whitespace-nowrap">Doctor ID</th>
                  <th className="px-4 py-3 whitespace-nowrap">Specialty</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2EA] text-[13px]">
                {doctors.map((doc) => {
                  const busy = togglingId === doc.id;
                  return (
                    <tr key={doc.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="px-4 py-3 font-semibold text-[#17212D] whitespace-nowrap">
                        {doc.full_name}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#17212D] whitespace-nowrap">
                        {doc.login_id ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span>{doc.login_id}</span>
                            <button
                              type="button"
                              onClick={() => void handleCopyLoginId(doc.login_id!)}
                              className="rounded p-1 text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#17212D]"
                              title={`Copy ${doc.login_id}`}
                              aria-label={`Copy Doctor ID ${doc.login_id}`}
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#64748B] whitespace-nowrap">
                        {doc.specialty || '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            doc.is_active
                              ? 'bg-[#DCFCE7] text-[#15803D]'
                              : 'bg-[#F1F5F9] text-[#64748B]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              doc.is_active ? 'bg-[#15803D]' : 'bg-[#94A3B8]'
                            }`}
                          />
                          {doc.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setResetPasswordVal('');
                              setResetTarget(doc);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#DCE2EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] transition-colors"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                            <span>Reset password</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleActive(doc)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                              doc.is_active
                                ? 'border-[#FECACA] bg-white text-[#B91C1C] hover:bg-[#FEF2F2]'
                                : 'border-[#BBF7D0] bg-white text-[#15803D] hover:bg-[#F0FDF4]'
                            }`}
                          >
                            {doc.is_active ? (
                              <>
                                <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{busy ? 'Updating...' : 'Deactivate'}</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{busy ? 'Updating...' : 'Activate'}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1722]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-doctor-pw-title"
        >
          <div className="w-full max-w-md rounded-lg border border-[#DCE2EA] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#DCE2EA] px-5 py-3.5">
              <div>
                <h3
                  id="reset-doctor-pw-title"
                  className="text-sm font-semibold text-[#17212D]"
                >
                  Reset Radiologist Password
                </h3>
                <p className="text-xs text-[#64748B]">
                  {resetTarget.full_name} ({resetTarget.login_id || resetTarget.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded p-1 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D]"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleResetPasswordSubmit} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="doc-reset-password-input"
                  className="block text-xs font-medium text-[#17212D] mb-1"
                >
                  New password (8+ characters)
                </label>
                <input
                  id="doc-reset-password-input"
                  type="password"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  minLength={8}
                  placeholder="Enter new password"
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg border border-[#DCE2EA] bg-white px-4 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
                >
                  {resetting ? 'Updating...' : 'Update password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
