import React, { useEffect, useState } from 'react';
import { X, Plus, Upload, Trash2, CheckCircle2, Eye, HardDrive } from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { uploadPhotoToDrive } from '../lib/drive';
import { useAuth } from '../context/AuthContext';
import { computeFindingSla, generateSafeId } from '../lib/utils';
import {
  FINDING_PRIORITIES,
  FINDING_SEVERITIES,
  RESPONSIBLE_PERSONS,
  type DriveConfig,
  type Finding,
  type FindingPriority,
  type FindingSeverity,
  type ResponsiblePerson,
} from '../types';

interface ClosureModalProps {
  finding: Finding | null;
  driveConfig: DriveConfig | null;
  onClose: () => void;
  onUpdated: () => void;
}

export function ClosureModal({
  finding,
  driveConfig,
  onClose,
  onUpdated,
}: ClosureModalProps) {
  const { profile, firebaseUser, canCloseFindings, driveAccessToken, refreshDriveToken } = useAuth();
  const [resultingStatus, setResultingStatus] = useState<'Actively Monitoring' | 'Closed'>('Closed');
  const [responsiblePerson, setResponsiblePerson] = useState<ResponsiblePerson>('PMO');
  const [severity, setSeverity] = useState<FindingSeverity>('Medium');
  const [priority, setPriority] = useState<FindingPriority>('Medium');
  const [remediationScope, setRemediationScope] = useState('');
  const [rootCause, setRootCause] = useState('');
  const [proofInput, setProofInput] = useState('');
  const [proofAttachments, setProofAttachments] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (finding) {
      setResponsiblePerson(finding.responsiblePerson || 'PMO');
      setSeverity(finding.severity || 'Medium');
      setPriority(finding.priority || 'Medium');
      setResultingStatus(finding.status === 'Actively Monitoring' ? 'Closed' : 'Closed');
      setRemediationScope('');
      setRootCause('');
      setProofAttachments([]);
      setError(null);
    }
  }, [finding]);

  if (!finding) return null;

  const sla = computeFindingSla(finding);

  const handleAddProofLink = () => {
    const val = proofInput.trim();
    if (!val || proofAttachments.length >= 8) return;
    setProofAttachments((prev) => [...prev, val.slice(0, 320)]);
    setProofInput('');
  };

  const handleDrivePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setError(null);
    setUploadingPhoto(true);
    try {
      const token = driveAccessToken || (await refreshDriveToken());
      const remainingSlots = Math.max(0, 8 - proofAttachments.length);
      const selected = Array.from(files).slice(0, remainingSlots);
      const uploadedRefs: string[] = [];

      for (const file of selected) {
        const result = await uploadPhotoToDrive(token, file, driveConfig?.folderId);
        uploadedRefs.push(result.formattedRef.slice(0, 320));
      }

      setProofAttachments((prev) => [...prev, ...uploadedRefs].slice(0, 8));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload proof photo to Google Drive.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;
    if (!canCloseFindings) {
      setError('Head Office roles (Group Head, Area Manager, HO Property Admin) are comment-only and cannot close findings.');
      return;
    }

    const cleanScope = remediationScope.trim();
    if (resultingStatus === 'Closed' && cleanScope.length < 5) {
      setError('Remediation Scope (min 5 characters) and Responsible Person are required to close a finding.');
      return;
    }

    const effectiveScope =
      cleanScope.length >= 3
        ? cleanScope
        : 'Actively monitoring finding and tracking remediation progress.';

    setSubmitting(true);
    setError(null);

    const closureId = generateSafeId('cls');

    try {
      const batch = writeBatch(db);
      const findingRef = doc(db, 'findings', finding.id);
      const closureRef = doc(db, 'closures', closureId);

      const findingPatch: Record<string, unknown> = {
        status: resultingStatus,
        severity,
        priority,
        responsiblePerson,
        remediationScope: effectiveScope.slice(0, 4000),
        submissionCount: (finding.submissionCount ?? 1) + 1,
        updatedAt: serverTimestamp(),
      };

      if (resultingStatus === 'Closed') {
        findingPatch.closedAt = serverTimestamp();
        findingPatch.closedByUserType = profile.userType;
      }

      batch.update(findingRef, findingPatch);
      batch.set(closureRef, {
        id: closureId,
        findingId: finding.id,
        findingTitle: finding.title.slice(0, 180),
        responsiblePerson,
        remediationScope: effectiveScope.slice(0, 4000),
        rootCause: rootCause.trim().slice(0, 2000),
        severity,
        priority,
        proofAttachments: proofAttachments.slice(0, 8),
        resultingStatus,
        submittedByUid: firebaseUser.uid,
        submittedByName: profile.displayName.slice(0, 120),
        submittedByEmail: profile.email.slice(0, 254),
        submittedByUserType: profile.userType,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      onUpdated();
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `closures/${closureId}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Failed to update finding.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
              <span>{finding.referenceCode}</span>
              <span aria-hidden="true">·</span>
              <span>{finding.property}</span>
              <span aria-hidden="true">·</span>
              <span>SLA: {sla.label}</span>
            </div>
            <h2 className="font-display text-base font-semibold text-slate-950 mt-0.5">
              Update Status / Close Finding
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
            <p className="text-xs font-semibold text-slate-900">{finding.title}</p>
            <p className="text-xs text-slate-600 mt-1 line-clamp-3">{finding.description}</p>
          </div>

          {error && (
            <div className="p-3 bg-slate-100 border border-slate-300 rounded-lg text-xs text-slate-900">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-800 mb-1.5">
              Action / Finding Status
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setResultingStatus('Actively Monitoring')}
                className={`px-3 py-2.5 text-xs font-medium rounded-lg border text-left transition-colors ${
                  resultingStatus === 'Actively Monitoring'
                    ? 'border-blue-700 bg-blue-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <Eye className="w-3.5 h-3.5" />
                  Actively Monitoring
                </div>
                <div className={`text-[11px] mt-0.5 ${resultingStatus === 'Actively Monitoring' ? 'text-blue-100' : 'text-slate-500'}`}>
                  SLA remains Pending
                </div>
              </button>

              <button
                type="button"
                onClick={() => setResultingStatus('Closed')}
                className={`px-3 py-2.5 text-xs font-medium rounded-lg border text-left transition-colors ${
                  resultingStatus === 'Closed'
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Close Finding
                </div>
                <div className={`text-[11px] mt-0.5 ${resultingStatus === 'Closed' ? 'text-emerald-100' : 'text-slate-500'}`}>
                  Moves to Closed Archive
                </div>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-800 mb-1.5">
                Responsible Person {resultingStatus === 'Closed' && '*'}
              </label>
              <select
                required
                value={responsiblePerson}
                onChange={(e) => setResponsiblePerson(e.target.value as ResponsiblePerson)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {RESPONSIBLE_PERSONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-800 mb-1.5">
                Severity Level
              </label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as FindingSeverity)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {FINDING_SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-800 mb-1.5">
                Priority Level
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as FindingPriority)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {FINDING_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-800 mb-1.5">
              Remediation Scope {resultingStatus === 'Closed' ? '(Required)' : '(Optional Monitoring Note)'}
            </label>
            <textarea
              required={resultingStatus === 'Closed'}
              rows={3}
              maxLength={4000}
              value={remediationScope}
              onChange={(e) => setRemediationScope(e.target.value)}
              placeholder={
                resultingStatus === 'Closed'
                  ? 'Describe exact corrective actions taken and verified remediation scope...'
                  : 'Optional note on current monitoring status...'
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-800 mb-1.5">
              Root Cause Summary (Optional)
            </label>
            <input
              type="text"
              maxLength={2000}
              value={rootCause}
              onChange={(e) => setRootCause(e.target.value)}
              placeholder="Brief root cause if identified..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-800">
                Completion Picture / Proof (Optional · Stored in Google Drive)
              </label>
              <span className="text-[11px] text-slate-500 flex items-center gap-1">
                <HardDrive className="w-3 h-3 text-blue-700" />
                {driveConfig ? driveConfig.folderName : 'Google Drive'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={proofInput}
                onChange={(e) => setProofInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddProofLink();
                  }
                }}
                placeholder="Paste Drive or document URL..."
                className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddProofLink}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add URL
              </button>
              <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                {uploadingPhoto ? 'Uploading...' : 'Upload Photo'}
                <input
                  type="file"
                  accept="image/*,.pdf"
                  multiple
                  disabled={uploadingPhoto}
                  onChange={handleDrivePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            {proofAttachments.length > 0 && (
              <ul className="mt-2.5 divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {proofAttachments.map((att, idx) => (
                  <li key={`${att}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-700 truncate">{att}</span>
                    <button
                      type="button"
                      onClick={() => setProofAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-slate-900"
                      aria-label="Remove proof"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingPhoto}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-white text-xs font-medium rounded-lg disabled:opacity-50 ${
                resultingStatus === 'Closed'
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {submitting
                ? 'Saving...'
                : resultingStatus === 'Closed'
                  ? 'Confirm Close Finding'
                  : 'Set Actively Monitoring'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
