import React, { useMemo, useState } from 'react';
import Papa from 'papaparse';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Upload,
  Link2,
  Webhook,
  Sparkles,
  Download,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  FileSpreadsheet,
  Copy,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, getFreshIdToken, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiUrl, getApiBaseUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { cleanTabularRows, formatDateTime, generateSafeId } from '../lib/utils';
import type { MisChartSpec, MisDataset, MisSourceType } from '../types';

interface AiMisModuleViewProps {
  datasets: MisDataset[];
  loading: boolean;
  onRefresh?: () => void;
}

const CHART_PALETTE = ['#1d4ed8', '#15803d', '#0f172a', '#475569', '#2563eb', '#16a34a'];

const SAMPLE_GOOGLE_FORM_ROWS = [
  { Timestamp: '2026-12-01 09:14', Department: 'Engineering', ControlArea: 'Access Control', ComplianceScore: '92', IncidentsReported: '1', SLAHours: '6.5', AuditReady: 'Yes' },
  { Timestamp: '2026-12-02 11:30', Department: 'Finance', ControlArea: 'Vendor Billing', ComplianceScore: '78', IncidentsReported: '4', SLAHours: '18.0', AuditReady: 'Needs Review' },
  { Timestamp: '2026-12-03 14:05', Department: 'Operations', ControlArea: 'Physical Safety', ComplianceScore: '88', IncidentsReported: '2', SLAHours: '10.2', AuditReady: 'Yes' },
  { Timestamp: '2026-12-04 16:42', Department: 'IT Governance', ControlArea: 'Backup Recovery', ComplianceScore: '95', IncidentsReported: '0', SLAHours: '3.0', AuditReady: 'Yes' },
  { Timestamp: '2026-12-05 10:15', Department: 'Procurement', ControlArea: 'Third-Party Risk', ComplianceScore: '64', IncidentsReported: '6', SLAHours: '29.5', AuditReady: 'No' },
  { Timestamp: '2026-12-06 13:20', Department: 'Engineering', ControlArea: 'Vulnerability Patching', ComplianceScore: '90', IncidentsReported: '1', SLAHours: '8.0', AuditReady: 'Yes' },
  { Timestamp: '2026-12-07 15:48', Department: 'Finance', ControlArea: 'Expense Reconciliation', ComplianceScore: '81', IncidentsReported: '3', SLAHours: '14.5', AuditReady: 'Yes' },
  { Timestamp: '2026-12-08 08:55', Department: 'Operations', ControlArea: 'Cold-Chain Telemetry', ComplianceScore: '74', IncidentsReported: '5', SLAHours: '21.0', AuditReady: 'Needs Review' },
];

