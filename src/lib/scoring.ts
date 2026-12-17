import { computeFindingSla, isOverdue, toDateValue } from './utils';
import { DEFAULT_PROPERTIES, type Finding } from '../types';

export type StandardTier = 'Gold Standard' | 'Silver Standard' | 'Bronze Standard';

export interface MonthlyScorePoint {
  monthKey: string; // YYYY-MM
  monthLabel: string;
  score: number;
  closedCount: number;
}

export interface PropertyScorecard {
  property: string;
  quarterLabel: string;
  cumulativeScore: number;
  monthlyScores: MonthlyScorePoint[];
  openCount: number;
  monitoringCount: number;
  closedCount: number;
  overdueCount: number;
  avgSlaDays: number | null;
  slaCompliancePct: number;
  standard: StandardTier;
  rank: number;
}

export function getQuarterMonths(year: number, quarter: 1 | 2 | 3 | 4): {
  label: string;
  months: { key: string; label: string }[];
} {
  const startMonth = (quarter - 1) * 3; // 0-indexed
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const months = [0, 1, 2].map((offset) => {
    const mIdx = startMonth + offset;
    const mm = String(mIdx + 1).padStart(2, '0');
    return {
      key: `${year}-${mm}`,
      label: `${monthNames[mIdx]} ${year}`,
    };
  });
  return {
    label: `Q${quarter} ${year}`,
    months,
  };
}

export function scoreSingleFinding(finding: Finding): {
  points: number;
  eventMonthKey: string | null;
  withinSla: boolean;
} {
  const created = toDateValue(finding.createdAt) || new Date();
  const createdMonthKey = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`;

  if (finding.status === 'Closed') {
    const closed = toDateValue(finding.closedAt) || toDateValue(finding.updatedAt) || created;
    const closedMonthKey = `${closed.getFullYear()}-${String(closed.getMonth() + 1).padStart(2, '0')}`;
    const due = finding.dueDate ? new Date(`${finding.dueDate}T23:59:59`) : null;
    const withinSla = !due || Number.isNaN(due.getTime()) || closed.getTime() <= due.getTime();
    const slaDays = computeFindingSla(finding).days;

    let base = 10;
    if (finding.severity === 'Critical') base = withinSla ? 35 : 20;
    else if (finding.severity === 'Medium') base = withinSla ? 22 : 12;
    else base = withinSla ? 12 : 7;

    const speedBonus = slaDays <= 2 ? 5 : 0;
    return {
      points: base + speedBonus,
      eventMonthKey: closedMonthKey,
      withinSla,
    };
  }

  // Open or Actively Monitoring penalty if overdue past target SLA
  if (isOverdue(finding.dueDate, finding.status)) {
    const penalty = finding.severity === 'Critical' ? -12 : finding.severity === 'Medium' ? -6 : -3;
    return {
      points: penalty,
      eventMonthKey: createdMonthKey,
      withinSla: false,
    };
  }

  return {
    points: 0,
    eventMonthKey: createdMonthKey,
    withinSla: true,
  };
}

export function assignStandardTier(score: number, rank: number, totalRankedWithActivity: number): StandardTier {
  if (score >= 75 || (rank === 1 && score > 0)) return 'Gold Standard';
  if (score >= 30 || (totalRankedWithActivity >= 2 && rank === 2 && score > 0)) return 'Silver Standard';
  return 'Bronze Standard';
}

export function computePropertyScorecards(
  findings: Finding[],
  year: number,
  quarter: 1 | 2 | 3 | 4
): PropertyScorecard[] {
  const { label: quarterLabel, months } = getQuarterMonths(year, quarter);
  const monthKeys = new Set(months.map((m) => m.key));

  const propertyNames = new Set<string>(DEFAULT_PROPERTIES.map((p) => p.name));
  for (const f of findings) {
    if (f.property && f.property !== 'Head Office') propertyNames.add(f.property);
  }

  const rawCards = Array.from(propertyNames).map((propName) => {
    const propFindings = findings.filter((f) => f.property === propName);
    const monthlyMap = new Map<string, { score: number; closedCount: number }>();
    for (const m of months) {
      monthlyMap.set(m.key, { score: 0, closedCount: 0 });
    }

    let openCount = 0;
    let monitoringCount = 0;
    let closedCount = 0;
    let overdueCount = 0;
    let totalSlaDays = 0;
    let closedWithinSla = 0;

    for (const f of propFindings) {
      if (f.status === 'Open') openCount++;
      else if (f.status === 'Actively Monitoring') monitoringCount++;
      else if (f.status === 'Closed') closedCount++;

      if (isOverdue(f.dueDate, f.status)) overdueCount++;

      const scored = scoreSingleFinding(f);
      if (f.status === 'Closed') {
        totalSlaDays += computeFindingSla(f).days;
        if (scored.withinSla) closedWithinSla++;
      }

      if (scored.eventMonthKey && monthKeys.has(scored.eventMonthKey)) {
        const entry = monthlyMap.get(scored.eventMonthKey)!;
        entry.score += scored.points;
        if (f.status === 'Closed') entry.closedCount += 1;
      }
    }

    const monthlyScores: MonthlyScorePoint[] = months.map((m) => {
      const entry = monthlyMap.get(m.key)!;
      return {
        monthKey: m.key,
        monthLabel: m.label,
        score: Math.max(0, entry.score),
        closedCount: entry.closedCount,
      };
    });

    const cumulativeScore = monthlyScores.reduce((sum, item) => sum + item.score, 0);
    const avgSlaDays = closedCount > 0 ? Number((totalSlaDays / closedCount).toFixed(1)) : null;
    const totalEvaluated = closedCount + overdueCount;
    const slaCompliancePct =
      totalEvaluated > 0 ? Math.round((closedWithinSla / totalEvaluated) * 100) : 100;

    return {
      property: propName,
      quarterLabel,
      cumulativeScore,
      monthlyScores,
      openCount,
      monitoringCount,
      closedCount,
      overdueCount,
      avgSlaDays,
      slaCompliancePct,
    };
  });

  rawCards.sort((a, b) => {
    if (b.cumulativeScore !== a.cumulativeScore) return b.cumulativeScore - a.cumulativeScore;
    if (b.closedCount !== a.closedCount) return b.closedCount - a.closedCount;
    return a.property.localeCompare(b.property);
  });

  const activeCount = rawCards.filter((c) => c.cumulativeScore > 0).length;

  return rawCards.map((card, index) => {
    const rank = index + 1;
    return {
      ...card,
      rank,
      standard: assignStandardTier(card.cumulativeScore, rank, activeCount),
    };
  });
}
