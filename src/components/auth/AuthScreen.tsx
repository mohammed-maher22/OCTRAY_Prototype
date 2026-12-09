import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  RefreshCw,
  Stethoscope,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';

export type AuthTab = 'institution' | 'doctor';
export type InstitutionView =
  | 'login'
  | 'register'
  | 'verify-notice'
  | 'forgot-password'
  | 'set-new-password';

export interface AuthBanner {
  tone: 'success' | 'error' | 'info';
  text: string;
}

interface AuthScreenProps {
  initialTab?: AuthTab;
  initialView?: InstitutionView;
  prefilledEmail?: string;
  recoveryEmail?: string;
  externalBanner?: AuthBanner | null;
  onClearExternalBanner?: () => void;
  onRecoveryCompleted: (email?: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialTab = 'institution',
  initialView = 'login',
  prefilledEmail = '',
  recoveryEmail = '',
  externalBanner = null,
  onClearExternalBanner,
  onRecoveryCompleted,
}) => {
  const [activeTab, setActiveTab] = useState<AuthTab>(initialTab);
  const [institutionView, setInstitutionView] =
    useState<InstitutionView>(initialView);

  // Institution Login state
  const [instEmail, setInstEmail] = useState(prefilledEmail);
  const [instPassword, setInstPassword] = useState('');
  const [showInstPassword, setShowInstPassword] = useState(false);

  // Institution Register state
  const [institutionName, setInstitutionName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Verification Notice state
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');

  // Forgot Password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);

  // Set New Password (Recovery) state
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Doctor Login state
  const [doctorId, setDoctorId] = useState('');
  const [doctorPassword, setDoctorPassword] = useState('');
  const [showDoctorPassword, setShowDoctorPassword] = useState(false);

  // Shared submission / feedback state
  const [submitting, setSubmitting] = useState(false);
  const [localBanner, setLocalBanner] = useState<AuthBanner | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setInstitutionView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (prefilledEmail) {
      setInstEmail(prefilledEmail);
    }
  }, [prefilledEmail]);

  const activeBanner = localBanner ?? externalBanner;

  const clearBanners = () => {
    setLocalBanner(null);
    onClearExternalBanner?.();
  };

  const handleSwitchTab = (tab: AuthTab) => {
    if (institutionView === 'set-new-password') return;
    setActiveTab(tab);
    clearBanners();
  };

  const handleSwitchInstitutionView = (view: InstitutionView) => {
    setInstitutionView(view);
    setForgotSent(false);
    clearBanners();
  };

  const handleInstitutionLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanners();
    const cleanEmail = instEmail.trim();
    if (!cleanEmail || !instPassword) {
      setLocalBanner({
        tone: 'error',
        text: 'Please enter your institution email and password.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: instPassword,
      });
      if (error) {
        setLocalBanner({ tone: 'error', text: error.message });
      }
    } catch (err) {
      setLocalBanner({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to sign in. Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleInstitutionRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanners();
    const cleanOrg = institutionName.trim();
    const cleanEmail = regEmail.trim();

    if (!cleanOrg) {
      setLocalBanner({
        tone: 'error',
        text: 'Please enter your institution name.',
      });
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalBanner({
        tone: 'error',
        text: 'Please enter a valid email address.',
      });
      return;
    }
    if (regPassword.length < 8) {
      setLocalBanner({
        tone: 'error',
        text: 'Password must be at least 8 characters long.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const redirectUrl = `${window.location.origin}/?verified=1&email=${encodeURIComponent(cleanEmail)}`;
      const { error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: regPassword,
        options: {
          data: {
            institution_name: cleanOrg,
          },
          emailRedirectTo: redirectUrl,
        },
      });

      if (error) {
        setLocalBanner({ tone: 'error', text: error.message });
        return;
      }

      setPendingVerifyEmail(cleanEmail);
      setInstitutionView('verify-notice');
      setRegPassword('');
    } catch (err) {
      setLocalBanner({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Registration failed. Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingVerifyEmail) return;
    clearBanners();
    setSubmitting(true);
    try {
      const redirectUrl = `${window.location.origin}/?verified=1&email=${encodeURIComponent(pendingVerifyEmail)}`;
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: pendingVerifyEmail,
        options: {
          emailRedirectTo: redirectUrl,
        },
      });
      if (error) {
        setLocalBanner({ tone: 'error', text: error.message });
      } else {
        setLocalBanner({
          tone: 'success',
          text: `Verification email resent to ${pendingVerifyEmail}.`,
        });
      }
    } catch (err) {
      setLocalBanner({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to resend verification email.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanners();
    const cleanEmail = forgotEmail.trim();
    if (!cleanEmail) {
      setLocalBanner({
        tone: 'error',
        text: 'Please enter your institution email address.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin,
      });
      if (error) {
        setLocalBanner({ tone: 'error', text: error.message });
      } else {
        setForgotSent(true);
        setLocalBanner({
          tone: 'success',
          text: `Password reset link sent to ${cleanEmail}. Check your inbox.`,
        });
      }
    } catch (err) {
      setLocalBanner({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to send password reset email.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanners();

    if (newPassword.length < 8) {
      setLocalBanner({
        tone: 'error',
        text: 'New password must be at least 8 characters long.',
      });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setLocalBanner({
        tone: 'error',
        text: 'Passwords do not match.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) {
        setLocalBanner({ tone: 'error', text: error.message });
        return;
      }

      await supabase.auth.signOut({ scope: 'local' });
      setNewPassword('');
      setConfirmNewPassword('');
      setInstPassword('');
      onRecoveryCompleted(recoveryEmail);
    } catch (err) {
      setLocalBanner({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to update password. Please request a new reset link.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDoctorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanners();
    const cleanId = doctorId.trim().toLowerCase();
    if (!cleanId || !doctorPassword) {
      setLocalBanner({
        tone: 'error',
        text: 'Please enter your Doctor ID and password.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const syntheticEmail = `${cleanId}@doctors.octray.invalid`;
      const { error } = await supabase.auth.signInWithPassword({
        email: syntheticEmail,
        password: doctorPassword,
      });
      if (error) {
        setLocalBanner({ tone: 'error', text: error.message });
      }
    } catch (err) {
      setLocalBanner({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to sign in. Please verify your Doctor ID and password.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const isRecoveryScreen =
    activeTab === 'institution' && institutionView === 'set-new-password';

  return (
    <div className="min-h-screen w-full bg-[#F4F6F9] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[440px] space-y-5">
        {/* OCTRAY Clinical Header Mark */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0F766E] text-white shadow-sm">
              <Activity className="w-5 h-5" aria-hidden="true" />
            </div>
            <span className="text-2xl font-bold tracking-tight text-[#17212D]">
              OCTRAY
            </span>
          </div>
          <p className="text-xs text-[#64748B]">
            AI-Assisted Radiology Reporting Workstation
          </p>
        </div>

        {/* Auth Card */}
        <div className="rounded-xl border border-[#DCE2EA] bg-white shadow-sm overflow-hidden">
          {/* Two Tabs: Institution & Doctor (hidden during password recovery) */}
          {!isRecoveryScreen && (
            <div
              className="grid grid-cols-2 border-b border-[#DCE2EA] bg-[#F8FAFC]"
              role="tablist"
              aria-label="Sign-in account type"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'institution'}
                onClick={() => handleSwitchTab('institution')}
                className={`flex items-center justify-center gap-2 py-3.5 text-xs font-semibold border-b-2 transition-colors ${
                  activeTab === 'institution'
                    ? 'border-[#0F766E] bg-white text-[#0F766E]'
                    : 'border-transparent text-[#64748B] hover:text-[#17212D]'
                }`}
              >
                <Building2 className="w-4 h-4" aria-hidden="true" />
                <span>Institution</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'doctor'}
                onClick={() => handleSwitchTab('doctor')}
                className={`flex items-center justify-center gap-2 py-3.5 text-xs font-semibold border-b-2 transition-colors ${
                  activeTab === 'doctor'
                    ? 'border-[#0F766E] bg-white text-[#0F766E]'
                    : 'border-transparent text-[#64748B] hover:text-[#17212D]'
                }`}
              >
                <Stethoscope className="w-4 h-4" aria-hidden="true" />
                <span>Doctor</span>
              </button>
            </div>
          )}

          <div className="p-6 space-y-5">
            {/* Banner Message */}
            {activeBanner && (
              <div
                role="alert"
                className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                  activeBanner.tone === 'success'
                    ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                    : activeBanner.tone === 'error'
                    ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                    : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]'
                }`}
              >
                {activeBanner.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{activeBanner.text}</span>
              </div>
            )}

            {/* A) INSTITUTION TAB */}
            {activeTab === 'institution' && (
              <>
                {/* 1. Institution Login */}
                {institutionView === 'login' && (
                  <form onSubmit={handleInstitutionLogin} className="space-y-4">
                    <div>
                      <h1 className="text-base font-semibold text-[#17212D]">
                        Institution Sign In
                      </h1>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Access your hospital or imaging center workstation as administrator.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="inst-login-email"
                        className="block text-xs font-medium text-[#17212D] mb-1"
                      >
                        Email address
                      </label>
                      <input
                        id="inst-login-email"
                        type="email"
                        autoComplete="email"
                        value={instEmail}
                        onChange={(e) => setInstEmail(e.target.value)}
                        placeholder="admin@imaging-center.org"
                        className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                        required
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="inst-login-password"
                          className="block text-xs font-medium text-[#17212D]"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotEmail(instEmail);
                            handleSwitchInstitutionView('forgot-password');
                          }}
                          className="text-xs font-medium text-[#0F766E] hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          id="inst-login-password"
                          type={showInstPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={instPassword}
                          onChange={(e) => setInstPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 pr-9 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowInstPassword((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#17212D]"
                          aria-label={showInstPassword ? 'Hide password' : 'Show password'}
                        >
                          {showInstPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors"
                    >
                      {submitting ? 'Signing in...' : 'Sign in'}
                    </button>

                    <div className="border-t border-[#DCE2EA] pt-4 text-center text-xs text-[#64748B]">
                      New imaging center or department?{' '}
                      <button
                        type="button"
                        onClick={() => handleSwitchInstitutionView('register')}
                        className="font-semibold text-[#0F766E] hover:underline"
                      >
                        Register institution
                      </button>
                    </div>
                  </form>
                )}

                {/* 2. Institution Register */}
                {institutionView === 'register' && (
                  <form onSubmit={handleInstitutionRegister} className="space-y-4">
                    <div>
                      <h1 className="text-base font-semibold text-[#17212D]">
                        Register Institution
                      </h1>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Create an administrator account for your radiology department.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="inst-reg-name"
                        className="block text-xs font-medium text-[#17212D] mb-1"
                      >
                        Institution name
                      </label>
                      <input
                        id="inst-reg-name"
                        type="text"
                        value={institutionName}
                        onChange={(e) => setInstitutionName(e.target.value)}
                        placeholder="e.g. Northbridge Diagnostic Imaging"
                        className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                        required
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inst-reg-email"
                        className="block text-xs font-medium text-[#17212D] mb-1"
                      >
                        Email address
                      </label>
                      <input
                        id="inst-reg-email"
                        type="email"
                        autoComplete="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="admin@example.com"
                        className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                        required
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inst-reg-password"
                        className="block text-xs font-medium text-[#17212D] mb-1"
                      >
                        Password (8+ characters)
                      </label>
                      <div className="relative">
                        <input
                          id="inst-reg-password"
                          type={showRegPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          minLength={8}
                          placeholder="Minimum 8 characters"
                          className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 pr-9 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowRegPassword((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#17212D]"
                          aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                        >
                          {showRegPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors"
                    >
                      {submitting ? 'Creating account...' : 'Create institution account'}
                    </button>

                    <div className="border-t border-[#DCE2EA] pt-4 text-center text-xs text-[#64748B]">
                      Already registered?{' '}
                      <button
                        type="button"
                        onClick={() => handleSwitchInstitutionView('login')}
                        className="font-semibold text-[#0F766E] hover:underline"
                      >
                        Sign in
                      </button>
                    </div>
                  </form>
                )}

                {/* 3. Check Your Email to Verify */}
                {institutionView === 'verify-notice' && (
                  <div className="space-y-4 text-center py-2">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1]">
                      <MailCheck className="w-6 h-6" aria-hidden="true" />
                    </div>

                    <div className="space-y-1.5">
                      <h1 className="text-base font-semibold text-[#17212D]">
                        Check your email to verify
                      </h1>
                      <p className="text-xs text-[#64748B] leading-relaxed">
                        We sent a verification link to{' '}
                        <strong className="text-[#17212D]">
                          {pendingVerifyEmail}
                        </strong>
                        . Open the link in your inbox to verify your institution account.
                      </p>
                    </div>

                    <div className="pt-2 space-y-2.5">
                      <button
                        type="button"
                        onClick={handleResendVerification}
                        disabled={submitting}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#DCE2EA] bg-white px-4 py-2.5 text-xs font-semibold text-[#17212D] hover:bg-[#F8FAFC] disabled:opacity-60 transition-colors"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${submitting ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>
                          {submitting ? 'Sending...' : 'Resend verification email'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setInstEmail(pendingVerifyEmail);
                          handleSwitchInstitutionView('login');
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-[#0F766E] hover:underline"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Back to Institution login</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 4. Forgot Password */}
                {institutionView === 'forgot-password' && (
                  <form onSubmit={handleForgotPassword} className="space-y-4">
                    <div>
                      <h1 className="text-base font-semibold text-[#17212D]">
                        Forgot password
                      </h1>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Enter your institution email address to receive a password reset link.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="inst-forgot-email"
                        className="block text-xs font-medium text-[#17212D] mb-1"
                      >
                        Email address
                      </label>
                      <input
                        id="inst-forgot-email"
                        type="email"
                        autoComplete="email"
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="admin@imaging-center.org"
                        className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                        required
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors"
                    >
                      {submitting
                        ? 'Sending reset link...'
                        : forgotSent
                        ? 'Resend reset link'
                        : 'Send reset link'}
                    </button>

                    <div className="border-t border-[#DCE2EA] pt-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleSwitchInstitutionView('login')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:underline"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Back to Institution login</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* 5. Set New Password (Recovery Flow) */}
                {institutionView === 'set-new-password' && (
                  <form onSubmit={handleSetNewPassword} className="space-y-4">
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                        <KeyRound className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h1 className="text-base font-semibold text-[#17212D]">
                          Set new password
                        </h1>
                        <p className="mt-0.5 text-xs text-[#64748B]">
                          {recoveryEmail
                            ? `Choose a new password for ${recoveryEmail}.`
                            : 'Choose a new password for your institution account.'}
                        </p>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="inst-new-password"
                        className="block text-xs font-medium text-[#17212D] mb-1"
                      >
                        New password (8+ characters)
                      </label>
                      <div className="relative">
                        <input
                          id="inst-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          minLength={8}
                          placeholder="Minimum 8 characters"
                          className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 pr-9 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#17212D]"
                          aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                        >
                          {showNewPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="inst-confirm-new-password"
                        className="block text-xs font-medium text-[#17212D] mb-1"
                      >
                        Confirm new password
                      </label>
                      <input
                        id="inst-confirm-new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        minLength={8}
                        placeholder="Re-enter new password"
                        className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                        required
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors"
                    >
                      {submitting ? 'Updating password...' : 'Update password'}
                    </button>
                  </form>
                )}
              </>
            )}

            {/* B) DOCTOR TAB */}
            {activeTab === 'doctor' && (
              <form onSubmit={handleDoctorLogin} className="space-y-4">
                <div>
                  <h1 className="text-base font-semibold text-[#17212D]">
                    Doctor Sign In
                  </h1>
                  <p className="mt-0.5 text-xs text-[#64748B]">
                    Sign in with the Doctor ID and password issued by your institution.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="doctor-login-id"
                    className="block text-xs font-medium text-[#17212D] mb-1"
                  >
                    Doctor ID
                  </label>
                  <input
                    id="doctor-login-id"
                    type="text"
                    autoComplete="username"
                    value={doctorId}
                    onChange={(e) => setDoctorId(e.target.value)}
                    placeholder="DR-00001"
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm font-mono text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="doctor-login-password"
                    className="block text-xs font-medium text-[#17212D] mb-1"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="doctor-login-password"
                      type={showDoctorPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={doctorPassword}
                      onChange={(e) => setDoctorPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 pr-9 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowDoctorPassword((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#17212D]"
                      aria-label={showDoctorPassword ? 'Hide password' : 'Show password'}
                    >
                      {showDoctorPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors"
                >
                  {submitting ? 'Signing in...' : 'Sign in as Doctor'}
                </button>

                <div className="rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] px-3.5 py-2.5 text-center text-xs text-[#64748B]">
                  Need an account or password reset?{' '}
                  <span className="font-semibold text-[#17212D]">
                    Contact your institution
                  </span>
                  .
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
