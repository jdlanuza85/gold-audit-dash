import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  ArrowRight,
  Award,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FolderOpen,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  AlertCircle,
  Flag,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { computeFindingSla, isOverdue } from '../lib/utils';
import { computePropertyScorecards, getQuarterMonths, scoreSingleFinding, type StandardTier } from '../lib/scoring';
import { InspectionDateSlicer, type DateSlicerState } from './InspectionDateSlicer';
import { FindingInspectModal } from './FindingInspectModal';
import { ClosureModal } from './ClosureModal';
import { StateWindowCommentsPanel } from './StateWindowCommentsPanel';
import {
  DEFAULT_PROPERTIES,
  USER_TYPES,
  type DriveConfig,
  type Finding,
  type UserProfile,
  type WorkspaceTab,
} from '../types';

interface ExecutiveDashboardViewProps {
  findings: Finding[];
  users: UserProfile[];
  driveConfig: DriveConfig | null;
  loading: boolean;
  dateSlicer: DateSlicerState;
  onDateSlicerChange: (next: DateSlicerState) => void;
  onRefresh: () => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
}

type TicketStateWindow = 'Open' | 'Actively Monitoring' | 'All Active' | 'Closed';

const SEVERITY_COLORS: Record<string, string> = {
  Critical: '#0f172a',
  Medium: '#1d4ed8',
  Low: '#15803d',
};

const PRIORITY_COLORS: Record<string, string> = {
  High: '#0f172a',
  Medium: '#1d4ed8',
  Low: '#15803d',
};

function tierColorClass(tier: StandardTier): string {
  if (tier === 'Gold Standard') return 'text-emerald-700 font-semibold';
  if (tier === 'Silver Standard') return 'text-blue-700 font-semibold';
  return 'text-slate-700 font-semibold';
}

