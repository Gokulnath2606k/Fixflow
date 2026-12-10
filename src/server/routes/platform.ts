import { Router } from 'express';
import { count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  companies,
  customerProfiles,
  invoices,
  payments,
  serviceRequests,
  subscriptionPlans,
  systemSettings,
  technicianProfiles,
  workOrders,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import { requireAuth, requireRole, type AuthRequest } from '../../middleware/auth.ts';
import { logActivity } from '../helpers.ts';

export const platformRouter = Router();

// Public routes (Landing, Pricing, Contact Us)
platformRouter.get('/public/overview', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    const plans = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.isActive, true))
      .orderBy(subscriptionPlans.monthlyPrice);
    const activeCompanies = await db
      .select({ id: companies.id, name: companies.name, industry: companies.industry })
      .from(companies)
      .where(eq(companies.status, 'ACTIVE'));
    res.json({ plans, companies: activeCompanies });
  } catch (err) {
    console.error('Public overview error:', err);
    res.status(500).json({ error: 'Unable to load platform overview.' });
  }
});

platformRouter.post('/public/contact', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const schema = z.object({
      name: z.string().min(2).max(120),
      email: z.string().email(),
      company: z.string().min(2).max(140),
      teamSize: z.string().max(40).optional(),
      message: z.string().min(10).max(2000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required inquiry fields.' });
      return;
    }

    await logActivity({
      actorName: parsed.data.name,
      actorRole: 'PUBLIC_VISITOR',
      action: 'CONTACT_INQUIRY_SUBMITTED',
      entityType: 'Inquiry',
      entityId: parsed.data.email,
      metadata: parsed.data,
      req,
    });

    res.status(201).json({
      message: 'Thank you. Our onboarding specialists have logged your inquiry and will respond within one business day.',
    });
  } catch (err) {
    console.error('Contact form error:', err);
    res.status(500).json({ error: 'Unable to submit inquiry.' });
  }
});

// Super Admin protected routes
platformRouter.get(
  '/super-admin/dashboard',
  requireAuth,
  requireRole('SUPER_ADMIN'),
  async (_req, res) => {
    try {
      await ensureDatabaseSeeded();
      const [coCount] = await db.select({ value: count() }).from(companies);
      const [custCount] = await db.select({ value: count() }).from(customerProfiles);
      const [techCount] = await db.select({ value: count() }).from(technicianProfiles);
      const [woCount] = await db.select({ value: count() }).from(workOrders);
      const [srCount] = await db.select({ value: count() }).from(serviceRequests);
      const [activeSubCount] = await db
        .select({ value: count() })
        .from(companies)
        .where(eq(companies.subscriptionStatus, 'ACTIVE'));

      const [paidRevenue] = await db
        .select({
          total: sql<string>`COALESCE(SUM(${payments.amount}), 0)`,
        })
        .from(payments)
        .where(eq(payments.status, 'CAPTURED'));

      const allCompanies = await db
        .select({
          id: companies.id,
          name: companies.name,
          industry: companies.industry,
          status: companies.status,
          subscriptionStatus: companies.subscriptionStatus,
          planName: subscriptionPlans.name,
          monthlyPrice: subscriptionPlans.monthlyPrice,
          createdAt: companies.createdAt,
        })
        .from(companies)
        .leftJoin(subscriptionPlans, eq(companies.subscriptionPlanId, subscriptionPlans.id))
        .orderBy(desc(companies.createdAt));

      const mrr = allCompanies
        .filter((c) => c.status === 'ACTIVE' && c.subscriptionStatus === 'ACTIVE')
        .reduce((acc, c) => acc + Number(c.monthlyPrice || 0), 0);

      const recentActivity = await db
        .select()
        .from(activityLogs)
        .orderBy(desc(activityLogs.createdAt))
        .limit(15);

      const invoiceTotals = await db
        .select({
          status: invoices.status,
          total: sql<string>`COALESCE(SUM(${invoices.totalAmount}), 0)`,
        })
        .from(invoices)
        .groupBy(invoices.status);

      res.json({
        kpis: {
          totalCompanies: coCount?.value ?? 0,
          totalCustomers: custCount?.value ?? 0,
          totalTechnicians: techCount?.value ?? 0,
          totalWorkOrders: woCount?.value ?? 0,
          totalServiceRequests: srCount?.value ?? 0,
          activeSubscriptions: activeSubCount?.value ?? 0,
          platformMrr: Number(mrr.toFixed(2)),
          processedInvoiceRevenue: Number(paidRevenue?.total ?? 0),
        },
        companies: allCompanies,
        invoiceTotals,
        recentActivity,
      });
    } catch (err) {
      console.error('Super admin dashboard error:', err);
      res.status(500).json({ error: 'Unable to load Super Admin dashboard.' });
    }
  },
);

platformRouter.get('/super-admin/companies', requireAuth, requireRole('SUPER_ADMIN'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: companies.id,
        slug: companies.slug,
        name: companies.name,
        industry: companies.industry,
        email: companies.email,
        phone: companies.phone,
        status: companies.status,
        subscriptionPlanId: companies.subscriptionPlanId,
        subscriptionStatus: companies.subscriptionStatus,
        planName: subscriptionPlans.name,
        monthlyPrice: subscriptionPlans.monthlyPrice,
        createdAt: companies.createdAt,
      })
      .from(companies)
      .leftJoin(subscriptionPlans, eq(companies.subscriptionPlanId, subscriptionPlans.id))
      .orderBy(desc(companies.createdAt));
    res.json({ companies: rows });
  } catch (err) {
    console.error('List companies error:', err);
    res.status(500).json({ error: 'Unable to load companies.' });
  }
});

