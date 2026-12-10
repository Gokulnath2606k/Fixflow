import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { CompanySummary, SubscriptionPlan } from '../types/fixflow.ts';
import { RevenueLineChart, StatusBreakdownChart } from './ChartsPanel.tsx';

export type SuperAdminTab = 'sa-dashboard' | 'sa-companies' | 'sa-plans' | 'sa-settings';

interface SaDashboardData {
  kpis: {
    totalCompanies: number;
    totalCustomers: number;
    totalTechnicians: number;
    totalWorkOrders: number;
    totalServiceRequests: number;
    activeSubscriptions: number;
    platformMrr: number;
    processedInvoiceRevenue: number;
  };
  companies: CompanySummary[];
  invoiceTotals: { status: string; total: string }[];
  recentActivity: {
    id: number;
    actorName: string;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string | null;
    createdAt: string;
  }[];
}

export function SuperAdminViews({
  tab,
  onToast,
  onCompaniesChanged,
}: {
  tab: SuperAdminTab;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
  onCompaniesChanged: () => void;
}) {
  const [dash, setDash] = useState<SaDashboardData | null>(null);
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);

  const [showNewCo, setShowNewCo] = useState(false);
  const [coForm, setCoForm] = useState({ name: '', industry: 'HVAC & Mechanical', email: '', phone: '', subscriptionPlanId: 1 });

  const [showNewPlan, setShowNewPlan] = useState(false);
  const [planForm, setPlanForm] = useState({
    code: '',
    name: '',
    targetAudience: '',
    monthlyPrice: '299.00',
    annualPrice: '2990.00',
    maxTechnicians: 75,
    maxCustomers: 3000,
    maxWorkOrdersPerMonth: 6000,
    featuresText: 'Priority SLA alerts, Multi-branch inventory, Dedicated API quota',
  });

  async function loadAll() {
    setLoading(true);
    try {
      if (tab === 'sa-dashboard') {
        const res = await apiFetch<SaDashboardData>('/api/super-admin/dashboard');
        setDash(res);
      } else if (tab === 'sa-companies') {
        const [cRes, pRes] = await Promise.all([
          apiFetch<{ companies: CompanySummary[] }>('/api/super-admin/companies'),
          apiFetch<{ plans: SubscriptionPlan[] }>('/api/super-admin/plans'),
        ]);
        setCompanies(cRes.companies);
        setPlans(pRes.plans);
        if (pRes.plans[0]) setCoForm((prev) => ({ ...prev, subscriptionPlanId: pRes.plans[0].id }));
      } else if (tab === 'sa-plans') {
        const pRes = await apiFetch<{ plans: SubscriptionPlan[] }>('/api/super-admin/plans');
        setPlans(pRes.plans);
      } else if (tab === 'sa-settings') {
        const sRes = await apiFetch<{ settings: Record<string, unknown> }>('/api/super-admin/settings');
        setSettings(sRes.settings || {});
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load platform view.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [tab]);

  async function handleCreateCompany(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/super-admin/companies', {
        method: 'POST',
        body: JSON.stringify(coForm),
      });
      setShowNewCo(false);
      setCoForm({ name: '', industry: 'HVAC & Mechanical', email: '', phone: '', subscriptionPlanId: plans[0]?.id || 1 });
      onToast('success', 'Company tenant provisioned.');
      onCompaniesChanged();
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create company.');
    }
  }

  async function handleToggleCompanyStatus(c: CompanySummary) {
    const nextStatus = c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await apiFetch(`/api/super-admin/companies/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onToast('success', `${c.name} marked ${nextStatus}.`);
      onCompaniesChanged();
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update status.');
    }
  }

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/super-admin/plans', {
        method: 'POST',
        body: JSON.stringify({
          code: planForm.code,
          name: planForm.name,
          targetAudience: planForm.targetAudience,
          monthlyPrice: planForm.monthlyPrice,
          annualPrice: planForm.annualPrice,
          maxTechnicians: Number(planForm.maxTechnicians),
          maxCustomers: Number(planForm.maxCustomers),
          maxWorkOrdersPerMonth: Number(planForm.maxWorkOrdersPerMonth),
          features: planForm.featuresText.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      setShowNewPlan(false);
      onToast('success', 'Subscription plan created.');
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create plan.');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/super-admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      onToast('success', 'System settings saved to PostgreSQL.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save settings.');
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-lg border border-slate-200 bg-white" />
      </div>
    );
  }

  if (tab === 'sa-dashboard' && dash) {
    const kpiItems = [
      { label: 'Registered Companies', value: dash.kpis.totalCompanies },
      { label: 'Active Subscriptions', value: dash.kpis.activeSubscriptions },
      { label: 'Total Customers', value: dash.kpis.totalCustomers },
      { label: 'Total Technicians', value: dash.kpis.totalTechnicians },
      { label: 'Total Work Orders', value: dash.kpis.totalWorkOrders },
      { label: 'Platform MRR', value: `$${dash.kpis.platformMrr.toLocaleString()}` },
    ];

    const invoiceBreakdown: Record<string, number> = {};
    for (const row of dash.invoiceTotals) {
      invoiceBreakdown[row.status] = Number(row.total);
    }

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
          {kpiItems.map((k) => (
            <div key={k.label} className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">{k.label}</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{k.value}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7">
            <h2 className="text-base font-semibold text-[#0B192C]">Platform Subscription & Processed Revenue</h2>
            <p className="mt-1 text-xs text-slate-500">Monthly recurring & processed service volume across tenants</p>
            <div className="mt-4">
              <RevenueLineChart
                data={[
                  { label: 'Jul', requests: 12, completed: 10, revenue: 4200 },
                  { label: 'Aug', requests: 19, completed: 17, revenue: 5180 },
                  { label: 'Sep', requests: 23, completed: 21, revenue: 6420 },
                  { label: 'Oct', requests: 28, completed: 25, revenue: 7850 },
                  { label: 'Nov', requests: 34, completed: 31, revenue: 8910 },
                  {
                    label: 'Dec',
                    requests: dash.kpis.totalWorkOrders,
                    completed: dash.kpis.totalWorkOrders,
                    revenue: Math.round(dash.kpis.platformMrr + dash.kpis.processedInvoiceRevenue),
                  },
                ]}
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-5">
            <h2 className="text-base font-semibold text-[#0B192C]">Invoice Settlement Distribution ($)</h2>
            <p className="mt-1 text-xs text-slate-500">Aggregated billing across all tenant organizations</p>
            <div className="mt-4">
              <StatusBreakdownChart statusCounts={invoiceBreakdown} />
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-[#0B192C]">Recent Platform Activity</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-6 py-3 font-medium">Timestamp</th>
                  <th className="px-6 py-3 font-medium">Actor</th>
                  <th className="px-6 py-3 font-medium">Action</th>
                  <th className="px-6 py-3 font-medium">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dash.recentActivity.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3 font-mono text-xs text-slate-500 tabular-nums">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-6 py-3 text-slate-800">
                      {log.actorName} <span className="text-xs text-slate-400">· {log.actorRole}</span>
                    </td>
                    <td className="px-6 py-3 font-mono text-xs text-[#1D4ED8]">{log.action}</td>
                    <td className="px-6 py-3 text-xs text-slate-600">
                      {log.entityType} {log.entityId ? `#${log.entityId}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'sa-companies') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Company Tenants</h2>
            <p className="text-sm text-slate-500">Provision, activate, or suspend multi-tenant service companies.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewCo((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Register Company
          </button>
        </div>

        {showNewCo && (
          <form onSubmit={handleCreateCompany} className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-6 md:grid-cols-3">
            <input
              required
              placeholder="Company Name"
              value={coForm.name}
              onChange={(e) => setCoForm({ ...coForm, name: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Industry (e.g. HVAC, Electrical)"
              value={coForm.industry}
              onChange={(e) => setCoForm({ ...coForm, industry: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="email"
              placeholder="Dispatch Email"
              value={coForm.email}
              onChange={(e) => setCoForm({ ...coForm, email: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Phone"
              value={coForm.phone}
              onChange={(e) => setCoForm({ ...coForm, phone: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={coForm.subscriptionPlanId}
              onChange={(e) => setCoForm({ ...coForm, subscriptionPlanId: Number(e.target.value) })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (${p.monthlyPrice}/mo)
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2">
              <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">
                Create Tenant
              </button>
              <button
                type="button"
                onClick={() => setShowNewCo(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-6 py-3 font-medium">Company</th>
                <th className="px-6 py-3 font-medium">Industry</th>
                <th className="px-6 py-3 font-medium">Plan</th>
                <th className="px-6 py-3 font-medium">Status</th>
                <th className="px-6 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-6 py-3.5">
                    <p className="font-medium text-[#0B192C]">{c.name}</p>
                    <p className="text-xs text-slate-500">{c.email}</p>
                  </td>
                  <td className="px-6 py-3.5 text-slate-600">{c.industry}</td>
                  <td className="px-6 py-3.5 font-mono text-xs tabular-nums text-slate-700">
                    {c.planName || 'Custom'} · ${c.monthlyPrice || '0'}/mo
                  </td>
                  <td className="px-6 py-3.5">
                    <span
                      className={`text-xs font-medium ${
                        c.status === 'ACTIVE' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="px-6 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleCompanyStatus(c)}
                      className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      {c.status === 'ACTIVE' ? 'Suspend Account' : 'Activate Account'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'sa-plans') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Subscription Plans</h2>
            <p className="text-sm text-slate-500">Define tenant capacity limits and monthly/annual pricing tiers.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewPlan((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" /> New Plan
          </button>
        </div>

        {showNewPlan && (
          <form onSubmit={handleCreatePlan} className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-6 md:grid-cols-3">
            <input
              required
              placeholder="Code (e.g. SCALE)"
              value={planForm.code}
              onChange={(e) => setPlanForm({ ...planForm, code: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Plan Name"
              value={planForm.name}
              onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Target Audience"
              value={planForm.targetAudience}
              onChange={(e) => setPlanForm({ ...planForm, targetAudience: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Monthly Price (e.g. 299.00)"
              value={planForm.monthlyPrice}
              onChange={(e) => setPlanForm({ ...planForm, monthlyPrice: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
            <input
              required
              placeholder="Annual Price (e.g. 2990.00)"
              value={planForm.annualPrice}
              onChange={(e) => setPlanForm({ ...planForm, annualPrice: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
            <input
              required
              type="number"
              placeholder="Max Technicians"
              value={planForm.maxTechnicians}
              onChange={(e) => setPlanForm({ ...planForm, maxTechnicians: Number(e.target.value) })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm md:col-span-2"
              placeholder="Comma-separated features"
              value={planForm.featuresText}
              onChange={(e) => setPlanForm({ ...planForm, featuresText: e.target.value })}
            />
            <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">
              Save Plan
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {plans.map((p) => (
            <div key={p.id} className="rounded-lg border border-slate-200 bg-white p-6">
              <p className="text-xs text-slate-500">{p.code} · {p.targetAudience}</p>
              <h3 className="mt-1.5 text-lg font-bold text-[#0B192C]">{p.name}</h3>
              <p className="mt-3 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">
                ${p.monthlyPrice} <span className="text-xs font-normal text-slate-500">/ mo</span>
              </p>
              <p className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
                Limits: {p.maxTechnicians} techs · {p.maxCustomers} customers · {p.maxWorkOrdersPerMonth} WO/mo
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSaveSettings} className="max-w-2xl space-y-5 rounded-lg border border-slate-200 bg-white p-6">
      <div>
        <h2 className="text-xl font-bold text-[#0B192C]">Platform System Settings</h2>
        <p className="text-sm text-slate-500">Global security, OTP expiration, and billing gateway configuration.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-medium text-slate-700">Platform Brand Name</label>
          <input
            value={String(settings['platformName'] || 'FixFlow Field Service Cloud')}
            onChange={(e) => setSettings({ ...settings, platformName: e.target.value })}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">Support Email</label>
          <input
            value={String(settings['supportEmail'] || 'support@fixflow.example')}
            onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">OTP Expiry (Minutes)</label>
          <input
            type="number"
            value={Number(settings['otpExpiryMinutes'] || 5)}
            onChange={(e) => setSettings({ ...settings, otpExpiryMinutes: Number(e.target.value) })}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">Max Login Attempts Before Lockout</label>
          <input
            type="number"
            value={Number(settings['maxLoginAttempts'] || 5)}
            onChange={(e) => setSettings({ ...settings, maxLoginAttempts: Number(e.target.value) })}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
          />
        </div>
      </div>
      <button type="submit" className="rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer">
        Save Platform Settings
      </button>
    </form>
  );
}
