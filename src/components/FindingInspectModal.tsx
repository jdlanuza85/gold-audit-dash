import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Trash2,
  RotateCcw,
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  Send,
  Lock,
  Flag,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { computeFindingSla, formatDateTime, generateSafeId } from '../lib/utils';
import { invalidateFindingCommentsCache } from './StateWindowCommentsPanel';
import type { Finding, FindingClosure, FindingComment } from '../types';

interface FindingInspectModalProps {
  finding: Finding | null;
  initialFocusComment?: boolean;
  onClose: () => void;
  onRequestCloseFinding: (finding: Finding) => void;
  onRefresh: () => void;
}

function renderAttachmentEntry(entry: string, idx: number) {
  const parts = entry.split(' | ');
  if (parts.length === 2 && parts[1].startsWith('http')) {
    return (
      <a
        key={idx}
        href={parts[1]}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-blue-700 hover:underline break-all"
      >
        <span>{parts[0]}</span>
        <ExternalLink className="w-3 h-3 shrink-0" />
      </a>
    );
  }
  if (entry.startsWith('http')) {
    return (
      <a
        key={idx}
        href={entry}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-blue-700 hover:underline break-all"
      >
        <span>{entry}</span>
        <ExternalLink className="w-3 h-3 shrink-0" />
      </a>
    );
  }
  return <span key={idx}>{entry}</span>;
}

