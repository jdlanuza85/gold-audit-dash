export type UserRole = 'super_admin' | 'admin' | 'user';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export const USER_TYPES = [
  'Property Manager',
  'Property Admin',
  'Property Engineer',
  'HO - Area Manager',
  'HO - Property Admin',
  'HO - Group Head',
] as const;
export type UserType = (typeof USER_TYPES)[number];

export const HO_COMMENT_ONLY_TYPES: readonly UserType[] = [
  'HO - Area Manager',
  'HO - Property Admin',
  'HO - Group Head',
];

export const DEFAULT_PROPERTIES = [
  { id: 'prop_covent_garden', name: 'Covent Garden', code: 'CG' },
  { id: 'prop_kasara', name: 'Kasara Urban Resorts Residences', code: 'KURR' },
  { id: 'prop_little_baguio', name: 'Little Baguio Terraces', code: 'LBT' },
  { id: 'prop_mango_tree', name: 'Mango Tree Residences', code: 'MTR' },
  { id: 'prop_pioneer_woodlands', name: 'Pioneer Woodlands', code: 'PW' },
  { id: 'prop_san_lorenzo', name: 'San Lorenzo Place', code: 'SLP' },
  { id: 'prop_the_rochester', name: 'The Rochester', code: 'TR' },
  { id: 'prop_the_sonoma', name: 'The Sonoma', code: 'TS' },
] as const;

export interface PropertyItem {
  id: string;
  name: string;
  code: string;
  createdAt?: unknown;
}

export interface DriveConfig {
  id: string;
  folderId: string;
  folderName: string;
  folderUrl: string;
  ownerEmail: string;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  status: ApprovalStatus;
  userType: UserType;
  property: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const FINDING_CATEGORIES = [
  'Compliance',
  'Security',
  'Safety',
  'Technical',
  'Housekeeping',
  'Utility',
] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export const FINDING_SEVERITIES = ['Critical', 'Medium', 'Low'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export const FINDING_PRIORITIES = ['High', 'Medium', 'Low'] as const;
export type FindingPriority = (typeof FINDING_PRIORITIES)[number];

export const RESPONSIBLE_PERSONS = [
  'PMO',
  'Engineering',
  'Security',
  'Housekeeping',
  'Maintenance',
] as const;
export type ResponsiblePerson = (typeof RESPONSIBLE_PERSONS)[number];

export type FindingStatus = 'Open' | 'Actively Monitoring' | 'Closed';

export interface Finding {
  id: string;
  referenceCode: string;
  title: string;
  description: string;
  category: FindingCategory;
  severity: FindingSeverity;
  priority: FindingPriority;
  responsiblePerson: ResponsiblePerson;
  property: string;
  dueDate: string; // YYYY-MM-DD
  attachments: string[];
  status: FindingStatus;
  createdByUid: string;
  createdByName: string;
  createdByEmail: string;
  createdByUserType: string;
  closedByUserType?: string;
  remediationScope?: string;
  submissionCount?: number;
  commentCount?: number;
  closedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FindingClosure {
  id: string;
  findingId: string;
  findingTitle: string;
  responsiblePerson: ResponsiblePerson;
  remediationScope: string;
  rootCause: string;
  severity: FindingSeverity;
  priority: FindingPriority;
  proofAttachments: string[];
  resultingStatus: 'Actively Monitoring' | 'Closed';
  submittedByUid: string;
  submittedByName: string;
  submittedByEmail: string;
  submittedByUserType: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FindingComment {
  id: string;
  findingId: string;
  property: string;
  body: string;
  authorUid: string;
  authorName: string;
  authorEmail: string;
  authorUserType: string;
  createdAt?: unknown;
}

export type MisSourceType = 'google_form_csv' | 'google_sheets_url' | 'json_upload' | 'webhook';

export interface MisKpi {
  label: string;
  value: string;
  changeNote: string;
  trend: 'up' | 'down' | 'neutral';
}

export interface MisAnomaly {
  title: string;
  severity: 'High' | 'Medium' | 'Low';
  detail: string;
  affectedMetric: string;
}

export interface MisChartPoint {
  label: string;
  value: number;
  secondaryValue?: number;
}

export interface MisChartSpec {
  id: string;
  title: string;
  subtitle: string;
  chartType: 'bar' | 'line' | 'pie' | 'area';
  xKey: string;
  yLabel: string;
  data: MisChartPoint[];
}

export interface MisDataset {
  id: string;
  name: string;
  sourceType: MisSourceType;
  sourceUrl: string;
  formTitle: string;
  rowCount: number;
  columns: string[];
  sampleRows: Record<string, string | number | boolean | null>[];
  executiveSummary: string;
  anomalies: MisAnomaly[];
  recommendations: string[];
  kpis: MisKpi[];
  charts: MisChartSpec[];
  dataQualityScore: number;
  cleaningNotes: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WorkspaceTab = 'dashboard' | 'registry' | 'closed' | 'mis' | 'admin';