platformRouter.post('/super-admin/companies', requireAuth, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(140),
      industry: z.string().min(2).max(100),
      email: z.string().email(),
      phone: z.string().min(6).max(30),
      subscriptionPlanId: z.number().int().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid company details.' });
      return;
    }

    const slug = `${parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')}-${Math.floor(100 + Math.random() * 900)}`;

    const [created] = await db
      .insert(companies)
      .values({
        slug,
        name: parsed.data.name.trim(),
        industry: parsed.data.industry.trim(),
        email: parsed.data.email.trim().toLowerCase(),
        phone: parsed.data.phone.trim(),
        subscriptionPlanId: parsed.data.subscriptionPlanId,
        status: 'ACTIVE',
        subscriptionStatus: 'ACTIVE',
        subscriptionRenewsAt: new Date(Date.now() + 30 * 86400_000),
      })
      .returning();

    await logActivity({
      companyId: created.id,
      user: req.authUser,
      action: 'COMPANY_CREATED',
      entityType: 'Company',
      entityId: created.id,
      metadata: { name: created.name },
      req,
    });

    res.status(201).json({ company: created });
  } catch (err) {
    console.error('Create company error:', err);
    res.status(500).json({ error: 'Unable to create company.' });
  }
});

platformRouter.patch(
  '/super-admin/companies/:id',
  requireAuth,
  requireRole('SUPER_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid company ID.' });
        return;
      }

      const schema = z.object({
        name: z.string().min(2).max(140).optional(),
        industry: z.string().min(2).max(100).optional(),
        status: z.enum(['ACTIVE', 'SUSPENDED', 'TRIAL']).optional(),
        subscriptionPlanId: z.number().int().positive().optional(),
        subscriptionStatus: z.enum(['ACTIVE', 'PAST_DUE', 'CANCELLED']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid update fields.' });
        return;
      }

      const [updated] = await db
        .update(companies)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(companies.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Company not found.' });
        return;
      }

      await logActivity({
        companyId: updated.id,
        user: req.authUser,
        action: parsed.data.status === 'SUSPENDED' ? 'COMPANY_SUSPENDED' : 'COMPANY_UPDATED',
        entityType: 'Company',
        entityId: updated.id,
        metadata: parsed.data,
        req,
      });

      res.json({ company: updated });
    } catch (err) {
      console.error('Update company error:', err);
      res.status(500).json({ error: 'Unable to update company.' });
    }
  },
);

platformRouter.get('/super-admin/plans', requireAuth, requireRole('SUPER_ADMIN'), async (_req, res) => {
  try {
    const plans = await db.select().from(subscriptionPlans).orderBy(subscriptionPlans.monthlyPrice);
    res.json({ plans });
  } catch (err) {
    console.error('Plans fetch error:', err);
    res.status(500).json({ error: 'Unable to load subscription plans.' });
  }
});

platformRouter.post('/super-admin/plans', requireAuth, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      code: z.string().min(2).max(30),
      name: z.string().min(2).max(100),
      targetAudience: z.string().min(4).max(160),
      monthlyPrice: z.string().regex(/^\d+(\.\d{1,2})?$/),
      annualPrice: z.string().regex(/^\d+(\.\d{1,2})?$/),
      maxTechnicians: z.number().int().positive(),
      maxCustomers: z.number().int().positive(),
      maxWorkOrdersPerMonth: z.number().int().positive(),
      features: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid subscription plan payload.' });
      return;
    }

    const [plan] = await db
      .insert(subscriptionPlans)
      .values({ ...parsed.data, code: parsed.data.code.toUpperCase() })
      .returning();

    await logActivity({
      user: req.authUser,
      action: 'SUBSCRIPTION_PLAN_CREATED',
      entityType: 'SubscriptionPlan',
      entityId: plan.id,
      req,
    });

    res.status(201).json({ plan });
  } catch (err) {
    console.error('Create plan error:', err);
    res.status(500).json({ error: 'Unable to create plan.' });
  }
});

platformRouter.get('/super-admin/settings', requireAuth, requireRole('SUPER_ADMIN'), async (_req, res) => {
  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'platform_config'))
      .limit(1);
    res.json({ settings: row?.settingValue ?? {} });
  } catch (err) {
    console.error('Get system settings error:', err);
    res.status(500).json({ error: 'Unable to load system settings.' });
  }
});

platformRouter.put('/super-admin/settings', requireAuth, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const [saved] = await db
      .insert(systemSettings)
      .values({ settingKey: 'platform_config', settingValue: body, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: { settingValue: body, updatedAt: new Date() },
      })
      .returning();

    await logActivity({
      user: req.authUser,
      action: 'SYSTEM_SETTINGS_UPDATED',
      entityType: 'SystemSettings',
      entityId: 'platform_config',
      req,
    });

    res.json({ settings: saved.settingValue });
  } catch (err) {
    console.error('Update system settings error:', err);
    res.status(500).json({ error: 'Unable to update system settings.' });
  }
});
