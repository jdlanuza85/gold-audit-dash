import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './lib/firebase';
import { toDateValue } from './lib/utils';
import { resolveDateRangeForPreset, type DateSlicerState } from './components/InspectionDateSlicer';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { WorkspaceShell } from './components/WorkspaceShell';
import { ExecutiveDashboardView } from './components/ExecutiveDashboardView';
import { FindingsRegistryView } from './components/FindingsRegistryView';
import { AiMisModuleView } from './components/AiMisModuleView';
import { AdminUsersPanel } from './components/AdminUsersPanel';
import type { DriveConfig, Finding, MisDataset, UserProfile, WorkspaceTab } from './types';

function WorkspaceContent() {
  const { authReady, firebaseUser, profile, isApproved, isAdmin, canAccessAllProperties } = useAuth();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');

  const [findings, setFindings] = useState<Finding[]>([]);
  const [findingsLoading, setFindingsLoading] = useState(true);

  const [datasets, setDatasets] = useState<MisDataset[]>([]);
  const [datasetsLoading, setDatasetsLoading] = useState(true);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);

  const [driveConfig, setDriveConfig] = useState<DriveConfig | null>(null);
  const [dateSlicer, setDateSlicer] = useState<DateSlicerState>({
    preset: 'recent',
    fromDate: '',
    toDate: '',
  });

  // Zero-lag initial load (most recent 30 findings) + on-demand inspection date slicer
  const fetchFindings = useCallback(async () => {
    if (!authReady || !firebaseUser || !isApproved || !profile) return;
    setFindingsLoading(true);
    try {
      const range = resolveDateRangeForPreset(dateSlicer);

      let rows: Finding[] = [];

      if (canAccessAllProperties) {
        if (range.isRecentMode) {
          const q = query(collection(db, 'findings'), orderBy('createdAt', 'desc'), limit(30));
          const snap = await getDocs(q);
          rows = snap.docs.map((d) => d.data() as Finding);
        } else {
          const constraints: QueryConstraint[] = [];
          if (range.fromDate) {
            constraints.push(where('createdAt', '>=', Timestamp.fromDate(new Date(`${range.fromDate}T00:00:00`))));
          }
          if (range.toDate) {
            constraints.push(where('createdAt', '<=', Timestamp.fromDate(new Date(`${range.toDate}T23:59:59`))));
          }
          constraints.push(orderBy('createdAt', 'desc'), limit(120));
          const snap = await getDocs(query(collection(db, 'findings'), ...constraints));
          rows = snap.docs.map((d) => d.data() as Finding);
        }
      } else {
        const snap = await getDocs(
          query(collection(db, 'findings'), where('property', '==', profile.property), limit(120))
        );
        rows = snap.docs.map((d) => d.data() as Finding);
        rows.sort((a, b) => {
          const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return bt - at;
        });

        if (range.isRecentMode) {
          rows = rows.slice(0, 30);
        } else {
          const fromMs = range.fromDate ? new Date(`${range.fromDate}T00:00:00`).getTime() : null;
          const toMs = range.toDate ? new Date(`${range.toDate}T23:59:59`).getTime() : null;
          rows = rows.filter((f) => {
            const dt = toDateValue(f.createdAt);
            if (!dt) return false;
            const ms = dt.getTime();
            if (fromMs !== null && ms < fromMs) return false;
            if (toMs !== null && ms > toMs) return false;
            return true;
          });
        }
      }

      setFindings(rows);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'findings');
    } finally {
      setFindingsLoading(false);
    }
  }, [authReady, firebaseUser, isApproved, canAccessAllProperties, profile, dateSlicer]);

  const fetchDatasets = useCallback(async () => {
    if (!authReady || !firebaseUser || !isApproved || !isAdmin) {
      setDatasets([]);
      setDatasetsLoading(false);
      return;
    }
    setDatasetsLoading(true);
    try {
      const q = query(collection(db, 'mis_datasets'), orderBy('createdAt', 'desc'), limit(30));
      const snap = await getDocs(q);
      setDatasets(snap.docs.map((d) => d.data() as MisDataset));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'mis_datasets');
    } finally {
      setDatasetsLoading(false);
    }
  }, [authReady, firebaseUser, isApproved, isAdmin]);

  const fetchUsers = useCallback(async () => {
    if (!authReady || !firebaseUser || !isApproved || !isAdmin) {
      setUsers([]);
      setUsersLoading(false);
      return;
    }
    setUsersLoading(true);
    try {
      const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(150));
      const snap = await getDocs(q);
      setUsers(snap.docs.map((d) => d.data() as UserProfile));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    } finally {
      setUsersLoading(false);
    }
  }, [authReady, firebaseUser, isApproved, isAdmin]);

  const fetchDriveConfig = useCallback(async () => {
    if (!authReady || !firebaseUser || !isApproved) return;
    try {
      const snap = await getDoc(doc(db, 'config', 'drive'));
      if (snap.exists()) {
        setDriveConfig(snap.data() as DriveConfig);
      } else {
        setDriveConfig(null);
      }
    } catch {
      setDriveConfig(null);
    }
  }, [authReady, firebaseUser, isApproved]);

  useEffect(() => {
    if (!authReady || !firebaseUser || !isApproved) return;
    void fetchFindings();
    void fetchDriveConfig();
    if (isAdmin) {
      void fetchDatasets();
      void fetchUsers();
    } else if (activeTab === 'mis' || activeTab === 'admin') {
      setActiveTab('dashboard');
    }
  }, [authReady, firebaseUser, isApproved, isAdmin, activeTab, fetchFindings, fetchDatasets, fetchDriveConfig, fetchUsers]);

  const handleSelectTab = (tab: WorkspaceTab) => {
    if (!isAdmin && (tab === 'mis' || tab === 'admin')) return;
    setActiveTab(tab);
  };

  const pendingUsersCount = users.filter((u) => u.status === 'pending').length;
  const activeFindingsCount = findings.filter((f) => f.status !== 'Closed').length;
  const closedFindingsCount = findings.filter((f) => f.status === 'Closed').length;

  return (
    <WorkspaceShell
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      pendingUsersCount={pendingUsersCount}
      activeFindingsCount={activeFindingsCount}
      closedFindingsCount={closedFindingsCount}
    >
      {activeTab === 'dashboard' && (
        <ExecutiveDashboardView
          findings={findings}
          users={users}
          driveConfig={driveConfig}
          loading={findingsLoading}
          dateSlicer={dateSlicer}
          onDateSlicerChange={setDateSlicer}
          onRefresh={() => {
            void fetchFindings();
            if (isAdmin) void fetchUsers();
          }}
          onNavigateTab={handleSelectTab}
        />
      )}

      {activeTab === 'registry' && (
        <FindingsRegistryView
          mode="active"
          findings={findings}
          driveConfig={driveConfig}
          loading={findingsLoading}
          dateSlicer={dateSlicer}
          onDateSlicerChange={setDateSlicer}
          onRefresh={() => void fetchFindings()}
          onSwitchModeTab={handleSelectTab}
        />
      )}

      {activeTab === 'closed' && (
        <FindingsRegistryView
          mode="closed"
          findings={findings}
          driveConfig={driveConfig}
          loading={findingsLoading}
          dateSlicer={dateSlicer}
          onDateSlicerChange={setDateSlicer}
          onRefresh={() => void fetchFindings()}
          onSwitchModeTab={handleSelectTab}
        />
      )}

      {isAdmin && activeTab === 'mis' && (
        <AiMisModuleView
          datasets={datasets}
          loading={datasetsLoading}
          onRefresh={() => void fetchDatasets()}
        />
      )}

      {isAdmin && activeTab === 'admin' && (
        <AdminUsersPanel
          users={users}
          driveConfig={driveConfig}
          loading={usersLoading}
          onRefresh={() => {
            void fetchUsers();
            void fetchDriveConfig();
          }}
        />
      )}
    </WorkspaceShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AuthGate>
          <WorkspaceContent />
        </AuthGate>
      </AuthProvider>
    </ErrorBoundary>
  );
}
