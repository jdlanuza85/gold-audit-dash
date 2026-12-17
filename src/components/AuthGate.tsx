import React, { useState } from 'react';
import {
  Clock,
  ShieldAlert,
  ShieldCheck,
  LogOut,
  ClipboardList,
  BarChart3,
  Sparkles,
  Building2,
  UserCheck,
  Lock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../lib/utils';
import { DEFAULT_PROPERTIES, USER_TYPES, type UserType } from '../types';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const {
    firebaseUser,
    profile,
    authReady,
    profileLoading,
    authError,
    propertyLockNotice,
    clearPropertyLockNotice,
    isSigningIn,
    loginWithGoogle,
    logout,
    isApproved,
  } = useAuth();

  const urlPropertyMatch = React.useMemo(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('property')?.trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    return (
      DEFAULT_PROPERTIES.find(
        (p) => p.code.toLowerCase() === lower || p.name.toLowerCase() === lower || p.id.toLowerCase() === lower
      ) || null
    );
  }, []);

  const [selectedUserType, setSelectedUserType] = useState<UserType>('Property Manager');
  const [selectedProperty, setSelectedProperty] = useState<string>(
    () => urlPropertyMatch?.name || DEFAULT_PROPERTIES[0].name
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  if (!authReady || (firebaseUser && profileLoading)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div className="w-8 h-8 border-2 border-slate-300 border-t-blue-700 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-sm font-medium text-slate-900">Verifying workspace session</p>
          <p className="text-xs text-slate-500 mt-1">Checking Google identity, property lock, and permissions</p>
        </div>
      </div>
    );
  }

  // Signed-out Registration & Login Gate
  if (!firebaseUser) {
    const handleGoogleLogin = () => {
      if (!selectedUserType || !selectedProperty) {
        setValidationError('Please select both your User Type and Property before signing in.');
        return;
      }
      setValidationError(null);
      void loginWithGoogle({
        userType: selectedUserType,
        property: selectedProperty,
      });
    };

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
        <header className="border-b border-slate-200 bg-white px-6 py-4">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
            <span className="font-display text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0">
              Operations Excellence Audit
            </span>
            <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
              Property Operations &amp; Gold Audit Dashboard
            </span>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="lg:col-span-6 p-8 lg:p-10 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between bg-slate-950 text-white">
              <div>
                <p className="text-xs font-semibold text-emerald-400 mb-3">
                  Findings Registry · SLA Monitoring · AI MIS
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight mb-4 [text-wrap:balance]">
                  Property-wide audit governance with real-time SLA tracking and Drive-backed evidence.
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed mb-8">
                  Register with your assigned Property and Role before authenticating with Google. Your account email becomes permanently bound to your selected property unless reassigned by an Administrator.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-6 border-t border-slate-800">
                <div>
                  <ClipboardList className="w-4 h-4 text-blue-400 mb-2" />
                  <p className="text-xs font-semibold text-white">Active &amp; Closed Views</p>
                  <p className="text-xs text-slate-400 mt-1">SLA tracking with Active Monitoring &amp; Closed archive</p>
                </div>
                <div>
                  <BarChart3 className="w-4 h-4 text-emerald-400 mb-2" />
                  <p className="text-xs font-semibold text-white">Property Analytics</p>
                  <p className="text-xs text-slate-400 mt-1">Filterable by Property and User Type</p>
                </div>
                <div>
                  <Sparkles className="w-4 h-4 text-blue-400 mb-2" />
                  <p className="text-xs font-semibold text-white">Drive Photo Repo</p>
                  <p className="text-xs text-slate-400 mt-1">Photos stored in Admin Google Drive for zero lag</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 p-8 lg:p-10 bg-white flex flex-col justify-center">
              {urlPropertyMatch && (
                <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-950">
                  <span className="font-semibold">Property Access Link Active:</span>{' '}
                  Pre-selected <strong>{urlPropertyMatch.name}</strong> ({urlPropertyMatch.code}). Sign in to open your Gold Audit Dashboard.
                </div>
              )}

              <div className="mb-5">
                <h2 className="font-display text-lg font-semibold text-slate-950">
                  Property Registration &amp; Sign-In
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Select your role classification and assigned property first, then sign in with Google to open the Gold Audit Dashboard.
                </p>
              </div>

              {(authError || validationError) && (
                <div className="mb-4 p-3 bg-slate-100 border border-slate-300 rounded-lg text-xs text-slate-900">
                  {validationError || authError}
                </div>
              )}

              <div className="space-y-4 mb-6">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-blue-700" />
                    User Type / Position
                  </label>
                  <select
                    value={selectedUserType}
                    onChange={(e) => setSelectedUserType(e.target.value as UserType)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  >
                    {USER_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-1.5">
                    <Building2 className="w-3.5 h-3.5 text-emerald-700" />
                    Assigned Property
                  </label>
                  <select
                    value={selectedProperty}
                    onChange={(e) => setSelectedProperty(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  >
                    {DEFAULT_PROPERTIES.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name} ({p.code})
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1">
                    <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                    Once registered with Google, your email cannot switch properties without Admin approval.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isSigningIn}
                className="gsi-material-button"
              >
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="block w-full h-full">
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                    </svg>
                  </div>
                  <span>{isSigningIn ? 'Authenticating...' : 'Continue with Google'}</span>
                </div>
              </button>

              <div className="mt-6 pt-5 border-t border-slate-200 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <p className="text-xs text-slate-500 leading-relaxed">
                  New registrations require Administrator approval before entering the workspace.
                </p>
              </div>
            </div>
          </div>
        </main>

        <footer className="border-t border-slate-200 bg-white px-6 py-4">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700">CONFIDENTIAL · Data Privacy &amp; Access Notice</span>
            <span>
              Authorized personnel only. All audit findings, scorecards, and Google Drive records are property-bound and logged.
            </span>
          </div>
        </footer>
      </div>
    );
  }

  // Pending Admin Approval Gate
  if (profile && profile.status === 'pending' && !isApproved) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="w-11 h-11 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 mb-5">
            <Clock className="w-5 h-5" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-950">
            Pending Admin Approval
          </h1>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            Your Google registration is queued for Administrator review. Access to the property registry and MIS dashboard remains locked until approved.
          </p>

          {propertyLockNotice && (
            <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
              {propertyLockNotice}
            </div>
          )}

          <div className="mt-6 border border-slate-200 rounded-lg divide-y divide-slate-200 bg-slate-50/50 text-xs">
            <div className="px-4 py-3 flex items-center justify-between gap-4">
              <span className="text-slate-500">Account Email</span>
              <span className="font-medium text-slate-900 truncate">{profile.email}</span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-4">
              <span className="text-slate-500">Position / User Type</span>
              <span className="font-medium text-slate-900">{profile.userType}</span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-4">
              <span className="text-slate-500">Locked Property</span>
              <span className="font-medium text-emerald-800">{profile.property}</span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-4">
              <span className="text-slate-500">Approval Status</span>
              <span className="font-mono font-medium text-blue-700">Pending Review</span>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-4">
              <span className="text-slate-500">Requested At</span>
              <span className="font-mono tabular-nums text-slate-700">
                {formatDateTime(profile.createdAt)}
              </span>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out &amp; Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Rejected / Revoked Access Gate
  if (profile && profile.status === 'rejected' && !isApproved) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-300 flex items-center justify-center text-slate-900 mb-5">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-950">
            Workspace Access Revoked
          </h1>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            Access for <span className="font-medium text-slate-900">{profile.email}</span> ({profile.property}) has been revoked or declined by an Administrator.
          </p>
          <div className="mt-6 pt-5 border-t border-slate-200">
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 px-4 py-2 bg-slate-950 text-white text-xs font-medium rounded-lg hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (authError && !profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
          <h1 className="font-display text-lg font-semibold text-slate-900">Authentication Notice</h1>
          <p className="text-sm text-slate-700 mt-2 break-words">{authError}</p>
          <button
            type="button"
            onClick={logout}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 bg-slate-950 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {propertyLockNotice && (
        <div className="bg-blue-700 text-white px-4 py-2.5 text-xs flex items-center justify-between gap-4">
          <span className="max-w-5xl mx-auto">{propertyLockNotice}</span>
          <button
            type="button"
            onClick={clearPropertyLockNotice}
            className="text-white/90 hover:text-white font-medium underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      {children}
    </>
  );
}
