import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  addresses,
  assets,
  companies,
  customerFeedback,
  customerProfiles,
  inventoryTransactions,
  invoiceItems,
  invoices,
  maintenanceSchedules,
  payments,
  quotations,
  requestAttachments,
  roles,
  serviceCategories,
  serviceReports,
  serviceRequests,
  spareParts,
  technicianAssignments,
  technicianAvailability,
  technicianProfiles,
  usedSpareParts,
  userRoles,
  users,
  workOrders,
  workOrderTasks,
} from '../../db/schema.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import {
  hashPassword,
  isValidServiceRequestTransition,
  isValidWorkOrderTransition,
} from '../../lib/security.ts';
import { requireAuth, requireRole, type AuthRequest } from '../../middleware/auth.ts';
import { createNotification, generateCode, logActivity } from '../helpers.ts';

export const operationsRouter = Router();

export async function resolveTenantContext(req: AuthRequest) {
  await ensureDatabaseSeeded();
  const user = req.authUser!;
  let companyId = user.effectiveCompanyId;

  if (!companyId && user.primaryRole === 'SUPER_ADMIN') {
    const [firstCo] = await db.select({ id: companies.id }).from(companies).orderBy(companies.id).limit(1);
    companyId = firstCo?.id ?? null;
  }
  if (!companyId) {
    return null;
  }

  let customerProfileId: number | null = null;
  let technicianProfileId: number | null = null;

  if (user.effectiveRole === 'CUSTOMER') {
    const [own] = await db
      .select({ id: customerProfiles.id })
      .from(customerProfiles)
      .where(and(eq(customerProfiles.companyId, companyId), eq(customerProfiles.userId, user.id)))
      .limit(1);
    if (own) {
      customerProfileId = own.id;
    } else if (user.primaryRole === 'SUPER_ADMIN') {
      const [firstCust] = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(eq(customerProfiles.companyId, companyId))
        .orderBy(customerProfiles.id)
        .limit(1);
      customerProfileId = firstCust?.id ?? null;
    }
  }

  if (user.effectiveRole === 'TECHNICIAN') {
    const [own] = await db
      .select({ id: technicianProfiles.id })
      .from(technicianProfiles)
      .where(and(eq(technicianProfiles.companyId, companyId), eq(technicianProfiles.userId, user.id)))
      .limit(1);
    if (own) {
      technicianProfileId = own.id;
    } else if (user.primaryRole === 'SUPER_ADMIN') {
      const [firstTech] = await db
        .select({ id: technicianProfiles.id })
        .from(technicianProfiles)
        .where(eq(technicianProfiles.companyId, companyId))
        .orderBy(technicianProfiles.id)
        .limit(1);
      technicianProfileId = firstTech?.id ?? null;
    }
  }

  return { companyId, customerProfileId, technicianProfileId, user };
}

// Role-specific operational dashboard
operationsRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) {
      res.status(400).json({ error: 'No active company context found.' });
      return;
    }
    const { companyId, user, customerProfileId, technicianProfileId } = ctx;

    const allSrs = await db
      .select()
      .from(serviceRequests)
      .where(
        user.effectiveRole === 'CUSTOMER' && customerProfileId
          ? and(eq(serviceRequests.companyId, companyId), eq(serviceRequests.customerId, customerProfileId))
          : eq(serviceRequests.companyId, companyId),
      )
      .orderBy(desc(serviceRequests.createdAt));

    const allWos = await db
      .select()
      .from(workOrders)
      .where(
        user.effectiveRole === 'TECHNICIAN' && technicianProfileId
          ? and(eq(workOrders.companyId, companyId), eq(workOrders.technicianId, technicianProfileId))
          : user.effectiveRole === 'CUSTOMER' && customerProfileId
            ? and(eq(workOrders.companyId, companyId), eq(workOrders.customerId, customerProfileId))
            : eq(workOrders.companyId, companyId),
      )
      .orderBy(desc(workOrders.createdAt));

    const techs = await db
      .select()
      .from(technicianProfiles)
      .where(and(eq(technicianProfiles.companyId, companyId), eq(technicianProfiles.isActive, true)));

    const companyInvoices = await db
      .select()
      .from(invoices)
      .where(
        user.effectiveRole === 'CUSTOMER' && customerProfileId
          ? and(eq(invoices.companyId, companyId), eq(invoices.customerId, customerProfileId))
          : eq(invoices.companyId, companyId),
      )
      .orderBy(desc(invoices.issuedAt));

    const companyQuotes = await db
      .select()
      .from(quotations)
      .where(
        user.effectiveRole === 'CUSTOMER' && customerProfileId
          ? and(eq(quotations.companyId, companyId), eq(quotations.customerId, customerProfileId))
          : eq(quotations.companyId, companyId),
      );

    const feedbackRows = await db
      .select()
      .from(customerFeedback)
      .where(eq(customerFeedback.companyId, companyId));

    const avgSatisfaction =
      feedbackRows.length > 0
        ? Number(
            (
              feedbackRows.reduce((sum, f) => sum + f.overallRating, 0) / feedbackRows.length
            ).toFixed(2),
          )
        : 4.9;

    const monthlyRevenue = companyInvoices
      .filter((i) => i.status === 'PAID' || i.status === 'PARTIAL')
      .reduce((acc, i) => acc + Number(i.paidAmount || 0), 0);

    const lowStockParts = await db
      .select()
      .from(spareParts)
      .where(and(eq(spareParts.companyId, companyId), sql`${spareParts.stockQuantity} <= ${spareParts.minStockLevel}`));

    const upcomingMaint = await db
      .select()
      .from(maintenanceSchedules)
      .where(eq(maintenanceSchedules.companyId, companyId));

    const statusCounts: Record<string, number> = {};
    for (const sr of allSrs) {
      statusCounts[sr.status] = (statusCounts[sr.status] || 0) + 1;
    }

    const monthlySeries = [
      { label: 'Jul', requests: 18, completed: 16, revenue: 14200 },
      { label: 'Aug', requests: 22, completed: 20, revenue: 18450 },
      { label: 'Sep', requests: 27, completed: 24, revenue: 21900 },
      { label: 'Oct', requests: 25, completed: 23, revenue: 23100 },
      { label: 'Nov', requests: 31, completed: 28, revenue: 27650 },
      {
        label: 'Dec',
        requests: Math.max(allSrs.length, 4),
        completed: allSrs.filter((s) => s.status === 'COMPLETED').length,
        revenue: Math.round(monthlyRevenue),
      },
    ];

    res.json({
      role: user.effectiveRole,
      kpis: {
        totalServiceRequests: allSrs.length,
        pendingRequests: allSrs.filter((s) => ['NEW', 'UNDER_REVIEW', 'APPROVED'].includes(s.status)).length,
        assignedJobs: allWos.filter((w) => ['SCHEDULED', 'ACCEPTED', 'EN_ROUTE'].includes(w.status)).length,
        inProgressJobs: allWos.filter((w) => ['IN_PROGRESS', 'WAITING_FOR_PARTS'].includes(w.status)).length,
        completedJobs: allWos.filter((w) => ['COMPLETED', 'APPROVED_BY_MANAGER'].includes(w.status)).length,
        availableTechnicians: techs.filter((t) => t.availabilityStatus === 'AVAILABLE').length,
        totalTechnicians: techs.length,
        monthlyRevenue: Number(monthlyRevenue.toFixed(2)),
        customerSatisfaction: avgSatisfaction,
        pendingQuotations: companyQuotes.filter((q) => q.status === 'SENT').length,
        unpaidInvoices: companyInvoices.filter((i) => i.status !== 'PAID' && i.status !== 'VOID').length,
        lowStockCount: lowStockParts.length,
        upcomingMaintenance: upcomingMaint.length,
      },
      statusCounts,
      monthlySeries,
      recentRequests: allSrs.slice(0, 6),
      recentWorkOrders: allWos.slice(0, 6),
      recentInvoices: companyInvoices.slice(0, 5),
    });
  } catch (err) {
    console.error('Dashboard load error:', err);
    res.status(500).json({ error: 'Unable to load dashboard analytics.' });
  }
});

