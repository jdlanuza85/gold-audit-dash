import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read Firebase projectId for ID token verification (env override or firebase-applet-config.json)
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseProjectId =
  typeof process.env.FIREBASE_PROJECT_ID === 'string'
    ? process.env.FIREBASE_PROJECT_ID.trim()
    : '';
if (!firebaseProjectId && fs.existsSync(firebaseConfigPath)) {
  try {
    const rawConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    firebaseProjectId = typeof rawConfig.projectId === 'string' ? rawConfig.projectId : '';
  } catch {
    firebaseProjectId = '';
  }
}

const adminApp =
  firebaseProjectId && !firebaseProjectId.includes('remixed')
    ? getApps().length
      ? getApp()
      : initializeApp({ projectId: firebaseProjectId })
    : null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

interface AuthedRequest extends Request {
  user?: {
    uid: string;
    email?: string;
  };
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid Authorization token.' });
    return;
  }

  if (!adminApp) {
    res.status(503).json({ error: 'Firebase project configuration is unavailable.' });
    return;
  }

  try {
    const decoded = await getAdminAuth(adminApp).verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Verified Google email is required.' });
      return;
    }
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
    };
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Authentication token is invalid or expired.' });
  }
}

// In-memory store for recent incoming Google Forms Apps Script webhooks (per channel)
interface WebhookSubmission {
  id: string;
  receivedAt: string;
  formTitle: string;
  payload: Record<string, unknown>;
}
const webhookInbox = new Map<string, WebhookSubmission[]>();

const ALLOWED_SHEET_HOSTS = new Set([
  'docs.google.com',
  'sheets.googleapis.com',
]);

function normalizeGoogleSheetCsvUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS Google Sheets / Forms URLs are permitted.');
  }
  if (!ALLOWED_SHEET_HOSTS.has(parsed.hostname)) {
    throw new Error('URL host must be docs.google.com or sheets.googleapis.com.');
  }
  // Transform standard Google Sheets edit/view URL into CSV export URL
  const sheetMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (sheetMatch && !parsed.pathname.includes('/export') && !parsed.searchParams.get('output')) {
    const sheetId = sheetMatch[1];
    const gid = parsed.searchParams.get('gid') || parsed.hash.replace('#gid=', '') || '0';
    return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${encodeURIComponent(gid)}`;
  }
  return parsed.toString();
}

const MIS_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    executiveSummary: {
      type: 'string',
      description: 'Concise, executive-level narrative synthesis of the dataset trends, response patterns, and operational implications.',
    },
    dataQualityScore: {
      type: 'number',
      description: 'Score from 0 to 100 reflecting completeness, consistency, and cleanliness of the dataset.',
    },
    kpis: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' },
          changeNote: { type: 'string' },
          trend: { type: 'string', enum: ['up', 'down', 'neutral'] },
        },
        required: ['label', 'value', 'changeNote', 'trend'],
      },
    },
    anomalies: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          severity: { type: 'string', enum: ['High', 'Medium', 'Low'] },
          detail: { type: 'string' },
          affectedMetric: { type: 'string' },
        },
        required: ['title', 'severity', 'detail', 'affectedMetric'],
      },
    },
    recommendations: {
      type: 'array',
      items: { type: 'string' },
    },
    charts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          chartType: { type: 'string', enum: ['bar', 'line', 'pie', 'area'] },
          xKey: { type: 'string' },
          yLabel: { type: 'string' },
          data: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                value: { type: 'number' },
                secondaryValue: { type: 'number' },
              },
              required: ['label', 'value'],
            },
          },
        },
        required: ['id', 'title', 'subtitle', 'chartType', 'xKey', 'yLabel', 'data'],
      },
    },
  },
  required: ['executiveSummary', 'dataQualityScore', 'kpis', 'anomalies', 'recommendations', 'charts'],
};

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  // Explicit origin CORS support for third-party split deployments (Vercel/Render/custom domains)
  const allowedOrigins = new Set<string>(
    [
      process.env.APP_URL || '',
      ...(process.env.ALLOWED_ORIGINS || '').split(','),
    ]
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter((o) => Boolean(o) && !o.includes('MY_APP_URL'))
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin.replace(/\/+$/, ''))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Fetch public/published Google Sheets CSV safely
  app.post('/api/mis/fetch-sheet', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { url } = req.body as { url?: unknown };
      if (typeof url !== 'string' || !url.trim()) {
        res.status(400).json({ error: 'A valid Google Sheets URL is required.' });
        return;
      }

      const targetUrl = normalizeGoogleSheetCsvUrl(url.trim());
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);

      const response = await fetch(targetUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'text/csv,text/plain,*/*',
        },
      });
      clearTimeout(timeout);

      if (!response.ok) {
        res.status(422).json({
          error: `Unable to fetch sheet (HTTP ${response.status}). Ensure the Google Sheet is published to the web or shared as "Anyone with the link can view".`,
        });
        return;
      }

      const csvText = await response.text();
      if (csvText.trim().startsWith('<!DOCTYPE html') || csvText.trim().startsWith('<html')) {
        res.status(422).json({
          error: 'Google returned an HTML sign-in page instead of CSV. Please publish the Sheet to the web as CSV or upload the exported CSV file directly.',
        });
        return;
      }

      if (csvText.length > 1_500_000) {
        res.status(413).json({ error: 'CSV payload exceeds 1.5 MB limit.' });
        return;
      }

      res.json({ csvText, resolvedUrl: targetUrl });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch Google Sheet URL.';
      res.status(400).json({ error: message });
    }
  });

  // Google Forms Apps Script Webhook Receiver
  app.post('/api/mis/webhook/:channelId', (req: Request, res: Response) => {
    const { channelId } = req.params;
    if (!channelId || !/^[a-zA-Z0-9_-]{3,64}$/.test(channelId)) {
      res.status(400).json({ error: 'Invalid webhook channel ID.' });
      return;
    }

    const configuredSecret = process.env.MIS_WEBHOOK_SECRET;
    if (configuredSecret && configuredSecret !== 'MY_MIS_WEBHOOK_SECRET') {
      const bearer = req.headers.authorization;
      if (bearer !== `Bearer ${configuredSecret}`) {
        res.status(401).json({ error: 'Invalid webhook authorization secret.' });
        return;
      }
    }

    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Webhook payload must be a JSON object.' });
      return;
    }

    const formTitle = typeof body.formTitle === 'string' ? body.formTitle.slice(0, 160) : 'Google Form Webhook';
    const record: WebhookSubmission = {
      id: `wh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      receivedAt: new Date().toISOString(),
      formTitle,
      payload: body as Record<string, unknown>,
    };

    const existing = webhookInbox.get(channelId) || [];
    const updated = [record, ...existing].slice(0, 100);
    webhookInbox.set(channelId, updated);

    res.status(201).json({ received: true, id: record.id, totalBuffered: updated.length });
  });

  // Read buffered webhook submissions (Admin/Authed only)
  app.get('/api/mis/webhook/:channelId', requireFirebaseAuth, (req: AuthedRequest, res: Response) => {
    const { channelId } = req.params;
    if (!channelId || !/^[a-zA-Z0-9_-]{3,64}$/.test(channelId)) {
      res.status(400).json({ error: 'Invalid webhook channel ID.' });
      return;
    }
    const items = webhookInbox.get(channelId) || [];
    res.json({ channelId, submissions: items });
  });

  // Gemini AI Extraction & MIS Synthesis Pipeline
  app.post('/api/mis/analyze', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { datasetName, formTitle, columns, rows, totalRowCount } = req.body as {
        datasetName?: unknown;
        formTitle?: unknown;
        columns?: unknown;
        rows?: unknown;
        totalRowCount?: unknown;
      };

      if (typeof datasetName !== 'string' || !Array.isArray(columns) || !Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'Dataset name, columns, and non-empty rows are required for AI analysis.' });
        return;
      }

      const ai = getGeminiClient();
      const boundedRows = rows.slice(0, 80);
      const safeRowCount = typeof totalRowCount === 'number' ? totalRowCount : rows.length;

      const prompt = [
        `Dataset Name: ${datasetName.slice(0, 160)}`,
        `Source Form Title: ${typeof formTitle === 'string' ? formTitle.slice(0, 200) : datasetName}`,
        `Total Submissions: ${safeRowCount}`,
        `Columns (${columns.length}): ${JSON.stringify(columns.slice(0, 40))}`,
        `Cleaned Sample Records (${boundedRows.length} rows):`,
        JSON.stringify(boundedRows),
      ].join('\n\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You are an Enterprise Management Information System (MIS) Data Analyst and Audit Director. ' +
          'Analyze the provided cleaned Google Form / spreadsheet records strictly based on the actual data. ' +
          'Compute accurate aggregate KPIs (4 to 6 KPIs), detect concrete anomalies or risk clusters (2 to 4 anomalies), ' +
          'produce actionable executive recommendations (3 to 5 items), assess dataQualityScore (0-100), ' +
          'and generate 2 to 4 dynamic chart specifications (bar, line, pie, or area) with real numeric aggregations derived directly from the rows. ' +
          'Ensure every chart data point has concise labels and accurate numeric values.',
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MIS_ANALYSIS_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Gemini returned an empty MIS analysis response.' });
        return;
      }

      const parsed = JSON.parse(rawOutput);
      res.json({ analysis: parsed });
    } catch (err) {
      console.error('Gemini MIS analysis error:', err);
      const message = err instanceof Error ? err.message : 'Failed to run Gemini MIS analysis.';
      const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  // Vite dev middleware or production static build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Operations Excellence Audit server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
