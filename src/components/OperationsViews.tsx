import { useEffect, useState } from 'react';
import { Download, Plus, Search, Upload } from 'lucide-react';
import { apiFetch, downloadServiceReportPdf } from '../lib/api.ts';
import type { AppRole } from '../types/fixflow.ts';
import { OperationsTrendChart, RevenueLineChart, StatusBreakdownChart } from './ChartsPanel.tsx';
import { DispatchMap, type DispatchJobPin, type DispatchTechPin } from './DispatchMap.tsx';

export type OpsTab =
  | 'dashboard'
  | 'requests'
  | 'work-orders'
  | 'dispatch-map'
  | 'customers'
  | 'technicians'
  | 'categories';

function statusTextClass(status: string): string {
  if (['COMPLETED', 'APPROVED_BY_MANAGER', 'APPROVED', 'AVAILABLE', 'OPERATIONAL', 'PAID'].includes(status)) {
    return 'text-emerald-700';
  }
  if (['EMERGENCY', 'CANCELLED', 'OVERDUE', 'REJECTED'].includes(status)) {
    return 'text-red-700';
  }
  if (['WAITING_FOR_PARTS', 'HIGH', 'UNDER_REVIEW', 'PENDING'].includes(status)) {
    return 'text-amber-700';
  }
  return 'text-[#1D4ED8]';
}

