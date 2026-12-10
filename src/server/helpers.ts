import type { Request } from 'express';
import { db } from '../db/index.ts';
import { activityLogs, notifications } from '../db/schema.ts';
import type { AuthenticatedUser } from '../middleware/auth.ts';

export async function logActivity(params: {
  companyId?: number | null;
  user?: AuthenticatedUser | null;
  actorName?: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  metadata?: Record<string, unknown>;
  req?: Request;
}): Promise<void> {
  try {
    await db.insert(activityLogs).values({
      companyId: params.companyId ?? params.user?.effectiveCompanyId ?? null,
      userId: params.user?.id ?? null,
      actorName: params.actorName ?? params.user?.fullName ?? 'System',
      actorRole: params.actorRole ?? params.user?.effectiveRole ?? 'SYSTEM',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId != null ? String(params.entityId) : null,
      metadata: params.metadata ?? {},
      ipAddress: params.req?.ip ?? null,
    });
  } catch (err) {
    console.error('Failed to write activity log:', err);
  }
}

export async function createNotification(params: {
  companyId?: number | null;
  recipientUserId?: number | null;
  targetRole?: string | null;
  category: string;
  title: string;
  message: string;
  channel?: 'IN_APP' | 'EMAIL' | 'SMS';
  entityType?: string;
  entityId?: number;
}): Promise<void> {
  try {
    await db.insert(notifications).values({
      companyId: params.companyId ?? null,
      recipientUserId: params.recipientUserId ?? null,
      targetRole: params.targetRole ?? null,
      category: params.category,
      title: params.title,
      message: params.message,
      channel: params.channel ?? 'IN_APP',
      entityType: params.entityType ?? null,
      entityId: params.entityId ?? null,
    });
  } catch (err) {
    console.error('Failed to create notification:', err);
  }
}

export function generateCode(prefix: string): string {
  const year = new Date().getFullYear();
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${year}-${rand}`;
}

export function buildOpenApiSpec() {
  return {
    openapi: '3.0.3',
    info: {
      title: 'FixFlow Field Service & Maintenance Management API',
      version: '1.0.0',
      description:
        'Multi-tenant REST API enforcing RBAC, company-level tenant isolation, OTP authentication, work order lifecycle transitions, inventory ledgers, and billing.',
    },
    servers: [{ url: '/api' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT / Firebase ID Token' },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/auth/register': { post: { summary: 'Register customer account & issue verification OTP' } },
      '/auth/login': { post: { summary: 'Authenticate with email and password' } },
      '/auth/otp/request': { post: { summary: 'Request hashed 6-digit email or SMS OTP (5-min expiry)' } },
      '/auth/otp/verify': { post: { summary: 'Verify OTP and establish authenticated Bearer session' } },
      '/auth/password-reset': { post: { summary: 'Reset password after OTP verification' } },
      '/auth/me': { get: { summary: 'Get authenticated user profile and effective tenant context' } },
      '/super-admin/dashboard': { get: { summary: 'Platform-wide analytics and revenue summary' } },
      '/super-admin/companies': {
        get: { summary: 'List all companies' },
        post: { summary: 'Provision new tenant company' },
      },
      '/super-admin/plans': {
        get: { summary: 'List subscription plans' },
        post: { summary: 'Create subscription plan' },
      },
      '/dashboard': { get: { summary: 'Role-specific operational KPIs and Chart.js time series' } },
      '/customers': { get: { summary: 'Search/filter company customers' }, post: { summary: 'Create customer' } },
      '/technicians': { get: { summary: 'List company technicians' }, post: { summary: 'Register technician' } },
      '/categories': { get: { summary: 'List service categories' }, post: { summary: 'Create service category' } },
      '/service-requests': {
        get: { summary: 'List tenant-scoped service requests' },
        post: { summary: 'Create service request with priority and optional problem image' },
      },
      '/work-orders': {
        get: { summary: 'List work orders with tasks, parts, and attachments' },
        post: { summary: 'Create work order from approved service request' },
      },
      '/maintenance': { get: { summary: 'List preventive maintenance plans and schedules' } },
      '/inventory/parts': { get: { summary: 'List spare parts and low-stock flags' }, post: { summary: 'Add spare part' } },
      '/quotations': { get: { summary: 'List quotations' }, post: { summary: 'Create service quotation' } },
      '/invoices': { get: { summary: 'List invoices' }, post: { summary: 'Generate invoice' } },
      '/payments': { get: { summary: 'List payment history' } },
      '/notifications': { get: { summary: 'Fetch in-app notifications' } },
      '/feedback': { get: { summary: 'List ratings & reviews' }, post: { summary: 'Submit 1-5 star service feedback' } },
      '/reports': { get: { summary: 'Date-filtered operational, technician, inventory & revenue reports' } },
      '/dispatch-map': { get: { summary: 'Service locations & technician coordinates for OpenStreetMap' } },
      '/activity-logs': { get: { summary: 'Tenant-scoped audit trail' } },
    },
  };
}
