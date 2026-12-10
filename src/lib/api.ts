import { jsPDF } from 'jspdf';
import { auth } from './firebase.ts';
import type { AppRole } from '../types/fixflow.ts';

// Strictly held in JS memory (never persisted to localStorage/sessionStorage)
let memorySessionToken: string | null = null;
let previewRoleOverride: AppRole | null = null;
let previewCompanyOverride: number | null = null;

export function setMemorySessionToken(token: string | null) {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export function setSuperAdminPreview(role: AppRole | null, companyId: number | null) {
  previewRoleOverride = role;
  previewCompanyOverride = companyId;
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  await auth.authStateReady();
  if (auth.currentUser) {
    return auth.currentUser.getIdToken();
  }
  return null;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!options.skipAuth) {
    const token = await getActiveBearerToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (previewRoleOverride) {
    headers.set('X-FixFlow-Preview-Role', previewRoleOverride);
  }
  if (previewCompanyOverride) {
    headers.set('X-FixFlow-Preview-Company', String(previewCompanyOverride));
  }
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]) {
  const escapeCell = (val: string | number | null | undefined) => {
    const str = val == null ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadInvoicePdf(invoice: {
  invoiceNumber: string;
  customerName?: string | null;
  contactName?: string | null;
  customerEmail?: string | null;
  workOrderNumber?: string | null;
  issuedAt: string;
  dueDate: string;
  status: string;
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  notes?: string | null;
  items?: { description: string; quantity: string; unitPrice: string; lineTotal: string }[];
}) {
  const doc = new jsPDF();
  doc.setFillColor(11, 25, 44);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('FixFlow Field Service Invoice', 16, 19);
  doc.setFontSize(10);
  doc.text(`Invoice # ${invoice.invoiceNumber}`, 150, 14);
  doc.text(`Status: ${invoice.status}`, 150, 21);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text(`Bill To: ${invoice.customerName || invoice.contactName || 'Customer'}`, 16, 46);
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  if (invoice.customerEmail) doc.text(`Email: ${invoice.customerEmail}`, 16, 52);
  if (invoice.workOrderNumber) doc.text(`Work Order: ${invoice.workOrderNumber}`, 16, 58);
  doc.text(`Issued: ${new Date(invoice.issuedAt).toLocaleDateString()}`, 140, 46);
  doc.text(`Due Date: ${new Date(invoice.dueDate).toLocaleDateString()}`, 140, 52);

  let y = 72;
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y - 6, 182, 9, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text('Description', 16, y);
  doc.text('Qty', 124, y);
  doc.text('Unit Price', 146, y);
  doc.text('Total', 176, y);

  y += 9;
  for (const item of invoice.items || []) {
    doc.text(item.description.slice(0, 55), 16, y);
    doc.text(String(item.quantity), 124, y);
    doc.text(`$${Number(item.unitPrice).toFixed(2)}`, 146, y);
    doc.text(`$${Number(item.lineTotal).toFixed(2)}`, 176, y);
    y += 8;
  }

  y += 6;
  doc.setDrawColor(226, 232, 240);
  doc.line(120, y, 196, y);
  y += 8;
  doc.text(`Subtotal: $${Number(invoice.subtotal).toFixed(2)}`, 140, y);
  y += 7;
  doc.text(`Tax: $${Number(invoice.taxAmount).toFixed(2)}`, 140, y);
  y += 7;
  doc.setFontSize(11);
  doc.text(`Total Due: $${Number(invoice.totalAmount).toFixed(2)}`, 140, y);
  y += 7;
  doc.setFontSize(9.5);
  doc.text(`Paid to Date: $${Number(invoice.paidAmount).toFixed(2)}`, 140, y);

  if (invoice.notes) {
    y += 14;
    doc.setTextColor(71, 85, 105);
    doc.text(`Notes: ${invoice.notes}`, 16, y, { maxWidth: 175 });
  }

  doc.save(`${invoice.invoiceNumber}.pdf`);
}

export function downloadServiceReportPdf(report: {
  reportNumber: string;
  workOrderNumber: string;
  customerName?: string | null;
  technicianName?: string | null;
  requestTitle?: string | null;
  diagnosisSummary: string;
  workPerformed: string;
  recommendations?: string | null;
  customerSignOffName?: string | null;
  completedAt: string;
}) {
  const doc = new jsPDF();
  doc.setFillColor(11, 25, 44);
  doc.rect(0, 0, 210, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text('FixFlow Field Service Completion Report', 16, 18);
  doc.setFontSize(9.5);
  doc.text(`Report # ${report.reportNumber}`, 152, 18);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10.5);
  doc.text(`Work Order: ${report.workOrderNumber}`, 16, 44);
  doc.text(`Customer: ${report.customerName || 'Client Site'}`, 16, 51);
  doc.text(`Technician: ${report.technicianName || 'Assigned Specialist'}`, 115, 44);
  doc.text(`Completed: ${new Date(report.completedAt).toLocaleString()}`, 115, 51);

  let y = 66;
  doc.setFontSize(11);
  doc.text('Service Scope', 16, y);
  y += 6;
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text(report.requestTitle || 'Scheduled Field Maintenance', 16, y, { maxWidth: 176 });

  y += 14;
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('Diagnosis Summary', 16, y);
  y += 6;
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text(report.diagnosisSummary, 16, y, { maxWidth: 176 });

  y += 24;
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('Work Performed', 16, y);
  y += 6;
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text(report.workPerformed, 16, y, { maxWidth: 176 });

  if (report.recommendations) {
    y += 24;
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.text('Preventive Recommendations', 16, y);
    y += 6;
    doc.setFontSize(10);
    doc.setTextColor(51, 65, 85);
    doc.text(report.recommendations, 16, y, { maxWidth: 176 });
  }

  y += 24;
  doc.setDrawColor(203, 213, 225);
  doc.line(16, y, 194, y);
  y += 8;
  doc.setTextColor(15, 23, 42);
  doc.text(`Customer Sign-Off: ${report.customerSignOffName || 'Verified Electronically'}`, 16, y);

  doc.save(`${report.reportNumber}.pdf`);
}
