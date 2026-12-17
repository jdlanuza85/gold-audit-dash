import React, { useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  Archive,
  Sparkles,
  Users,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { WorkspaceTab } from '../types';

interface WorkspaceShellProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  pendingUsersCount: number;
  activeFindingsCount: number;
  closedFindingsCount: number;
  children: React.ReactNode;
}

const TAB_META: Record<
  WorkspaceTab,
  { label: string; breadcrumb: string; icon: React.ComponentType<{ className?: string }> }
> = {
  dashboard: {
    label: 'Gold Audit Dashboard',
    breadcrumb: 'Workspace / Gold Audit Dashboard',
    icon: BarChart3,
  },
  registry: {
    label: 'Active Findings',
    breadcrumb: 'Workspace / Active Findings Registry',
    icon: ClipboardList,
  },
  closed: {
    label: 'Closed Findings',
    breadcrumb: 'Workspace / Closed Findings Archive',
    icon: Archive,
  },
  mis: {
    label: 'AI Forms MIS',
    breadcrumb: 'Workspace / AI Forms MIS',
    icon: Sparkles,
  },
  admin: {
    label: 'User Access & Drive',
    breadcrumb: 'Administration / Users, Properties & Drive',
    icon: Users,
  },
};

export function WorkspaceShell({
  activeTab,
  onSelectTab,
  pendingUsersCount,
  activeFindingsCount,
  closedFindingsCount,
  children,
}: WorkspaceShellProps) {
  const { profile, isAdmin, isSuperAdmin, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: WorkspaceTab[] = isAdmin
    ? ['dashboard', 'registry', 'closed', 'mis', 'admin']
    : ['dashboard', 'registry', 'closed'];

  const roleLabel = isSuperAdmin
    ? 'Super Admin'
    : isAdmin
      ? 'Administrator'
      : 'Approved User';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
          <span className="font-display text-sm font-bold tracking-tight text-slate-950 whitespace-nowrap truncate">
            Operations Excellence Audit
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((tab) => {
            const meta = TAB_META[tab];
            const Icon = meta.icon;
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => onSelectTab(tab)}
                className={`btn-dynamic w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                  active
                    ? 'bg-slate-950 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{meta.label}</span>
                </span>
                {tab === 'registry' && activeFindingsCount > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'text-blue-300' : 'text-blue-700'
                    }`}
                  >
                    {activeFindingsCount}
                  </span>
                )}
                {tab === 'closed' && closedFindingsCount > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'text-emerald-300' : 'text-emerald-700'
                    }`}
                  >
                    {closedFindingsCount}
                  </span>
                )}
                {tab === 'admin' && pendingUsersCount > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] font-semibold ${
                      active ? 'text-blue-300' : 'text-blue-700'
                    }`}
                  >
                    {pendingUsersCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {profile?.photoURL ? (
              <img
                src={profile.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-800 flex items-center justify-center text-xs font-semibold shrink-0">
                {(profile?.displayName || 'U').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-950 truncate">
                {profile?.displayName || 'User'}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {profile?.userType || roleLabel}
              </p>
              <p className="text-[11px] text-emerald-700 font-medium truncate">
                {profile?.property || 'Operations'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            className="btn-dynamic w-full flex items-center justify-center gap-2 px-3 py-2 border border-slate-200 bg-white text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-950/40 flex">
          <div className="w-64 bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-slate-950 truncate">Operations Excellence Audit</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((tab) => {
                const meta = TAB_META[tab];
                const Icon = meta.icon;
                const active = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      onSelectTab(tab);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium rounded-lg ${
                      active ? 'bg-slate-950 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={logout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 border border-slate-200 text-xs font-medium rounded-lg text-slate-700"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 text-slate-600 hover:text-slate-950 rounded-md border border-slate-200"
                aria-label="Open menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <span className="text-xs font-medium text-slate-600 truncate">
                {TAB_META[activeTab].breadcrumb}
              </span>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
              <span className="hidden md:inline text-emerald-800 font-medium truncate max-w-[180px]">
                {profile?.property}
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">|</span>
              <span className="font-medium text-slate-950 whitespace-nowrap">{roleLabel}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        <footer className="border-t border-slate-200 bg-white px-4 sm:px-6 lg:px-8 py-4 mt-8">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-800">
              CONFIDENTIAL · Data Privacy &amp; Access Notification
            </span>
            <span>
              Strictly for authorized property and head office personnel. Unauthorized sharing, extraction, or modification of audit findings, evidence photos, or property scorecards is prohibited.
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
