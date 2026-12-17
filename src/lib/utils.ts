import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Finding } from '../types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function generateSafeId(prefix = 'rec'): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${random}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function toDateValue(ts: unknown): Date | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  if (typeof ts === 'string' || typeof ts === 'number') {
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return new Date((ts as { seconds: number }).seconds * 1000);
  }
  return null;
}

export function formatShortDate(ts: unknown): string {
  const d = toDateValue(ts);
  if (!d) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(ts: unknown): string {
  const d = toDateValue(ts);
  if (!d) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isOverdue(dueDate: string, status: string): boolean {
  if (status === 'Closed' || !dueDate) return false;
  const due = new Date(`${dueDate}T23:59:59`);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < Date.now();
}

export interface SlaInfo {
  label: string;
  days: number;
  tone: 'pending' | 'closed' | 'overdue' | 'active';
}

export function computeFindingSla(finding: Finding): SlaInfo {
  const created = toDateValue(finding.createdAt) || new Date();
  if (finding.status === 'Actively Monitoring') {
    const elapsedDays = Math.max(0, Math.floor((Date.now() - created.getTime()) / (1000 * 60 * 60 * 24)));
    return {
      label: `Pending (${elapsedDays}d open)`,
      days: elapsedDays,
      tone: 'pending',
    };
  }

  if (finding.status === 'Closed') {
    const closed = toDateValue(finding.closedAt) || toDateValue(finding.updatedAt) || new Date();
    const diffMs = Math.max(0, closed.getTime() - created.getTime());
    const days = Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
    return {
      label: days === 0 ? 'Closed <1 day' : `Closed in ${days}d`,
      days,
      tone: 'closed',
    };
  }

  const elapsedDays = Math.max(0, Math.floor((Date.now() - created.getTime()) / (1000 * 60 * 60 * 24)));
  const overdue = isOverdue(finding.dueDate, finding.status);
  return {
    label: overdue ? `${elapsedDays}d open · Overdue` : `${elapsedDays}d open`,
    days: elapsedDays,
    tone: overdue ? 'overdue' : 'active',
  };
}

export function cleanTabularRows(
  rawRows: Record<string, unknown>[],
  maxRows = 100
): {
  columns: string[];
  cleanedRows: Record<string, string | number | boolean | null>[];
  cleaningNotes: string[];
} {
  const notes: string[] = [];
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { columns: [], cleanedRows: [], cleaningNotes: ['Dataset contained 0 rows.'] };
  }

  const colSet = new Set<string>();
  for (const row of rawRows) {
    if (row && typeof row === 'object') {
      for (const key of Object.keys(row)) {
        const cleanKey = key.trim().replace(/\s+/g, ' ').slice(0, 80);
        if (cleanKey) colSet.add(cleanKey);
      }
    }
  }
  const columns = Array.from(colSet).slice(0, 40);
  if (colSet.size > 40) {
    notes.push(`Truncated columns from ${colSet.size} to 40 for schema efficiency.`);
  }

  let emptyRowsDropped = 0;
  let trimmedCells = 0;
  let coercedNumbers = 0;

  const cleanedRows: Record<string, string | number | boolean | null>[] = [];
  for (const raw of rawRows) {
    if (!raw || typeof raw !== 'object') {
      emptyRowsDropped++;
      continue;
    }
    const normalized: Record<string, string | number | boolean | null> = {};
    let hasValue = false;

    for (const [k, v] of Object.entries(raw)) {
      const cleanKey = k.trim().replace(/\s+/g, ' ').slice(0, 80);
      if (!cleanKey || !columns.includes(cleanKey)) continue;

      if (v === null || v === undefined) {
        normalized[cleanKey] = null;
        continue;
      }
      if (typeof v === 'number') {
        normalized[cleanKey] = Number.isFinite(v) ? v : null;
        if (normalized[cleanKey] !== null) hasValue = true;
        continue;
      }
      if (typeof v === 'boolean') {
        normalized[cleanKey] = v;
        hasValue = true;
        continue;
      }
      const str = String(v).trim();
      if (str !== String(v)) trimmedCells++;
      if (!str) {
        normalized[cleanKey] = null;
        continue;
      }
      hasValue = true;
      if (/^-?\d+(\.\d+)?$/.test(str) && !/^0\d+/.test(str)) {
        const num = Number(str);
        if (Number.isFinite(num)) {
          normalized[cleanKey] = num;
          coercedNumbers++;
          continue;
        }
      }
      normalized[cleanKey] = str.slice(0, 300);
    }

    if (!hasValue) {
      emptyRowsDropped++;
    } else {
      cleanedRows.push(normalized);
    }
  }

  if (emptyRowsDropped > 0) {
    notes.push(`Removed ${emptyRowsDropped} empty or malformed submission row(s).`);
  }
  if (trimmedCells > 0) {
    notes.push(`Normalized whitespace across ${trimmedCells} response cell(s).`);
  }
  if (coercedNumbers > 0) {
    notes.push(`Converted ${coercedNumbers} numeric string field(s) to typed numbers for aggregation.`);
  }
  if (cleanedRows.length > maxRows) {
    notes.push(`Retained ${maxRows} representative rows in Firestore preview out of ${cleanedRows.length} total submissions.`);
  }
  if (notes.length === 0) {
    notes.push('All columns and response types passed schema normalization cleanly.');
  }

  return {
    columns,
    cleanedRows: cleanedRows.slice(0, maxRows),
    cleaningNotes: notes.slice(0, 20),
  };
}
