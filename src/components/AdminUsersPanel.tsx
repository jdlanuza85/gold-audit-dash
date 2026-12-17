import React, { useState } from 'react';
import { Check, X, Shield, Users, Building2, Trash2, HardDrive, ExternalLink, RefreshCw, Copy, Link2, Globe } from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { createAdminEvidenceFolder, shareDriveFolderWithUser } from '../lib/drive';
import { useAuth } from '../context/AuthContext';
import { formatShortDate } from '../lib/utils';
import {
  DEFAULT_PROPERTIES,
  USER_TYPES,
  type ApprovalStatus,
  type DriveConfig,
  type UserProfile,
  type UserRole,
  type UserType,
} from '../types';

interface AdminUsersPanelProps {
  users: UserProfile[];
  driveConfig: DriveConfig | null;
  loading: boolean;
  onRefresh: () => void;
}

export function AdminUsersPanel({
  users,
  driveConfig,
  loading,
  onRefresh,
}: AdminUsersPanelProps) {
  const {
    isAdmin,
    isSuperAdmin,
    profile: currentUser,
    driveAccessToken,
    refreshDriveToken,
  } = useAuth();
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopyLink = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setActionError(`Copy failed. Share URL manually: ${url}`);
    }
  };

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <Shield className="w-8 h-8 text-slate-400 mx-auto mb-3" />
        <h2 className="font-display text-base font-semibold text-slate-900">Administrator Access Required</h2>
        <p className="text-xs text-slate-500 mt-1">Only approved administrators can manage users, property assignments, and Google Drive storage.</p>
      </div>
    );
  }

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const reviewedUsers = users.filter((u) => u.status !== 'pending');

  const handleInitDriveRepo = async () => {
    if (!currentUser) return;
    setDriveBusy(true);
    setActionError(null);
    setStatusNote(null);
    try {
      const token = driveAccessToken || (await refreshDriveToken());
      const folder = await createAdminEvidenceFolder(token);
      await setDoc(doc(db, 'config', 'drive'), {
        id: 'drive',
        folderId: folder.folderId,
        folderName: folder.folderName,
        folderUrl: folder.folderUrl,
        ownerEmail: currentUser.email,
        updatedAt: serverTimestamp(),
      });
      setStatusNote(`Initialized Admin Google Drive repository: "${folder.folderName}".`);
      onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to initialize Google Drive repository.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSyncDrivePermissions = async () => {
    if (!driveConfig?.folderId) return;
    setDriveBusy(true);
    setActionError(null);
    setStatusNote(null);
    try {
      const token = driveAccessToken || (await refreshDriveToken());
      const approvedEmails = users
        .filter((u) => u.status === 'approved' && u.email !== currentUser?.email)
        .map((u) => u.email);

      let synced = 0;
      for (const email of approvedEmails) {
        try {
          await shareDriveFolderWithUser(token, driveConfig.folderId, email);
          synced++;
        } catch {
          // Continue syncing remaining users
        }
      }
      setStatusNote(`Granted Google Drive repository write access to ${synced} approved user(s).`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to sync Drive permissions.');
    } finally {
      setDriveBusy(false);
    }
  };

  const updateUserRecord = async (
    target: UserProfile,
    updates: {
      status?: ApprovalStatus;
      role?: UserRole;
      property?: string;
      userType?: UserType;
    }
  ) => {
    setBusyUid(target.uid);
    setActionError(null);
    setStatusNote(null);
    try {
      const nextStatus = updates.status ?? target.status;
      await updateDoc(doc(db, 'users', target.uid), {
        role: updates.role ?? target.role,
        status: nextStatus,
        property: (updates.property ?? target.property).slice(0, 100),
        userType: updates.userType ?? target.userType,
        updatedAt: serverTimestamp(),
      });

      // Automatically grant Drive evidence folder permission on approval if Drive token is active
      if (nextStatus === 'approved' && driveConfig?.folderId && driveAccessToken) {
        try {
          await shareDriveFolderWithUser(driveAccessToken, driveConfig.folderId, target.email);
        } catch {
          // Non-blocking
        }
      }

      onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
      } catch (wrapped) {
        setActionError(wrapped instanceof Error ? wrapped.message : 'Failed to update user permissions.');
      }
    } finally {
      setBusyUid(null);
    }
  };

  const handleEraseUser = async (target: UserProfile) => {
    setBusyUid(target.uid);
    setActionError(null);
    try {
      await deleteDoc(doc(db, 'users', target.uid));
      setConfirmDeleteUid(null);
      onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `users/${target.uid}`);
      } catch (wrapped) {
        setActionError(wrapped instanceof Error ? wrapped.message : 'Failed to erase user.');
      }
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-950">User Access, Properties &amp; Drive Repository</h1>
          <p className="text-xs text-slate-500 mt-1">
            Approve registrations, manage locked property assignments, erase or revoke accounts, and configure the Admin Google Drive photo repository.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 bg-slate-100 border border-slate-300 rounded-lg text-xs text-slate-900">
          {actionError}
        </div>
      )}

      {statusNote && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
          {statusNote}
        </div>
      )}

      {/* Admin Google Drive Repository Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-950">
              Admin Google Drive Photo Repository
            </h2>
            {driveConfig ? (
              <div className="text-xs text-slate-600 mt-0.5 space-y-0.5">
                <p>
                  Active Folder: <strong className="text-slate-900">{driveConfig.folderName}</strong> (Owner: {driveConfig.ownerEmail})
                </p>
                <a
                  href={driveConfig.folderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                >
                  Open Drive Folder <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ) : (
              <p className="text-xs text-slate-500 mt-0.5">
                Initialize a shared evidence folder in your Admin Google Drive so all uploaded photos are stored externally without slowing down the app.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {driveConfig && (
            <button
              type="button"
              disabled={driveBusy}
              onClick={handleSyncDrivePermissions}
              className="px-3.5 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 disabled:opacity-50"
            >
              Sync Team Drive Access
            </button>
          )}
          <button
            type="button"
            disabled={driveBusy}
            onClick={handleInitDriveRepo}
            className="px-4 py-2 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 disabled:opacity-50"
          >
            {driveBusy
              ? 'Connecting Drive...'
              : driveConfig
                ? 'Recreate Drive Folder'
                : 'Initialize Admin Drive Repository'}
          </button>
        </div>
      </section>

      {/* Property Login & Direct Access Links */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Link2 className="w-4 h-4 text-emerald-700" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-950">
                Property Login &amp; Access Links
              </h2>
              <p className="text-xs text-slate-500">
                Share a property link so users sign in bound to their property and land directly on their Gold Audit Dashboard.
              </p>
            </div>
          </div>
          {typeof window !== 'undefined' && (
            <button
              type="button"
              onClick={() => handleCopyLink('general', window.location.origin)}
              className="btn-dynamic inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 shrink-0"
            >
              {copiedKey === 'general' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'general' ? 'General Link Copied' : 'Copy General Portal Link'}
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-200">
          {DEFAULT_PROPERTIES.map((prop) => {
            const origin = typeof window !== 'undefined' ? window.location.origin : '';
            const portalUrl = `${origin}/?property=${encodeURIComponent(prop.code)}`;
            const isCopied = copiedKey === prop.id;
            return (
              <div key={prop.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-950">
                    {prop.name} <span className="font-mono text-slate-500">({prop.code})</span>
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">{portalUrl}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyLink(prop.id, portalUrl)}
                  className={`btn-dynamic inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg shrink-0 ${
                    isCopied
                      ? 'bg-emerald-700 text-white'
                      : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {isCopied ? 'Link Copied' : 'Copy Login Link'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Pending Registration Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-blue-700" />
            <h2 className="font-display text-sm font-semibold text-slate-950">
              Pending Registration Requests
            </h2>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {pendingUsers.length} awaiting review
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2].map((n) => (
              <div key={n} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : pendingUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No pending registration requests.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pendingUsers.map((u) => (
              <div
                key={u.uid}
                className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-950 truncate">{u.displayName}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 mt-0.5">
                    <span>{u.email}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-blue-700">{u.userType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-emerald-700">{u.property}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {formatShortDate(u.createdAt)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyUid === u.uid}
                    onClick={() => updateUserRecord(u, { status: 'approved', role: 'user' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve User
                  </button>

                  <button
                    type="button"
                    disabled={busyUid === u.uid}
                    onClick={() => updateUserRecord(u, { status: 'approved', role: 'admin' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    Approve as Admin
                  </button>

                  <button
                    type="button"
                    disabled={busyUid === u.uid}
                    onClick={() => updateUserRecord(u, { status: 'rejected' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-100 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    Revoke
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Active & Reviewed Directory */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-950">
            Property-Bound User Directory
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {reviewedUsers.length} accounts
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">User</th>
                <th className="py-2.5 px-4">User Type</th>
                <th className="py-2.5 px-4">Locked Property</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Admin Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {reviewedUsers.map((u) => {
                const isSelf = u.uid === currentUser?.uid;
                const isTargetSuper = u.role === 'super_admin';
                const canModify = !isTargetSuper && (!isSelf || isSuperAdmin);

                return (
                  <tr key={u.uid} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-950">{u.displayName}</div>
                      <div className="text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      {canModify ? (
                        <select
                          value={u.userType}
                          disabled={busyUid === u.uid}
                          onChange={(e) => updateUserRecord(u, { userType: e.target.value as UserType })}
                          className="border border-slate-200 rounded px-2 py-1 text-xs text-slate-800 bg-white"
                        >
                          {USER_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-slate-800">{u.userType}</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {canModify ? (
                        <div className="inline-flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <select
                            value={u.property}
                            disabled={busyUid === u.uid}
                            onChange={(e) => updateUserRecord(u, { property: e.target.value })}
                            className="border border-slate-200 rounded px-2 py-1 text-xs text-slate-800 bg-white"
                          >
                            {!DEFAULT_PROPERTIES.some((p) => p.name === u.property) && (
                              <option value={u.property}>{u.property} (Legacy)</option>
                            )}
                            {DEFAULT_PROPERTIES.map((p) => (
                              <option key={p.id} value={p.name}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <span className="font-medium text-emerald-800">{u.property}</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {isTargetSuper ? (
                        <span className="font-semibold text-blue-700">Super Admin</span>
                      ) : canModify ? (
                        <select
                          value={u.role}
                          disabled={busyUid === u.uid}
                          onChange={(e) => updateUserRecord(u, { role: e.target.value as UserRole })}
                          className="border border-slate-200 rounded px-2 py-1 text-xs text-slate-800 bg-white"
                        >
                          <option value="user">Standard User</option>
                          <option value="admin">Admin</option>
                        </select>
                      ) : (
                        <span className="text-slate-700">{u.role}</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          u.status === 'approved'
                            ? 'font-medium text-emerald-700'
                            : 'font-medium text-slate-700'
                        }
                      >
                        {u.status === 'approved' ? 'Approved' : u.status === 'rejected' ? 'Revoked' : 'Pending'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canModify ? (
                        <div className="inline-flex items-center gap-2">
                          {u.status === 'rejected' ? (
                            <button
                              type="button"
                              disabled={busyUid === u.uid}
                              onClick={() => updateUserRecord(u, { status: 'approved' })}
                              className="text-xs font-medium text-emerald-700 hover:underline"
                            >
                              Grant Access
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyUid === u.uid}
                              onClick={() => updateUserRecord(u, { status: 'rejected' })}
                              className="text-xs font-medium text-blue-700 hover:underline"
                            >
                              Revoke
                            </button>
                          )}

                          {confirmDeleteUid === u.uid ? (
                            <span className="inline-flex items-center gap-1.5 ml-2">
                              <button
                                type="button"
                                disabled={busyUid === u.uid}
                                onClick={() => handleEraseUser(u)}
                                className="px-2 py-0.5 bg-slate-950 text-white rounded text-[11px]"
                              >
                                Confirm Erase
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUid(null)}
                                className="text-[11px] text-slate-500"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(u.uid)}
                              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-950 ml-1"
                              title="Erase user record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Erase
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Protected</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Third-Party Platform Hosting Readiness */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-900 shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-950">
                Third-Party Platform Hosting Readiness (Vercel · Render · Cloud Run)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Deployable independently via <code className="font-mono">npm run build</code> + <code className="font-mono">node server.ts</code> (or static SPA via <code className="font-mono">vercel.json</code> + <code className="font-mono">VITE_API_BASE_URL</code>).
              </p>
            </div>
          </div>

          {typeof window !== 'undefined' && (
            <button
              type="button"
              onClick={() => handleCopyLink('origin', window.location.origin)}
              className="btn-dynamic inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 shrink-0"
            >
              {copiedKey === 'origin' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'origin' ? 'Origin Copied' : 'Copy Active Origin'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
            <div className="font-semibold text-slate-950">1. Auth &amp; OAuth Domains</div>
            <p className="text-slate-600 mt-1">
              Add your external hosting domain to Firebase Auth Authorized Domains and Google Cloud OAuth JavaScript Origins.
            </p>
          </div>
          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
            <div className="font-semibold text-slate-950">2. Environment Variables</div>
            <p className="text-slate-600 mt-1">
              Set <code className="font-mono">GEMINI_API_KEY</code>, <code className="font-mono">APP_URL</code>, and optional <code className="font-mono">ALLOWED_ORIGINS</code> / <code className="font-mono">VITE_API_BASE_URL</code> per <code className="font-mono">.env.example</code>.
            </p>
          </div>
          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
            <div className="font-semibold text-slate-950">3. 24/7 Serverless Access</div>
            <p className="text-slate-600 mt-1">
              Core findings, scorecards, and Drive uploads run continuously via Firebase &amp; Google Drive even when Admin is offline.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
