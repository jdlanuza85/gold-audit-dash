import React, { useState } from 'react';
import { X, Plus, Upload, Trash2, HardDrive } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { uploadPhotoToDrive } from '../lib/drive';
import { useAuth } from '../context/AuthContext';
import { generateSafeId } from '../lib/utils';
import {
  DEFAULT_PROPERTIES,
  FINDING_CATEGORIES,
  FINDING_PRIORITIES,
  FINDING_SEVERITIES,
  RESPONSIBLE_PERSONS,
  type DriveConfig,
  type FindingCategory,
  type FindingPriority,
  type FindingSeverity,
  type ResponsiblePerson,
} from '../types';

interface FindingFormModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  driveConfig: DriveConfig | null;
  existingCount: number;
}

export function FindingFormModal({
  open,
  onClose,
  onCreated,
  driveConfig,
  existingCount,
}: FindingFormModalProps) {
  const { profile, firebaseUser, driveAccessToken, refreshDriveToken } = useAuth();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<FindingCategory>('Compliance');
  const [severity, setSeverity] = useState<FindingSeverity>('Medium');
  const [priority, setPriority] = useState<FindingPriority>('Medium');
  const [responsiblePerson, setResponsiblePerson] = useState<ResponsiblePerson>('PMO');
  const [property, setProperty] = useState<string>(DEFAULT_PROPERTIES[0].name);
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [attachmentInput, setAttachmentInput] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleAddAttachmentLink = () => {
    const val = attachmentInput.trim();
    if (!val || attachments.length >= 8) return;
    setAttachments((prev) => [...prev, val.slice(0, 320)]);
    setAttachmentInput('');
  };

  const handleDrivePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setError(null);
    setUploadingPhoto(true);
    try {
      const token = driveAccessToken || (await refreshDriveToken());
      const remainingSlots = Math.max(0, 8 - attachments.length);
      const selected = Array.from(files).slice(0, remainingSlots);
      const uploadedRefs: string[] = [];

      for (const file of selected) {
        const result = await uploadPhotoToDrive(token, file, driveConfig?.folderId);
        uploadedRefs.push(result.formattedRef.slice(0, 320));
      }

      setAttachments((prev) => [...prev, ...uploadedRefs].slice(0, 8));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload photo to Google Drive.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;

    const cleanTitle = title.trim();
    const cleanDesc = description.trim();

    if (cleanTitle.length < 3) {
      setError('Finding title must be at least 3 characters.');
      return;
    }
    if (cleanDesc.length < 5) {
      setError('Description must be at least 5 characters.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const id = generateSafeId('fnd');
    const year = new Date().getFullYear();
    const seq = String(existingCount + 1).padStart(3, '0');
    const referenceCode = `FND-${year}-${seq}`;

    try {
      await setDoc(doc(db, 'findings', id), {
        id,
        referenceCode,
        title: cleanTitle.slice(0, 180),
        description: cleanDesc.slice(0, 4000),
        category,
        severity,
        priority,
        responsiblePerson,
        property: property.slice(0, 100),
        dueDate,
        attachments: attachments.slice(0, 8),
        status: 'Open',
        submissionCount: 1,
        commentCount: 0,
        createdByUid: firebaseUser.uid,
        createdByName: profile.displayName.slice(0, 120),
        createdByEmail: profile.email.slice(0, 254),
        createdByUserType: profile.userType,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setTitle('');
      setDescription('');
      setAttachments([]);
      onCreated();
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `findings/${id}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Failed to create finding.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-950">
              Log New Audit Finding
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every new finding automatically starts as Open with SLA tracking from submission.
            </p>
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
          {error && (
            <div className="p-3 bg-slate-100 border border-slate-300 rounded-lg text-xs text-slate-900">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-800 mb-1.5">
              Finding Title
            </label>
            <input
              type="text"
              required
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Chiller plant valve leakage in Mechanical Room B2"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-800 mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FindingCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {FINDING_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-800 mb-1.5">Severity Level</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as FindingSeverity)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {FINDING_SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-800 mb-1.5">Priority Level</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as FindingPriority)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {FINDING_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-800 mb-1.5">
                Responsible Person
              </label>
              <select
                value={responsiblePerson}
                onChange={(e) => setResponsiblePerson(e.target.value as ResponsiblePerson)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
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
                Property
              </label>
              <select
                value={property}
                onChange={(e) => setProperty(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              >
                {DEFAULT_PROPERTIES.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-800 mb-1.5">Target SLA Date</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-800 mb-1.5">
              Observation &amp; Remediation Scope
            </label>
            <textarea
              required
              rows={3}
              maxLength={4000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Document observed issue, exact property location, and expected remediation..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-800">
                Photos &amp; Evidence (Optional · Stored in Google Drive)
              </label>
              <span className="text-[11px] text-slate-500 flex items-center gap-1">
                <HardDrive className="w-3 h-3 text-blue-700" />
                {driveConfig ? driveConfig.folderName : 'Google Drive'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={attachmentInput}
                onChange={(e) => setAttachmentInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddAttachmentLink();
                  }
                }}
                placeholder="Paste Drive or document URL..."
                className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddAttachmentLink}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add URL
              </button>
              <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                {uploadingPhoto ? 'Uploading...' : 'Upload Photo to Drive'}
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

            {attachments.length > 0 && (
              <ul className="mt-2.5 divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {attachments.map((att, idx) => (
                  <li key={`${att}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-700 truncate">{att}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-slate-900"
                      aria-label="Remove attachment"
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
              className="px-4 py-2 bg-slate-950 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting ? 'Logging Finding...' : 'Submit Open Finding'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