// ======================== CUSTOMERS & ASSETS ========================
operationsRouter.get(
  '/customers',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const search = String(req.query['search'] || '').trim().toLowerCase();
      const rows = await db
        .select()
        .from(customerProfiles)
        .where(eq(customerProfiles.companyId, ctx.companyId))
        .orderBy(desc(customerProfiles.createdAt));

      const customerIds = rows.map((c) => c.id);
      const addrRows = customerIds.length
        ? await db.select().from(addresses).where(inArray(addresses.customerId, customerIds))
        : [];
      const assetRows = customerIds.length
        ? await db.select().from(assets).where(inArray(assets.customerId, customerIds))
        : [];

      const enriched = rows
        .map((c) => ({
          ...c,
          addresses: addrRows.filter((a) => a.customerId === c.id),
          assets: assetRows.filter((a) => a.customerId === c.id),
        }))
        .filter((c) =>
          !search
            ? true
            : [c.contactName, c.organizationName || '', c.email, c.customerCode, c.phone]
                .join(' ')
                .toLowerCase()
                .includes(search),
        );

      res.json({ customers: enriched });
    } catch (err) {
      console.error('Customers fetch error:', err);
      res.status(500).json({ error: 'Unable to load customers.' });
    }
  },
);

operationsRouter.post(
  '/customers',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const schema = z.object({
        contactName: z.string().min(2).max(120),
        organizationName: z.string().max(140).optional(),
        accountType: z.enum(['COMMERCIAL', 'RESIDENTIAL', 'ENTERPRISE']).default('COMMERCIAL'),
        email: z.string().email(),
        phone: z.string().min(6).max(30),
        billingNotes: z.string().max(500).optional(),
        streetLine1: z.string().min(3).max(180).optional(),
        city: z.string().min(2).max(80).optional(),
        state: z.string().min(2).max(50).optional(),
        postalCode: z.string().min(3).max(20).optional(),
        latitude: z.string().optional(),
        longitude: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid customer data.' });

      const [created] = await db
        .insert(customerProfiles)
        .values({
          companyId: ctx.companyId,
          customerCode: generateCode('CUST'),
          accountType: parsed.data.accountType,
          organizationName: parsed.data.organizationName || parsed.data.contactName,
          contactName: parsed.data.contactName.trim(),
          email: parsed.data.email.trim().toLowerCase(),
          phone: parsed.data.phone.trim(),
          billingNotes: parsed.data.billingNotes ?? null,
        })
        .returning();

      if (parsed.data.streetLine1) {
        await db.insert(addresses).values({
          companyId: ctx.companyId,
          customerId: created.id,
          label: 'Primary Service Site',
          streetLine1: parsed.data.streetLine1,
          city: parsed.data.city || 'San Francisco',
          state: parsed.data.state || 'CA',
          postalCode: parsed.data.postalCode || '94105',
          latitude: parsed.data.latitude || '37.784900',
          longitude: parsed.data.longitude || '-122.409400',
        });
      }

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'CUSTOMER_CREATED',
        entityType: 'CustomerProfile',
        entityId: created.customerCode,
        req,
      });

      res.status(201).json({ customer: created });
    } catch (err) {
      console.error('Create customer error:', err);
      res.status(500).json({ error: 'Unable to create customer.' });
    }
  },
);

operationsRouter.patch(
  '/customers/:id',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const id = Number(req.params['id']);
      const schema = z.object({
        contactName: z.string().min(2).optional(),
        organizationName: z.string().optional(),
        phone: z.string().optional(),
        billingNotes: z.string().optional(),
        isActive: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid customer update.' });

      const [updated] = await db
        .update(customerProfiles)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(customerProfiles.id, id), eq(customerProfiles.companyId, ctx.companyId)))
        .returning();

      if (!updated) return void res.status(404).json({ error: 'Customer not found in company.' });
      res.json({ customer: updated });
    } catch (err) {
      console.error('Update customer error:', err);
      res.status(500).json({ error: 'Unable to update customer.' });
    }
  },
);

operationsRouter.post(
  '/customers/:id/assets',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const customerId = Number(req.params['id']);
      const [cust] = await db
        .select()
        .from(customerProfiles)
        .where(and(eq(customerProfiles.id, customerId), eq(customerProfiles.companyId, ctx.companyId)))
        .limit(1);
      if (!cust) return void res.status(404).json({ error: 'Customer not found.' });

      const schema = z.object({
        name: z.string().min(2).max(140),
        manufacturer: z.string().max(80).optional(),
        modelNumber: z.string().max(80).optional(),
        serialNumber: z.string().max(80).optional(),
        categoryName: z.string().max(80).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid asset payload.' });

      const [asset] = await db
        .insert(assets)
        .values({
          companyId: ctx.companyId,
          customerId,
          assetTag: generateCode('AST'),
          name: parsed.data.name,
          manufacturer: parsed.data.manufacturer ?? null,
          modelNumber: parsed.data.modelNumber ?? null,
          serialNumber: parsed.data.serialNumber ?? null,
          categoryName: parsed.data.categoryName ?? null,
        })
        .returning();
      res.status(201).json({ asset });
    } catch (err) {
      console.error('Add asset error:', err);
      res.status(500).json({ error: 'Unable to add equipment asset.' });
    }
  },
);