export function FindingInspectModal({
  finding,
  initialFocusComment = false,
  onClose,
  onRequestCloseFinding,
  onRefresh,
}: FindingInspectModalProps) {
  const { isAdmin, canCloseFindings, canPostComments, profile, firebaseUser } = useAuth();
  const [closures, setClosures] = useState<FindingClosure[]>([]);
  const [comments, setComments] = useState<FindingComment[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadFindingActivity = useCallback(async (f: Finding) => {
    setLoadingDetails(true);
    setActionError(null);
    try {
      const closuresPromise = getDocs(
        query(collection(db, 'closures'), where('findingId', '==', f.id), limit(25))
      );
      const commentsPromise = getDocs(
        query(collection(db, 'finding_comments'), where('findingId', '==', f.id), limit(50))
      );

      const [clsSnap, cmtSnap] = await Promise.all([closuresPromise, commentsPromise]);

      const clsRows = clsSnap.docs.map((d) => d.data() as FindingClosure);
      clsRows.sort((a, b) => {
        const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return bt - at;
      });
      setClosures(clsRows);

      const cmtRows = cmtSnap.docs.map((d) => d.data() as FindingComment);
      // Stack newest comments on top of earlier ones for backreading
      cmtRows.sort((a, b) => {
        const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return bt - at;
      });
      setComments(cmtRows);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'closures/finding_comments');
      } catch (wrapped) {
        setActionError(wrapped instanceof Error ? wrapped.message : 'Failed to load finding activity.');
      }
    } finally {
      setLoadingDetails(false);
    }
  }, []);

  useEffect(() => {
    if (finding) {
      setConfirmDeleteId(null);
      setCommentBody('');
      void loadFindingActivity(finding);
    } else {
      setClosures([]);
      setComments([]);
    }
  }, [finding, loadFindingActivity]);

  if (!finding) return null;

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPostComments || !firebaseUser || !profile) return;
    const trimmed = commentBody.trim();
    if (!trimmed) return;

    setPostingComment(true);
    setActionError(null);
    const commentId = generateSafeId('cmt');
    const nextCount = comments.length + 1;

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'finding_comments', commentId), {
        id: commentId,
        findingId: finding.id,
        property: finding.property,
        body: trimmed.slice(0, 2000),
        authorUid: firebaseUser.uid,
        authorName: profile.displayName.slice(0, 120),
        authorEmail: profile.email.slice(0, 254),
        authorUserType: profile.userType,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'findings', finding.id), {
        commentCount: nextCount,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setCommentBody('');
      invalidateFindingCommentsCache(finding.id);
      await loadFindingActivity(finding);
      onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `finding_comments/${commentId}`);
      } catch (wrapped) {
        setActionError(wrapped instanceof Error ? wrapped.message : 'Failed to post comment.');
      }
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (cmt: FindingComment) => {
    const canDeleteThis = isAdmin || (firebaseUser && cmt.authorUid === firebaseUser.uid);
    if (!canDeleteThis) return;

    setActionBusy(true);
    const nextCount = Math.max(0, comments.length - 1);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'finding_comments', cmt.id));
      if (canPostComments) {
        batch.update(doc(db, 'findings', finding.id), {
          commentCount: nextCount,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      invalidateFindingCommentsCache(finding.id);
      await loadFindingActivity(finding);
      onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `finding_comments/${cmt.id}`);
      } catch (wrapped) {
        setActionError(wrapped instanceof Error ? wrapped.message : 'Failed to delete comment.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleReopenFinding = async () => {
    if (!isAdmin) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await updateDoc(doc(db, 'findings', finding.id), {
        status: 'Open',
        submissionCount: (finding.submissionCount ?? 1) + 1,
        updatedAt: serverTimestamp(),
      });
      onRefresh();
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `findings/${finding.id}`);
      } catch (wrapped) {
        setActionError(wrapped instanceof Error ? wrapped.message : 'Failed to reopen finding.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteFinding = async () => {
    if (!isAdmin) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'findings', finding.id));
      await batch.commit();
      setConfirmDeleteId(null);
      onRefresh();
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `findings/${finding.id}`);
      } catch (wrapped) {
        setActionError(wrapped instanceof Error ? wrapped.message : 'Failed to delete finding.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-950">{finding.referenceCode}</span>
              <span aria-hidden="true">·</span>
              <span>{finding.category}</span>
              <span aria-hidden="true">·</span>
              <span>{finding.severity} Severity</span>
              <span aria-hidden="true">·</span>
              <span>{finding.priority} Priority</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Submitted {finding.submissionCount ?? 1}×</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-blue-700">{finding.status}</span>
            </div>
            <h2 className="font-display text-base font-semibold text-slate-950 mt-1">
              {finding.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-dynamic p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
            aria-label="Close inspection modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {actionError && (
            <div className="p-3 bg-slate-100 border border-slate-300 rounded-lg text-xs text-slate-900">
              {actionError}
            </div>
          )}

          {!canCloseFindings && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-950 flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
              <span>
                <strong>Head Office Comment-Only Mode ({profile?.userType}):</strong> You can inspect details and stack comments below. Closure updates are restricted to assigned property personnel and Administrators.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs border-b border-slate-200 pb-4">
            <div>
              <span className="text-slate-500 block">Property</span>
              <span className="font-medium text-slate-900 mt-0.5 block">{finding.property}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Responsible</span>
              <span className="font-medium text-slate-900 mt-0.5 block">{finding.responsiblePerson}</span>
            </div>
            <div>
              <span className="text-slate-500 block">SLA Status</span>
              <span className="font-mono tabular-nums font-medium text-slate-900 mt-0.5 block">
                {computeFindingSla(finding).label}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Logged By</span>
              <span className="font-medium text-slate-900 mt-0.5 block truncate">{finding.createdByName}</span>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-slate-900 mb-1.5">Finding Description</h3>
            <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
              {finding.description}
            </p>
          </div>

          {finding.remediationScope && (
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-lg">
              <h3 className="text-xs font-semibold text-emerald-900 mb-1">Remediation Scope</h3>
              <p className="text-xs text-emerald-950 whitespace-pre-wrap">{finding.remediationScope}</p>
            </div>
          )}

          {finding.attachments.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-slate-900 mb-1.5">Evidence &amp; Drive Photos</h3>
              <ul className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                {finding.attachments.map((a, idx) => (
                  <li key={idx} className="px-3 py-2 text-slate-700">
                    {renderAttachmentEntry(a, idx)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Stacked Comments Thread */}
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-950 flex items-center gap-1.5">
                {comments.length > 0 ? (
                  <Flag className="w-3.5 h-3.5 text-blue-700" />
                ) : (
                  <MessageSquare className="w-3.5 h-3.5 text-blue-700" />
                )}
                Reviewer Comments (Stacked Newest on Top)
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {comments.length} comment(s)
              </span>
            </div>

            {canPostComments ? (
              <form onSubmit={handlePostComment} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  autoFocus={initialFocusComment}
                  maxLength={2000}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Write a comment or directive (stacks on top)..."
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
                <button
                  type="submit"
                  disabled={postingComment || !commentBody.trim()}
                  className="btn-dynamic inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  {postingComment ? 'Posting...' : 'Post Comment'}
                </button>
              </form>
            ) : (
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>
                  Read-only comments: PMO and property users cannot edit or reply to reviewer comments.
                </span>
              </div>
            )}

            {loadingDetails ? (
              <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ) : comments.length === 0 ? (
              <p className="text-xs text-slate-500 border border-slate-200 rounded-lg p-3">
                No comments posted yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                {comments.map((cmt, idx) => {
                  const canDeleteThis = isAdmin || (firebaseUser && cmt.authorUid === firebaseUser.uid);
                  return (
                    <div key={cmt.id} className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-950">
                          <span className="font-mono text-slate-400 mr-1.5">#{comments.length - idx}</span>
                          {cmt.authorName}{' '}
                          <span className="font-normal text-blue-700">({cmt.authorUserType})</span>
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-[11px] text-slate-500">
                            {formatDateTime(cmt.createdAt)}
                          </span>
                          {canDeleteThis && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleDeleteComment(cmt)}
                              className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-950"
                              title="Delete comment"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-slate-800 mt-1.5 whitespace-pre-wrap leading-relaxed">{cmt.body}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Activity & Closure Log */}
          <div>
            <h3 className="text-xs font-semibold text-slate-900 mb-2">
              Activity &amp; Closure Log
            </h3>
            {loadingDetails ? (
              <div className="h-16 bg-slate-100 rounded-lg animate-pulse" />
            ) : closures.length === 0 ? (
              <p className="text-xs text-slate-500 border border-slate-200 rounded-lg p-4">
                No monitoring or closure updates recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {closures.map((cls) => (
                  <div key={cls.id} className="border border-slate-200 rounded-lg p-4 bg-slate-50/50 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {cls.submittedByName} ({cls.submittedByUserType}) · {cls.resultingStatus}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatDateTime(cls.createdAt)}
                      </span>
                    </div>
                    <div className="text-slate-600">
                      Responsible: <strong className="text-slate-900">{cls.responsiblePerson}</strong> · Severity: {cls.severity} · Priority: {cls.priority}
                    </div>
                    <div>
                      <span className="font-medium text-slate-800">Remediation Scope: </span>
                      <span className="text-slate-700">{cls.remediationScope}</span>
                    </div>
                    {cls.rootCause && (
                      <div>
                        <span className="font-medium text-slate-800">Root Cause: </span>
                        <span className="text-slate-700">{cls.rootCause}</span>
                      </div>
                    )}
                    {cls.proofAttachments.length > 0 && (
                      <div className="pt-1 space-y-1">
                        <span className="font-medium text-slate-800 block">Drive Proof Photos:</span>
                        {cls.proofAttachments.map((att, idx) => (
                          <div key={idx}>{renderAttachmentEntry(att, idx)}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
          <div className="flex items-center gap-2">
            {isAdmin && (
              <>
                {confirmDeleteId === finding.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-900 font-medium">Confirm delete?</span>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleDeleteFinding}
                      className="btn-dynamic px-2.5 py-1 bg-slate-950 text-white text-xs font-medium rounded-md hover:bg-slate-800"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="btn-dynamic px-2.5 py-1 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(finding.id)}
                    className="btn-dynamic inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                )}

                {finding.status === 'Closed' && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleReopenFinding}
                    className="btn-dynamic inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reopen to Active
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {canCloseFindings && finding.status !== 'Closed' && (
              <button
                type="button"
                onClick={() => onRequestCloseFinding(finding)}
                className="btn-dynamic inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Update / Close
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-dynamic px-4 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
            >
              Close Window
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