export function AiMisModuleView({ datasets, loading, onRefresh }: AiMisModuleViewProps) {
  const { isAdmin, firebaseUser, profile } = useAuth();
  const [selectedId, setSelectedId] = useState<string>('');
  const [ingestMode, setIngestMode] = useState<'upload' | 'sheet' | 'webhook'>('upload');
  const [datasetName, setDatasetName] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [sheetUrl, setSheetUrl] = useState('');
  const [webhookChannel, setWebhookChannel] = useState('oea-forms-prod');
  const [pendingRawRows, setPendingRawRows] = useState<Record<string, unknown>[]>([]);
  const [pendingSourceType, setPendingSourceType] = useState<MisSourceType>('google_form_csv');
  const [pendingSourceUrl, setPendingSourceUrl] = useState('');
  const [processing, setProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [rowSearch, setRowSearch] = useState('');

  const activeDataset = useMemo(() => {
    if (datasets.length === 0) return null;
    return datasets.find((d) => d.id === selectedId) || datasets[0];
  }, [datasets, selectedId]);

  const webhookPath = `/api/mis/webhook/${webhookChannel}`;
  const apiBase = getApiBaseUrl();
  const webhookEndpoint = apiBase
    ? `${apiBase}${webhookPath}`
    : typeof window !== 'undefined'
      ? `${window.location.origin}${webhookPath}`
      : webhookPath;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setStatusMessage(null);

    const baseName = file.name.replace(/\.(csv|json)$/i, '');
    if (!datasetName) setDatasetName(baseName);
    if (!formTitle) setFormTitle(baseName);

    if (file.name.toLowerCase().endsWith('.json')) {
      setPendingSourceType('json_upload');
      setPendingSourceUrl(file.name);
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '[]'));
          const rows = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.responses)
              ? parsed.responses
              : Array.isArray(parsed?.data)
                ? parsed.data
                : null;
          if (!rows || rows.length === 0) {
            setError('JSON file must contain a non-empty array of response objects.');
            return;
          }
          setPendingRawRows(rows);
          setStatusMessage(`Parsed ${rows.length} JSON response row(s) from ${file.name}. Ready for AI extraction.`);
        } catch {
          setError('Unable to parse JSON file. Verify valid JSON syntax.');
        }
      };
      reader.readAsText(file);
    } else {
      setPendingSourceType('google_form_csv');
      setPendingSourceUrl(file.name);
      Papa.parse<Record<string, unknown>>(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          if (!results.data || results.data.length === 0) {
            setError('CSV file contained no data rows.');
            return;
          }
          setPendingRawRows(results.data);
          setStatusMessage(`Parsed ${results.data.length} CSV row(s) from ${file.name}. Ready for AI extraction.`);
        },
        error: (err) => {
          setError(`CSV parse error: ${err.message}`);
        },
      });
    }
    e.target.value = '';
  };

  const handleFetchGoogleSheet = async () => {
    if (!sheetUrl.trim()) {
      setError('Enter a Google Sheets or published CSV URL.');
      return;
    }
    setProcessing(true);
    setError(null);
    setStatusMessage(null);
    try {
      const token = await getFreshIdToken();
      const res = await fetch(apiUrl('/api/mis/fetch-sheet'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ url: sheetUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch Google Sheet.');
      }

      const parsed = Papa.parse<Record<string, unknown>>(data.csvText, {
        header: true,
        skipEmptyLines: true,
      });

      if (!parsed.data || parsed.data.length === 0) {
        throw new Error('The linked Google Sheet returned 0 rows.');
      }

      setPendingSourceType('google_sheets_url');
      setPendingSourceUrl(data.resolvedUrl || sheetUrl.trim());
      if (!datasetName) setDatasetName('Google Form Linked Sheet');
      if (!formTitle) setFormTitle('Google Form Responses');
      setPendingRawRows(parsed.data);
      setStatusMessage(`Fetched ${parsed.data.length} live row(s) from Google Sheets. Click Run AI Extraction to build the MIS report.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch Google Sheet.');
    } finally {
      setProcessing(false);
    }
  };

  const handlePullWebhookInbox = async () => {
    setProcessing(true);
    setError(null);
    setStatusMessage(null);
    try {
      const token = await getFreshIdToken();
      const res = await fetch(apiUrl(`/api/mis/webhook/${encodeURIComponent(webhookChannel)}`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to read webhook queue.');
      }

      const submissions = (data.submissions || []) as Array<{
        receivedAt: string;
        formTitle: string;
        payload: Record<string, unknown>;
      }>;

      if (submissions.length === 0) {
        setError('No webhook submissions received on this channel yet. Trigger your Google Apps Script or send a test submission.');
        return;
      }

      const rows = submissions.map((s) => ({
        receivedAt: s.receivedAt,
        ...s.payload,
      }));
      setPendingSourceType('webhook');
      setPendingSourceUrl(webhookEndpoint);
      if (!datasetName) setDatasetName(`Webhook Stream (${webhookChannel})`);
      if (!formTitle) setFormTitle(submissions[0].formTitle || 'Google Form Webhook');
      setPendingRawRows(rows);
      setStatusMessage(`Loaded ${rows.length} buffered webhook submission(s). Ready for AI extraction.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load webhook queue.');
    } finally {
      setProcessing(false);
    }
  };

  const handleSendTestWebhook = async () => {
    setProcessing(true);
    setError(null);
    try {
      const res = await fetch(apiUrl(`/api/mis/webhook/${encodeURIComponent(webhookChannel)}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formTitle: 'Quarterly Control Self-Assessment Form',
          Department: 'Engineering',
          ControlArea: 'Secrets Rotation',
          ComplianceScore: 94,
          IncidentsReported: 0,
          SLAHours: 4.5,
          AuditReady: 'Yes',
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Webhook test failed.');
      }
      await handlePullWebhookInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send test webhook.');
      setProcessing(false);
    }
  };

  const handleLoadSampleForm = () => {
    setError(null);
    setDatasetName('Q4 Departmental Control Self-Assessment');
    setFormTitle('Google Form: Q4 Operational & Compliance Readiness Survey');
    setPendingSourceType('google_form_csv');
    setPendingSourceUrl('sample-google-form-responses.csv');
    setPendingRawRows(SAMPLE_GOOGLE_FORM_ROWS);
    setStatusMessage('Loaded 8 sample Google Form responses. Click Run AI Extraction to generate the MIS presentation.');
  };

  const handleRunAiExtraction = async () => {
    if (!isAdmin || !firebaseUser || !profile) return;
    if (pendingRawRows.length === 0) {
      setError('Load a CSV, JSON, Google Sheet URL, or Webhook dataset first.');
      return;
    }

    const finalName = (datasetName.trim() || 'Connected Form Dataset').slice(0, 160);
    const finalFormTitle = (formTitle.trim() || finalName).slice(0, 200);

    setProcessing(true);
    setError(null);
    setStatusMessage('Cleaning records and running Gemini AI MIS synthesis...');

    try {
      const { columns, cleanedRows, cleaningNotes } = cleanTabularRows(pendingRawRows, 100);
      if (cleanedRows.length === 0) {
        throw new Error('All rows were empty after data cleaning.');
      }

      const token = await getFreshIdToken();
      const res = await fetch(apiUrl('/api/mis/analyze'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          datasetName: finalName,
          formTitle: finalFormTitle,
          columns,
          rows: cleanedRows,
          totalRowCount: pendingRawRows.length,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI analysis failed.');
      }

      const analysis = data.analysis;
      const id = generateSafeId('mis');

      await setDoc(doc(db, 'mis_datasets', id), {
        id,
        name: finalName,
        sourceType: pendingSourceType,
        sourceUrl: pendingSourceUrl.slice(0, 1000),
        formTitle: finalFormTitle,
        rowCount: pendingRawRows.length,
        columns,
        sampleRows: cleanedRows,
        executiveSummary: String(analysis.executiveSummary || 'Analysis completed.').slice(0, 8000),
        anomalies: Array.isArray(analysis.anomalies) ? analysis.anomalies.slice(0, 20) : [],
        recommendations: Array.isArray(analysis.recommendations) ? analysis.recommendations.slice(0, 20) : [],
        kpis: Array.isArray(analysis.kpis) ? analysis.kpis.slice(0, 12) : [],
        charts: Array.isArray(analysis.charts) ? analysis.charts.slice(0, 8) : [],
        dataQualityScore:
          typeof analysis.dataQualityScore === 'number'
            ? Math.min(100, Math.max(0, analysis.dataQualityScore))
            : 90,
        cleaningNotes,
        createdByUid: firebaseUser.uid,
        createdByName: profile.displayName.slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setSelectedId(id);
      setPendingRawRows([]);
      setStatusMessage('MIS report generated and published to workspace.');
      onRefresh?.();
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        try {
          handleFirestoreError(err, OperationType.CREATE, 'mis_datasets');
        } catch (wrapped) {
          setError(wrapped instanceof Error ? wrapped.message : 'Failed to save MIS report.');
        }
      } else {
        setError(err instanceof Error ? err.message : 'Failed to run AI extraction.');
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteDataset = async (id: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'mis_datasets', id));
      if (selectedId === id) setSelectedId('');
      onRefresh?.();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `mis_datasets/${id}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Failed to delete dataset.');
      }
    }
  };

  const handleExportCleanedCsv = () => {
    if (!activeDataset) return;
    const csv = Papa.unparse(activeDataset.sampleRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${activeDataset.name.toLowerCase().replace(/\s+/g, '-')}-cleaned.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const filteredSampleRows = useMemo(() => {
    if (!activeDataset) return [];
    const q = rowSearch.trim().toLowerCase();
    if (!q) return activeDataset.sampleRows;
    return activeDataset.sampleRows.filter((row) =>
      Object.values(row).some((val) => String(val ?? '').toLowerCase().includes(q))
    );
  }, [activeDataset, rowSearch]);

  const renderChart = (spec: MisChartSpec) => {
    const safeData = Array.isArray(spec.data) ? spec.data : [];
    if (safeData.length === 0) {
      return <div className="h-56 flex items-center justify-center text-xs text-slate-400">No chart points</div>;
    }

    if (spec.chartType === 'pie') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={safeData} dataKey="value" nameKey="label" cx="50%" cy="48%" innerRadius={44} outerRadius={76} paddingAngle={2}>
              {safeData.map((_, idx) => (
                <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
            <Legend wrapperStyle={{ fontSize: '11px' }} />
          </PieChart>
        </ResponsiveContainer>
      );
    }

    if (spec.chartType === 'line') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={safeData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
            <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
            <Line type="monotone" dataKey="value" name={spec.yLabel} stroke="#2563eb" strokeWidth={2} dot={{ r: 3 }} />
          </LineChart>
        </ResponsiveContainer>
      );
    }

    if (spec.chartType === 'area') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={safeData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
            <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
            <Area type="monotone" dataKey="value" name={spec.yLabel} stroke="#2563eb" fill="#2563eb" fillOpacity={0.14} strokeWidth={2} />
          </AreaChart>
        </ResponsiveContainer>
      );
    }

    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={safeData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
          <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
          <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
          <Bar dataKey="value" name={spec.yLabel} fill="#2563eb" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            AI-Powered Google Forms MIS
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Ingest Google Form responses via CSV, JSON, Google Sheets URL, or Apps Script webhook for automated Gemini extraction and executive presentation.
          </p>
        </div>
      </div>

      {/* Admin Ingestion Pipeline Card */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              <button
                type="button"
                onClick={() => setIngestMode('upload')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  ingestMode === 'upload' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                CSV / JSON Upload
              </button>
              <button
                type="button"
                onClick={() => setIngestMode('sheet')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  ingestMode === 'sheet' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                Google Sheets Link
              </button>
              <button
                type="button"
                onClick={() => setIngestMode('webhook')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  ingestMode === 'webhook' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Webhook className="w-3.5 h-3.5" />
                Apps Script Webhook
              </button>
            </div>

            <button
              type="button"
              onClick={handleLoadSampleForm}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 self-start sm:self-auto whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Load Sample Form Data
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Report Name</label>
                <input
                  type="text"
                  value={datasetName}
                  onChange={(e) => setDatasetName(e.target.value)}
                  placeholder="e.g., Q4 Branch Compliance Survey"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Google Form Title</label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g., Monthly Operations Audit Form"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            {ingestMode === 'upload' && (
              <div className="border border-dashed border-slate-300 rounded-lg p-5 bg-slate-50/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-900">
                    Upload Google Form Export (.csv or .json)
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Export responses from Google Forms / Google Sheets as CSV or JSON and drop them here.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Select File
                  <input
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            )}

            {ingestMode === 'sheet' && (
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="url"
                  value={sheetUrl}
                  onChange={(e) => setSheetUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                <button
                  type="button"
                  disabled={processing}
                  onClick={handleFetchGoogleSheet}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${processing ? 'animate-spin' : ''}`} />
                  Fetch Linked Sheet
                </button>
              </div>
            )}

            {ingestMode === 'webhook' && (
              <div className="space-y-3 border border-slate-200 rounded-lg p-4 bg-slate-50/50">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">Google Forms Apps Script Endpoint</p>
                    <p className="text-xs text-slate-500">
                      Configure your Google Form <code className="font-mono">onFormSubmit</code> trigger to POST JSON here.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSendTestWebhook}
                      disabled={processing}
                      className="px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
                    >
                      Send Test Event
                    </button>
                    <button
                      type="button"
                      onClick={handlePullWebhookInbox}
                      disabled={processing}
                      className="px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
                    >
                      Pull Buffered Events
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={webhookChannel}
                    onChange={(e) => setWebhookChannel(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                    className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white w-48"
                  />
                  <code className="flex-1 px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-700 truncate">
                    {webhookEndpoint}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(webhookEndpoint);
                      setCopiedWebhook(true);
                      setTimeout(() => setCopiedWebhook(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white text-xs text-slate-700 rounded-md hover:bg-slate-50"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedWebhook ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="p-3 bg-slate-100 border border-slate-300 rounded-lg text-xs text-slate-900">
                {error}
              </div>
            )}

            {statusMessage && (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800 flex items-center justify-between gap-3">
                <span>{statusMessage}</span>
                {pendingRawRows.length > 0 && (
                  <span className="font-mono tabular-nums font-semibold">
                    {pendingRawRows.length} rows staged
                  </span>
                )}
              </div>
            )}

            <div className="flex items-center justify-end pt-2">
              <button
                type="button"
                disabled={processing || pendingRawRows.length === 0}
                onClick={handleRunAiExtraction}
                className="inline-flex items-center gap-2 px-4 py-2 bg-blue-700 text-white text-xs font-medium rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {processing ? 'Running Gemini Extraction...' : 'Clean & Run AI MIS Synthesis'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Published MIS Presentation View */}
      {loading ? (
        <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : datasets.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Sparkles className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            No MIS Reports Generated Yet
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {isAdmin
              ? 'Upload a Google Form CSV/JSON export, link a Google Sheet, or load sample responses above to generate an AI executive MIS presentation.'
              : 'Administrators have not published any Google Forms MIS reports yet.'}
          </p>
        </div>
      ) : activeDataset && (
        <div className="space-y-5">
          {/* Dataset Switcher + Header */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-mono uppercase tracking-wider text-blue-700 font-medium">
                  MIS Presentation
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{activeDataset.rowCount} submissions</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Data Quality {activeDataset.dataQualityScore}/100
                </span>
                <span aria-hidden="true">·</span>
                <span>Updated {formatDateTime(activeDataset.updatedAt)}</span>
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                {activeDataset.name}
              </h2>
              <p className="text-xs text-slate-600">{activeDataset.formTitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {datasets.length > 1 && (
                <select
                  value={activeDataset.id}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.rowCount} rows)
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={handleExportCleanedCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                Export Cleaned CSV
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => handleDeleteDataset(activeDataset.id)}
                  className="btn-dynamic inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
          </div>

          {/* AI Extracted KPIs */}
          {activeDataset.kpis.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {activeDataset.kpis.slice(0, 4).map((kpi, idx) => (
                <div key={idx} className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs text-slate-500">{kpi.label}</p>
                  <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {kpi.value}
                  </p>
                  <p
                    className={`mt-1 text-xs ${
                      kpi.trend === 'up'
                        ? 'text-emerald-700'
                        : kpi.trend === 'down'
                          ? 'text-slate-900 font-medium'
                          : 'text-slate-500'
                    }`}
                  >
                    {kpi.changeNote}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Executive Summary & Cleaning Audit */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-2">
                AI Executive Summary
              </h3>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                {activeDataset.executiveSummary}
              </p>
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-2">
                Automated Cleaning Log
              </h3>
              <ul className="space-y-2 text-xs text-slate-600">
                {activeDataset.cleaningNotes.map((note, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Dynamic Visualizations */}
          {activeDataset.charts.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {activeDataset.charts.map((chart) => (
                <div key={chart.id} className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="mb-4">
                    <h3 className="font-display text-sm font-semibold text-slate-900">{chart.title}</h3>
                    <p className="text-xs text-slate-500">{chart.subtitle}</p>
                  </div>
                  <div className="h-64 w-full">{renderChart(chart)}</div>
                </div>
              ))}
            </div>
          )}

          {/* Anomalies & Recommendations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Detected Anomalies &amp; Risk Signals
                </h3>
                <AlertTriangle className="w-4 h-4 text-blue-700" />
              </div>
              <div className="divide-y divide-slate-200">
                {activeDataset.anomalies.length === 0 ? (
                  <p className="p-5 text-xs text-slate-500">No statistical anomalies flagged.</p>
                ) : (
                  activeDataset.anomalies.map((anom, idx) => (
                    <div key={idx} className="p-5 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900">{anom.title}</span>
                        <span
                          className={
                            anom.severity === 'High'
                              ? 'font-semibold text-slate-950'
                              : anom.severity === 'Medium'
                                ? 'font-semibold text-blue-700'
                                : 'font-medium text-slate-600'
                          }
                        >
                          {anom.severity} · {anom.affectedMetric}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{anom.detail}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Strategic MIS Recommendations
                </h3>
              </div>
              <ol className="divide-y divide-slate-200 text-xs">
                {activeDataset.recommendations.map((rec, idx) => (
                  <li key={idx} className="p-5 flex items-start gap-3">
                    <span className="font-mono font-semibold text-blue-700 tabular-nums">
                      0{idx + 1}.
                    </span>
                    <span className="text-slate-700 leading-relaxed">{rec}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          {/* Cleaned Dataset Explorer */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Cleaned Form Submissions ({filteredSampleRows.length})
                </h3>
                <p className="text-xs text-slate-500">Normalized records used for AI synthesis</p>
              </div>
              <input
                type="text"
                value={rowSearch}
                onChange={(e) => setRowSearch(e.target.value)}
                placeholder="Filter rows..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-full sm:w-56"
              />
            </div>

            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    {activeDataset.columns.map((col) => (
                      <th key={col} className="py-2.5 px-4 whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredSampleRows.slice(0, 50).map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70">
                      {activeDataset.columns.map((col) => (
                        <td key={col} className="py-2.5 px-4 text-slate-700 whitespace-nowrap max-w-[220px] truncate tabular-nums">
                          {row[col] === null || row[col] === undefined ? '—' : String(row[col])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