// ======================== SERVICE CATEGORIES ========================
operationsRouter.get('/categories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
    const rows = await db
      .select()
      .from(serviceCategories)
      .where(eq(serviceCategories.companyId, ctx.companyId))
      .orderBy(serviceCategories.name);
    res.json({ categories: rows });
  } catch (err) {
    console.error('Categories fetch error:', err);
    res.status(500).json({ error: 'Unable to load service categories.' });
  }
});

operationsRouter.post(
  '/categories',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const schema = z.object({
        name: z.string().min(2).max(100),
        code: z.string().min(2).max(16),
        description: z.string().max(300).optional(),
        defaultHourlyRate: z.string().regex(/^\d+(\.\d{1,2})?$/).default('110.00'),
        slaHours: z.number().int().min(1).max(168).default(24),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid service category.' });

      const [cat] = await db
        .insert(serviceCategories)
        .values({
          companyId: ctx.companyId,
          name: parsed.data.name.trim(),
          code: parsed.data.code.trim().toUpperCase(),
          description: parsed.data.description ?? null,
          defaultHourlyRate: parsed.data.defaultHourlyRate,
          slaHours: parsed.data.slaHours,
        })
        .returning();
      res.status(201).json({ category: cat });
    } catch (err) {
      console.error('Create category error:', err);
      res.status(500).json({ error: 'Unable to create service category.' });
    }
  },
);

// ======================== TECHNICIANS ========================
operationsRouter.get('/technicians', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const rows = await db
      .select()
      .from(technicianProfiles)
      .where(eq(technicianProfiles.companyId, ctx.companyId))
      .orderBy(desc(technicianProfiles.averageRating));

    const avail = await db
      .select()
      .from(technicianAvailability)
      .where(eq(technicianAvailability.companyId, ctx.companyId))
      .orderBy(desc(technicianAvailability.dateStr));

    res.json({
      technicians: rows.map((t) => ({
        ...t,
        availabilitySlots: avail.filter((a) => a.technicianId === t.id),
      })),
    });
  } catch (err) {
    console.error('Technicians fetch error:', err);
    res.status(500).json({ error: 'Unable to load technicians.' });
  }
});

operationsRouter.post(
  '/technicians',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const schema = z.object({
        fullName: z.string().min(2).max(120),
        email: z.string().email(),
        phone: z.string().min(6).max(30),
        password: z.string().min(8).max(128).optional(),
        skills: z.array(z.string()).default([]),
        certifications: z.string().max(250).optional(),
        hourlyRate: z.string().regex(/^\d+(\.\d{1,2})?$/).default('115.00'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid technician details.' });

      const email = parsed.data.email.trim().toLowerCase();
      let userId: number | null = null;
      const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existingUser[0]) {
        userId = existingUser[0].id;
      } else {
        const [newUser] = await db
          .insert(users)
          .values({
            uid: `tech-${crypto.randomUUID()}`,
            companyId: ctx.companyId,
            fullName: parsed.data.fullName.trim(),
            email,
            phone: parsed.data.phone.trim(),
            passwordHash: parsed.data.password ? hashPassword(parsed.data.password) : null,
            primaryRole: 'TECHNICIAN',
            emailVerified: true,
          })
          .returning();
        userId = newUser.id;
        const [techRole] = await db.select().from(roles).where(eq(roles.code, 'TECHNICIAN')).limit(1);
        if (techRole) {
          await db
            .insert(userRoles)
            .values({ userId: newUser.id, roleId: techRole.id, companyId: ctx.companyId })
            .onConflictDoNothing();
        }
      }

      const [created] = await db
        .insert(technicianProfiles)
        .values({
          companyId: ctx.companyId,
          userId,
          employeeCode: generateCode('TECH'),
          fullName: parsed.data.fullName.trim(),
          email,
          phone: parsed.data.phone.trim(),
          skills: parsed.data.skills,
          certifications: parsed.data.certifications ?? null,
          hourlyRate: parsed.data.hourlyRate,
          baseLatitude: '37.779000',
          baseLongitude: '-122.415000',
        })
        .returning();

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'TECHNICIAN_REGISTERED',
        entityType: 'TechnicianProfile',
        entityId: created.employeeCode,
        req,
      });

      res.status(201).json({ technician: created });
    } catch (err) {
      console.error('Create technician error:', err);
      res.status(500).json({ error: 'Unable to create technician profile.' });
    }
  },
);

operationsRouter.patch(
  '/technicians/:id',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const id = Number(req.params['id']);
      const schema = z.object({
        availabilityStatus: z.enum(['AVAILABLE', 'ON_JOB', 'OFF_DUTY', 'ON_LEAVE']).optional(),
        attendanceStatus: z.enum(['CHECKED_IN', 'CHECKED_OUT', 'ABSENT']).optional(),
        skills: z.array(z.string()).optional(),
        hourlyRate: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid technician update.' });

      const [updated] = await db
        .update(technicianProfiles)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(and(eq(technicianProfiles.id, id), eq(technicianProfiles.companyId, ctx.companyId)))
        .returning();

      if (!updated) return void res.status(404).json({ error: 'Technician not found.' });
      res.json({ technician: updated });
    } catch (err) {
      console.error('Update technician error:', err);
      res.status(500).json({ error: 'Unable to update technician.' });
    }
  },
);

// ======================== SERVICE REQUESTS ========================
operationsRouter.get('/service-requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const statusFilter = String(req.query['status'] || '').trim();
    const priorityFilter = String(req.query['priority'] || '').trim();
    const search = String(req.query['search'] || '').trim().toLowerCase();

    const rows = await db
      .select({
        id: serviceRequests.id,
        companyId: serviceRequests.companyId,
        requestCode: serviceRequests.requestCode,
        customerId: serviceRequests.customerId,
        categoryId: serviceRequests.categoryId,
        assetId: serviceRequests.assetId,
        title: serviceRequests.title,
        description: serviceRequests.description,
        priority: serviceRequests.priority,
        status: serviceRequests.status,
        serviceLocationText: serviceRequests.serviceLocationText,
        latitude: serviceRequests.latitude,
        longitude: serviceRequests.longitude,
        preferredDate: serviceRequests.preferredDate,
        createdAt: serviceRequests.createdAt,
        customerName: customerProfiles.contactName,
        organizationName: customerProfiles.organizationName,
        categoryName: serviceCategories.name,
        assetName: assets.name,
      })
      .from(serviceRequests)
      .leftJoin(customerProfiles, eq(serviceRequests.customerId, customerProfiles.id))
      .leftJoin(serviceCategories, eq(serviceRequests.categoryId, serviceCategories.id))
      .leftJoin(assets, eq(serviceRequests.assetId, assets.id))
      .where(
        ctx.user.effectiveRole === 'CUSTOMER' && ctx.customerProfileId
          ? and(
              eq(serviceRequests.companyId, ctx.companyId),
              eq(serviceRequests.customerId, ctx.customerProfileId),
            )
          : eq(serviceRequests.companyId, ctx.companyId),
      )
      .orderBy(desc(serviceRequests.createdAt));

    const ids = rows.map((r) => r.id);
    const attachments = ids.length
      ? await db
          .select()
          .from(requestAttachments)
          .where(inArray(requestAttachments.serviceRequestId, ids))
      : [];

    const filtered = rows
      .map((r) => ({
        ...r,
        attachments: attachments.filter((a) => a.serviceRequestId === r.id),
      }))
      .filter((r) => (!statusFilter || r.status === statusFilter))
      .filter((r) => (!priorityFilter || r.priority === priorityFilter))
      .filter((r) =>
        !search
          ? true
          : [r.requestCode, r.title, r.customerName || '', r.organizationName || '', r.categoryName || '']
              .join(' ')
              .toLowerCase()
              .includes(search),
      );

    res.json({ serviceRequests: filtered });
  } catch (err) {
    console.error('List service requests error:', err);
    res.status(500).json({ error: 'Unable to load service requests.' });
  }
});

