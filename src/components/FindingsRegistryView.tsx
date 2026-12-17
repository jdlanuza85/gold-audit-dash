import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  Eye,
  MessageSquare,
  FileText,
  Database,
  RefreshCw,
  Flag,
} from 'lucide-react';
import {
  collection,
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { computeFindingSla, generateSafeId } from '../lib/utils';
import { FindingFormModal } from './FindingFormModal';
import { ClosureModal } from './ClosureModal';
import { FindingInspectModal } from './FindingInspectModal';
import { StateWindowCommentsPanel } from './StateWindowCommentsPanel';
import { InspectionDateSlicer, type DateSlicerState } from './InspectionDateSlicer';
import {
  DEFAULT_PROPERTIES,
  RESPONSIBLE_PERSONS,
  type DriveConfig,
  type Finding,
  type FindingPriority,
  type FindingSeverity,
  type ResponsiblePerson,
} from '../types';

interface FindingsRegistryViewProps {
  mode: 'active' | 'closed';
  findings: Finding[];
  driveConfig: DriveConfig | null;
  loading: boolean;
  dateSlicer: DateSlicerState;
  onDateSlicerChange: (next: DateSlicerState) => void;
  onRefresh: () => void;
  onSwitchModeTab: (target: 'registry' | 'closed') => void;
}

export function FindingsRegistryView({
  mode,
  findings,
  driveConfig,
  loading,
  dateSlicer,
  onDateSlicerChange,
  onRefresh,
  onSwitchModeTab,
}: FindingsRegistryViewProps) {
  const { isAdmin, canAccessAllProperties, canCloseFindings, canPostComments, profile, firebaseUser } = useAuth();
  const [search, setSearch] = useState('');
  const [activeStatusFilter, setActiveStatusFilter] = useState<'All' | 'Open' | 'Actively Monitoring'>('All');
  const [severityFilter, setSeverityFilter] = useState<'All' | FindingSeverity>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | FindingPriority>('All');
  const [responsibleFilter, setResponsibleFilter] = useState<'All' | ResponsiblePerson>('All');
  const [propertyFilter, setPropertyFilter] = useState<string>('All');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [closingFinding, setClosingFinding] = useState<Finding | null>(null);
  const [inspectingFinding, setInspectingFinding] = useState<Finding | null>(null);
  const [focusCommentInInspect, setFocusCommentInInspect] = useState(false);
  const [expandedCommentFindingId, setExpandedCommentFindingId] = useState<string | null>(null);
  const [commentCountOverrides, setCommentCountOverrides] = useState<Record<string, number>>({});
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const scopedBaseFindings = useMemo(() => {
    if (mode === 'closed') {
      return findings.filter((f) => f.status === 'Closed');
    }
    return findings.filter((f) => f.status !== 'Closed');
  }, [findings, mode]);

  const filteredFindings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedBaseFindings.filter((f) => {
      if (mode === 'active' && activeStatusFilter !== 'All' && f.status !== activeStatusFilter) {
        return false;
      }
      if (severityFilter !== 'All' && f.severity !== severityFilter) return false;
      if (priorityFilter !== 'All' && f.priority !== priorityFilter) return false;
      if (responsibleFilter !== 'All' && f.responsiblePerson !== responsibleFilter) return false;
      if (propertyFilter !== 'All' && f.property !== propertyFilter) return false;

      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.referenceCode.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.responsiblePerson.toLowerCase().includes(q) ||
        f.property.toLowerCase().includes(q)
      );
    });
  }, [
    scopedBaseFindings,
    mode,
    activeStatusFilter,
    severityFilter,
    priorityFilter,
    responsibleFilter,
    propertyFilter,
    search,
  ]);

  const openInspectModal = (f: Finding, focusComment = false) => {
    setFocusCommentInInspect(focusComment);
    setInspectingFinding(f);
  };

  const handleLoadSampleFindings = async () => {
    if (!isAdmin || !firebaseUser || !profile) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const batch = writeBatch(db);
      const today = new Date();
      const plusDays = (days: number) => {
        const d = new Date(today);
        d.setDate(d.getDate() + days);
        return d.toISOString().slice(0, 10);
      };

      const samples = [
        {
          title: 'Fire exit magnetic lock override failed quarterly inspection',
          description: 'East stairwell emergency release relay did not disengage within 3 seconds during drill.',
          category: 'Safety',
          severity: 'Critical',
          priority: 'High',
          responsiblePerson: 'Security',
          property: DEFAULT_PROPERTIES[0].name,
          dueDate: plusDays(3),
        },
        {
          title: 'Chilled water riser pressure gauge calibration overdue',
          description: 'Level 12 mechanical riser pressure telemetry gauge requires recalibration and gasket replacement.',
          category: 'Utility',
          severity: 'Medium',
          priority: 'Medium',
          responsiblePerson: 'Engineering',
          property: DEFAULT_PROPERTIES[1].name,
          dueDate: plusDays(10),
        },
        {
          title: 'Basement B1 oil separator trap cleaning schedule missed',
          description: 'Monthly grease and oil interceptor clearance log missing sign-off for current cycle.',
          category: 'Housekeeping',
          severity: 'Low',
          priority: 'Low',
          responsiblePerson: 'Housekeeping',
          property: DEFAULT_PROPERTIES[2].name,
          dueDate: plusDays(14),
        },
        {
          title: 'Generator transfer switch ATS firmware requires compliance patch',
          description: 'Standby generator controller pending manufacturer security & safety firmware bulletin.',
          category: 'Technical',
          severity: 'Critical',
          priority: 'High',
          responsiblePerson: 'Maintenance',
          property: DEFAULT_PROPERTIES[0].name,
          dueDate: plusDays(5),
        },
      ];

      samples.forEach((item, idx) => {
        const id = generateSafeId(`fnd${idx}`);
        const ref = `FND-${today.getFullYear()}-${String(findings.length + idx + 1).padStart(3, '0')}`;
        batch.set(doc(db, 'findings', id), {
          id,
          referenceCode: ref,
          title: item.title,
          description: item.description,
          category: item.category,
          severity: item.severity,
          priority: item.priority,
          responsiblePerson: item.responsiblePerson,
          property: item.property,
          dueDate: item.dueDate,
          attachments: [],
          status: 'Open',
          submissionCount: 1,
          commentCount: 0,
          createdByUid: firebaseUser.uid,
          createdByName: profile.displayName,
          createdByEmail: profile.email,
          createdByUserType: profile.userType,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      await batch.commit();
      onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'findings');
      } catch (wrapped) {
        setActionError(wrapped instanceof Error ? wrapped.message : 'Failed to load sample findings.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const closedCount = findings.filter((f) => f.status === 'Closed').length;
  const activeCount = findings.length - closedCount;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-950">
            {mode === 'closed' ? 'Closed Findings Archive' : 'Active Findings Registry'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {mode === 'closed'
              ? 'Completed and verified findings removed from the active workspace, including total SLA days to close.'
              : 'Open and Actively Monitoring findings. Closed items automatically move to the Closed Archive.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSwitchModeTab(mode === 'closed' ? 'registry' : 'closed')}
            className="btn-dynamic inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            {mode === 'closed' ? `Active Window (${activeCount})` : `Closed Findings (${closedCount})`}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            className="btn-dynamic inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
            title="Refresh registry"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>

          {isAdmin && mode === 'active' && (
            <>
              {findings.length === 0 && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleLoadSampleFindings}
                  className="btn-dynamic inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Database className="w-3.5 h-3.5" />
                  Load Sample Findings
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="btn-dynamic inline-flex items-center gap-1.5 px-4 py-2 bg-slate-950 text-white text-xs font-medium rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Finding
              </button>
            </>
          )}
        </div>
      </div>

      {actionError && (
        <div className="p-3 bg-slate-100 border border-slate-300 rounded-lg text-xs text-slate-900">
          {actionError}
        </div>
      )}

      {/* Inspection Date Slicer */}
      <InspectionDateSlicer
        value={dateSlicer}
        loadedCount={findings.length}
        loading={loading}
        onChange={onDateSlicerChange}
      />

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {mode === 'active' ? (
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(['All', 'Open', 'Actively Monitoring'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveStatusFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeStatusFilter === tab
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-xs font-medium text-emerald-800">
            Showing {filteredFindings.length} closed record(s)
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, title, property..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>

          {canAccessAllProperties && (
            <select
              value={propertyFilter}
              onChange={(e) => setPropertyFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All Properties</option>
              {DEFAULT_PROPERTIES.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={responsibleFilter}
            onChange={(e) => setResponsibleFilter(e.target.value as 'All' | ResponsiblePerson)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="All">All Teams</option>
            {RESPONSIBLE_PERSONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as 'All' | FindingSeverity)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="All">All Severities</option>
            <option value="Critical">Critical</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'All' | FindingPriority)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="All">All Priorities</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
        </div>
      </div>

      {/* Findings Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredFindings.length === 0 ? (
          <div className="p-12 text-center">
            <FileText className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              {mode === 'closed' ? 'No Closed Findings Yet' : 'No Active Findings'}
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              {mode === 'closed'
                ? 'Findings marked as Closed will appear here with full remediation details and SLA closure metrics.'
                : 'Log a new finding or adjust your active filters.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Ref Code</th>
                  <th className="py-2.5 px-4">Finding &amp; Property</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Severity / Priority</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Responsible</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">SLA</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredFindings.map((f) => {
                  const sla = computeFindingSla(f);
                  const commentCount = commentCountOverrides[f.id] ?? f.commentCount ?? 0;
                  const isCommentsExpanded = expandedCommentFindingId === f.id;
                  const submissionCount = f.submissionCount ?? 1;

                  return (
                    <React.Fragment key={f.id}>
                      <tr className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <div className="font-medium text-slate-900">{f.referenceCode}</div>
                          <div className="text-[11px] text-slate-500 font-sans mt-0.5">
                            Submitted <span className="font-mono font-semibold text-slate-700">{submissionCount}×</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-md">
                          <button
                            type="button"
                            onClick={() => openInspectModal(f)}
                            className="text-left font-medium text-slate-950 hover:text-blue-700 transition-colors line-clamp-1"
                          >
                            {f.title}
                          </button>
                          <div className="text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span>{f.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-700 font-medium">{f.property}</span>
                            {f.attachments.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">{f.attachments.length} file(s)</span>
                              </>
                            )}
                            {commentCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedCommentFindingId(isCommentsExpanded ? null : f.id)
                                  }
                                  className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline"
                                  title="Click to open reviewer comments in state window"
                                >
                                  <Flag className="w-3 h-3" />
                                  Flagged ({commentCount})
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div
                            className={
                              f.severity === 'Critical'
                                ? 'font-semibold text-slate-950'
                                : f.severity === 'Medium'
                                  ? 'font-medium text-blue-700'
                                  : 'font-medium text-slate-600'
                            }
                          >
                            {f.severity} Severity
                          </div>
                          <div className="text-slate-500">{f.priority} Priority</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-medium text-slate-800">
                          {f.responsiblePerson}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={
                              sla.tone === 'closed'
                                ? 'text-emerald-700 font-semibold'
                                : sla.tone === 'pending'
                                  ? 'text-blue-700 font-medium'
                                  : sla.tone === 'overdue'
                                    ? 'text-slate-950 font-semibold underline decoration-blue-700'
                                    : 'text-slate-700'
                            }
                          >
                            {sla.label}
                          </span>
                          <div className="text-[11px] font-sans text-slate-500">Target {f.dueDate}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              f.status === 'Closed'
                                ? 'text-emerald-700'
                                : f.status === 'Actively Monitoring'
                                  ? 'text-blue-700'
                                  : 'text-slate-900'
                            }`}
                          >
                            {f.status === 'Closed' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : f.status === 'Actively Monitoring' ? (
                              <Clock className="w-3.5 h-3.5" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-blue-700" />
                            )}
                            {f.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openInspectModal(f, false)}
                              className="btn-dynamic inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 bg-white text-slate-700 rounded-md hover:bg-slate-50"
                            >
                              <Eye className="w-3 h-3" />
                              Inspect
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCommentFindingId(isCommentsExpanded ? null : f.id)
                              }
                              className={`btn-dynamic inline-flex items-center gap-1 px-2.5 py-1 border rounded-md ${
                                isCommentsExpanded
                                  ? 'border-blue-700 bg-blue-700 text-white'
                                  : commentCount > 0
                                    ? 'border-blue-700 bg-blue-50 text-blue-800 hover:bg-blue-100'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {commentCount > 0 ? (
                                <Flag className="w-3 h-3" />
                              ) : (
                                <MessageSquare className="w-3 h-3" />
                              )}
                              {commentCount > 0
                                ? `Comments (${commentCount})`
                                : canPostComments
                                  ? 'Comment'
                                  : 'Comments (0)'}
                            </button>

                            {canCloseFindings && f.status !== 'Closed' && (
                              <button
                                type="button"
                                onClick={() => setClosingFinding(f)}
                                className="btn-dynamic inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white rounded-md hover:bg-emerald-800"
                              >
                                Update / Close
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isCommentsExpanded && (
                        <tr>
                          <td colSpan={7} className="p-0">
                            <StateWindowCommentsPanel
                              finding={f}
                              onClose={() => setExpandedCommentFindingId(null)}
                              onCommentCountChanged={(fid, nextCount) =>
                                setCommentCountOverrides((prev) => ({ ...prev, [fid]: nextCount }))
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FindingInspectModal
        finding={inspectingFinding}
        initialFocusComment={focusCommentInInspect}
        onClose={() => setInspectingFinding(null)}
        onRequestCloseFinding={(target) => {
          setInspectingFinding(null);
          setClosingFinding(target);
        }}
        onRefresh={onRefresh}
      />

      <FindingFormModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreated={onRefresh}
        driveConfig={driveConfig}
        existingCount={findings.length}
      />

      <ClosureModal
        finding={closingFinding}
        driveConfig={driveConfig}
        onClose={() => setClosingFinding(null)}
        onUpdated={onRefresh}
      />
    </div>
  );
}
