import React from 'react';
import { Calendar } from 'lucide-react';

export type DateSlicerPreset = 'recent' | 'today' | '7d' | '30d' | 'quarter' | 'custom';

export interface DateSlicerState {
  preset: DateSlicerPreset;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
}

interface InspectionDateSlicerProps {
  value: DateSlicerState;
  loadedCount: number;
  loading?: boolean;
  onChange: (next: DateSlicerState) => void;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function resolveDateRangeForPreset(state: DateSlicerState): {
  fromDate?: string;
  toDate?: string;
  isRecentMode: boolean;
} {
  if (state.preset === 'recent') {
    return { isRecentMode: true };
  }
  const now = new Date();
  const todayStr = toIsoDate(now);

  if (state.preset === 'today') {
    return { fromDate: todayStr, toDate: todayStr, isRecentMode: false };
  }
  if (state.preset === '7d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { fromDate: toIsoDate(start), toDate: todayStr, isRecentMode: false };
  }
  if (state.preset === '30d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { fromDate: toIsoDate(start), toDate: todayStr, isRecentMode: false };
  }
  if (state.preset === 'quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), qStartMonth, 1);
    return { fromDate: toIsoDate(start), toDate: todayStr, isRecentMode: false };
  }
  return {
    fromDate: state.fromDate || undefined,
    toDate: state.toDate || undefined,
    isRecentMode: false,
  };
}

const PRESETS: { id: DateSlicerPreset; label: string }[] = [
  { id: 'recent', label: 'Recent (30)' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'quarter', label: 'This Quarter' },
  { id: 'custom', label: 'Inspection Date Range' },
];

export function InspectionDateSlicer({
  value,
  loadedCount,
  loading = false,
  onChange,
}: InspectionDateSlicerProps) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 mr-1">
          <Calendar className="w-3.5 h-3.5 text-blue-700" />
          Inspection Date Slicer:
        </span>

        <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg">
          {PRESETS.map((preset) => {
            const active = value.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={loading}
                onClick={() =>
                  onChange({
                    ...value,
                    preset: preset.id,
                  })
                }
                className={`btn-dynamic px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                  active
                    ? 'bg-slate-950 text-white'
                    : 'text-slate-700 hover:bg-white hover:text-slate-950'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {value.preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="text-slate-600">From</label>
            <input
              type="date"
              value={value.fromDate}
              onChange={(e) =>
                onChange({
                  ...value,
                  preset: 'custom',
                  fromDate: e.target.value,
                })
              }
              className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
            <label className="text-slate-600">To</label>
            <input
              type="date"
              value={value.toDate}
              onChange={(e) =>
                onChange({
                  ...value,
                  preset: 'custom',
                  toDate: e.target.value,
                })
              }
              className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />
          </div>
        )}

        <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
          {value.preset === 'recent'
            ? `Low-bandwidth mode · ${loadedCount} latest loaded`
            : `Inspection query · ${loadedCount} record(s)`}
        </span>
      </div>
    </div>
  );
}