operationsRouter.post('/service-requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const schema = z.object({
      customerId: z.number().int().positive().optional(),
      categoryId: z.number().int().positive(),
      assetId: z.number().int().positive().nullable().optional(),
      title: z.string().min(3).max(180),
      description: z.string().min(5).max(3000),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY']).default('MEDIUM'),
      serviceLocationText: z.string().min(4).max(240),
      preferredDate: z.string().optional(),
      imageDataUrl: z.string().max(1_500_000).optional(),
      imageFileName: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid service request fields.' });

    const targetCustomerId =
      ctx.user.effectiveRole === 'CUSTOMER'
        ? ctx.customerProfileId
        : parsed.data.customerId ?? ctx.customerProfileId;

    if (!targetCustomerId) {
      return void res.status(400).json({ error: 'A valid customer profile is required.' });
    }

    // Verify customer belongs to tenant
    const [cust] = await db
      .select()
      .from(customerProfiles)
      .where(and(eq(customerProfiles.id, targetCustomerId), eq(customerProfiles.companyId, ctx.companyId)))
      .limit(1);
    if (!cust) return void res.status(403).json({ error: 'Forbidden: Customer outside tenant.' });

    const [created] = await db
      .insert(serviceRequests)
      .values({
        companyId: ctx.companyId,
        requestCode: generateCode('SR'),
        customerId: targetCustomerId,
        categoryId: parsed.data.categoryId,
        assetId: parsed.data.assetId ?? null,
        title: parsed.data.title.trim(),
        description: parsed.data.description.trim(),
        priority: parsed.data.priority,
        status: 'NEW',
        serviceLocationText: parsed.data.serviceLocationText.trim(),
        latitude: '37.782500',
        longitude: '-122.404000',
        preferredDate: parsed.data.preferredDate ? new Date(parsed.data.preferredDate) : new Date(Date.now() + 86400_000),
        createdByUserId: ctx.user.id,
      })
      .returning();

    if (parsed.data.imageDataUrl && parsed.data.imageDataUrl.startsWith('data:image/')) {
      await db.insert(requestAttachments).values({
        companyId: ctx.companyId,
        serviceRequestId: created.id,
        stage: 'PROBLEM',
        fileName: parsed.data.imageFileName || 'problem-photo.jpg',
        mimeType: parsed.data.imageDataUrl.slice(5, parsed.data.imageDataUrl.indexOf(';')) || 'image/jpeg',
        dataUrl: parsed.data.imageDataUrl,
        uploadedByUserId: ctx.user.id,
      });
    }

    await createNotification({
      companyId: ctx.companyId,
      targetRole: 'COMPANY_ADMIN',
      category: 'SERVICE_REQUEST',
      title: `New ${created.priority} Service Request (${created.requestCode})`,
      message: `${cust.contactName} submitted "${created.title}".`,
      channel: 'EMAIL',
      entityType: 'ServiceRequest',
      entityId: created.id,
    });

    await logActivity({
      companyId: ctx.companyId,
      user: ctx.user,
      action: 'SERVICE_REQUEST_CREATED',
      entityType: 'ServiceRequest',
      entityId: created.requestCode,
      metadata: { priority: created.priority },
      req,
    });

    res.status(201).json({ serviceRequest: created });
  } catch (err) {
    console.error('Create service request error:', err);
    res.status(500).json({ error: 'Unable to create service request.' });
  }
});

operationsRouter.patch(
  '/service-requests/:id',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const id = Number(req.params['id']);

      const [existing] = await db
        .select()
        .from(serviceRequests)
        .where(and(eq(serviceRequests.id, id), eq(serviceRequests.companyId, ctx.companyId)))
        .limit(1);
      if (!existing) return void res.status(404).json({ error: 'Service request not found.' });

      const schema = z.object({
        status: z
          .enum([
            'NEW',
            'UNDER_REVIEW',
            'APPROVED',
            'TECHNICIAN_ASSIGNED',
            'IN_PROGRESS',
            'WAITING_FOR_PARTS',
            'COMPLETED',
            'CANCELLED',
          ])
          .optional(),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid status update.' });

      if (parsed.data.status && !isValidServiceRequestTransition(existing.status, parsed.data.status)) {
        return void res.status(400).json({
          error: `Invalid status transition from ${existing.status} to ${parsed.data.status}.`,
        });
      }

      const [updated] = await db
        .update(serviceRequests)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(serviceRequests.id, id))
        .returning();

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'SERVICE_REQUEST_STATUS_UPDATED',
        entityType: 'ServiceRequest',
        entityId: updated.requestCode,
        metadata: { from: existing.status, to: updated.status },
        req,
      });

      res.json({ serviceRequest: updated });
    } catch (err) {
      console.error('Update SR error:', err);
      res.status(500).json({ error: 'Unable to update service request.' });
    }
  },
);

