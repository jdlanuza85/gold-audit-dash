import React, { useCallback, useEffect, useState } from 'react';
import {
  Flag,
  Lock,
  MessageSquare,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, generateSafeId } from '../lib/utils';
import type { Finding, FindingComment } from '../types';

// Lightweight in-memory cache to minimize redundant Firestore reads across state-window toggles
const commentsMemoryCache = new Map<string, { fetchedAt: number; rows: FindingComment[] }>();
const CACHE_TTL_MS = 30_000;

export function invalidateFindingCommentsCache(findingId: string) {
  commentsMemoryCache.delete(findingId);
}

interface StateWindowCommentsPanelProps {
  finding: Finding;
  onClose: () => void;
  onCommentCountChanged?: (findingId: string, nextCount: number) => void;
}

export function StateWindowCommentsPanel({
  finding,
  onClose,
  onCommentCountChanged,
}: StateWindowCommentsPanelProps) {
  const { isAdmin, canPostComments, profile, firebaseUser } = useAuth();
  const [comments, setComments] = useState<FindingComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadComments = useCallback(
    async (force = false) => {
      const cached = commentsMemoryCache.get(finding.id);
      if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        setComments(cached.rows);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const snap = await getDocs(
          query(collection(db, 'finding_comments'), where('findingId', '==', finding.id), limit(50))
        );
        const rows = snap.docs.map((d) => d.data() as FindingComment);
        // Stack newest comment directly on top of older ones for backreading
        rows.sort((a, b) => {
          const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return bt - at;
        });
        commentsMemoryCache.set(finding.id, { fetchedAt: Date.now(), rows });
        setComments(rows);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.LIST, 'finding_comments');
        } catch (wrapped) {
          setError(wrapped instanceof Error ? wrapped.message : 'Unable to load comments.');
        }
      } finally {
        setLoading(false);
      }
    },
    [finding.id]
  );

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  const handlePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPostComments || !firebaseUser || !profile) return;
    const trimmed = body.trim();
    if (!trimmed) return;

    setBusy(true);
    setError(null);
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

      setBody('');
      invalidateFindingCommentsCache(finding.id);
      await loadComments(true);
      onCommentCountChanged?.(finding.id, nextCount);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `finding_comments/${commentId}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Failed to post comment.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (cmt: FindingComment) => {
    const canDeleteThis = isAdmin || (firebaseUser && cmt.authorUid === firebaseUser.uid);
    if (!canDeleteThis) return;

    setBusy(true);
    setError(null);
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
      await loadComments(true);
      onCommentCountChanged?.(finding.id, nextCount);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `finding_comments/${cmt.id}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Failed to delete comment.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-slate-50 border-t border-slate-200 px-5 py-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-950">
          <Flag className="w-3.5 h-3.5 text-blue-700" />
          <span>
            State Window Comments — {finding.referenceCode} ({comments.length} stacked)
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="btn-dynamic inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white text-slate-700 text-[11px] font-medium rounded-md hover:bg-slate-100"
        >
          <X className="w-3 h-3" />
          Hide Comments
        </button>
      </div>

      {error && (
        <div className="p-2.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900">
          {error}
        </div>
      )}

      {canPostComments ? (
        <form onSubmit={handlePost} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Post comment (stacks on top of earlier notes)..."
            className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
          />
          <button
            type="submit"
            disabled={busy || !body.trim()}
            className="btn-dynamic inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            {busy ? 'Posting...' : 'Stack Comment'}
          </button>
        </form>
      ) : (
        <div className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-600 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>
            Read-only audit trail: PMO and property teams can backread reviewer comments here, but cannot edit or reply to them.
          </span>
        </div>
      )}

      {loading ? (
        <div className="h-12 bg-slate-200/70 rounded-lg animate-pulse" />
      ) : comments.length === 0 ? (
        <div className="text-xs text-slate-500 bg-white border border-slate-200 rounded-lg px-3.5 py-3 flex items-center gap-2">
          <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
          <span>No reviewer comments on this finding yet.</span>
        </div>
      ) : (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
          {comments.map((cmt, idx) => {
            const isOwn = Boolean(firebaseUser && cmt.authorUid === firebaseUser.uid);
            const canDeleteThis = isAdmin || isOwn;
            return (
              <div
                key={cmt.id}
                className="bg-white border border-slate-200 rounded-lg p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-slate-400">
                      #{comments.length - idx}
                    </span>
                    <span className="font-semibold text-slate-950">{cmt.authorName}</span>
                    <span className="text-blue-700 font-medium">{cmt.authorUserType}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {formatDateTime(cmt.createdAt)}
                    </span>
                    {canDeleteThis && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDelete(cmt)}
                        className="btn-dynamic inline-flex items-center gap-1 px-2 py-0.5 border border-slate-200 bg-white text-slate-600 hover:text-slate-950 hover:border-slate-300 rounded text-[11px]"
                        title="Delete comment"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-slate-800 mt-1.5 whitespace-pre-wrap leading-relaxed">
                  {cmt.body}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