export function ExecutiveDashboardView({
  findings,
  users,
  driveConfig,
  loading,
  dateSlicer,
  onDateSlicerChange,
  onRefresh,
  onNavigateTab,
}: ExecutiveDashboardViewProps) {
  const { isAdmin, canAccessAllProperties, canCloseFindings, canPostComments, profile } = useAuth();
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentQuarter = (Math.floor(now.getMonth() / 3) + 1) as 1 | 2 | 3 | 4;

  const [selectedProperty, setSelectedProperty] = useState<string>('All');
  const [selectedUserType, setSelectedUserType] = useState<string>('All');
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(currentQuarter);
  const [ticketStateWindow, setTicketStateWindow] = useState<TicketStateWindow>('Open');
  const [ticketSearch, setTicketSearch] = useState('');
  const [copiedPortal, setCopiedPortal] = useState(false);

  const [inspectingFinding, setInspectingFinding] = useState<Finding | null>(null);
  const [focusCommentInInspect, setFocusCommentInInspect] = useState(false);
  const [expandedCommentFindingId, setExpandedCommentFindingId] = useState<string | null>(null);
  const [commentCountOverrides, setCommentCountOverrides] = useState<Record<string, number>>({});
  const [closingFinding, setClosingFinding] = useState<Finding | null>(null);

  const canSelectAllProperties = canAccessAllProperties;

  const activePropertyName = useMemo(() => {
    if (!canSelectAllProperties && profile?.property) {
      return profile.property;
    }
    if (selectedProperty !== 'All') {
      return selectedProperty;
    }
    return 'All Properties Portfolio';
  }, [canSelectAllProperties, profile, selectedProperty]);

  const scopedFindings = useMemo(() => {
    return findings.filter((f) => {
      if (canSelectAllProperties && selectedProperty !== 'All' && f.property !== selectedProperty) {
        return false;
      }
      if (
        isAdmin &&
        selectedUserType !== 'All' &&
        f.createdByUserType !== selectedUserType &&
        f.closedByUserType !== selectedUserType
      ) {
        return false;
      }
      return true;
    });
  }, [findings, canSelectAllProperties, isAdmin, selectedProperty, selectedUserType]);

  const matchingUsersCount = useMemo(() => {
    if (!isAdmin) return 0;
    return users.filter((u) => {
      if (u.status !== 'approved') return false;
      if (selectedProperty !== 'All' && u.property !== selectedProperty) return false;
      if (selectedUserType !== 'All' && u.userType !== selectedUserType) return false;
      return true;
    }).length;
  }, [users, isAdmin, selectedProperty, selectedUserType]);

  const quarterInfo = useMemo(
    () => getQuarterMonths(currentYear, selectedQuarter),
    [currentYear, selectedQuarter]
  );

  // Compute monthly & quarterly ranking scorecards across visible properties
  const scorecards = useMemo(
    () => computePropertyScorecards(findings, currentYear, selectedQuarter),
    [findings, currentYear, selectedQuarter]
  );

  // Standard property users see only their locked property scorecard; Admin/HO see all 8 properties
  const visibleScorecards = useMemo(() => {
    if (!canAccessAllProperties && profile?.property) {
      return scorecards.filter((c) => c.property === profile.property);
    }
    return scorecards;
  }, [scorecards, canAccessAllProperties, profile?.property]);

  const activeScorecardSummary = useMemo(() => {
    if (activePropertyName !== 'All Properties Portfolio') {
      const match = scorecards.find((s) => s.property === activePropertyName);
      if (match) return match;
    }
    // Portfolio aggregate for All Properties view
    const totalScore = scorecards.reduce((sum, s) => sum + s.cumulativeScore, 0);
    const avgScore = scorecards.length > 0 ? Math.round(totalScore / scorecards.length) : 0;
    const topCard = scorecards[0];
    return {
      property: activePropertyName,
      quarterLabel: quarterInfo.label,
      cumulativeScore: avgScore,
      monthlyScores: quarterInfo.months.map((m, idx) => ({
        monthKey: m.key,
        monthLabel: m.label,
        score:
          scorecards.length > 0
            ? Math.round(
                scorecards.reduce((acc, c) => acc + (c.monthlyScores[idx]?.score ?? 0), 0) /
                  scorecards.length
              )
            : 0,
        closedCount: scorecards.reduce((acc, c) => acc + (c.monthlyScores[idx]?.closedCount ?? 0), 0),
      })),
      standard: topCard?.standard || ('Bronze Standard' as StandardTier),
      rank: topCard?.rank || 1,
    };
  }, [scorecards, activePropertyName, quarterInfo]);

  const stats = useMemo(() => {
    const total = scopedFindings.length;
    const open = scopedFindings.filter((f) => f.status === 'Open').length;
    const monitoring = scopedFindings.filter((f) => f.status === 'Actively Monitoring').length;
    const closed = scopedFindings.filter((f) => f.status === 'Closed').length;
    const overdue = scopedFindings.filter((f) => isOverdue(f.dueDate, f.status)).length;

    let totalDays = 0;
    let closedCount = 0;
    let closedWithinSla = 0;

    for (const f of scopedFindings) {
      if (f.status === 'Closed') {
        const sla = computeFindingSla(f);
        totalDays += sla.days;
        closedCount++;
        if (scoreSingleFinding(f).withinSla) {
          closedWithinSla++;
        }
      }
    }

    const avgSlaDays =
      closedCount > 0 ? `${(totalDays / closedCount).toFixed(1)}d` : 'Pending';
    const closureRate = total > 0 ? Math.round((closed / total) * 100) : 0;
    const slaCompliancePct =
      closedCount + overdue > 0
        ? Math.round((closedWithinSla / (closedCount + overdue)) * 100)
        : 100;

    return {
      total,
      open,
      monitoring,
      activeTotal: open + monitoring,
      closed,
      overdue,
      avgSlaDays,
      closureRate,
      slaCompliancePct,
    };
  }, [scopedFindings]);

  const ticketRegisterRows = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return scopedFindings.filter((f) => {
      if (ticketStateWindow === 'Open' && f.status !== 'Open') return false;
      if (ticketStateWindow === 'Actively Monitoring' && f.status !== 'Actively Monitoring') return false;
      if (ticketStateWindow === 'All Active' && f.status === 'Closed') return false;
      if (ticketStateWindow === 'Closed' && f.status !== 'Closed') return false;

      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.referenceCode.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.responsiblePerson.toLowerCase().includes(q) ||
        f.property.toLowerCase().includes(q)
      );
    });
  }, [scopedFindings, ticketStateWindow, ticketSearch]);

  const severityData = useMemo(() => {
    const order = ['Critical', 'Medium', 'Low'];
    return order.map((sev) => ({
      name: sev,
      Active: scopedFindings.filter((f) => f.severity === sev && f.status !== 'Closed').length,
      Closed: scopedFindings.filter((f) => f.severity === sev && f.status === 'Closed').length,
      value: scopedFindings.filter((f) => f.severity === sev).length,
    }));
  }, [scopedFindings]);

  const priorityData = useMemo(() => {
    const order = ['High', 'Medium', 'Low'];
    return order.map((prio) => ({
      name: prio,
      Active: scopedFindings.filter((f) => f.priority === prio && f.status !== 'Closed').length,
      Closed: scopedFindings.filter((f) => f.priority === prio && f.status === 'Closed').length,
      value: scopedFindings.filter((f) => f.priority === prio).length,
    }));
  }, [scopedFindings]);

  const categoryData = useMemo(() => {
    const map = new Map<string, { category: string; Active: number; Closed: number }>();
    for (const f of scopedFindings) {
      const curr = map.get(f.category) || { category: f.category, Active: 0, Closed: 0 };
      if (f.status === 'Closed') curr.Closed += 1;
      else curr.Active += 1;
      map.set(f.category, curr);
    }
    return Array.from(map.values());
  }, [scopedFindings]);

  const handleCopyPropertyPortalLink = async () => {
    if (typeof window === 'undefined') return;
    const match = DEFAULT_PROPERTIES.find((p) => p.name === activePropertyName);
    const url = match
      ? `${window.location.origin}/?property=${encodeURIComponent(match.code)}`
      : window.location.origin;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPortal(true);
      window.setTimeout(() => setCopiedPortal(false), 2000);
    } catch {
      // Fallback ignored cleanly
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-14 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Property-Titled Dashboard Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-emerald-700 mb-1">
            <Award className="w-3.5 h-3.5" />
            <span>{quarterInfo.label} Performance Scorecard</span>
            {profile?.userType && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-blue-700">{profile.userType}</span>
              </>
            )}
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
            {activePropertyName} — Gold Audit Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {canCloseFindings
              ? 'Manage open tickets, submit remediation closures, and track quarterly Gold / Silver / Bronze standing.'
              : 'Head Office review access: inspect open findings, monitor property scorecards, and post audit comments.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyPropertyPortalLink}
            className={`btn-dynamic inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border whitespace-nowrap ${
              copiedPortal
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            {copiedPortal ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5 text-blue-700" />}
            {copiedPortal ? 'Login Link Copied' : 'Copy Property Login Link'}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            className="btn-dynamic inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('registry')}
            className="btn-dynamic inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-950 text-white text-xs font-medium rounded-lg hover:bg-slate-800 whitespace-nowrap"
          >
            Full Registry
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scope & Quarter Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {canSelectAllProperties && (
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <label className="text-xs font-medium text-slate-700">Property:</label>
              <select
                value={selectedProperty}
                onChange={(e) => setSelectedProperty(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                <option value="All">All Properties</option>
                {DEFAULT_PROPERTIES.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isAdmin && (
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-blue-700 shrink-0" />
              <label className="text-xs font-medium text-slate-700">User Type:</label>
              <select
                value={selectedUserType}
                onChange={(e) => setSelectedUserType(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                <option value="All">All User Types</option>
                {USER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-slate-700">Quarter ({currentYear}):</span>
            {([1, 2, 3, 4] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setSelectedQuarter(q)}
                className={`btn-dynamic px-2.5 py-1 text-xs font-mono font-medium rounded-md border ${
                  selectedQuarter === q
                    ? 'border-blue-700 bg-blue-700 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Q{q}
              </button>
            ))}
          </div>

          {isAdmin && (selectedProperty !== 'All' || selectedUserType !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setSelectedProperty('All');
                setSelectedUserType('All');
              }}
              className="btn-dynamic px-2.5 py-1 text-xs font-medium text-blue-700 hover:underline"
            >
              Reset Scope
            </button>
          )}
        </div>

        <div className="text-xs text-slate-500 tabular-nums">
          {isAdmin ? (
            <>
              Approved Personnel in Scope:{' '}
              <strong className="font-mono text-slate-950">{matchingUsersCount}</strong>
            </>
          ) : (
            <>
              Locked Property: <strong className="text-emerald-800">{profile?.property}</strong>
            </>
          )}
        </div>
      </div>

      {/* Inspection Date Slicer (Zero-lag recent 30 default) */}
      <InspectionDateSlicer
        value={dateSlicer}
        loadedCount={findings.length}
        loading={loading}
        onChange={onDateSlicerChange}
      />

      {/* 2. Executive Summary & Computed Scorecard KPI Strip */}
      <section aria-label="Executive Summary">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Open Tickets</span>
              <FolderOpen className="w-4 h-4 text-blue-700" />
            </div>
            <div className="mt-2 font-display text-2xl font-bold text-slate-950 tabular-nums">
              {stats.activeTotal}
            </div>
            <div className="mt-1 text-xs text-slate-600 tabular-nums">
              {stats.open} Open · {stats.monitoring} Monitoring
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Closed Tickets</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="mt-2 font-display text-2xl font-bold text-emerald-700 tabular-nums">
              {stats.closed}
            </div>
            <div className="mt-1 text-xs text-slate-600 tabular-nums">
              {stats.closureRate}% closure rate of {stats.total} total
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>SLA Performance</span>
              <Clock className="w-4 h-4 text-slate-700" />
            </div>
            <div className="mt-2 font-display text-2xl font-bold text-slate-950 tabular-nums">
              {stats.avgSlaDays}
            </div>
            <div className="mt-1 text-xs text-slate-600 tabular-nums">
              {stats.slaCompliancePct}% on-time · {stats.overdue} overdue
            </div>
          </div>

          <div className="bg-slate-950 border border-slate-900 rounded-xl p-5 text-white">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>
                {activePropertyName === 'All Properties Portfolio'
                  ? `Portfolio Avg (${quarterInfo.label})`
                  : `Property Scorecard (${quarterInfo.label})`}
              </span>
              <Award className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="font-display text-2xl font-bold text-white tabular-nums">
                {activeScorecardSummary.cumulativeScore} pts
              </span>
              <span className="text-xs font-semibold text-emerald-400">
                {activeScorecardSummary.standard}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-300 font-mono tabular-nums truncate">
              {activeScorecardSummary.monthlyScores
                .map((m) => `${m.monthLabel.slice(0, 3)}: ${m.score}`)
                .join(' · ')}
            </div>
          </div>
        </div>
      </section>

      {/* Quarterly & Monthly Property Ranking Scorecard Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-950">
              {quarterInfo.label} Cumulative Property Ranking — Gold, Silver &amp; Bronze Standards
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Monthly closure points weighted by severity (Critical 35, Medium 22, Low 12) + speed &amp; on-time SLA compliance, summed quarterly.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500 shrink-0">
            Gold ≥ 75 pts · Silver ≥ 30 pts · Bronze &lt; 30 pts
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">Rank</th>
                <th className="py-2.5 px-4">Property</th>
                {quarterInfo.months.map((m) => (
                  <th key={m.key} className="py-2.5 px-4 text-right whitespace-nowrap">
                    {m.label}
                  </th>
                ))}
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Quarterly Score</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Closed / SLA</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Standard Tier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {visibleScorecards.map((card) => {
                const isSelected = activePropertyName === card.property;
                return (
                  <tr
                    key={card.property}
                    onClick={() => {
                      if (canSelectAllProperties) {
                        setSelectedProperty(selectedProperty === card.property ? 'All' : card.property);
                      }
                    }}
                    className={`transition-colors ${
                      canSelectAllProperties ? 'cursor-pointer hover:bg-slate-50' : ''
                    } ${isSelected ? 'bg-blue-50/60' : ''}`}
                  >
                    <td className="py-3 px-4 font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                      #{card.rank}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-950 whitespace-nowrap">
                      {card.property}
                    </td>
                    {card.monthlyScores.map((m) => (
                      <td key={m.monthKey} className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {m.score} pts
                      </td>
                    ))}
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-950">
                      {card.cumulativeScore} pts
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {card.closedCount} closed · {card.avgSlaDays !== null ? `${card.avgSlaDays}d` : '—'}
                    </td>
                    <td className={`py-3 px-4 text-right whitespace-nowrap ${tierColorClass(card.standard)}`}>
                      {card.standard}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Ticket Register with State Window */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-950">
              Ticket Register — {activePropertyName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {canCloseFindings
                ? 'Switch state windows to review Open, Actively Monitoring, or Closed tickets and submit property closures.'
                : 'Head Office view: Group Head, Area Manager, and HO Property Admin can inspect tickets and post comments only.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['Open', 'Actively Monitoring', 'All Active', 'Closed'] as TicketStateWindow[]).map((win) => {
                const active = ticketStateWindow === win;
                const count =
                  win === 'Open'
                    ? stats.open
                    : win === 'Actively Monitoring'
                      ? stats.monitoring
                      : win === 'All Active'
                        ? stats.activeTotal
                        : stats.closed;
                return (
                  <button
                    key={win}
                    type="button"
                    onClick={() => setTicketStateWindow(win)}
                    className={`btn-dynamic px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap tabular-nums ${
                      active
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {win} ({count})
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ticketSearch}
                onChange={(e) => setTicketSearch(e.target.value)}
                placeholder="Filter tickets..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-44 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
            </div>
          </div>
        </div>

        {!canCloseFindings ? (
          <div className="px-5 py-2.5 bg-blue-50 border-b border-blue-200 text-xs text-blue-950 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-blue-700 shrink-0" />
            <span>
              <strong>Slicer &amp; Comment-Only Access ({profile?.userType}):</strong> Ticket closure is disabled for Head Office classifications. Click <strong>Comment</strong> or a comment flag to stack directives inside the state window.
            </span>
          </div>
        ) : (
          !canPostComments && (
            <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-700 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                <strong>Property Closure Scope ({profile?.property}):</strong> Update or close open tickets below. Reviewer comments inside the state window are read-only for backreading.
              </span>
            </div>
          )
        )}

        {ticketRegisterRows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No tickets match the <strong>{ticketStateWindow}</strong> state window in the selected inspection date slice.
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
                  <th className="py-2.5 px-4 whitespace-nowrap">State</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {ticketRegisterRows.map((f) => {
                  const sla = computeFindingSla(f);
                  const commentCount = commentCountOverrides[f.id] ?? f.commentCount ?? 0;
                  const isCommentsExpanded = expandedCommentFindingId === f.id;
                  const submissionCount = f.submissionCount ?? 1;

                  return (
                    <React.Fragment key={f.id}>
                      <tr className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{f.referenceCode}</div>
                          <div className="text-[11px] font-sans text-slate-500 mt-0.5">
                            Submitted <span className="font-mono font-semibold text-slate-700">{submissionCount}×</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-md">
                          <button
                            type="button"
                            onClick={() => {
                              setFocusCommentInInspect(false);
                              setInspectingFinding(f);
                            }}
                            className="text-left font-medium text-slate-950 hover:text-blue-700 transition-colors line-clamp-1"
                          >
                            {f.title}
                          </button>
                          <div className="text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span>{f.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-700 font-medium">{f.property}</span>
                            {commentCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedCommentFindingId(isCommentsExpanded ? null : f.id)
                                  }
                                  className="inline-flex items-center gap-1 text-blue-700 font-semibold hover:underline"
                                  title="Click to inspect reviewer comments inside the state window"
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
                                  : 'font-medium text-emerald-700'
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
                          <div className="text-[11px] font-sans text-slate-500">Due {f.dueDate}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              f.status === 'Closed'
                                ? 'text-emerald-700'
                                : f.status === 'Actively Monitoring'
                                  ? 'text-blue-700'
                                  : 'text-slate-950'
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
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setFocusCommentInInspect(false);
                                setInspectingFinding(f);
                              }}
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
      </section>

      {/* 4. Below the Dashboard: SLA, Severity & Priority Levels */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-base font-bold text-slate-950">
            SLA Breakdown, Severity &amp; Priority Levels
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Service-level compliance metrics alongside Critical/Medium/Low severity and High/Medium/Low priority distributions.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* SLA & Category Breakdown */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-950">
                SLA Compliance Summary
              </h3>
              <p className="text-xs text-slate-500">Response velocity &amp; target adherence</p>

              <div className="mt-4 divide-y divide-slate-200 border border-slate-200 rounded-lg text-xs">
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-600">Average Closure Time</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-950">{stats.avgSlaDays}</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-600">SLA On-Time Rate</span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-700">{stats.slaCompliancePct}%</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-600">Pending (Actively Monitoring)</span>
                  <span className="font-mono tabular-nums font-semibold text-blue-700">{stats.monitoring}</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-slate-600">Overdue Active Tickets</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-950">{stats.overdue}</span>
                </div>
              </div>
            </div>

            {categoryData.length > 0 && (
              <div className="mt-4 h-40 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryData} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#475569' }} />
                    <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
                    <Bar dataKey="Active" stackId="a" fill="#1d4ed8" />
                    <Bar dataKey="Closed" stackId="a" fill="#15803d" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Severity Levels */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Severity Levels (Critical / Medium / Low)
            </h3>
            <p className="text-xs text-slate-500">Incident impact breakdown across scoped findings</p>

            <div className="mt-3 grid grid-cols-3 gap-2 text-center border border-slate-200 rounded-lg p-2.5 text-xs">
              {severityData.map((s) => (
                <div key={s.name}>
                  <div className="text-slate-500">{s.name}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-950 text-sm">{s.value}</div>
                </div>
              ))}
            </div>

            <div className="h-52 w-full mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={severityData.filter((d) => d.value > 0)}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    innerRadius={44}
                    outerRadius={70}
                    paddingAngle={2}
                  >
                    {severityData
                      .filter((d) => d.value > 0)
                      .map((entry) => (
                        <Cell key={entry.name} fill={SEVERITY_COLORS[entry.name] || '#64748b'} />
                      ))}
                  </Pie>
                  <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Priority Levels */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Priority Levels (High / Medium / Low)
            </h3>
            <p className="text-xs text-slate-500">Urgency distribution across Active vs. Closed tickets</p>

            <div className="mt-3 grid grid-cols-3 gap-2 text-center border border-slate-200 rounded-lg p-2.5 text-xs">
              {priorityData.map((p) => (
                <div key={p.name}>
                  <div className="text-slate-500">{p.name}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-950 text-sm">{p.value}</div>
                </div>
              ))}
            </div>

            <div className="h-52 w-full mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={priorityData} margin={{ top: 12, right: 12, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="Active" fill={PRIORITY_COLORS.Medium} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Closed" fill={PRIORITY_COLORS.Low} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Confidential Data Privacy & Access Notification */}
      <section
        aria-label="Confidentiality Notice"
        className="bg-slate-950 text-slate-200 border border-slate-900 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <p className="font-display font-semibold text-white">
              CONFIDENTIAL NOTIFICATION — Data Privacy &amp; Controlled System Access
            </p>
            <p className="text-slate-300 mt-1">
              This Gold Audit Dashboard contains privileged operational audit findings, SLA metrics, property scorecards, and Google Drive photographic evidence. Access is strictly restricted to approved Google-authenticated personnel locked to their assigned property. User approval, revocation, and property reassignment permissions are exclusively reserved for the System Administrator.
            </p>
          </div>
        </div>
      </section>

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

      <ClosureModal
        finding={closingFinding}
        driveConfig={driveConfig}
        onClose={() => setClosingFinding(null)}
        onUpdated={onRefresh}
      />
    </div>
  );
}