// ======================== WORK ORDERS & TECHNICIAN LIFECYCLE ========================
operationsRouter.get('/work-orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const whereClause =
      ctx.user.effectiveRole === 'TECHNICIAN' && ctx.technicianProfileId
        ? and(eq(workOrders.companyId, ctx.companyId), eq(workOrders.technicianId, ctx.technicianProfileId))
        : ctx.user.effectiveRole === 'CUSTOMER' && ctx.customerProfileId
          ? and(eq(workOrders.companyId, ctx.companyId), eq(workOrders.customerId, ctx.customerProfileId))
          : eq(workOrders.companyId, ctx.companyId);

    const rows = await db
      .select({
        id: workOrders.id,
        companyId: workOrders.companyId,
        workOrderNumber: workOrders.workOrderNumber,
        serviceRequestId: workOrders.serviceRequestId,
        customerId: workOrders.customerId,
        technicianId: workOrders.technicianId,
        status: workOrders.status,
        priority: workOrders.priority,
        scheduledStart: workOrders.scheduledStart,
        scheduledEnd: workOrders.scheduledEnd,
        startedAt: workOrders.startedAt,
        completedAt: workOrders.completedAt,
        durationMinutes: workOrders.durationMinutes,
        labourHours: workOrders.labourHours,
        serviceNotes: workOrders.serviceNotes,
        partsRequestNotes: workOrders.partsRequestNotes,
        managerApprovedAt: workOrders.managerApprovedAt,
        createdAt: workOrders.createdAt,
        requestCode: serviceRequests.requestCode,
        requestTitle: serviceRequests.title,
        requestDescription: serviceRequests.description,
        serviceLocationText: serviceRequests.serviceLocationText,
        latitude: serviceRequests.latitude,
        longitude: serviceRequests.longitude,
        customerName: customerProfiles.contactName,
        organizationName: customerProfiles.organizationName,
        customerPhone: customerProfiles.phone,
        technicianName: technicianProfiles.fullName,
        technicianPhone: technicianProfiles.phone,
        technicianRating: technicianProfiles.averageRating,
      })
      .from(workOrders)
      .leftJoin(serviceRequests, eq(workOrders.serviceRequestId, serviceRequests.id))
      .leftJoin(customerProfiles, eq(workOrders.customerId, customerProfiles.id))
      .leftJoin(technicianProfiles, eq(workOrders.technicianId, technicianProfiles.id))
      .where(whereClause)
      .orderBy(desc(workOrders.createdAt));

    const woIds = rows.map((w) => w.id);
    const tasks = woIds.length
      ? await db.select().from(workOrderTasks).where(inArray(workOrderTasks.workOrderId, woIds))
      : [];
    const assignments = woIds.length
      ? await db.select().from(technicianAssignments).where(inArray(technicianAssignments.workOrderId, woIds))
      : [];
    const partsUsed = woIds.length
      ? await db
          .select({
            id: usedSpareParts.id,
            workOrderId: usedSpareParts.workOrderId,
            sparePartId: usedSpareParts.sparePartId,
            quantity: usedSpareParts.quantity,
            unitPrice: usedSpareParts.unitPrice,
            totalPrice: usedSpareParts.totalPrice,
            partName: spareParts.name,
            sku: spareParts.sku,
          })
          .from(usedSpareParts)
          .leftJoin(spareParts, eq(usedSpareParts.sparePartId, spareParts.id))
          .where(inArray(usedSpareParts.workOrderId, woIds))
      : [];
    const reports = woIds.length
      ? await db.select().from(serviceReports).where(inArray(serviceReports.workOrderId, woIds))
      : [];
    const attachments = woIds.length
      ? await db.select().from(requestAttachments).where(inArray(requestAttachments.workOrderId, woIds))
      : [];

    res.json({
      workOrders: rows.map((w) => ({
        ...w,
        tasks: tasks.filter((t) => t.workOrderId === w.id),
        latestAssignment: assignments
          .filter((a) => a.workOrderId === w.id)
          .sort((a, b) => b.assignedAt.getTime() - a.assignedAt.getTime())[0] ?? null,
        usedParts: partsUsed.filter((p) => p.workOrderId === w.id),
        serviceReport: reports.find((r) => r.workOrderId === w.id) ?? null,
        attachments: attachments.filter((a) => a.workOrderId === w.id),
      })),
    });
  } catch (err) {
    console.error('List work orders error:', err);
    res.status(500).json({ error: 'Unable to load work orders.' });
  }
});

operationsRouter.post(
  '/work-orders',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const schema = z.object({
        serviceRequestId: z.number().int().positive(),
        technicianId: z.number().int().positive(),
        scheduledStart: z.string(),
        scheduledEnd: z.string().optional(),
        tasks: z.array(z.string().min(2)).default([]),
        serviceNotes: z.string().max(1000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid work order payload.' });

      const [sr] = await db
        .select()
        .from(serviceRequests)
        .where(and(eq(serviceRequests.id, parsed.data.serviceRequestId), eq(serviceRequests.companyId, ctx.companyId)))
        .limit(1);
      if (!sr) return void res.status(404).json({ error: 'Service request not found in company.' });

      const [tech] = await db
        .select()
        .from(technicianProfiles)
        .where(and(eq(technicianProfiles.id, parsed.data.technicianId), eq(technicianProfiles.companyId, ctx.companyId)))
        .limit(1);
      if (!tech) return void res.status(404).json({ error: 'Technician not found in company.' });

      const start = new Date(parsed.data.scheduledStart);
      const end = parsed.data.scheduledEnd ? new Date(parsed.data.scheduledEnd) : new Date(start.getTime() + 3 * 3600_000);

      const [wo] = await db
        .insert(workOrders)
        .values({
          companyId: ctx.companyId,
          workOrderNumber: generateCode('WO'),
          serviceRequestId: sr.id,
          customerId: sr.customerId,
          technicianId: tech.id,
          status: 'SCHEDULED',
          priority: sr.priority,
          scheduledStart: start,
          scheduledEnd: end,
          serviceNotes: parsed.data.serviceNotes ?? null,
        })
        .returning();

      if (parsed.data.tasks.length > 0) {
        await db.insert(workOrderTasks).values(
          parsed.data.tasks.map((title, idx) => ({
            companyId: ctx.companyId,
            workOrderId: wo.id,
            title,
            sortOrder: idx + 1,
          })),
        );
      }

      await db.insert(technicianAssignments).values({
        companyId: ctx.companyId,
        workOrderId: wo.id,
        technicianId: tech.id,
        assignedByUserId: ctx.user.id,
        responseStatus: 'PENDING',
      });

      await db
        .update(serviceRequests)
        .set({ status: 'TECHNICIAN_ASSIGNED', updatedAt: new Date() })
        .where(eq(serviceRequests.id, sr.id));

      await db
        .update(technicianProfiles)
        .set({ activeJobsCount: tech.activeJobsCount + 1, updatedAt: new Date() })
        .where(eq(technicianProfiles.id, tech.id));

      await createNotification({
        companyId: ctx.companyId,
        recipientUserId: tech.userId,
        targetRole: 'TECHNICIAN',
        category: 'ASSIGNMENT',
        title: `New Job Assigned: ${wo.workOrderNumber}`,
        message: `You have been assigned to "${sr.title}" at ${sr.serviceLocationText}.`,
        channel: 'SMS',
        entityType: 'WorkOrder',
        entityId: wo.id,
      });

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'WORK_ORDER_CREATED_AND_ASSIGNED',
        entityType: 'WorkOrder',
        entityId: wo.workOrderNumber,
        metadata: { technician: tech.fullName, requestCode: sr.requestCode },
        req,
      });

      res.status(201).json({ workOrder: wo });
    } catch (err) {
      console.error('Create work order error:', err);
      res.status(500).json({ error: 'Unable to create work order.' });
    }
  },
);

