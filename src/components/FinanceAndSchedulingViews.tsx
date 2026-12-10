import { useEffect, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { apiFetch, downloadInvoicePdf, exportRowsToCsv } from '../lib/api.ts';
import type { AppRole, AuthUser } from '../types/fixflow.ts';

export type FinanceTab =
  | 'maintenance'
  | 'inventory'
  | 'quotations'
  | 'invoices'
  | 'payments'
  | 'notifications'
  | 'feedback'
  | 'reports'
  | 'activity-logs'
  | 'company-settings'
  | 'profile';

export function FinanceAndSchedulingViews({
  tab,
  role,
  user,
  companyKey,
  onToast,
  onProfileUpdated,
}: {
  tab: FinanceTab;
  role: AppRole;
  user: AuthUser;
  companyKey: string;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
  onProfileUpdated: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [maintenance, setMaintenance] = useState<{ plans: any[]; schedules: any[] }>({ plans: [], schedules: [] });
  const [inventory, setInventory] = useState<{ parts: any[]; categories: any[]; transactions: any[] }>({
    parts: [],
    categories: [],
    transactions: [],
  });
  const [quotations, setQuotations] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [feedbackList, setFeedbackList] = useState<any[]>([]);
  const [reports, setReports] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [companySettings, setCompanySettings] = useState<any>(null);

  // Reference lists for modals/forms
  const [customers, setCustomers] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [technicians, setTechnicians] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [workOrders, setWorkOrders] = useState<any[]>([]);

  // Form states
  const [showNewMaint, setShowNewMaint] = useState(false);
  const [maintForm, setMaintForm] = useState({
    name: '',
    customerId: '',
    categoryId: '',
    assignedTechnicianId: '',
    intervalType: 'MONTHLY',
    nextDueAt: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
  });

  const [showNewPart, setShowNewPart] = useState(false);
  const [partForm, setPartForm] = useState({
    sku: '',
    name: '',
    manufacturer: '',
    unit: 'pcs',
    stockQuantity: 10,
    minStockLevel: 5,
    unitCost: '45.00',
    sellingPrice: '85.00',
    warehouseBin: 'E-02',
  });

  const [showNewQuote, setShowNewQuote] = useState(false);
  const [quoteForm, setQuoteForm] = useState({
    serviceRequestId: '',
    taxRate: 8.5,
    labourDescription: 'Diagnostic & Preventive Field Labor',
    labourHours: 2,
    labourRate: 125,
    partDescription: 'Replacement Sensor / Seal Kit',
    partQty: 1,
    partPrice: 140,
    notes: '',
  });

  const [payingInvoice, setPayingInvoice] = useState<any | null>(null);
  const [payGateway, setPayGateway] = useState<'RAZORPAY_TEST' | 'CARD' | 'UPI' | 'BANK_TRANSFER'>('RAZORPAY_TEST');

  const [feedbackForm, setFeedbackForm] = useState({
    workOrderId: '',
    overallRating: 5,
    technicianRating: 5,
    serviceQualityRating: 5,
    comments: '',
  });

  const [dateRange, setDateRange] = useState({
    from: new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10),
    to: new Date().toISOString().slice(0, 10),
  });

  const [profileForm, setProfileForm] = useState({ fullName: user.fullName, phone: user.phone || '' });

  async function loadTab() {
    setLoading(true);
    try {
      if (tab === 'maintenance') {
        const [m, c, cat, t] = await Promise.all([
          apiFetch<{ plans: any[]; schedules: any[] }>('/api/maintenance'),
          role === 'CUSTOMER' ? Promise.resolve({ customers: [] }) : apiFetch<{ customers: any[] }>('/api/customers'),
          apiFetch<{ categories: any[] }>('/api/categories'),
          apiFetch<{ technicians: any[] }>('/api/technicians'),
        ]);
        setMaintenance(m);
        setCustomers(c.customers);
        setCategories(cat.categories);
        setTechnicians(t.technicians);
        if (c.customers[0]) setMaintForm((f) => ({ ...f, customerId: f.customerId || String(c.customers[0].id) }));
        if (cat.categories[0]) setMaintForm((f) => ({ ...f, categoryId: f.categoryId || String(cat.categories[0].id) }));
        if (t.technicians[0]) setMaintForm((f) => ({ ...f, assignedTechnicianId: f.assignedTechnicianId || String(t.technicians[0].id) }));
      } else if (tab === 'inventory') {
        const inv = await apiFetch<{ parts: any[]; categories: any[]; transactions: any[] }>('/api/inventory/parts');
        setInventory(inv);
      } else if (tab === 'quotations') {
        const [q, sr] = await Promise.all([
          apiFetch<{ quotations: any[] }>('/api/quotations'),
          apiFetch<{ serviceRequests: any[] }>('/api/service-requests'),
        ]);
        setQuotations(q.quotations);
        setRequests(sr.serviceRequests);
        if (sr.serviceRequests[0]) {
          setQuoteForm((f) => ({ ...f, serviceRequestId: f.serviceRequestId || String(sr.serviceRequests[0].id) }));
        }
      } else if (tab === 'invoices') {
        const inv = await apiFetch<{ invoices: any[] }>('/api/invoices');
        setInvoices(inv.invoices);
      } else if (tab === 'payments') {
        const p = await apiFetch<{ payments: any[] }>('/api/payments');
        setPayments(p.payments);
      } else if (tab === 'notifications') {
        const n = await apiFetch<{ notifications: any[] }>('/api/notifications');
        setNotifications(n.notifications);
      } else if (tab === 'feedback') {
        const [fb, wo] = await Promise.all([
          apiFetch<{ feedback: any[] }>('/api/feedback'),
          apiFetch<{ workOrders: any[] }>('/api/work-orders'),
        ]);
        setFeedbackList(fb.feedback);
        setWorkOrders(wo.workOrders);
        if (wo.workOrders[0]) {
          setFeedbackForm((f) => ({ ...f, workOrderId: f.workOrderId || String(wo.workOrders[0].id) }));
        }
      } else if (tab === 'reports') {
        const r = await apiFetch(`/api/reports?from=${dateRange.from}&to=${dateRange.to}`);
        setReports(r);
      } else if (tab === 'activity-logs') {
        const l = await apiFetch<{ logs: any[] }>('/api/activity-logs');
        setLogs(l.logs);
      } else if (tab === 'company-settings') {
        const cs = await apiFetch<{ company: any }>('/api/company/settings');
        setCompanySettings(cs.company);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load section.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTab();
  }, [tab, role, companyKey]);

  async function handleCreateMaint(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          name: maintForm.name,
          customerId: Number(maintForm.customerId),
          categoryId: Number(maintForm.categoryId),
          assignedTechnicianId: maintForm.assignedTechnicianId ? Number(maintForm.assignedTechnicianId) : null,
          intervalType: maintForm.intervalType,
          nextDueAt: maintForm.nextDueAt,
          checklist: ['Safety lockout verification', 'Equipment inspection & calibration', 'Log readings'],
        }),
      });
      setShowNewMaint(false);
      setMaintForm((f) => ({ ...f, name: '' }));
      onToast('success', 'Preventive maintenance schedule created.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create plan.');
    }
  }

  async function handleGeneratePmWorkOrder(scheduleId: number) {
    try {
      const res = await apiFetch<{ workOrder: { workOrderNumber: string } }>(
        `/api/maintenance/schedules/${scheduleId}/generate-work-order`,
        { method: 'POST' },
      );
      onToast('success', `Generated work order ${res.workOrder.workOrderNumber} and advanced schedule.`);
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not generate work order.');
    }
  }

  async function handleAddPart(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/inventory/parts', {
        method: 'POST',
        body: JSON.stringify({
          ...partForm,
          stockQuantity: Number(partForm.stockQuantity),
          minStockLevel: Number(partForm.minStockLevel),
        }),
      });
      setShowNewPart(false);
      onToast('success', 'Spare part added to warehouse inventory.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not add spare part.');
    }
  }

  async function handleRestock(partId: number, qty: number) {
    try {
      await apiFetch(`/api/inventory/parts/${partId}/restock`, {
        method: 'POST',
        body: JSON.stringify({ quantity: qty, referenceNote: 'Manual warehouse restock' }),
      });
      onToast('success', `Added +${qty} units to inventory.`);
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Restock failed.');
    }
  }

  async function handleCreateQuote(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/quotations', {
        method: 'POST',
        body: JSON.stringify({
          serviceRequestId: Number(quoteForm.serviceRequestId),
          taxRate: Number(quoteForm.taxRate),
          notes: quoteForm.notes || undefined,
          items: [
            {
              itemType: 'LABOUR',
              description: quoteForm.labourDescription,
              quantity: Number(quoteForm.labourHours),
              unitPrice: Number(quoteForm.labourRate),
            },
            {
              itemType: 'PART',
              description: quoteForm.partDescription,
              quantity: Number(quoteForm.partQty),
              unitPrice: Number(quoteForm.partPrice),
            },
          ],
        }),
      });
      setShowNewQuote(false);
      onToast('success', 'Quotation issued to customer.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create quotation.');
    }
  }

  async function handleRespondQuote(id: number, decision: 'APPROVED' | 'REJECTED') {
    try {
      await apiFetch(`/api/quotations/${id}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      onToast('success', `Quotation ${decision.toLowerCase()}.`);
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update quotation.');
    }
  }

  async function handlePayInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!payingInvoice) return;
    const balance = Math.max(0, Number(payingInvoice.totalAmount) - Number(payingInvoice.paidAmount));
    try {
      await apiFetch(`/api/invoices/${payingInvoice.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ amount: balance, gateway: payGateway }),
      });
      setPayingInvoice(null);
      onToast('success', `Payment of $${balance.toFixed(2)} captured via ${payGateway}.`);
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Payment processing failed.');
    }
  }

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          workOrderId: Number(feedbackForm.workOrderId),
          overallRating: Number(feedbackForm.overallRating),
          technicianRating: Number(feedbackForm.technicianRating),
          serviceQualityRating: Number(feedbackForm.serviceQualityRating),
          comments: feedbackForm.comments,
        }),
      });
      setFeedbackForm((f) => ({ ...f, comments: '' }));
      onToast('success', 'Feedback submitted and technician rating updated.');
      await loadTab();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to submit feedback.');
    }
  }

  async function handleSaveCompanySettings(e: React.FormEvent) {
    e.preventDefault();
    if (!companySettings) return;
    try {
      await apiFetch('/api/company/settings', {
        method: 'PUT',
        body: JSON.stringify({
          name: companySettings.name,
          email: companySettings.email,
          phone: companySettings.phone,
          taxId: companySettings.taxId,
          timezone: companySettings.timezone,
          currency: companySettings.currency,
        }),
      });
      onToast('success', 'Company settings saved.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save settings.');
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      onToast('success', 'Profile updated.');
      onProfileUpdated();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update profile.');
    }
  }

  if (loading && tab !== 'profile') {
    return <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white" />;
  }

  // ======================== PREVENTIVE MAINTENANCE ========================
  if (tab === 'maintenance') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Preventive Maintenance Scheduling</h2>
            <p className="text-sm text-slate-500">Recurring daily, weekly, monthly, and yearly inspections with automatic work-order generation.</p>
          </div>
          {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
            <button
              type="button"
              onClick={() => setShowNewMaint((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" /> New Maintenance Plan
            </button>
          )}
        </div>

        {showNewMaint && (
          <form onSubmit={handleCreateMaint} className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-6 md:grid-cols-3">
            <input required placeholder="Plan Name" value={maintForm.name} onChange={(e) => setMaintForm({ ...maintForm, name: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <select value={maintForm.customerId} onChange={(e) => setMaintForm({ ...maintForm, customerId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {customers.map((c) => <option key={c.id} value={c.id}>{c.organizationName || c.contactName}</option>)}
            </select>
            <select value={maintForm.categoryId} onChange={(e) => setMaintForm({ ...maintForm, categoryId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {categories.map((cat) => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
            </select>
            <select value={maintForm.intervalType} onChange={(e) => setMaintForm({ ...maintForm, intervalType: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
              <option value="YEARLY">Yearly</option>
            </select>
            <select value={maintForm.assignedTechnicianId} onChange={(e) => setMaintForm({ ...maintForm, assignedTechnicianId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {technicians.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
            </select>
            <input type="date" value={maintForm.nextDueAt} onChange={(e) => setMaintForm({ ...maintForm, nextDueAt: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <div className="flex gap-2">
              <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">Save Schedule</button>
              <button type="button" onClick={() => setShowNewMaint(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 cursor-pointer">Cancel</button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Maintenance Plan</th>
                <th className="px-5 py-3 font-medium">Customer</th>
                <th className="px-5 py-3 font-medium">Interval</th>
                <th className="px-5 py-3 font-medium">Next Due</th>
                <th className="px-5 py-3 font-medium">Status</th>
                {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
                  <th className="px-5 py-3 font-medium text-right">Dispatch</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {maintenance.schedules.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-[#0B192C]">{s.planName}</p>
                    <p className="text-xs text-slate-500">Tech: {s.technicianName || 'Unassigned'}</p>
                  </td>
                  <td className="px-5 py-3.5 text-slate-700">{s.customerName}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600">{s.intervalType}</td>
                  <td className="px-5 py-3.5 font-mono text-xs tabular-nums text-slate-700">
                    {new Date(s.nextDueAt).toLocaleDateString()}
                  </td>
                  <td className={`px-5 py-3.5 text-xs font-semibold ${s.status === 'OVERDUE' ? 'text-red-700' : 'text-emerald-700'}`}>
                    {s.status}
                  </td>
                  {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleGeneratePmWorkOrder(s.id)}
                        className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        Generate Work Order
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ======================== INVENTORY & SPARE PARTS ========================
  if (tab === 'inventory') {
    const lowStock = inventory.parts.filter((p) => p.isLowStock);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Inventory & Spare Parts Ledger</h2>
            <p className="text-sm text-slate-500">
              Real-time stock tracking, low-stock threshold alerts, and work-order consumption history.
            </p>
          </div>
          {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
            <button
              type="button"
              onClick={() => setShowNewPart((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add Spare Part
            </button>
          )}
        </div>

        {lowStock.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-5 py-3.5 text-sm text-amber-900">
            <strong>Low Stock Warning:</strong> {lowStock.map((p) => `${p.name} (${p.stockQuantity} left)`).join(' · ')}
          </div>
        )}

        {showNewPart && (
          <form onSubmit={handleAddPart} className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-6 md:grid-cols-4">
            <input required placeholder="SKU" value={partForm.sku} onChange={(e) => setPartForm({ ...partForm, sku: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <input required placeholder="Part Name" value={partForm.name} onChange={(e) => setPartForm({ ...partForm, name: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Manufacturer" value={partForm.manufacturer} onChange={(e) => setPartForm({ ...partForm, manufacturer: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Warehouse Bin" value={partForm.warehouseBin} onChange={(e) => setPartForm({ ...partForm, warehouseBin: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <input required type="number" placeholder="Opening Stock" value={partForm.stockQuantity} onChange={(e) => setPartForm({ ...partForm, stockQuantity: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <input required type="number" placeholder="Min Stock Alert" value={partForm.minStockLevel} onChange={(e) => setPartForm({ ...partForm, minStockLevel: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <input required placeholder="Unit Cost ($)" value={partForm.unitCost} onChange={(e) => setPartForm({ ...partForm, unitCost: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <input required placeholder="Selling Price ($)" value={partForm.sellingPrice} onChange={(e) => setPartForm({ ...partForm, sellingPrice: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">Save Spare Part</button>
          </form>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">SKU / Part</th>
                <th className="px-5 py-3 font-medium">Bin</th>
                <th className="px-5 py-3 font-medium text-right">Stock / Min</th>
                <th className="px-5 py-3 font-medium text-right">Cost / Sell</th>
                <th className="px-5 py-3 font-medium text-right">Restock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {inventory.parts.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-mono text-xs text-slate-400">{p.sku} · {p.categoryName || 'General'}</p>
                    <p className="font-medium text-[#0B192C]">{p.name}</p>
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-slate-600">{p.warehouseBin || '—'}</td>
                  <td className={`px-5 py-3.5 text-right font-mono text-xs tabular-nums ${p.isLowStock ? 'font-semibold text-red-700' : 'text-slate-700'}`}>
                    {p.stockQuantity} / {p.minStockLevel} {p.unit}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-700">
                    ${p.unitCost} / ${p.sellingPrice}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
                      <button
                        type="button"
                        onClick={() => handleRestock(p.id, 10)}
                        className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        +10 Restock
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-[#0B192C]">Recent Inventory Transactions</h3>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {inventory.transactions.map((tx) => (
              <div key={tx.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div>
                  <span className="font-mono font-medium text-[#0B192C]">{tx.sku}</span> · {tx.partName}
                  <span className="ml-2 text-slate-500">{tx.referenceNote}</span>
                </div>
                <div className="font-mono tabular-nums">
                  <span className={tx.quantityDelta > 0 ? 'text-emerald-700' : 'text-amber-700'}>
                    {tx.quantityDelta > 0 ? `+${tx.quantityDelta}` : tx.quantityDelta}
                  </span>
                  <span className="ml-3 text-slate-400">{new Date(tx.createdAt).toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ======================== QUOTATIONS ========================
  if (tab === 'quotations') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Service Quotations</h2>
            <p className="text-sm text-slate-500">Itemized labor, parts, and tax estimates with customer approval tracking.</p>
          </div>
          {(role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') && (
            <button
              type="button"
              onClick={() => setShowNewQuote((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Create Quotation
            </button>
          )}
        </div>

        {showNewQuote && (
          <form onSubmit={handleCreateQuote} className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <select value={quoteForm.serviceRequestId} onChange={(e) => setQuoteForm({ ...quoteForm, serviceRequestId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                {requests.map((r) => <option key={r.id} value={r.id}>{r.requestCode} — {r.title}</option>)}
              </select>
              <input type="number" step="0.5" placeholder="Tax Rate (%)" value={quoteForm.taxRate} onChange={(e) => setQuoteForm({ ...quoteForm, taxRate: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <input value={quoteForm.labourDescription} onChange={(e) => setQuoteForm({ ...quoteForm, labourDescription: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <input type="number" step="0.5" value={quoteForm.labourHours} onChange={(e) => setQuoteForm({ ...quoteForm, labourHours: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" placeholder="Hours" />
              <input type="number" value={quoteForm.labourRate} onChange={(e) => setQuoteForm({ ...quoteForm, labourRate: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" placeholder="Rate ($)" />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <input value={quoteForm.partDescription} onChange={(e) => setQuoteForm({ ...quoteForm, partDescription: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <input type="number" value={quoteForm.partQty} onChange={(e) => setQuoteForm({ ...quoteForm, partQty: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" placeholder="Qty" />
              <input type="number" value={quoteForm.partPrice} onChange={(e) => setQuoteForm({ ...quoteForm, partPrice: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" placeholder="Unit Price ($)" />
            </div>
            <button type="submit" className="rounded-lg bg-[#0B192C] px-4 py-2 text-sm font-medium text-white cursor-pointer">Send Quotation</button>
          </form>
        )}

        <div className="space-y-4">
          {quotations.map((q) => (
            <div key={q.id} className="rounded-lg border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-slate-500">
                    {q.quotationNumber} · Request {q.requestCode} · {q.customerName || q.contactName}
                  </p>
                  <h3 className="mt-1 text-base font-semibold text-[#0B192C]">{q.requestTitle}</h3>
                  <p className="mt-1 text-xs text-slate-600">{q.notes}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-xl font-bold text-[#0B192C] tabular-nums">${q.grandTotal}</p>
                  <p className="text-xs text-slate-500">
                    Labor ${q.labourTotal} + Parts ${q.partsTotal} + Tax ${q.taxAmount} ·{' '}
                    <span className={q.status === 'APPROVED' ? 'text-emerald-700 font-medium' : q.status === 'REJECTED' ? 'text-red-700 font-medium' : 'text-[#1D4ED8] font-medium'}>
                      {q.status}
                    </span>
                  </p>
                </div>
              </div>

              {q.status === 'SENT' && (
                <div className="mt-4 flex items-center gap-3 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => handleRespondQuote(q.id, 'APPROVED')}
                    className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
                  >
                    Approve Quotation
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespondQuote(q.id, 'REJECTED')}
                    className="rounded-lg border border-red-300 px-4 py-1.5 text-xs font-medium text-red-700 cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ======================== INVOICES ========================
  if (tab === 'invoices') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">Invoices & Settlements</h2>
          <p className="text-sm text-slate-500">Download PDF invoices and settle balances via Razorpay Test, Card, UPI, or Bank Transfer.</p>
        </div>

        {payingInvoice && (
          <form onSubmit={handlePayInvoice} className="space-y-4 rounded-lg border border-[#1D4ED8] bg-white p-6">
            <h3 className="text-base font-semibold text-[#0B192C]">
              Settle Invoice {payingInvoice.invoiceNumber}
            </h3>
            <p className="font-mono text-sm text-slate-700 tabular-nums">
              Balance Due: ${(Number(payingInvoice.totalAmount) - Number(payingInvoice.paidAmount)).toFixed(2)}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={payGateway}
                onChange={(e) => setPayGateway(e.target.value as any)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="RAZORPAY_TEST">Razorpay Test Checkout</option>
                <option value="CARD">Corporate Card</option>
                <option value="UPI">UPI Instant</option>
                <option value="BANK_TRANSFER">ACH / Bank Transfer</option>
              </select>
              <button type="submit" className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white cursor-pointer">
                Confirm Payment
              </button>
              <button type="button" onClick={() => setPayingInvoice(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 cursor-pointer">
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Invoice #</th>
                <th className="px-5 py-3 font-medium">Customer</th>
                <th className="px-5 py-3 font-medium text-right">Total</th>
                <th className="px-5 py-3 font-medium text-right">Paid</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-mono text-xs font-medium text-[#0B192C]">{inv.invoiceNumber}</p>
                    <p className="text-xs text-slate-500">Due {new Date(inv.dueDate).toLocaleDateString()}</p>
                  </td>
                  <td className="px-5 py-3.5 text-slate-700">{inv.customerName || inv.contactName}</td>
                  <td className="px-5 py-3.5 text-right font-mono tabular-nums">${inv.totalAmount}</td>
                  <td className="px-5 py-3.5 text-right font-mono tabular-nums text-emerald-700">${inv.paidAmount}</td>
                  <td className={`px-5 py-3.5 text-xs font-semibold ${inv.status === 'PAID' ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {inv.status}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-3">
                    <button
                      type="button"
                      onClick={() => downloadInvoicePdf(inv)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:underline cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" /> PDF
                    </button>
                    {inv.status !== 'PAID' && (
                      <button
                        type="button"
                        onClick={() => setPayingInvoice(inv)}
                        className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        Pay Now
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ======================== PAYMENTS ========================
  if (tab === 'payments') {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">Payment History</h2>
          <p className="text-sm text-slate-500">Recorded invoice settlements across Razorpay Test, Card, UPI, and Bank Transfer.</p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Reference</th>
                <th className="px-5 py-3 font-medium">Invoice</th>
                <th className="px-5 py-3 font-medium">Customer</th>
                <th className="px-5 py-3 font-medium">Gateway</th>
                <th className="px-5 py-3 font-medium text-right">Amount</th>
                <th className="px-5 py-3 font-medium">Paid At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-5 py-3 font-mono text-xs text-[#0B192C]">{p.paymentReference}</td>
                  <td className="px-5 py-3 font-mono text-xs text-slate-600">{p.invoiceNumber}</td>
                  <td className="px-5 py-3 text-slate-700">{p.customerName}</td>
                  <td className="px-5 py-3 text-xs text-slate-600">{p.gateway.replace(/_/g, ' ')}</td>
                  <td className="px-5 py-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">${p.amount}</td>
                  <td className="px-5 py-3 font-mono text-xs text-slate-500">{new Date(p.paidAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ======================== NOTIFICATIONS ========================
  if (tab === 'notifications') {
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Notifications Center</h2>
            <p className="text-sm text-slate-500">Operational alerts for assignments, quotations, invoices, maintenance, and low stock.</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await apiFetch('/api/notifications/read-all', { method: 'POST' });
              await loadTab();
            }}
            className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
          >
            Mark all as read
          </button>
        </div>

        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {notifications.map((n) => (
            <div key={n.id} className={`flex items-start justify-between gap-4 p-4 ${n.isRead ? 'opacity-70' : 'bg-blue-50/30'}`}>
              <div>
                <p className="text-xs text-slate-500">
                  {n.category.replace(/_/g, ' ')} · {n.channel} · {new Date(n.createdAt).toLocaleString()}
                </p>
                <p className="mt-1 text-sm font-semibold text-[#0B192C]">{n.title}</p>
                <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/notifications/${n.id}/read`, { method: 'PATCH' });
                    await loadTab();
                  }}
                  className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mark read
                </button>
              )}
            </div>
          ))}
          {notifications.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-500">No notifications yet.</div>
          )}
        </div>
      </div>
    );
  }

  // ======================== CUSTOMER FEEDBACK ========================
  if (tab === 'feedback') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">Customer Feedback & Service Ratings</h2>
          <p className="text-sm text-slate-500">Rate completed service visits across overall satisfaction, technician professionalism, and quality.</p>
        </div>

        {(role === 'CUSTOMER' || role === 'SUPER_ADMIN') && workOrders.length > 0 && (
          <form onSubmit={handleSubmitFeedback} className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
            <h3 className="text-base font-semibold text-[#0B192C]">Submit Service Rating</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <select value={feedbackForm.workOrderId} onChange={(e) => setFeedbackForm({ ...feedbackForm, workOrderId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                {workOrders.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.workOrderNumber} — {w.requestTitle}
                  </option>
                ))}
              </select>
              <div>
                <label className="block text-xs text-slate-500">Overall Rating (1–5)</label>
                <input type="number" min={1} max={5} value={feedbackForm.overallRating} onChange={(e) => setFeedbackForm({ ...feedbackForm, overallRating: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs text-slate-500">Technician Rating (1–5)</label>
                <input type="number" min={1} max={5} value={feedbackForm.technicianRating} onChange={(e) => setFeedbackForm({ ...feedbackForm, technicianRating: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs text-slate-500">Service Quality (1–5)</label>
                <input type="number" min={1} max={5} value={feedbackForm.serviceQualityRating} onChange={(e) => setFeedbackForm({ ...feedbackForm, serviceQualityRating: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono" />
              </div>
            </div>
            <textarea
              rows={2}
              placeholder="Share feedback on timeliness, diagnostics, and site cleanliness..."
              value={feedbackForm.comments}
              onChange={(e) => setFeedbackForm({ ...feedbackForm, comments: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button type="submit" className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white cursor-pointer">
              Submit Rating
            </button>
          </form>
        )}

        <div className="space-y-4">
          {feedbackList.map((f) => (
            <div key={f.id} className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  {f.workOrderNumber} · {f.customerName} · Tech: {f.technicianName}
                </span>
                <span className="font-mono font-semibold text-[#0B192C] tabular-nums">
                  Overall {f.overallRating}/5 · Tech {f.technicianRating}/5 · Quality {f.serviceQualityRating}/5
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-700">{f.comments}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ======================== REPORTS & ANALYTICS ========================
  if (tab === 'reports' && reports) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#0B192C]">Reports & Analytics</h2>
            <p className="text-sm text-slate-500">Filter operational metrics by date range and export CSV reports.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={dateRange.from} onChange={(e) => setDateRange({ ...dateRange, from: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono" />
            <input type="date" value={dateRange.to} onChange={(e) => setDateRange({ ...dateRange, to: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono" />
            <button type="button" onClick={() => void loadTab()} className="rounded-lg bg-[#0B192C] px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer">
              Apply Filter
            </button>
            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(
                  `fixflow-tech-performance-${dateRange.to}.csv`,
                  ['Code', 'Technician', 'Completed Jobs', 'Active Jobs', 'Average Rating', 'Status'],
                  (reports.technicianPerformance || []).map((t: any) => [
                    t.employeeCode,
                    t.fullName,
                    t.completedJobsCount,
                    t.activeJobsCount,
                    t.averageRating,
                    t.availabilityStatus,
                  ]),
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Requests in Range</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">{reports.summary.totalRequests}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Total Billed</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-[#0B192C] tabular-nums">${reports.summary.totalBilled}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Total Collected</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums">${reports.summary.totalCollected}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Outstanding Receivables</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-amber-700 tabular-nums">${reports.summary.outstandingBalance}</p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-[#0B192C]">Technician Performance Report</h3>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-2.5 font-medium">Technician</th>
                <th className="px-5 py-2.5 font-medium text-right">Completed</th>
                <th className="px-5 py-2.5 font-medium text-right">Active</th>
                <th className="px-5 py-2.5 font-medium text-right">Avg Rating</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(reports.technicianPerformance || []).map((t: any) => (
                <tr key={t.id}>
                  <td className="px-5 py-3">{t.fullName} <span className="font-mono text-xs text-slate-400">({t.employeeCode})</span></td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{t.completedJobsCount}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{t.activeJobsCount}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{t.averageRating} / 5</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ======================== ACTIVITY LOGS ========================
  if (tab === 'activity-logs') {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">Operational Audit Trail</h2>
          <p className="text-sm text-slate-500">Immutable record of logins, service requests, assignments, work orders, payments, and inventory changes.</p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Timestamp</th>
                <th className="px-5 py-3 font-medium">Actor</th>
                <th className="px-5 py-3 font-medium">Action</th>
                <th className="px-5 py-3 font-medium">Target Record</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums">{new Date(l.createdAt).toLocaleString()}</td>
                  <td className="px-5 py-3 text-slate-800">{l.actorName} <span className="text-xs text-slate-400">· {l.actorRole}</span></td>
                  <td className="px-5 py-3 font-mono text-xs text-[#1D4ED8]">{l.action}</td>
                  <td className="px-5 py-3 text-xs text-slate-600">{l.entityType} {l.entityId ? `#${l.entityId}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ======================== COMPANY SETTINGS ========================
  if (tab === 'company-settings' && companySettings) {
    return (
      <form onSubmit={handleSaveCompanySettings} className="max-w-2xl space-y-5 rounded-lg border border-slate-200 bg-white p-6">
        <div>
          <h2 className="text-xl font-bold text-[#0B192C]">Company Profile & Billing Settings</h2>
          <p className="text-sm text-slate-500">Manage tenant metadata, dispatch email, tax ID, and regional currency.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">Company Name</label>
            <input value={companySettings.name || ''} onChange={(e) => setCompanySettings({ ...companySettings, name: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Dispatch Email</label>
            <input value={companySettings.email || ''} onChange={(e) => setCompanySettings({ ...companySettings, email: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Support Phone</label>
            <input value={companySettings.phone || ''} onChange={(e) => setCompanySettings({ ...companySettings, phone: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Tax ID / Registration</label>
            <input value={companySettings.taxId || ''} onChange={(e) => setCompanySettings({ ...companySettings, taxId: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
        </div>
        <button type="submit" className="rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white cursor-pointer">
          Save Company Settings
        </button>
      </form>
    );
  }

  // ======================== USER PROFILE ========================
  return (
    <form onSubmit={handleSaveProfile} className="max-w-xl space-y-5 rounded-lg border border-slate-200 bg-white p-6">
      <div>
        <h2 className="text-xl font-bold text-[#0B192C]">Account Profile</h2>
        <p className="text-sm text-slate-500">
          Role: {user.effectiveRole.replace(/_/g, ' ')} · {user.email}
        </p>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Full Name</label>
        <input
          value={profileForm.fullName}
          onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Mobile Phone</label>
        <input
          value={profileForm.phone}
          onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
        />
      </div>
      <div className="text-xs text-slate-500">
        Email Verified: {user.emailVerified ? 'Yes' : 'Pending'} · Phone Verified: {user.phoneVerified ? 'Yes' : 'Pending'}
      </div>
      <button type="submit" className="rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white cursor-pointer">
        Update Profile
      </button>
    </form>
  );
}
