import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Layers,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Settings,
  Star,
  User,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  apiFetch,
  getMemorySessionToken,
  setMemorySessionToken,
  setSuperAdminPreview,
} from './lib/api.ts';
import { auth, logOutFirebase } from './lib/firebase.ts';
import type { AppRole, AuthUser, CompanySummary, ToastMessage } from './types/fixflow.ts';
import { PublicSite, type PublicPage } from './components/PublicSite.tsx';
import { SuperAdminViews, type SuperAdminTab } from './components/SuperAdminViews.tsx';
import { OperationsViews, type OpsTab } from './components/OperationsViews.tsx';
import { FinanceAndSchedulingViews, type FinanceTab } from './components/FinanceAndSchedulingViews.tsx';

type WorkspaceTab = SuperAdminTab | OpsTab | FinanceTab;

interface NavItem {
  id: WorkspaceTab;
  label: string;
  icon: typeof LayoutDashboard;
}

const ROLE_NAV: Record<AppRole, NavItem[]> = {
  SUPER_ADMIN: [
    { id: 'sa-dashboard', label: 'Platform Overview', icon: LayoutDashboard },
    { id: 'sa-companies', label: 'Companies', icon: Building2 },
    { id: 'sa-plans', label: 'Subscriptions', icon: Layers },
    { id: 'activity-logs', label: 'Audit Logs', icon: Activity },
    { id: 'sa-settings', label: 'System Settings', icon: Settings },
  ],
  COMPANY_ADMIN: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'requests', label: 'Service Requests', icon: ClipboardList },
    { id: 'work-orders', label: 'Work Orders', icon: Wrench },
    { id: 'dispatch-map', label: 'Dispatch Map', icon: MapPin },
    { id: 'customers', label: 'Customers & Assets', icon: Users },
    { id: 'technicians', label: 'Technicians', icon: User },
    { id: 'categories', label: 'Service Categories', icon: Layers },
    { id: 'maintenance', label: 'Maintenance Plans', icon: CalendarClock },
    { id: 'inventory', label: 'Inventory & Parts', icon: Package },
    { id: 'quotations', label: 'Quotations', icon: FileSpreadsheet },
    { id: 'invoices', label: 'Invoices', icon: FileText },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'feedback', label: 'Customer Feedback', icon: Star },
    { id: 'reports', label: 'Reports & Export', icon: BarChart3 },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'activity-logs', label: 'Activity Logs', icon: Activity },
    { id: 'company-settings', label: 'Company Settings', icon: Settings },
  ],
  TECHNICIAN: [
    { id: 'dashboard', label: 'Technician Home', icon: LayoutDashboard },
    { id: 'work-orders', label: 'My Assigned Jobs', icon: Wrench },
    { id: 'dispatch-map', label: 'Job Locations Map', icon: MapPin },
    { id: 'inventory', label: 'Spare Parts Lookup', icon: Package },
    { id: 'maintenance', label: 'Scheduled Visits', icon: CalendarClock },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'profile', label: 'My Profile', icon: User },
  ],
  CUSTOMER: [
    { id: 'dashboard', label: 'Customer Home', icon: LayoutDashboard },
    { id: 'requests', label: 'My Service Requests', icon: ClipboardList },
    { id: 'work-orders', label: 'Track Service & Reports', icon: Wrench },
    { id: 'quotations', label: 'Approve Quotations', icon: FileSpreadsheet },
    { id: 'invoices', label: 'My Invoices', icon: FileText },
    { id: 'payments', label: 'Payment History', icon: CreditCard },
    { id: 'feedback', label: 'Rate Service', icon: Star },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'profile', label: 'My Profile', icon: User },
  ],
};

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [publicPage, setPublicPage] = useState<PublicPage>('landing');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [activeCompany, setActiveCompany] = useState<CompanySummary | null>(null);
  const [allCompanies, setAllCompanies] = useState<CompanySummary[]>([]);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-2), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadSessionProfile = useCallback(async () => {
    try {
      const data = await apiFetch<{
        user: AuthUser;
        company: CompanySummary | null;
        companies: CompanySummary[];
      }>('/api/auth/me');
      setAuthUser(data.user);
      setActiveCompany(data.company);
      setAllCompanies(data.companies || []);
      const defaultTab = data.user.effectiveRole === 'SUPER_ADMIN' ? 'sa-dashboard' : 'dashboard';
      setActiveTab((prev) => {
        const allowed = ROLE_NAV[data.user.effectiveRole].map((n) => n.id);
        return allowed.includes(prev) ? prev : defaultTab;
      });
    } catch {
      setAuthUser(null);
      setActiveCompany(null);
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser || getMemorySessionToken()) {
        void loadSessionProfile();
      } else {
        setAuthUser(null);
        setInitializing(false);
      }
    });
    return () => unsub();
  }, [loadSessionProfile]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout audit failure
    }
    setMemorySessionToken(null);
    setSuperAdminPreview(null, null);
    await logOutFirebase().catch(() => {});
    setAuthUser(null);
    setActiveCompany(null);
    setPublicPage('landing');
    pushToast('info', 'Signed out cleanly.');
  }

  async function handleRoleSwitch(nextRole: AppRole, nextCompanyId?: number | null) {
    if (!authUser || authUser.primaryRole !== 'SUPER_ADMIN') return;
    const companyTarget =
      nextRole === 'SUPER_ADMIN'
        ? null
        : nextCompanyId ?? activeCompany?.id ?? allCompanies[0]?.id ?? null;
    setSuperAdminPreview(nextRole === 'SUPER_ADMIN' ? null : nextRole, companyTarget);
    await loadSessionProfile();
    setActiveTab(nextRole === 'SUPER_ADMIN' ? 'sa-dashboard' : 'dashboard');
  }

  const toastPortal = (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`rounded-lg border px-4 py-3 text-xs font-medium shadow-md ${
            t.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : t.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-slate-200 bg-white text-slate-800'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm text-slate-500">
        Loading FixFlow workspace...
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <PublicSite
          page={publicPage}
          setPage={setPublicPage}
          onAuthenticated={loadSessionProfile}
          onToast={pushToast}
        />
        {toastPortal}
      </>
    );
  }

  const navItems = ROLE_NAV[authUser.effectiveRole];
  const currentNavLabel = navItems.find((n) => n.id === activeTab)?.label || 'Workspace';
  const companyKey = `${authUser.effectiveRole}-${authUser.effectiveCompanyId ?? 'platform'}`;

  const isSuperAdminTab = activeTab.startsWith('sa-');
  const isOpsTab: boolean = [
    'dashboard',
    'requests',
    'work-orders',
    'dispatch-map',
    'customers',
    'technicians',
    'categories',
  ].includes(activeTab);

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Architectural Navy Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[256px] flex-col bg-[#0B192C] text-slate-200 transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <span className="text-lg font-bold tracking-tight text-white">FixFlow</span>
            <p className="mt-0.5 text-[11px] text-slate-400 truncate max-w-[175px]">
              {activeCompany ? activeCompany.name : 'Platform Administration'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="text-slate-400 hover:text-white lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1D4ED8] text-white'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 text-xs">
          <p className="font-medium text-white truncate">{authUser.fullName}</p>
          <p className="text-[11px] text-slate-400 truncate">{authUser.effectiveRole.replace(/_/g, ' ')}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md border border-slate-200 p-1.5 text-slate-600 lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-sm text-slate-500">
              <span className="font-medium text-[#0B192C]">
                {activeCompany ? activeCompany.name : 'FixFlow Platform'}
              </span>
              <span className="mx-2 text-slate-300">/</span>
              <span>{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Super Admin Role & Tenant Switcher */}
            {authUser.primaryRole === 'SUPER_ADMIN' && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Workspace Role View"
                  value={authUser.effectiveRole}
                  onChange={(e) => void handleRoleSwitch(e.target.value as AppRole)}
                  className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-[#0B192C]"
                >
                  <option value="SUPER_ADMIN">Super Admin Portal</option>
                  <option value="COMPANY_ADMIN">Company Admin Portal</option>
                  <option value="TECHNICIAN">Technician Portal</option>
                  <option value="CUSTOMER">Customer Portal</option>
                </select>
                {authUser.effectiveRole !== 'SUPER_ADMIN' && allCompanies.length > 0 && (
                  <select
                    aria-label="Company Tenant"
                    value={activeCompany?.id ?? allCompanies[0].id}
                    onChange={(e) =>
                      void handleRoleSwitch(authUser.effectiveRole, Number(e.target.value))
                    }
                    className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-[#0B192C]"
                  >
                    {allCompanies.map((co) => (
                      <option key={co.id} value={co.id}>
                        Tenant: {co.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {authUser.fullName}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {isSuperAdminTab && authUser.effectiveRole === 'SUPER_ADMIN' ? (
            <SuperAdminViews
              tab={activeTab as SuperAdminTab}
              onToast={pushToast}
              onCompaniesChanged={() => void loadSessionProfile()}
            />
          ) : isOpsTab ? (
            <OperationsViews
              tab={activeTab as OpsTab}
              role={authUser.effectiveRole}
              companyKey={companyKey}
              onNavigate={(next) => setActiveTab(next as WorkspaceTab)}
              onToast={pushToast}
            />
          ) : (
            <FinanceAndSchedulingViews
              tab={activeTab as FinanceTab}
              role={authUser.effectiveRole}
              user={authUser}
              companyKey={companyKey}
              onToast={pushToast}
              onProfileUpdated={() => void loadSessionProfile()}
            />
          )}
        </main>
      </div>

      {toastPortal}
    </div>
  );
}