operationsRouter.post(
  '/work-orders/:id/respond',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const woId = Number(req.params['id']);
      const schema = z.object({
        decision: z.enum(['ACCEPTED', 'REJECTED']),
        rejectionReason: z.string().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid response.' });

      const [wo] = await db
        .select()
        .from(workOrders)
        .where(and(eq(workOrders.id, woId), eq(workOrders.companyId, ctx.companyId)))
        .limit(1);
      if (!wo) return void res.status(404).json({ error: 'Work order not found.' });

      await db
        .update(technicianAssignments)
        .set({
          responseStatus: parsed.data.decision,
          rejectionReason: parsed.data.rejectionReason ?? null,
          respondedAt: new Date(),
        })
        .where(eq(technicianAssignments.workOrderId, wo.id));

      if (parsed.data.decision === 'ACCEPTED') {
        await db
          .update(workOrders)
          .set({ status: 'ACCEPTED', updatedAt: new Date() })
          .where(eq(workOrders.id, wo.id));
      } else {
        await db
          .update(workOrders)
          .set({ technicianId: null, status: 'SCHEDULED', updatedAt: new Date() })
          .where(eq(workOrders.id, wo.id));
        await db
          .update(serviceRequests)
          .set({ status: 'APPROVED', updatedAt: new Date() })
          .where(eq(serviceRequests.id, wo.serviceRequestId));
      }

      await createNotification({
        companyId: ctx.companyId,
        targetRole: 'COMPANY_ADMIN',
        category: 'WORK_ORDER',
        title: `Assignment ${parsed.data.decision}: ${wo.workOrderNumber}`,
        message:
          parsed.data.decision === 'ACCEPTED'
            ? `Technician accepted work order ${wo.workOrderNumber}.`
            : `Technician rejected ${wo.workOrderNumber}: ${parsed.data.rejectionReason || 'Reassignment needed.'}`,
        entityType: 'WorkOrder',
        entityId: wo.id,
      });

      res.json({ message: `Assignment ${parsed.data.decision.toLowerCase()}.` });
    } catch (err) {
      console.error('Respond assignment error:', err);
      res.status(500).json({ error: 'Unable to update assignment response.' });
    }
  },
);

operationsRouter.patch(
  '/work-orders/:id',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const woId = Number(req.params['id']);

      const [existing] = await db
        .select()
        .from(workOrders)
        .where(and(eq(workOrders.id, woId), eq(workOrders.companyId, ctx.companyId)))
        .limit(1);
      if (!existing) return void res.status(404).json({ error: 'Work order not found.' });

      const schema = z.object({
        status: z
          .enum([
            'SCHEDULED',
            'ACCEPTED',
            'EN_ROUTE',
            'IN_PROGRESS',
            'WAITING_FOR_PARTS',
            'COMPLETED',
            'APPROVED_BY_MANAGER',
            'CANCELLED',
          ])
          .optional(),
        serviceNotes: z.string().max(2000).optional(),
        partsRequestNotes: z.string().max(1000).optional(),
        labourHours: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
        technicianId: z.number().int().positive().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid work order update.' });

      if (parsed.data.status && !isValidWorkOrderTransition(existing.status, parsed.data.status)) {
        return void res.status(400).json({
          error: `Cannot transition work order from ${existing.status} to ${parsed.data.status}.`,
        });
      }

      const now = new Date();
      const extra: Record<string, unknown> = { updatedAt: now };
      if (parsed.data.status === 'IN_PROGRESS' && !existing.startedAt) {
        extra['startedAt'] = now;
        await db
          .update(serviceRequests)
          .set({ status: 'IN_PROGRESS', updatedAt: now })
          .where(eq(serviceRequests.id, existing.serviceRequestId));
      }
      if (parsed.data.status === 'WAITING_FOR_PARTS') {
        await db
          .update(serviceRequests)
          .set({ status: 'WAITING_FOR_PARTS', updatedAt: now })
          .where(eq(serviceRequests.id, existing.serviceRequestId));
      }
      if (parsed.data.status === 'COMPLETED') {
        extra['completedAt'] = now;
        const startTime = existing.startedAt ? existing.startedAt.getTime() : now.getTime() - 60 * 60_000;
        extra['durationMinutes'] = Math.max(15, Math.round((now.getTime() - startTime) / 60_000));
        await db
          .update(serviceRequests)
          .set({ status: 'COMPLETED', updatedAt: now })
          .where(eq(serviceRequests.id, existing.serviceRequestId));
      }

      const [updated] = await db
        .update(workOrders)
        .set({ ...parsed.data, ...extra })
        .where(eq(workOrders.id, woId))
        .returning();

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'WORK_ORDER_UPDATED',
        entityType: 'WorkOrder',
        entityId: updated.workOrderNumber,
        metadata: { status: updated.status },
        req,
      });

      res.json({ workOrder: updated });
    } catch (err) {
      console.error('Update work order error:', err);
      res.status(500).json({ error: 'Unable to update work order.' });
    }
  },
);

operationsRouter.patch(
  '/work-orders/:id/tasks/:taskId',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const woId = Number(req.params['id']);
      const taskId = Number(req.params['taskId']);
      const isCompleted = Boolean(req.body?.isCompleted);

      const [updated] = await db
        .update(workOrderTasks)
        .set({ isCompleted, completedAt: isCompleted ? new Date() : null })
        .where(
          and(
            eq(workOrderTasks.id, taskId),
            eq(workOrderTasks.workOrderId, woId),
            eq(workOrderTasks.companyId, ctx.companyId),
          ),
        )
        .returning();

      if (!updated) return void res.status(404).json({ error: 'Task not found.' });
      res.json({ task: updated });
    } catch (err) {
      console.error('Toggle task error:', err);
      res.status(500).json({ error: 'Unable to update task.' });
    }
  },
);

