/**
 * Security Rules Specification Verification Matrix (Dirty Dozen)
 * Run with Firebase Emulator Suite (`@firebase/rules-unit-testing`) in CI.
 */
export interface DirtyDozenCase {
  id: string;
  description: string;
  collection: 'users' | 'findings' | 'closures' | 'mis_datasets';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    description: 'Unauthenticated user reading /findings',
    collection: 'findings',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    description: 'Pending user listing /findings',
    collection: 'findings',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    description: 'User self-registering with role=admin and status=approved',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      uid: 'attacker_uid',
      email: 'attacker@gmail.com',
      displayName: 'Attacker',
      photoURL: '',
      role: 'admin',
      status: 'approved',
      department: 'Engineering',
    },
  },
  {
    id: 'DD-04',
    description: 'Pending user promoting own status to approved',
    collection: 'users',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'approved' },
  },
  {
    id: 'DD-05',
    description: 'Standard user reading another user PII document',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    description: 'Standard approved user creating a finding',
    collection: 'findings',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { title: 'Unauthorized Finding', status: 'Open' },
  },
  {
    id: 'DD-07',
    description: 'Standard approved user modifying finding severity',
    collection: 'findings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { severity: 'Low' },
  },
  {
    id: 'DD-08',
    description: 'Standard approved user modifying a Closed finding',
    collection: 'findings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'Open' },
  },
  {
    id: 'DD-09',
    description: 'Shadow field injection on finding update',
    collection: 'findings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'Closed', shadowFlag: true },
  },
  {
    id: 'DD-10',
    description: 'Unverified email token attempting write',
    collection: 'closures',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    description: 'Orphaned closure with nonexistent findingId',
    collection: 'closures',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { findingId: 'non_existent_999' },
  },
  {
    id: 'DD-12',
    description: 'Oversized payload / invalid document ID poisoning',
    collection: 'mis_datasets',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { name: 'A'.repeat(500) },
  },
];