export function OperationsViews({
  tab,
  role,
  companyKey,
  onNavigate,
  onToast,
}: {
  tab: OpsTab;
  role: AppRole;
  companyKey: string;
  onNavigate: (nextTab: string) => void;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [dash, setDash] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [workOrders, setWorkOrders] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [technicians, setTechnicians] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [parts, setParts] = useState<any[]>([]);
  const [mapData, setMapData] = useState<{ jobs: DispatchJobPin[]; technicians: DispatchTechPin[] }>({
    jobs: [],
    technicians: [],
  });
  const [selectedMapJobId, setSelectedMapJobId] = useState<number | null>(null);

  // Filters & active detail states
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedWoId, setSelectedWoId] = useState<number | null>(null);

  // Forms
  const [showNewSr, setShowNewSr] = useState(false);
  const [srForm, setSrForm] = useState({
    customerId: '',
    categoryId: '',
    title: '',
    description: '',
    priority: 'MEDIUM',
    serviceLocationText: '',
    preferredDate: new Date(Date.now() + 86400_000).toISOString().slice(0, 16),
    imageDataUrl: '',
    imageFileName: '',
  });

  const [assigningSr, setAssigningSr] = useState<any | null>(null);
  const [woCreateForm, setWoCreateForm] = useState({
    technicianId: '',
    scheduledStart: new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 16),
    tasksText: 'Inspect reported fault, Verify electrical/pressure telemetry, Test full operation',
    serviceNotes: '',
  });

  const [showNewCust, setShowNewCust] = useState(false);
  const [custForm, setCustForm] = useState({
    contactName: '',
    organizationName: '',
    accountType: 'COMMERCIAL',
    email: '',
    phone: '',
    streetLine1: '',
    city: 'San Francisco',
    state: 'CA',
    postalCode: '94105',
  });
  const [assetCustomerId, setAssetCustomerId] = useState<number | null>(null);
  const [assetForm, setAssetForm] = useState({ name: '', manufacturer: '', modelNumber: '', serialNumber: '' });

  const [showNewTech, setShowNewTech] = useState(false);
  const [techForm, setTechForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    skillsText: 'Commercial HVAC, Chiller Plants',
    certifications: 'EPA Universal',
    hourlyRate: '125.00',
  });

  const [showNewCat, setShowNewCat] = useState(false);
  const [catForm, setCatForm] = useState({ name: '', code: '', description: '', defaultHourlyRate: '120.00', slaHours: 12 });

  // Work order execution sub-forms
  const [partUsage, setPartUsage] = useState({ sparePartId: '', quantity: 1 });
  const [completionForm, setCompletionForm] = useState({
    diagnosisSummary: '',
    workPerformed: '',
    recommendations: '',
    customerSignOffName: '',
    labourHours: '2.00',
  });
  const [woNoteDraft, setWoNoteDraft] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  async function loadTab() {
    setLoading(true);
    try {
      if (tab === 'dashboard') {
        const d = await apiFetch('/api/dashboard');
        setDash(d);
      } else if (tab === 'requests') {
        const [srRes, catRes, techRes, custRes] = await Promise.all([
          apiFetch<{ serviceRequests: any[] }>('/api/service-requests'),
          apiFetch<{ categories: any[] }>('/api/categories'),
          apiFetch<{ technicians: any[] }>('/api/technicians'),
          role === 'CUSTOMER'
            ? Promise.resolve({ customers: [] })
            : apiFetch<{ customers: any[] }>('/api/customers'),
        ]);
        setRequests(srRes.serviceRequests);
        setCategories(catRes.categories);
        setTechnicians(techRes.technicians);
        setCustomers(custRes.customers);
        if (catRes.categories[0]) {
          setSrForm((f) => ({ ...f, categoryId: f.categoryId || String(catRes.categories[0].id) }));
        }
        if (custRes.customers[0]) {
          setSrForm((f) => ({ ...f, customerId: f.customerId || String(custRes.customers[0].id) }));
        }
        if (techRes.technicians[0]) {
          setWoCreateForm((f) => ({ ...f, technicianId: f.technicianId || String(techRes.technicians[0].id) }));
        }
      } else if (tab === 'work-orders') {
        const [woRes, partsRes] = await Promise.all([
          apiFetch<{ workOrders: any[] }>('/api/work-orders'),
          apiFetch<{ parts: any[] }>('/api/inventory/parts'),
        ]);
        setWorkOrders(woRes.workOrders);
        setParts(partsRes.parts);
        if (partsRes.parts[0]) {
          setPartUsage((p) => ({ ...p, sparePartId: p.sparePartId || String(partsRes.parts[0].id) }));
        }
        if (woRes.workOrders[0] && !selectedWoId) {
          setSelectedWoId(woRes.workOrders[0].id);
        }
      } else if (tab === 'dispatch-map') {
        const m = await apiFetch<{ jobs: DispatchJobPin[]; technicians: DispatchTechPin[] }>('/api/dispatch-map');
        setMapData(m);
      } else if (tab === 'customers') {
        const c = await apiFetch<{ customers: any[] }>('/api/customers');
        setCustomers(c.customers);
      } else if (tab === 'technicians') {
        const t = await apiFetch<{ technicians: any[] }>('/api/technicians');
        setTechnicians(t.technicians);
      } else if (tab === 'categories') {
        const c = await apiFetch<{ categories: any[] }>('/api/categories');
        setCategories(c.categories);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load workspace data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTab();
  }, [tab, role, companyKey]);

  function handleFileToDataUrl(file: File | undefined, onLoaded: (dataUrl: string, fileName: string) => void) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onLoaded(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateSr(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/service-requests', {
        method: 'POST',
        body: JSON.stringify({
          customerId: srForm.customerId ? Number(srForm.customerId) : undefined,
          categoryId: Number(srForm.categoryId),
          title: srForm.title,
          description: srForm.description,
          priority: srForm.priority,
          serviceLocationText: srForm.serviceLocationText,
          preferredDate: srForm.preferredDate,
          imageDataUrl: srForm.imageDataUrl || undefined,
          imageFileName: srForm.imageFileName || undefined,
        }),
      });
      setShowNewSr(false);
      setSrForm((f) => ({ ...f, title: '', description: '', serviceLocationText: '', imageDataUrl: '', imageFileName: '' }));
      onToast('success', 'Service request submitted.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create service request.');
    }
  }

  async function handleUpdateSrStatus(id: number, status: string) {
    try {
      await apiFetch(`/api/service-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onToast('success', `Service request marked ${status.replace(/_/g, ' ')}.`);
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Status transition rejected.');
    }
  }

  async function handleCreateWorkOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!assigningSr) return;
    try {
      await apiFetch('/api/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          serviceRequestId: assigningSr.id,
          technicianId: Number(woCreateForm.technicianId),
          scheduledStart: woCreateForm.scheduledStart,
          tasks: woCreateForm.tasksText.split(',').map((t) => t.trim()).filter(Boolean),
          serviceNotes: woCreateForm.serviceNotes,
        }),
      });
      setAssigningSr(null);
      onToast('success', 'Work order created and technician assigned.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create work order.');
    }
  }

  async function handleWoDecision(woId: number, decision: 'ACCEPTED' | 'REJECTED') {
    try {
      await apiFetch(`/api/work-orders/${woId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision, rejectionReason: rejectReason || undefined }),
      });
      setRejectReason('');
      onToast('success', `Job assignment ${decision.toLowerCase()}.`);
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to respond to assignment.');
    }
  }

  async function handleWoStatus(woId: number, status: string) {
    try {
      await apiFetch(`/api/work-orders/${woId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, serviceNotes: woNoteDraft || undefined }),
      });
      setWoNoteDraft('');
      onToast('success', `Work order status updated to ${status.replace(/_/g, ' ')}.`);
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Status transition not allowed.');
    }
  }

  async function handleToggleTask(woId: number, taskId: number, isCompleted: boolean) {
    try {
      await apiFetch(`/api/work-orders/${woId}/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted }),
      });
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update task.');
    }
  }

  async function handleRecordUsedPart(woId: number, e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch(`/api/work-orders/${woId}/parts`, {
        method: 'POST',
        body: JSON.stringify({
          sparePartId: Number(partUsage.sparePartId),
          quantity: Number(partUsage.quantity),
        }),
      });
      onToast('success', 'Spare part consumption recorded and warehouse stock updated.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not record spare part.');
    }
  }

  async function handleUploadWoPhoto(woId: number, stage: 'BEFORE_SERVICE' | 'AFTER_SERVICE', file: File | undefined) {
    handleFileToDataUrl(file, async (dataUrl, fileName) => {
      try {
        await apiFetch(`/api/work-orders/${woId}/attachments`, {
          method: 'POST',
          body: JSON.stringify({ stage, fileName, dataUrl }),
        });
        onToast('success', `${stage.replace(/_/g, ' ')} photo uploaded.`);
        await loadTab();
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'Upload failed.');
      }
    });
  }

  async function handleSubmitCompletion(woId: number, e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch(`/api/work-orders/${woId}/complete`, {
        method: 'POST',
        body: JSON.stringify(completionForm),
      });
      setCompletionForm({
        diagnosisSummary: '',
        workPerformed: '',
        recommendations: '',
        customerSignOffName: '',
        labourHours: '2.00',
      });
      onToast('success', 'Completion report submitted. Ready for manager approval.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to submit report.');
    }
  }

  async function handleApproveCompletion(woId: number) {
    try {
      const res = await apiFetch<{ message: string }>(`/api/work-orders/${woId}/approve`, { method: 'POST' });
      onToast('success', res.message);
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to approve work order.');
    }
  }

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/customers', { method: 'POST', body: JSON.stringify(custForm) });
      setShowNewCust(false);
      onToast('success', 'Customer record created.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create customer.');
    }
  }

  async function handleAddAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!assetCustomerId) return;
    try {
      await apiFetch(`/api/customers/${assetCustomerId}/assets`, { method: 'POST', body: JSON.stringify(assetForm) });
      setAssetCustomerId(null);
      setAssetForm({ name: '', manufacturer: '', modelNumber: '', serialNumber: '' });
      onToast('success', 'Equipment asset registered.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to add asset.');
    }
  }

  async function handleCreateTech(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/technicians', {
        method: 'POST',
        body: JSON.stringify({
          fullName: techForm.fullName,
          email: techForm.email,
          phone: techForm.phone,
          password: techForm.password || undefined,
          skills: techForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
          certifications: techForm.certifications,
          hourlyRate: techForm.hourlyRate,
        }),
      });
      setShowNewTech(false);
      onToast('success', 'Technician onboarded.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create technician.');
    }
  }

  async function handleToggleTechStatus(id: number, availabilityStatus: string) {
    try {
      await apiFetch(`/api/technicians/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ availabilityStatus }),
      });
      onToast('success', 'Technician availability updated.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/categories', { method: 'POST', body: JSON.stringify(catForm) });
      setShowNewCat(false);
      setCatForm({ name: '', code: '', description: '', defaultHourlyRate: '120.00', slaHours: 12 });
      onToast('success', 'Service category created.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create category.');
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

  // ======================== ROLE DASHBOARD ========================
  if (tab === 'dashboard' && dash) {
    const k = dash.kpis;
    const cards =
      role === 'TECHNICIAN'
        ? [
            { label: 'Assigned Jobs', value: k.assignedJobs },
            { label: 'In Progress', value: k.inProgressJobs },
            { label: 'Completed Jobs', value: k.completedJobs },
            { label: 'Upcoming Preventive', value: k.upcomingMaintenance },
          ]
        : role === 'CUSTOMER'
          ? [
              { label: 'Total Requests', value: k.totalServiceRequests },
              { label: 'Active Requests', value: k.pendingRequests + k.inProgressJobs },
              { label: 'Completed Services', value: k.completedJobs },
              { label: 'Pending Quotations', value: k.pendingQuotations },
              { label: 'Open Invoices', value: k.unpaidInvoices },
            ]
          : [
              { label: 'Service Requests', value: k.totalServiceRequests },
              { label: 'Pending Review', value: k.pendingRequests },
              { label: 'Active Work Orders', value: k.assignedJobs + k.inProgressJobs },
              { label: 'Completed Jobs', value: k.completedJobs },
              { label: 'Available Techs', value: `${k.availableTechnicians}/${k.totalTechnicians}` },
              { label: 'Collected Revenue', value: `$${Number(k.monthlyRevenue).toLocaleString()}` },
              { label: 'Customer Rating', value: `${k.customerSatisfaction} / 5` },
              { label: 'Low Stock Alerts', value: k.lowStockCount },
            ];

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {cards.map((c) => (
            <div key={c.label} className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">{c.label}</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{c.value}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#0B192C]">Monthly Service Volume</h2>
                <p className="text-xs text-slate-500">Submitted requests vs completed work orders</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('requests')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                View all requests →
              </button>
            </div>
            <div className="mt-4">
              <OperationsTrendChart data={dash.monthlySeries || []} />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-5">
            <h2 className="text-base font-semibold text-[#0B192C]">Request Status Breakdown</h2>
            <p className="text-xs text-slate-500">Current distribution across operational stages</p>
            <div className="mt-4">
              <StatusBreakdownChart statusCounts={dash.statusCounts || {}} />
            </div>
          </div>
        </div>

        {role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN' ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-[#0B192C]">Monthly Collected Revenue Trend</h2>
            <p className="text-xs text-slate-500">Settled invoices over the past 6 months</p>
            <div className="mt-4">
              <RevenueLineChart data={dash.monthlySeries || []} />
            </div>
          </div>
        ) : null}

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-[#0B192C]">
              {role === 'TECHNICIAN' ? 'My Recent Assigned Work Orders' : 'Recent Service Requests'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate(role === 'TECHNICIAN' ? 'work-orders' : 'requests')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
            >
              Open queue →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-6 py-3 font-medium">Reference</th>
                  <th className="px-6 py-3 font-medium">Summary</th>
                  <th className="px-6 py-3 font-medium">Priority</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(role === 'TECHNICIAN' ? dash.recentWorkOrders : dash.recentRequests).map((item: any) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3 font-mono text-xs text-slate-700">
                      {item.workOrderNumber || item.requestCode}
                    </td>
                    <td className="px-6 py-3 text-slate-800">{item.title || item.serviceNotes || 'Field Work Order'}</td>
                    <td className={`px-6 py-3 text-xs font-medium ${statusTextClass(item.priority)}`}>
                      {item.priority}
                    </td>
                    <td className={`px-6 py-3 text-xs font-medium ${statusTextClass(item.status)}`}>
                      {item.status.replace(/_/g, ' ')}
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

  // ======================== SERVICE REQUESTS ========================
  if (tab === 'requests') {
    const filtered = requests.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (search && ![r.requestCode, r.title, r.customerName || '', r.organizationName || ''].join(' ').toLowerCase().includes(search.toLowerCase())) {
        return false;
      }
      return true;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">
              {role === 'CUSTOMER' ? 'My Service Requests' : 'Service Request Queue'}
            </h2>
            <p className="text-sm text-slate-500">
              Intake, review, approval, and work-order conversion with validated lifecycle transitions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewSr((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
          >
            <Plus className="h-4 w-4" /> New Service Request
          </button>
        </div>

        {showNewSr && (
          <form onSubmit={handleCreateSr} className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
            <h3 className="text-base font-semibold text-[#0B192C]">Create Service Request</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {role !== 'CUSTOMER' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">Customer</label>
                  <select
                    required
                    value={srForm.customerId}
                    onChange={(e) => setSrForm({ ...srForm, customerId: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.organizationName || c.contactName} ({c.customerCode})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700">Service Category</label>
                <select
                  required
                  value={srForm.categoryId}
                  onChange={(e) => setSrForm({ ...srForm, categoryId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name} (SLA {cat.slaHours}h)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Priority</label>
                <select
                  value={srForm.priority}
                  onChange={(e) => setSrForm({ ...srForm, priority: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="EMERGENCY">Emergency</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Problem Title</label>
                <input
                  required
                  value={srForm.title}
                  onChange={(e) => setSrForm({ ...srForm, title: e.target.value })}
                  placeholder="e.g. Rooftop AHU-02 Blower Belt Vibration"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Service Address / Site Location</label>
                <input
                  required
                  value={srForm.serviceLocationText}
                  onChange={(e) => setSrForm({ ...srForm, serviceLocationText: e.target.value })}
                  placeholder="525 Market St, Floor 28, San Francisco, CA"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Problem Description</label>
              <textarea
                required
                rows={3}
                value={srForm.description}
                onChange={(e) => setSrForm({ ...srForm, description: e.target.value })}
                placeholder="Describe symptoms, error codes, and site access instructions..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Preferred Service Date & Time</label>
                <input
                  type="datetime-local"
                  value={srForm.preferredDate}
                  onChange={(e) => setSrForm({ ...srForm, preferredDate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Problem Photo (Optional)</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    handleFileToDataUrl(e.target.files?.[0], (dataUrl, fileName) =>
                      setSrForm((f) => ({ ...f, imageDataUrl: dataUrl, imageFileName: fileName })),
                    )
                  }
                  className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">
                Submit Request
              </button>
              <button
                type="button"
                onClick={() => setShowNewSr(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Convert to Work Order Drawer/Form */}
        {assigningSr && (
          <form onSubmit={handleCreateWorkOrder} className="space-y-4 rounded-lg border border-[#1D4ED8] bg-white p-6">
            <h3 className="text-base font-semibold text-[#0B192C]">
              Create Work Order & Assign Technician · {assigningSr.requestCode}
            </h3>
            <p className="text-xs text-slate-600">{assigningSr.title} · {assigningSr.serviceLocationText}</p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Assign Technician</label>
                <select
                  required
                  value={woCreateForm.technicianId}
                  onChange={(e) => setWoCreateForm({ ...woCreateForm, technicianId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} ({t.availabilityStatus} · Rating {t.averageRating})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Scheduled Start</label>
                <input
                  type="datetime-local"
                  required
                  value={woCreateForm.scheduledStart}
                  onChange={(e) => setWoCreateForm({ ...woCreateForm, scheduledStart: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Checklist Tasks (comma-separated)</label>
              <input
                value={woCreateForm.tasksText}
                onChange={(e) => setWoCreateForm({ ...woCreateForm, tasksText: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-center gap-3">
              <button type="submit" className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer">
                Dispatch Work Order
              </button>
              <button
                type="button"
                onClick={() => setAssigningSr(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search request code, title, or customer..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Statuses</option>
            {['NEW', 'UNDER_REVIEW', 'APPROVED', 'TECHNICIAN_ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_PARTS', 'COMPLETED', 'CANCELLED'].map(
              (s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ),
            )}
          </select>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Request</th>
                <th className="px-5 py-3 font-medium">Customer & Site</th>
                <th className="px-5 py-3 font-medium">Priority</th>
                <th className="px-5 py-3 font-medium">Status</th>
                {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
                  <th className="px-5 py-3 font-medium text-right">Workflow Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((sr) => (
                <tr key={sr.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-mono text-xs text-slate-500">
                      {sr.requestCode} · {sr.categoryName}
                    </p>
                    <p className="mt-0.5 font-medium text-[#0B192C]">{sr.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500 line-clamp-1">{sr.description}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="text-sm text-slate-800">{sr.organizationName || sr.customerName}</p>
                    <p className="text-xs text-slate-500">{sr.serviceLocationText}</p>
                  </td>
                  <td className={`px-5 py-3.5 text-xs font-semibold ${statusTextClass(sr.priority)}`}>
                    {sr.priority}
                  </td>
                  <td className={`px-5 py-3.5 text-xs font-medium ${statusTextClass(sr.status)}`}>
                    {sr.status.replace(/_/g, ' ')}
                  </td>
                  {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
                    <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-3">
                      {sr.status === 'NEW' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateSrStatus(sr.id, 'UNDER_REVIEW')}
                          className="text-xs font-medium text-slate-700 hover:underline cursor-pointer"
                        >
                          Review
                        </button>
                      )}
                      {(sr.status === 'NEW' || sr.status === 'UNDER_REVIEW') && (
                        <button
                          type="button"
                          onClick={() => handleUpdateSrStatus(sr.id, 'APPROVED')}
                          className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                        >
                          Approve
                        </button>
                      )}
                      {sr.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => setAssigningSr(sr)}
                          className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          Assign Tech & Create WO
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-sm text-slate-500">
                    No service requests match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ======================== WORK ORDERS & FIELD EXECUTION ========================
  if (tab === 'work-orders') {
    const activeWo = workOrders.find((w) => w.id === selectedWoId) || workOrders[0] || null;

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">
            {role === 'TECHNICIAN' ? 'My Assigned Jobs & Field Execution' : 'Work Order Management'}
          </h2>
          <p className="text-sm text-slate-500">
            Track technician acceptance, checklist tasks, before/after photos, spare parts used, and completion sign-off.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Work order list */}
          <div className="space-y-3 lg:col-span-5">
            {workOrders.map((wo) => (
              <button
                key={wo.id}
                type="button"
                onClick={() => setSelectedWoId(wo.id)}
                className={`w-full rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                  activeWo?.id === wo.id
                    ? 'border-[#1D4ED8] bg-white'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-medium text-slate-700">{wo.workOrderNumber}</span>
                  <span className={`font-medium ${statusTextClass(wo.status)}`}>{wo.status.replace(/_/g, ' ')}</span>
                </div>
                <p className="mt-1.5 text-sm font-semibold text-[#0B192C]">{wo.requestTitle}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {wo.organizationName || wo.customerName} · Tech: {wo.technicianName || 'Unassigned'}
                </p>
              </button>
            ))}
            {workOrders.length === 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No work orders assigned yet.
              </div>
            )}
          </div>

          {/* Active work order execution detail */}
          <div className="lg:col-span-7">
            {activeWo ? (
              <div className="space-y-6 rounded-lg border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <p className="font-mono text-xs text-slate-500">
                      {activeWo.workOrderNumber} · Request {activeWo.requestCode} · {activeWo.priority}
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-[#0B192C]">{activeWo.requestTitle}</h3>
                    <p className="mt-1 text-xs text-slate-600">
                      Site: {activeWo.serviceLocationText} · Contact: {activeWo.customerName} ({activeWo.customerPhone})
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Assigned Technician: <span className="font-medium text-[#0B192C]">{activeWo.technicianName || 'Unassigned'}</span>
                      {activeWo.technicianPhone ? ` · ${activeWo.technicianPhone}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-xs font-semibold ${statusTextClass(activeWo.status)}`}>
                      {activeWo.status.replace(/_/g, ' ')}
                    </p>
                    <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                      Labor: {activeWo.labourHours} hrs · {activeWo.durationMinutes || 0} min
                    </p>
                  </div>
                </div>

                {/* Technician Assignment Accept/Reject */}
                {(role === 'TECHNICIAN' || role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') &&
                  activeWo.latestAssignment?.responseStatus === 'PENDING' && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                      <p className="text-xs font-semibold text-[#0B192C]">Assignment Response Required</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleWoDecision(activeWo.id, 'ACCEPTED')}
                          className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
                        >
                          Accept Assignment
                        </button>
                        <input
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Reason if rejecting..."
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleWoDecision(activeWo.id, 'REJECTED')}
                          className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}

                {/* Status Progression Controls */}
                {role !== 'CUSTOMER' && !['APPROVED_BY_MANAGER', 'CANCELLED'].includes(activeWo.status) && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-slate-700">Field Status Controls</p>
                    <div className="flex flex-wrap gap-2">
                      {activeWo.status === 'ACCEPTED' && (
                        <button
                          type="button"
                          onClick={() => handleWoStatus(activeWo.id, 'EN_ROUTE')}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          Mark En Route
                        </button>
                      )}
                      {['SCHEDULED', 'ACCEPTED', 'EN_ROUTE', 'WAITING_FOR_PARTS'].includes(activeWo.status) && (
                        <button
                          type="button"
                          onClick={() => handleWoStatus(activeWo.id, 'IN_PROGRESS')}
                          className="rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                        >
                          Start / Resume Work
                        </button>
                      )}
                      {activeWo.status === 'IN_PROGRESS' && (
                        <button
                          type="button"
                          onClick={() => handleWoStatus(activeWo.id, 'WAITING_FOR_PARTS')}
                          className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-800 cursor-pointer"
                        >
                          Pause: Waiting for Parts
                        </button>
                      )}
                      {activeWo.status === 'COMPLETED' && (role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
                        <button
                          type="button"
                          onClick={() => handleApproveCompletion(activeWo.id)}
                          className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
                        >
                          Approve Completion & Auto-Generate Invoice
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Checklist Tasks */}
                <div>
                  <p className="text-xs font-semibold text-slate-700">Service Task Checklist</p>
                  <div className="mt-2 space-y-1.5">
                    {(activeWo.tasks || []).map((t: any) => (
                      <label key={t.id} className="flex items-center gap-2.5 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          disabled={role === 'CUSTOMER'}
                          checked={t.isCompleted}
                          onChange={(e) => handleToggleTask(activeWo.id, t.id, e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        <span className={t.isCompleted ? 'line-through text-slate-400' : ''}>{t.title}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Spare Parts Used */}
                <div className="border-t border-slate-100 pt-4">
                  <p className="text-xs font-semibold text-slate-700">Spare Parts Consumed</p>
                  <ul className="mt-2 divide-y divide-slate-100 text-xs">
                    {(activeWo.usedParts || []).map((up: any) => (
                      <li key={up.id} className="flex justify-between py-1.5">
                        <span>
                          {up.partName} <span className="font-mono text-slate-400">({up.sku})</span> × {up.quantity}
                        </span>
                        <span className="font-mono tabular-nums text-slate-700">${up.totalPrice}</span>
                      </li>
                    ))}
                    {(activeWo.usedParts || []).length === 0 && (
                      <li className="py-1.5 text-slate-400">No spare parts logged on this job yet.</li>
                    )}
                  </ul>

                  {role !== 'CUSTOMER' && !['APPROVED_BY_MANAGER', 'CANCELLED'].includes(activeWo.status) && (
                    <form onSubmit={(e) => handleRecordUsedPart(activeWo.id, e)} className="mt-3 flex flex-wrap gap-2">
                      <select
                        value={partUsage.sparePartId}
                        onChange={(e) => setPartUsage({ ...partUsage, sparePartId: e.target.value })}
                        className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      >
                        {parts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku} · Stock: {p.stockQuantity})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={partUsage.quantity}
                        onChange={(e) => setPartUsage({ ...partUsage, quantity: Number(e.target.value) })}
                        className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                      <button type="submit" className="rounded-lg bg-[#0B192C] px-3 py-1.5 text-xs font-medium text-white cursor-pointer">
                        Log Part
                      </button>
                    </form>
                  )}
                </div>

                {/* Before / After Photos */}
                <div className="border-t border-slate-100 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700">Field Documentation Images</p>
                    {role !== 'CUSTOMER' && (
                      <div className="flex items-center gap-3 text-xs">
                        <label className="inline-flex items-center gap-1 text-[#1D4ED8] cursor-pointer hover:underline">
                          <Upload className="h-3.5 w-3.5" /> Before Photo
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleUploadWoPhoto(activeWo.id, 'BEFORE_SERVICE', e.target.files?.[0])}
                          />
                        </label>
                        <label className="inline-flex items-center gap-1 text-[#1D4ED8] cursor-pointer hover:underline">
                          <Upload className="h-3.5 w-3.5" /> After Photo
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleUploadWoPhoto(activeWo.id, 'AFTER_SERVICE', e.target.files?.[0])}
                          />
                        </label>
                      </div>
                    )}
                  </div>
                  {(activeWo.attachments || []).length > 0 ? (
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {activeWo.attachments.map((att: any) => (
                        <div key={att.id} className="overflow-hidden rounded-md border border-slate-200">
                          <img src={att.dataUrl} alt={att.fileName} className="h-24 w-full object-cover" />
                          <p className="px-2 py-1 text-[11px] text-slate-600 truncate">
                            {att.stage.replace(/_/g, ' ')} · {att.fileName}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-400">No service photos attached yet.</p>
                  )}
                </div>

                {/* Service Completion Report */}
                <div className="border-t border-slate-100 pt-4">
                  {activeWo.serviceReport ? (
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#0B192C]">
                          Completion Report · {activeWo.serviceReport.reportNumber}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            downloadServiceReportPdf({
                              ...activeWo.serviceReport,
                              workOrderNumber: activeWo.workOrderNumber,
                              customerName: activeWo.organizationName || activeWo.customerName,
                              technicianName: activeWo.technicianName,
                              requestTitle: activeWo.requestTitle,
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" /> Download PDF Report
                        </button>
                      </div>
                      <p className="text-xs text-slate-700">
                        <strong>Diagnosis:</strong> {activeWo.serviceReport.diagnosisSummary}
                      </p>
                      <p className="text-xs text-slate-700">
                        <strong>Work Performed:</strong> {activeWo.serviceReport.workPerformed}
                      </p>
                      {activeWo.serviceReport.recommendations && (
                        <p className="text-xs text-slate-600">
                          <strong>Recommendations:</strong> {activeWo.serviceReport.recommendations}
                        </p>
                      )}
                    </div>
                  ) : role !== 'CUSTOMER' ? (
                    <form onSubmit={(e) => handleSubmitCompletion(activeWo.id, e)} className="space-y-3">
                      <p className="text-xs font-semibold text-slate-700">Submit Job Completion Report</p>
                      <textarea
                        required
                        rows={2}
                        placeholder="Root cause & diagnosis summary..."
                        value={completionForm.diagnosisSummary}
                        onChange={(e) => setCompletionForm({ ...completionForm, diagnosisSummary: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                      <textarea
                        required
                        rows={2}
                        placeholder="Work performed & verification readings..."
                        value={completionForm.workPerformed}
                        onChange={(e) => setCompletionForm({ ...completionForm, workPerformed: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <input
                          placeholder="Recommendations (optional)"
                          value={completionForm.recommendations}
                          onChange={(e) => setCompletionForm({ ...completionForm, recommendations: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <input
                          placeholder="Customer Sign-Off Name"
                          value={completionForm.customerSignOffName}
                          onChange={(e) => setCompletionForm({ ...completionForm, customerSignOffName: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <input
                          required
                          placeholder="Labor Hours (e.g. 2.50)"
                          value={completionForm.labourHours}
                          onChange={(e) => setCompletionForm({ ...completionForm, labourHours: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
                        />
                      </div>
                      <button type="submit" className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white cursor-pointer">
                        Submit Completion Report
                      </button>
                    </form>
                  ) : (
                    <p className="text-xs text-slate-400">Completion report will appear once the technician finishes the visit.</p>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  // ======================== DISPATCH MAP ========================
  if (tab === 'dispatch-map') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">Location & Field Dispatch Map</h2>
          <p className="text-sm text-slate-500">
            Service job locations, assigned technician dispatch bases, and route corridors via OpenStreetMap.
          </p>
        </div>

        <DispatchMap
          jobs={mapData.jobs}
          technicians={mapData.technicians}
          selectedJobId={selectedMapJobId}
          onSelectJob={setSelectedMapJobId}
        />

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Work Order</th>
                <th className="px-5 py-3 font-medium">Customer & Service Address</th>
                <th className="px-5 py-3 font-medium">Assigned Technician</th>
                <th className="px-5 py-3 font-medium">Coordinates</th>
                <th className="px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mapData.jobs.map((j) => (
                <tr
                  key={j.id}
                  onClick={() => setSelectedMapJobId(j.id)}
                  className={`cursor-pointer hover:bg-slate-50 ${selectedMapJobId === j.id ? 'bg-blue-50/50' : ''}`}
                >
                  <td className="px-5 py-3 font-mono text-xs text-[#0B192C]">{j.workOrderNumber}</td>
                  <td className="px-5 py-3">
                    <p className="font-medium text-slate-800">{j.customerName}</p>
                    <p className="text-xs text-slate-500">{j.locationText}</p>
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-700">{j.technicianName || 'Unassigned'}</td>
                  <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums">
                    {j.latitude && j.longitude ? `${Number(j.latitude).toFixed(4)}, ${Number(j.longitude).toFixed(4)}` : '—'}
                  </td>
                  <td className={`px-5 py-3 text-xs font-medium ${statusTextClass(j.status)}`}>
                    {j.status.replace(/_/g, ' ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ======================== CUSTOMERS & ASSETS ========================
  if (tab === 'customers') {
    const filtered = customers.filter((c) =>
      !search
        ? true
        : [c.contactName, c.organizationName || '', c.email, c.customerCode].join(' ').toLowerCase().includes(search.toLowerCase()),
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Customers & Equipment Assets</h2>
            <p className="text-sm text-slate-500">Manage service sites, contacts, and installed customer equipment.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewCust((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Add Customer
          </button>
        </div>

        {showNewCust && (
          <form onSubmit={handleCreateCustomer} className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-6 md:grid-cols-3">
            <input required placeholder="Contact Name" value={custForm.contactName} onChange={(e) => setCustForm({ ...custForm, contactName: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Organization Name" value={custForm.organizationName} onChange={(e) => setCustForm({ ...custForm, organizationName: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input required type="email" placeholder="Email" value={custForm.email} onChange={(e) => setCustForm({ ...custForm, email: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input required placeholder="Phone" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Street Address" value={custForm.streetLine1} onChange={(e) => setCustForm({ ...custForm, streetLine1: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="City" value={custForm.city} onChange={(e) => setCustForm({ ...custForm, city: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">Save Customer</button>
              <button type="button" onClick={() => setShowNewCust(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 cursor-pointer">Cancel</button>
            </div>
          </form>
        )}

        {assetCustomerId && (
          <form onSubmit={handleAddAsset} className="grid grid-cols-1 gap-4 rounded-lg border border-[#1D4ED8] bg-white p-5 md:grid-cols-4">
            <input required placeholder="Equipment Name (e.g. Trane Chiller #2)" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Manufacturer" value={assetForm.manufacturer} onChange={(e) => setAssetForm({ ...assetForm, manufacturer: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Model Number" value={assetForm.modelNumber} onChange={(e) => setAssetForm({ ...assetForm, modelNumber: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button type="submit" className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white cursor-pointer">Add Asset</button>
              <button type="button" onClick={() => setAssetCustomerId(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-600 cursor-pointer">Cancel</button>
            </div>
          </form>
        )}

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter customers by name, code, or email..."
          className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm"
        />

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Customer</th>
                <th className="px-5 py-3 font-medium">Contact</th>
                <th className="px-5 py-3 font-medium">Service Sites</th>
                <th className="px-5 py-3 font-medium">Registered Assets</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-mono text-xs text-slate-400">{c.customerCode} · {c.accountType}</p>
                    <p className="font-medium text-[#0B192C]">{c.organizationName || c.contactName}</p>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600">
                    <p>{c.contactName}</p>
                    <p>{c.email} · {c.phone}</p>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600">
                    {(c.addresses || []).map((a: any) => `${a.streetLine1}, ${a.city}`).join(' | ') || '—'}
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600">
                    {(c.assets || []).map((a: any) => `${a.assetTag}: ${a.name}`).join(', ') || 'None'}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => setAssetCustomerId(c.id)}
                      className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      + Register Asset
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

  // ======================== TECHNICIANS ========================
  if (tab === 'technicians') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Technician Roster & Workload</h2>
            <p className="text-sm text-slate-500">Track certifications, skills, availability status, and customer ratings.</p>
          </div>
          {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
            <button
              type="button"
              onClick={() => setShowNewTech((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Register Technician
            </button>
          )}
        </div>

        {showNewTech && (
          <form onSubmit={handleCreateTech} className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-6 md:grid-cols-3">
            <input required placeholder="Full Name" value={techForm.fullName} onChange={(e) => setTechForm({ ...techForm, fullName: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input required type="email" placeholder="Work Email" value={techForm.email} onChange={(e) => setTechForm({ ...techForm, email: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input required placeholder="Phone" value={techForm.phone} onChange={(e) => setTechForm({ ...techForm, phone: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Skills (comma-separated)" value={techForm.skillsText} onChange={(e) => setTechForm({ ...techForm, skillsText: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Hourly Rate ($)" value={techForm.hourlyRate} onChange={(e) => setTechForm({ ...techForm, hourlyRate: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <input type="password" placeholder="Optional Login Password (8+ chars)" value={techForm.password} onChange={(e) => setTechForm({ ...techForm, password: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">Save Technician</button>
              <button type="button" onClick={() => setShowNewTech(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 cursor-pointer">Cancel</button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Technician</th>
                <th className="px-5 py-3 font-medium">Skills & Certifications</th>
                <th className="px-5 py-3 font-medium">Workload</th>
                <th className="px-5 py-3 font-medium">Rating</th>
                <th className="px-5 py-3 font-medium">Availability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {technicians.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-mono text-xs text-slate-400">{t.employeeCode} · ${t.hourlyRate}/hr</p>
                    <p className="font-medium text-[#0B192C]">{t.fullName}</p>
                    <p className="text-xs text-slate-500">{t.email} · {t.phone}</p>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600">
                    <p>{(t.skills || []).join(' · ')}</p>
                    {t.certifications && <p className="mt-0.5 text-slate-400">{t.certifications}</p>}
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-slate-700">
                    {t.activeJobsCount} active · {t.completedJobsCount} completed
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#0B192C] tabular-nums">
                    {t.averageRating} / 5.0
                  </td>
                  <td className="px-5 py-3.5">
                    <select
                      disabled={role === 'CUSTOMER'}
                      value={t.availabilityStatus}
                      onChange={(e) => handleToggleTechStatus(t.id, e.target.value)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
                    >
                      <option value="AVAILABLE">Available</option>
                      <option value="ON_JOB">On Job</option>
                      <option value="OFF_DUTY">Off Duty</option>
                      <option value="ON_LEAVE">On Leave</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ======================== SERVICE CATEGORIES ========================
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">Service Categories & SLA Targets</h2>
          <p className="text-sm text-slate-500">Configure billable labor rates and response SLA windows.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewCat((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Add Category
        </button>
      </div>

      {showNewCat && (
        <form onSubmit={handleCreateCategory} className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-6 md:grid-cols-3">
          <input required placeholder="Category Name" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input required placeholder="Code (e.g. PLMB)" value={catForm.code} onChange={(e) => setCatForm({ ...catForm, code: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          <input required placeholder="Default Hourly Rate" value={catForm.defaultHourlyRate} onChange={(e) => setCatForm({ ...catForm, defaultHourlyRate: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          <input placeholder="Description" value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm md:col-span-2" />
          <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">Save Category</button>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {categories.map((cat) => (
          <div key={cat.id} className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-mono">{cat.code}</span>
              <span className="font-mono tabular-nums">${cat.defaultHourlyRate}/hr · {cat.slaHours}h SLA</span>
            </div>
            <h3 className="mt-1.5 text-base font-semibold text-[#0B192C]">{cat.name}</h3>
            <p className="mt-1 text-xs text-slate-600">{cat.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