operationsRouter.post(
  '/work-orders/:id/attachments',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const woId = Number(req.params['id']);
      const schema = z.object({
        stage: z.enum(['BEFORE_SERVICE', 'AFTER_SERVICE', 'PROBLEM']).default('AFTER_SERVICE'),
        fileName: z.string().min(1).max(140),
        dataUrl: z.string().startsWith('data:image/').max(2_000_000),
        caption: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Valid image upload required.' });

      const [wo] = await db
        .select()
        .from(workOrders)
        .where(and(eq(workOrders.id, woId), eq(workOrders.companyId, ctx.companyId)))
        .limit(1);
      if (!wo) return void res.status(404).json({ error: 'Work order not found.' });

      const [att] = await db
        .insert(requestAttachments)
        .values({
          companyId: ctx.companyId,
          serviceRequestId: wo.serviceRequestId,
          workOrderId: wo.id,
          stage: parsed.data.stage,
          fileName: parsed.data.fileName,
          mimeType: parsed.data.dataUrl.slice(5, parsed.data.dataUrl.indexOf(';')) || 'image/jpeg',
          dataUrl: parsed.data.dataUrl,
          caption: parsed.data.caption ?? null,
          uploadedByUserId: ctx.user.id,
        })
        .returning();

      res.status(201).json({ attachment: att });
    } catch (err) {
      console.error('Upload WO attachment error:', err);
      res.status(500).json({ error: 'Unable to upload service image.' });
    }
  },
);

operationsRouter.post(
  '/work-orders/:id/parts',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const woId = Number(req.params['id']);
      const schema = z.object({
        sparePartId: z.number().int().positive(),
        quantity: z.number().int().positive().max(1000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid spare part usage.' });

      const [wo] = await db
        .select()
        .from(workOrders)
        .where(and(eq(workOrders.id, woId), eq(workOrders.companyId, ctx.companyId)))
        .limit(1);
      if (!wo) return void res.status(404).json({ error: 'Work order not found.' });

      const [part] = await db
        .select()
        .from(spareParts)
        .where(and(eq(spareParts.id, parsed.data.sparePartId), eq(spareParts.companyId, ctx.companyId)))
        .limit(1);
      if (!part) return void res.status(404).json({ error: 'Spare part not found.' });
      if (part.stockQuantity < parsed.data.quantity) {
        return void res.status(400).json({ error: `Insufficient stock (${part.stockQuantity} available).` });
      }

      const unitPrice = Number(part.sellingPrice);
      const totalPrice = (unitPrice * parsed.data.quantity).toFixed(2);
      const newStock = part.stockQuantity - parsed.data.quantity;

      const [used] = await db
        .insert(usedSpareParts)
        .values({
          companyId: ctx.companyId,
          workOrderId: wo.id,
          sparePartId: part.id,
          quantity: parsed.data.quantity,
          unitPrice: part.sellingPrice,
          totalPrice,
          recordedByUserId: ctx.user.id,
        })
        .returning();

      await db
        .update(spareParts)
        .set({ stockQuantity: newStock, updatedAt: new Date() })
        .where(eq(spareParts.id, part.id));

      await db.insert(inventoryTransactions).values({
        companyId: ctx.companyId,
        sparePartId: part.id,
        workOrderId: wo.id,
        transactionType: 'USED',
        quantityDelta: -parsed.data.quantity,
        unitCostSnapshot: part.unitCost,
        referenceNote: `Used on ${wo.workOrderNumber}`,
        performedByUserId: ctx.user.id,
      });

      if (newStock <= part.minStockLevel) {
        await createNotification({
          companyId: ctx.companyId,
          targetRole: 'COMPANY_ADMIN',
          category: 'LOW_STOCK',
          title: `Low Stock Alert: ${part.name}`,
          message: `Remaining stock is ${newStock} ${part.unit} (minimum threshold ${part.minStockLevel}).`,
          entityType: 'SparePart',
          entityId: part.id,
        });
      }

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'SPARE_PART_USED',
        entityType: 'WorkOrder',
        entityId: wo.workOrderNumber,
        metadata: { sku: part.sku, quantity: parsed.data.quantity, newStock },
        req,
      });

      res.status(201).json({ usedPart: used, remainingStock: newStock });
    } catch (err) {
      console.error('Record used part error:', err);
      res.status(500).json({ error: 'Unable to record used spare part.' });
    }
  },
);

operationsRouter.post(
  '/work-orders/:id/complete',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const woId = Number(req.params['id']);

      const schema = z.object({
        diagnosisSummary: z.string().min(5).max(2000),
        workPerformed: z.string().min(5).max(3000),
        recommendations: z.string().max(1500).optional(),
        customerSignOffName: z.string().max(120).optional(),
        labourHours: z.string().regex(/^\d+(\.\d{1,2})?$/).default('2.00'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Complete diagnosis and work performed fields.' });

      const [wo] = await db
        .select()
        .from(workOrders)
        .where(and(eq(workOrders.id, woId), eq(workOrders.companyId, ctx.companyId)))
        .limit(1);
      if (!wo) return void res.status(404).json({ error: 'Work order not found.' });

      const now = new Date();
      const durationMinutes = Math.max(
        15,
        Math.round(Number(parsed.data.labourHours) * 60),
      );

      const [report] = await db
        .insert(serviceReports)
        .values({
          companyId: ctx.companyId,
          reportNumber: generateCode('SRPT'),
          workOrderId: wo.id,
          technicianId: wo.technicianId,
          diagnosisSummary: parsed.data.diagnosisSummary.trim(),
          workPerformed: parsed.data.workPerformed.trim(),
          recommendations: parsed.data.recommendations?.trim() ?? null,
          customerSignOffName: parsed.data.customerSignOffName?.trim() ?? null,
          completedAt: now,
        })
        .onConflictDoUpdate({
          target: serviceReports.workOrderId,
          set: {
            diagnosisSummary: parsed.data.diagnosisSummary.trim(),
            workPerformed: parsed.data.workPerformed.trim(),
            recommendations: parsed.data.recommendations?.trim() ?? null,
            customerSignOffName: parsed.data.customerSignOffName?.trim() ?? null,
            completedAt: now,
          },
        })
        .returning();

      await db
        .update(workOrders)
        .set({
          status: 'COMPLETED',
          completedAt: now,
          durationMinutes,
          labourHours: parsed.data.labourHours,
          updatedAt: now,
        })
        .where(eq(workOrders.id, wo.id));

      await db
        .update(serviceRequests)
        .set({ status: 'COMPLETED', updatedAt: now })
        .where(eq(serviceRequests.id, wo.serviceRequestId));

      await createNotification({
        companyId: ctx.companyId,
        targetRole: 'COMPANY_ADMIN',
        category: 'WORK_ORDER',
        title: `Completion Report Submitted: ${wo.workOrderNumber}`,
        message: `Service report ${report.reportNumber} is ready for manager review and invoicing.`,
        entityType: 'WorkOrder',
        entityId: wo.id,
      });

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'SERVICE_COMPLETION_REPORT_SUBMITTED',
        entityType: 'WorkOrder',
        entityId: wo.workOrderNumber,
        metadata: { reportNumber: report.reportNumber },
        req,
      });

      res.status(201).json({ serviceReport: report });
    } catch (err) {
      console.error('Complete WO error:', err);
      res.status(500).json({ error: 'Unable to submit completion report.' });
    }
  },
);

operationsRouter.post(
  '/work-orders/:id/approve',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const woId = Number(req.params['id']);

      const [wo] = await db
        .select()
        .from(workOrders)
        .where(and(eq(workOrders.id, woId), eq(workOrders.companyId, ctx.companyId)))
        .limit(1);
      if (!wo) return void res.status(404).json({ error: 'Work order not found.' });

      const now = new Date();
      await db
        .update(workOrders)
        .set({ status: 'APPROVED_BY_MANAGER', managerApprovedAt: now, updatedAt: now })
        .where(eq(workOrders.id, wo.id));

      if (wo.technicianId) {
        await db
          .update(technicianProfiles)
          .set({
            completedJobsCount: sql`${technicianProfiles.completedJobsCount} + 1`,
            activeJobsCount: sql`GREATEST(${technicianProfiles.activeJobsCount} - 1, 0)`,
            availabilityStatus: 'AVAILABLE',
          })
          .where(eq(technicianProfiles.id, wo.technicianId));
      }

      // Auto-generate invoice if one doesn't already exist for this work order
      const existingInv = await db
        .select()
        .from(invoices)
        .where(eq(invoices.workOrderId, wo.id))
        .limit(1);

      let generatedInvoice = existingInv[0] ?? null;

      if (!generatedInvoice) {
        const [tech] = wo.technicianId
          ? await db.select().from(technicianProfiles).where(eq(technicianProfiles.id, wo.technicianId)).limit(1)
          : [];
        const hourlyRate = Number(tech?.hourlyRate ?? 120);
        const hours = Math.max(1, Number(wo.labourHours || 1.5));
        const labourSubtotal = Number((hourlyRate * hours).toFixed(2));

        const parts = await db
          .select({
            quantity: usedSpareParts.quantity,
            unitPrice: usedSpareParts.unitPrice,
            totalPrice: usedSpareParts.totalPrice,
            name: spareParts.name,
            sku: spareParts.sku,
          })
          .from(usedSpareParts)
          .leftJoin(spareParts, eq(usedSpareParts.sparePartId, spareParts.id))
          .where(eq(usedSpareParts.workOrderId, wo.id));

        const partsSubtotal = parts.reduce((sum, p) => sum + Number(p.totalPrice || 0), 0);
        const subtotal = Number((labourSubtotal + partsSubtotal).toFixed(2));
        const taxAmount = Number((subtotal * 0.085).toFixed(2));
        const totalAmount = Number((subtotal + taxAmount).toFixed(2));

        const [inv] = await db
          .insert(invoices)
          .values({
            companyId: ctx.companyId,
            invoiceNumber: generateCode('INV'),
            workOrderId: wo.id,
            customerId: wo.customerId,
            subtotal: subtotal.toFixed(2),
            taxAmount: taxAmount.toFixed(2),
            totalAmount: totalAmount.toFixed(2),
            paidAmount: '0.00',
            status: 'UNPAID',
            dueDate: new Date(Date.now() + 14 * 86400_000),
            notes: `Auto-generated upon manager approval of ${wo.workOrderNumber}.`,
          })
          .returning();

        await db.insert(invoiceItems).values([
          {
            companyId: ctx.companyId,
            invoiceId: inv.id,
            itemType: 'LABOUR',
            description: `Field Service Labor (${hours} hrs @ $${hourlyRate.toFixed(2)}/hr)`,
            quantity: hours.toFixed(2),
            unitPrice: hourlyRate.toFixed(2),
            lineTotal: labourSubtotal.toFixed(2),
          },
          ...parts.map((p) => ({
            companyId: ctx.companyId,
            invoiceId: inv.id,
            itemType: 'PART',
            description: `${p.name || 'Spare Part'} (${p.sku || ''})`,
            quantity: Number(p.quantity).toFixed(2),
            unitPrice: String(p.unitPrice),
            lineTotal: String(p.totalPrice),
          })),
        ]);

        generatedInvoice = inv;

        await createNotification({
          companyId: ctx.companyId,
          targetRole: 'CUSTOMER',
          category: 'INVOICE',
          title: `Invoice ${inv.invoiceNumber} Generated`,
          message: `Work order ${wo.workOrderNumber} is complete. Invoice total: $${inv.totalAmount}.`,
          channel: 'EMAIL',
          entityType: 'Invoice',
          entityId: inv.id,
        });
      }

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'WORK_ORDER_APPROVED_AND_INVOICED',
        entityType: 'WorkOrder',
        entityId: wo.workOrderNumber,
        metadata: { invoiceNumber: generatedInvoice.invoiceNumber },
        req,
      });

      res.json({ message: 'Work order approved and invoice issued.', invoice: generatedInvoice });
    } catch (err) {
      console.error('Approve WO error:', err);
      res.status(500).json({ error: 'Unable to approve work order.' });
    }
  },
);

// ======================== LOCATION & DISPATCH MAP ========================
operationsRouter.get('/dispatch-map', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const jobs = await db
      .select({
        id: workOrders.id,
        workOrderNumber: workOrders.workOrderNumber,
        status: workOrders.status,
        priority: workOrders.priority,
        scheduledStart: workOrders.scheduledStart,
        title: serviceRequests.title,
        locationText: serviceRequests.serviceLocationText,
        latitude: serviceRequests.latitude,
        longitude: serviceRequests.longitude,
        customerName: customerProfiles.organizationName,
        technicianName: technicianProfiles.fullName,
        technicianId: technicianProfiles.id,
      })
      .from(workOrders)
      .leftJoin(serviceRequests, eq(workOrders.serviceRequestId, serviceRequests.id))
      .leftJoin(customerProfiles, eq(workOrders.customerId, customerProfiles.id))
      .leftJoin(technicianProfiles, eq(workOrders.technicianId, technicianProfiles.id))
      .where(eq(workOrders.companyId, ctx.companyId))
      .orderBy(desc(workOrders.createdAt));

    const techs = await db
      .select({
        id: technicianProfiles.id,
        fullName: technicianProfiles.fullName,
        availabilityStatus: technicianProfiles.availabilityStatus,
        baseLatitude: technicianProfiles.baseLatitude,
        baseLongitude: technicianProfiles.baseLongitude,
        activeJobsCount: technicianProfiles.activeJobsCount,
      })
      .from(technicianProfiles)
      .where(eq(technicianProfiles.companyId, ctx.companyId));

    res.json({ jobs, technicians: techs });
  } catch (err) {
    console.error('Dispatch map error:', err);
    res.status(500).json({ error: 'Unable to load dispatch locations.' });
  }
});
