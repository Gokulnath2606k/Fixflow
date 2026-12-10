import { Router } from 'express';
import { and, desc, eq, gte, inArray, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  assets,
  companies,
  customerFeedback,
  customerProfiles,
  inventoryCategories,
  inventoryTransactions,
  invoiceItems,
  invoices,
  maintenancePlans,
  maintenanceSchedules,
  notifications,
  payments,
  quotationItems,
  quotations,
  serviceCategories,
  serviceRequests,
  spareParts,
  technicianProfiles,
  workOrders,
} from '../../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../../middleware/auth.ts';
import { createNotification, generateCode, logActivity } from '../helpers.ts';
import { resolveTenantContext } from './operations.ts';

export const financeRouter = Router();

// ======================== MAINTENANCE SCHEDULING ========================
financeRouter.get('/maintenance', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const plans = await db
      .select({
        id: maintenancePlans.id,
        name: maintenancePlans.name,
        description: maintenancePlans.description,
        intervalType: maintenancePlans.intervalType,
        intervalCount: maintenancePlans.intervalCount,
        checklist: maintenancePlans.checklist,
        isActive: maintenancePlans.isActive,
        customerId: maintenancePlans.customerId,
        customerName: customerProfiles.organizationName,
        assetName: assets.name,
        categoryName: serviceCategories.name,
      })
      .from(maintenancePlans)
      .leftJoin(customerProfiles, eq(maintenancePlans.customerId, customerProfiles.id))
      .leftJoin(assets, eq(maintenancePlans.assetId, assets.id))
      .leftJoin(serviceCategories, eq(maintenancePlans.categoryId, serviceCategories.id))
      .where(eq(maintenancePlans.companyId, ctx.companyId))
      .orderBy(desc(maintenancePlans.createdAt));

    const schedules = await db
      .select({
        id: maintenanceSchedules.id,
        planId: maintenanceSchedules.planId,
        nextDueAt: maintenanceSchedules.nextDueAt,
        lastCompletedAt: maintenanceSchedules.lastCompletedAt,
        reminderDaysBefore: maintenanceSchedules.reminderDaysBefore,
        status: maintenanceSchedules.status,
        generatedWorkOrderId: maintenanceSchedules.generatedWorkOrderId,
        technicianName: technicianProfiles.fullName,
        planName: maintenancePlans.name,
        intervalType: maintenancePlans.intervalType,
        customerName: customerProfiles.organizationName,
      })
      .from(maintenanceSchedules)
      .leftJoin(maintenancePlans, eq(maintenanceSchedules.planId, maintenancePlans.id))
      .leftJoin(customerProfiles, eq(maintenancePlans.customerId, customerProfiles.id))
      .leftJoin(technicianProfiles, eq(maintenanceSchedules.assignedTechnicianId, technicianProfiles.id))
      .where(eq(maintenanceSchedules.companyId, ctx.companyId))
      .orderBy(maintenanceSchedules.nextDueAt);

    res.json({ plans, schedules });
  } catch (err) {
    console.error('Maintenance fetch error:', err);
    res.status(500).json({ error: 'Unable to load maintenance schedules.' });
  }
});

financeRouter.post(
  '/maintenance',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const schema = z.object({
        name: z.string().min(3).max(160),
        description: z.string().max(500).optional(),
        customerId: z.number().int().positive(),
        categoryId: z.number().int().positive(),
        assetId: z.number().int().positive().nullable().optional(),
        assignedTechnicianId: z.number().int().positive().nullable().optional(),
        intervalType: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']),
        intervalCount: z.number().int().min(1).max(12).default(1),
        nextDueAt: z.string(),
        checklist: z.array(z.string()).default([]),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid maintenance plan fields.' });

      const [plan] = await db
        .insert(maintenancePlans)
        .values({
          companyId: ctx.companyId,
          customerId: parsed.data.customerId,
          categoryId: parsed.data.categoryId,
          assetId: parsed.data.assetId ?? null,
          name: parsed.data.name.trim(),
          description: parsed.data.description ?? null,
          intervalType: parsed.data.intervalType,
          intervalCount: parsed.data.intervalCount,
          checklist: parsed.data.checklist,
        })
        .returning();

      const due = new Date(parsed.data.nextDueAt);
      const [schedule] = await db
        .insert(maintenanceSchedules)
        .values({
          companyId: ctx.companyId,
          planId: plan.id,
          assignedTechnicianId: parsed.data.assignedTechnicianId ?? null,
          nextDueAt: due,
          status: due < new Date() ? 'OVERDUE' : 'UPCOMING',
        })
        .returning();

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'MAINTENANCE_PLAN_CREATED',
        entityType: 'MaintenancePlan',
        entityId: plan.id,
        req,
      });

      res.status(201).json({ plan, schedule });
    } catch (err) {
      console.error('Create maintenance error:', err);
      res.status(500).json({ error: 'Unable to create maintenance schedule.' });
    }
  },
);

financeRouter.post(
  '/maintenance/schedules/:id/generate-work-order',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const schedId = Number(req.params['id']);

      const [sched] = await db
        .select()
        .from(maintenanceSchedules)
        .where(and(eq(maintenanceSchedules.id, schedId), eq(maintenanceSchedules.companyId, ctx.companyId)))
        .limit(1);
      if (!sched) return void res.status(404).json({ error: 'Maintenance schedule not found.' });

      const [plan] = await db
        .select()
        .from(maintenancePlans)
        .where(eq(maintenancePlans.id, sched.planId))
        .limit(1);
      if (!plan) return void res.status(404).json({ error: 'Maintenance plan not found.' });

      const [sr] = await db
        .insert(serviceRequests)
        .values({
          companyId: ctx.companyId,
          requestCode: generateCode('PM'),
          customerId: plan.customerId,
          categoryId: plan.categoryId,
          assetId: plan.assetId,
          title: `Preventive Maintenance: ${plan.name}`,
          description: plan.description || `Scheduled ${plan.intervalType} preventive inspection.`,
          priority: 'MEDIUM',
          status: sched.assignedTechnicianId ? 'TECHNICIAN_ASSIGNED' : 'APPROVED',
          serviceLocationText: 'Customer Primary Site (Preventive Maintenance)',
          latitude: '37.786000',
          longitude: '-122.401000',
          preferredDate: new Date(),
          createdByUserId: ctx.user.id,
        })
        .returning();

      const [wo] = await db
        .insert(workOrders)
        .values({
          companyId: ctx.companyId,
          workOrderNumber: generateCode('PMWO'),
          serviceRequestId: sr.id,
          customerId: plan.customerId,
          technicianId: sched.assignedTechnicianId,
          status: 'SCHEDULED',
          priority: 'MEDIUM',
          scheduledStart: new Date(Date.now() + 2 * 3600_000),
          scheduledEnd: new Date(Date.now() + 4 * 3600_000),
          serviceNotes: `Auto-generated from preventive plan "${plan.name}".`,
        })
        .returning();

      // Advance next due date according to interval
      const next = new Date(Math.max(Date.now(), sched.nextDueAt.getTime()));
      if (plan.intervalType === 'DAILY') next.setDate(next.getDate() + plan.intervalCount);
      else if (plan.intervalType === 'WEEKLY') next.setDate(next.getDate() + 7 * plan.intervalCount);
      else if (plan.intervalType === 'YEARLY') next.setFullYear(next.getFullYear() + plan.intervalCount);
      else next.setMonth(next.getMonth() + plan.intervalCount);

      await db
        .update(maintenanceSchedules)
        .set({
          generatedWorkOrderId: wo.id,
          lastCompletedAt: new Date(),
          nextDueAt: next,
          status: 'UPCOMING',
        })
        .where(eq(maintenanceSchedules.id, sched.id));

      await createNotification({
        companyId: ctx.companyId,
        targetRole: 'COMPANY_ADMIN',
        category: 'MAINTENANCE',
        title: `Preventive Work Order Generated: ${wo.workOrderNumber}`,
        message: `Generated from "${plan.name}". Next visit scheduled for ${next.toISOString().slice(0, 10)}.`,
        entityType: 'WorkOrder',
        entityId: wo.id,
      });

      res.status(201).json({ workOrder: wo, nextDueAt: next });
    } catch (err) {
      console.error('Generate PM work order error:', err);
      res.status(500).json({ error: 'Unable to generate work order.' });
    }
  },
);

// ======================== INVENTORY & SPARE PARTS ========================
financeRouter.get('/inventory/parts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const parts = await db
      .select({
        id: spareParts.id,
        sku: spareParts.sku,
        name: spareParts.name,
        manufacturer: spareParts.manufacturer,
        unit: spareParts.unit,
        stockQuantity: spareParts.stockQuantity,
        minStockLevel: spareParts.minStockLevel,
        unitCost: spareParts.unitCost,
        sellingPrice: spareParts.sellingPrice,
        warehouseBin: spareParts.warehouseBin,
        categoryId: spareParts.categoryId,
        categoryName: inventoryCategories.name,
      })
      .from(spareParts)
      .leftJoin(inventoryCategories, eq(spareParts.categoryId, inventoryCategories.id))
      .where(eq(spareParts.companyId, ctx.companyId))
      .orderBy(spareParts.name);

    const categories = await db
      .select()
      .from(inventoryCategories)
      .where(eq(inventoryCategories.companyId, ctx.companyId))
      .orderBy(inventoryCategories.name);

    const transactions = await db
      .select({
        id: inventoryTransactions.id,
        transactionType: inventoryTransactions.transactionType,
        quantityDelta: inventoryTransactions.quantityDelta,
        unitCostSnapshot: inventoryTransactions.unitCostSnapshot,
        referenceNote: inventoryTransactions.referenceNote,
        createdAt: inventoryTransactions.createdAt,
        partName: spareParts.name,
        sku: spareParts.sku,
      })
      .from(inventoryTransactions)
      .leftJoin(spareParts, eq(inventoryTransactions.sparePartId, spareParts.id))
      .where(eq(inventoryTransactions.companyId, ctx.companyId))
      .orderBy(desc(inventoryTransactions.createdAt))
      .limit(25);

    res.json({
      parts: parts.map((p) => ({ ...p, isLowStock: p.stockQuantity <= p.minStockLevel })),
      categories,
      transactions,
    });
  } catch (err) {
    console.error('Inventory load error:', err);
    res.status(500).json({ error: 'Unable to load inventory.' });
  }
});

financeRouter.post(
  '/inventory/parts',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const schema = z.object({
        sku: z.string().min(2).max(40),
        name: z.string().min(2).max(160),
        categoryId: z.number().int().positive().nullable().optional(),
        manufacturer: z.string().max(100).optional(),
        unit: z.string().max(20).default('pcs'),
        stockQuantity: z.number().int().min(0),
        minStockLevel: z.number().int().min(0).default(5),
        unitCost: z.string().regex(/^\d+(\.\d{1,2})?$/),
        sellingPrice: z.string().regex(/^\d+(\.\d{1,2})?$/),
        warehouseBin: z.string().max(40).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid spare part data.' });

      const [part] = await db
        .insert(spareParts)
        .values({
          companyId: ctx.companyId,
          ...parsed.data,
          sku: parsed.data.sku.trim().toUpperCase(),
        })
        .returning();

      if (part.stockQuantity > 0) {
        await db.insert(inventoryTransactions).values({
          companyId: ctx.companyId,
          sparePartId: part.id,
          transactionType: 'INCOMING',
          quantityDelta: part.stockQuantity,
          unitCostSnapshot: part.unitCost,
          referenceNote: 'Initial opening stock',
          performedByUserId: ctx.user.id,
        });
      }

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'SPARE_PART_ADDED',
        entityType: 'SparePart',
        entityId: part.sku,
        req,
      });

      res.status(201).json({ part });
    } catch (err) {
      console.error('Add part error:', err);
      res.status(500).json({ error: 'Unable to add spare part.' });
    }
  },
);

financeRouter.post(
  '/inventory/parts/:id/restock',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const partId = Number(req.params['id']);
      const schema = z.object({
        quantity: z.number().int().positive().max(10000),
        referenceNote: z.string().max(240).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Valid restock quantity required.' });

      const [part] = await db
        .select()
        .from(spareParts)
        .where(and(eq(spareParts.id, partId), eq(spareParts.companyId, ctx.companyId)))
        .limit(1);
      if (!part) return void res.status(404).json({ error: 'Spare part not found.' });

      const nextQty = part.stockQuantity + parsed.data.quantity;
      const [updated] = await db
        .update(spareParts)
        .set({ stockQuantity: nextQty, updatedAt: new Date() })
        .where(eq(spareParts.id, part.id))
        .returning();

      await db.insert(inventoryTransactions).values({
        companyId: ctx.companyId,
        sparePartId: part.id,
        transactionType: 'INCOMING',
        quantityDelta: parsed.data.quantity,
        unitCostSnapshot: part.unitCost,
        referenceNote: parsed.data.referenceNote || 'Supplier restock received',
        performedByUserId: ctx.user.id,
      });

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'INVENTORY_RESTOCKED',
        entityType: 'SparePart',
        entityId: part.sku,
        metadata: { added: parsed.data.quantity, newStock: nextQty },
        req,
      });

      res.json({ part: updated });
    } catch (err) {
      console.error('Restock error:', err);
      res.status(500).json({ error: 'Unable to restock part.' });
    }
  },
);

// ======================== QUOTATIONS, INVOICES & PAYMENTS ========================
financeRouter.get('/quotations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const rows = await db
      .select({
        id: quotations.id,
        quotationNumber: quotations.quotationNumber,
        serviceRequestId: quotations.serviceRequestId,
        customerId: quotations.customerId,
        labourTotal: quotations.labourTotal,
        partsTotal: quotations.partsTotal,
        taxRate: quotations.taxRate,
        taxAmount: quotations.taxAmount,
        grandTotal: quotations.grandTotal,
        status: quotations.status,
        validUntil: quotations.validUntil,
        notes: quotations.notes,
        createdAt: quotations.createdAt,
        customerName: customerProfiles.organizationName,
        contactName: customerProfiles.contactName,
        requestCode: serviceRequests.requestCode,
        requestTitle: serviceRequests.title,
      })
      .from(quotations)
      .leftJoin(customerProfiles, eq(quotations.customerId, customerProfiles.id))
      .leftJoin(serviceRequests, eq(quotations.serviceRequestId, serviceRequests.id))
      .where(
        ctx.user.effectiveRole === 'CUSTOMER' && ctx.customerProfileId
          ? and(eq(quotations.companyId, ctx.companyId), eq(quotations.customerId, ctx.customerProfileId))
          : eq(quotations.companyId, ctx.companyId),
      )
      .orderBy(desc(quotations.createdAt));

    const ids = rows.map((q) => q.id);
    const items = ids.length
      ? await db.select().from(quotationItems).where(inArray(quotationItems.quotationId, ids))
      : [];

    res.json({
      quotations: rows.map((q) => ({ ...q, items: items.filter((i) => i.quotationId === q.id) })),
    });
  } catch (err) {
    console.error('Quotations fetch error:', err);
    res.status(500).json({ error: 'Unable to load quotations.' });
  }
});

financeRouter.post(
  '/quotations',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const schema = z.object({
        serviceRequestId: z.number().int().positive(),
        taxRate: z.number().min(0).max(30).default(8.5),
        notes: z.string().max(1000).optional(),
        items: z
          .array(
            z.object({
              itemType: z.enum(['LABOUR', 'PART', 'FEE']),
              description: z.string().min(2).max(240),
              quantity: z.number().positive(),
              unitPrice: z.number().min(0),
            }),
          )
          .min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid quotation items.' });

      const [sr] = await db
        .select()
        .from(serviceRequests)
        .where(and(eq(serviceRequests.id, parsed.data.serviceRequestId), eq(serviceRequests.companyId, ctx.companyId)))
        .limit(1);
      if (!sr) return void res.status(404).json({ error: 'Service request not found.' });

      let labourTotal = 0;
      let partsTotal = 0;
      for (const item of parsed.data.items) {
        const line = item.quantity * item.unitPrice;
        if (item.itemType === 'PART') partsTotal += line;
        else labourTotal += line;
      }
      const subtotal = labourTotal + partsTotal;
      const taxAmount = subtotal * (parsed.data.taxRate / 100);
      const grandTotal = subtotal + taxAmount;

      const [created] = await db
        .insert(quotations)
        .values({
          companyId: ctx.companyId,
          quotationNumber: generateCode('QT'),
          serviceRequestId: sr.id,
          customerId: sr.customerId,
          labourTotal: labourTotal.toFixed(2),
          partsTotal: partsTotal.toFixed(2),
          taxRate: parsed.data.taxRate.toFixed(2),
          taxAmount: taxAmount.toFixed(2),
          grandTotal: grandTotal.toFixed(2),
          status: 'SENT',
          validUntil: new Date(Date.now() + 14 * 86400_000),
          notes: parsed.data.notes ?? null,
        })
        .returning();

      await db.insert(quotationItems).values(
        parsed.data.items.map((i) => ({
          companyId: ctx.companyId,
          quotationId: created.id,
          itemType: i.itemType,
          description: i.description,
          quantity: i.quantity.toFixed(2),
          unitPrice: i.unitPrice.toFixed(2),
          lineTotal: (i.quantity * i.unitPrice).toFixed(2),
        })),
      );

      await createNotification({
        companyId: ctx.companyId,
        targetRole: 'CUSTOMER',
        category: 'QUOTATION',
        title: `New Quotation ${created.quotationNumber}`,
        message: `Estimated total $${created.grandTotal} for "${sr.title}".`,
        channel: 'EMAIL',
        entityType: 'Quotation',
        entityId: created.id,
      });

      res.status(201).json({ quotation: created });
    } catch (err) {
      console.error('Create quotation error:', err);
      res.status(500).json({ error: 'Unable to create quotation.' });
    }
  },
);

financeRouter.post('/quotations/:id/respond', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
    const quoteId = Number(req.params['id']);
    const schema = z.object({ decision: z.enum(['APPROVED', 'REJECTED']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid decision.' });

    const [quote] = await db
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, quoteId), eq(quotations.companyId, ctx.companyId)))
      .limit(1);
    if (!quote) return void res.status(404).json({ error: 'Quotation not found.' });

    if (ctx.user.effectiveRole === 'CUSTOMER' && ctx.customerProfileId && quote.customerId !== ctx.customerProfileId) {
      return void res.status(403).json({ error: 'Forbidden: Quotation belongs to another customer.' });
    }

    const [updated] = await db
      .update(quotations)
      .set({ status: parsed.data.decision, customerRespondedAt: new Date() })
      .where(eq(quotations.id, quote.id))
      .returning();

    await createNotification({
      companyId: ctx.companyId,
      targetRole: 'COMPANY_ADMIN',
      category: 'QUOTATION',
      title: `Quotation ${quote.quotationNumber} ${parsed.data.decision}`,
      message: `Customer ${parsed.data.decision.toLowerCase()} quotation for $${quote.grandTotal}.`,
      entityType: 'Quotation',
      entityId: quote.id,
    });

    await logActivity({
      companyId: ctx.companyId,
      user: ctx.user,
      action: `QUOTATION_${parsed.data.decision}`,
      entityType: 'Quotation',
      entityId: quote.quotationNumber,
      req,
    });

    res.json({ quotation: updated });
  } catch (err) {
    console.error('Respond quotation error:', err);
    res.status(500).json({ error: 'Unable to update quotation.' });
  }
});

financeRouter.get('/invoices', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const rows = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        workOrderId: invoices.workOrderId,
        customerId: invoices.customerId,
        subtotal: invoices.subtotal,
        taxAmount: invoices.taxAmount,
        totalAmount: invoices.totalAmount,
        paidAmount: invoices.paidAmount,
        status: invoices.status,
        dueDate: invoices.dueDate,
        issuedAt: invoices.issuedAt,
        paidAt: invoices.paidAt,
        notes: invoices.notes,
        customerName: customerProfiles.organizationName,
        contactName: customerProfiles.contactName,
        customerEmail: customerProfiles.email,
        workOrderNumber: workOrders.workOrderNumber,
      })
      .from(invoices)
      .leftJoin(customerProfiles, eq(invoices.customerId, customerProfiles.id))
      .leftJoin(workOrders, eq(invoices.workOrderId, workOrders.id))
      .where(
        ctx.user.effectiveRole === 'CUSTOMER' && ctx.customerProfileId
          ? and(eq(invoices.companyId, ctx.companyId), eq(invoices.customerId, ctx.customerProfileId))
          : eq(invoices.companyId, ctx.companyId),
      )
      .orderBy(desc(invoices.issuedAt));

    const ids = rows.map((i) => i.id);
    const items = ids.length
      ? await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, ids))
      : [];

    res.json({
      invoices: rows.map((inv) => ({ ...inv, items: items.filter((i) => i.invoiceId === inv.id) })),
    });
  } catch (err) {
    console.error('Invoices load error:', err);
    res.status(500).json({ error: 'Unable to load invoices.' });
  }
});

financeRouter.post('/invoices/:id/pay', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
    const invId = Number(req.params['id']);
    const schema = z.object({
      amount: z.number().positive(),
      gateway: z.enum(['RAZORPAY_TEST', 'CARD', 'BANK_TRANSFER', 'UPI']).default('RAZORPAY_TEST'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Valid payment amount required.' });

    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invId), eq(invoices.companyId, ctx.companyId)))
      .limit(1);
    if (!inv) return void res.status(404).json({ error: 'Invoice not found.' });

    if (ctx.user.effectiveRole === 'CUSTOMER' && ctx.customerProfileId && inv.customerId !== ctx.customerProfileId) {
      return void res.status(403).json({ error: 'Forbidden: Invoice belongs to another customer.' });
    }

    const total = Number(inv.totalAmount);
    const prevPaid = Number(inv.paidAmount);
    const balance = Math.max(0, total - prevPaid);
    const payAmt = Math.min(parsed.data.amount, balance);
    if (payAmt <= 0) return void res.status(400).json({ error: 'Invoice is already fully paid.' });

    const newPaid = Number((prevPaid + payAmt).toFixed(2));
    const newStatus = newPaid >= total - 0.01 ? 'PAID' : 'PARTIAL';

    const [payment] = await db
      .insert(payments)
      .values({
        companyId: ctx.companyId,
        invoiceId: inv.id,
        customerId: inv.customerId,
        paymentReference: `${parsed.data.gateway === 'RAZORPAY_TEST' ? 'RZP-TEST' : 'PAY'}-${Date.now().toString().slice(-6)}`,
        gateway: parsed.data.gateway,
        amount: payAmt.toFixed(2),
        currency: 'USD',
        status: 'CAPTURED',
        paidAt: new Date(),
      })
      .returning();

    const [updatedInv] = await db
      .update(invoices)
      .set({
        paidAmount: newPaid.toFixed(2),
        status: newStatus,
        paidAt: newStatus === 'PAID' ? new Date() : inv.paidAt,
      })
      .where(eq(invoices.id, inv.id))
      .returning();

    await createNotification({
      companyId: ctx.companyId,
      targetRole: 'COMPANY_ADMIN',
      category: 'PAYMENT',
      title: `Payment Received: ${inv.invoiceNumber}`,
      message: `$${payAmt.toFixed(2)} captured via ${parsed.data.gateway} (${payment.paymentReference}).`,
      channel: 'EMAIL',
      entityType: 'Invoice',
      entityId: inv.id,
    });

    await logActivity({
      companyId: ctx.companyId,
      user: ctx.user,
      action: 'PAYMENT_RECORDED',
      entityType: 'Invoice',
      entityId: inv.invoiceNumber,
      metadata: { amount: payAmt, gateway: parsed.data.gateway, ref: payment.paymentReference },
      req,
    });

    res.status(201).json({ payment, invoice: updatedInv });
  } catch (err) {
    console.error('Pay invoice error:', err);
    res.status(500).json({ error: 'Unable to process payment.' });
  }
});

financeRouter.get('/payments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const rows = await db
      .select({
        id: payments.id,
        paymentReference: payments.paymentReference,
        gateway: payments.gateway,
        amount: payments.amount,
        currency: payments.currency,
        status: payments.status,
        paidAt: payments.paidAt,
        invoiceNumber: invoices.invoiceNumber,
        customerName: customerProfiles.organizationName,
      })
      .from(payments)
      .leftJoin(invoices, eq(payments.invoiceId, invoices.id))
      .leftJoin(customerProfiles, eq(payments.customerId, customerProfiles.id))
      .where(
        ctx.user.effectiveRole === 'CUSTOMER' && ctx.customerProfileId
          ? and(eq(payments.companyId, ctx.companyId), eq(payments.customerId, ctx.customerProfileId))
          : eq(payments.companyId, ctx.companyId),
      )
      .orderBy(desc(payments.paidAt));

    res.json({ payments: rows });
  } catch (err) {
    console.error('Payments list error:', err);
    res.status(500).json({ error: 'Unable to load payment history.' });
  }
});

// ======================== NOTIFICATIONS ========================
financeRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.companyId, ctx.companyId),
          or(
            eq(notifications.recipientUserId, ctx.user.id),
            eq(notifications.targetRole, ctx.user.effectiveRole),
          ),
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(40);

    res.json({ notifications: rows });
  } catch (err) {
    console.error('Notifications fetch error:', err);
    res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

financeRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
    const id = Number(req.params['id']);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.companyId, ctx.companyId)));
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark notification read error:', err);
    res.status(500).json({ error: 'Unable to update notification.' });
  }
});

financeRouter.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.companyId, ctx.companyId));
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark all notifications read error:', err);
    res.status(500).json({ error: 'Unable to mark notifications read.' });
  }
});

// ======================== CUSTOMER FEEDBACK ========================
financeRouter.get('/feedback', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const rows = await db
      .select({
        id: customerFeedback.id,
        workOrderId: customerFeedback.workOrderId,
        overallRating: customerFeedback.overallRating,
        technicianRating: customerFeedback.technicianRating,
        serviceQualityRating: customerFeedback.serviceQualityRating,
        comments: customerFeedback.comments,
        createdAt: customerFeedback.createdAt,
        workOrderNumber: workOrders.workOrderNumber,
        customerName: customerProfiles.organizationName,
        technicianName: technicianProfiles.fullName,
      })
      .from(customerFeedback)
      .leftJoin(workOrders, eq(customerFeedback.workOrderId, workOrders.id))
      .leftJoin(customerProfiles, eq(customerFeedback.customerId, customerProfiles.id))
      .leftJoin(technicianProfiles, eq(customerFeedback.technicianId, technicianProfiles.id))
      .where(
        ctx.user.effectiveRole === 'CUSTOMER' && ctx.customerProfileId
          ? and(eq(customerFeedback.companyId, ctx.companyId), eq(customerFeedback.customerId, ctx.customerProfileId))
          : eq(customerFeedback.companyId, ctx.companyId),
      )
      .orderBy(desc(customerFeedback.createdAt));

    res.json({ feedback: rows });
  } catch (err) {
    console.error('Feedback fetch error:', err);
    res.status(500).json({ error: 'Unable to load customer feedback.' });
  }
});

financeRouter.post('/feedback', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await resolveTenantContext(req);
    if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

    const schema = z.object({
      workOrderId: z.number().int().positive(),
      overallRating: z.number().int().min(1).max(5),
      technicianRating: z.number().int().min(1).max(5),
      serviceQualityRating: z.number().int().min(1).max(5),
      comments: z.string().max(1500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Ratings must be between 1 and 5.' });

    const [wo] = await db
      .select()
      .from(workOrders)
      .where(and(eq(workOrders.id, parsed.data.workOrderId), eq(workOrders.companyId, ctx.companyId)))
      .limit(1);
    if (!wo) return void res.status(404).json({ error: 'Work order not found.' });

    const [created] = await db
      .insert(customerFeedback)
      .values({
        companyId: ctx.companyId,
        workOrderId: wo.id,
        customerId: wo.customerId,
        technicianId: wo.technicianId,
        overallRating: parsed.data.overallRating,
        technicianRating: parsed.data.technicianRating,
        serviceQualityRating: parsed.data.serviceQualityRating,
        comments: parsed.data.comments ?? null,
      })
      .onConflictDoUpdate({
        target: customerFeedback.workOrderId,
        set: {
          overallRating: parsed.data.overallRating,
          technicianRating: parsed.data.technicianRating,
          serviceQualityRating: parsed.data.serviceQualityRating,
          comments: parsed.data.comments ?? null,
        },
      })
      .returning();

    // Recalculate technician average rating
    if (wo.technicianId) {
      const techRatings = await db
        .select({ r: customerFeedback.technicianRating })
        .from(customerFeedback)
        .where(eq(customerFeedback.technicianId, wo.technicianId));
      if (techRatings.length > 0) {
        const avg = (techRatings.reduce((s, x) => s + x.r, 0) / techRatings.length).toFixed(2);
        await db
          .update(technicianProfiles)
          .set({ averageRating: avg })
          .where(eq(technicianProfiles.id, wo.technicianId));
      }
    }

    await logActivity({
      companyId: ctx.companyId,
      user: ctx.user,
      action: 'CUSTOMER_FEEDBACK_SUBMITTED',
      entityType: 'WorkOrder',
      entityId: wo.workOrderNumber,
      metadata: { overallRating: parsed.data.overallRating },
      req,
    });

    res.status(201).json({ feedback: created });
  } catch (err) {
    console.error('Submit feedback error:', err);
    res.status(500).json({ error: 'Unable to submit feedback.' });
  }
});

// ======================== REPORTS, ACTIVITY LOGS & COMPANY SETTINGS ========================
financeRouter.get(
  '/reports',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const fromStr = String(req.query['from'] || '');
      const toStr = String(req.query['to'] || '');
      const fromDate = fromStr ? new Date(fromStr) : new Date(Date.now() - 90 * 86400_000);
      const toDate = toStr ? new Date(`${toStr}T23:59:59Z`) : new Date(Date.now() + 86400_000);

      const srs = await db
        .select()
        .from(serviceRequests)
        .where(
          and(
            eq(serviceRequests.companyId, ctx.companyId),
            gte(serviceRequests.createdAt, fromDate),
            lte(serviceRequests.createdAt, toDate),
          ),
        );

      const techs = await db
        .select()
        .from(technicianProfiles)
        .where(eq(technicianProfiles.companyId, ctx.companyId));

      const invs = await db
        .select()
        .from(invoices)
        .where(eq(invoices.companyId, ctx.companyId));

      const invTx = await db
        .select({
          id: inventoryTransactions.id,
          type: inventoryTransactions.transactionType,
          quantityDelta: inventoryTransactions.quantityDelta,
          unitCost: inventoryTransactions.unitCostSnapshot,
          partName: spareParts.name,
          sku: spareParts.sku,
          createdAt: inventoryTransactions.createdAt,
        })
        .from(inventoryTransactions)
        .leftJoin(spareParts, eq(inventoryTransactions.sparePartId, spareParts.id))
        .where(eq(inventoryTransactions.companyId, ctx.companyId))
        .orderBy(desc(inventoryTransactions.createdAt));

      const maint = await db
        .select({
          id: maintenanceSchedules.id,
          status: maintenanceSchedules.status,
          nextDueAt: maintenanceSchedules.nextDueAt,
          lastCompletedAt: maintenanceSchedules.lastCompletedAt,
          planName: maintenancePlans.name,
        })
        .from(maintenanceSchedules)
        .leftJoin(maintenancePlans, eq(maintenanceSchedules.planId, maintenancePlans.id))
        .where(eq(maintenanceSchedules.companyId, ctx.companyId));

      const feedback = await db
        .select()
        .from(customerFeedback)
        .where(eq(customerFeedback.companyId, ctx.companyId));

      const outstandingInvoices = invs.filter((i) => i.status !== 'PAID' && i.status !== 'VOID');

      res.json({
        dateRange: { from: fromDate.toISOString().slice(0, 10), to: toDate.toISOString().slice(0, 10) },
        summary: {
          totalRequests: srs.length,
          completedRequests: srs.filter((s) => s.status === 'COMPLETED').length,
          pendingRequests: srs.filter((s) => !['COMPLETED', 'CANCELLED'].includes(s.status)).length,
          totalBilled: Number(invs.reduce((s, i) => s + Number(i.totalAmount), 0).toFixed(2)),
          totalCollected: Number(invs.reduce((s, i) => s + Number(i.paidAmount), 0).toFixed(2)),
          outstandingBalance: Number(
            outstandingInvoices.reduce((s, i) => s + (Number(i.totalAmount) - Number(i.paidAmount)), 0).toFixed(2),
          ),
          averageSatisfaction:
            feedback.length > 0
              ? Number((feedback.reduce((s, f) => s + f.overallRating, 0) / feedback.length).toFixed(2))
              : 0,
        },
        technicianPerformance: techs.map((t) => ({
          id: t.id,
          employeeCode: t.employeeCode,
          fullName: t.fullName,
          completedJobsCount: t.completedJobsCount,
          activeJobsCount: t.activeJobsCount,
          averageRating: Number(t.averageRating),
          availabilityStatus: t.availabilityStatus,
        })),
        outstandingInvoices,
        inventoryConsumption: invTx,
        maintenanceHistory: maint,
      });
    } catch (err) {
      console.error('Reports error:', err);
      res.status(500).json({ error: 'Unable to generate reports.' });
    }
  },
);

financeRouter.get(
  '/activity-logs',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });

      const rows = await db
        .select()
        .from(activityLogs)
        .where(
          ctx.user.effectiveRole === 'SUPER_ADMIN' && !req.headers['x-fixflow-preview-company']
            ? undefined
            : eq(activityLogs.companyId, ctx.companyId),
        )
        .orderBy(desc(activityLogs.createdAt))
        .limit(80);

      res.json({ logs: rows });
    } catch (err) {
      console.error('Activity logs error:', err);
      res.status(500).json({ error: 'Unable to load activity logs.' });
    }
  },
);

financeRouter.get(
  '/company/settings',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const [co] = await db.select().from(companies).where(eq(companies.id, ctx.companyId)).limit(1);
      res.json({ company: co });
    } catch (err) {
      console.error('Company settings error:', err);
      res.status(500).json({ error: 'Unable to load company settings.' });
    }
  },
);

financeRouter.put(
  '/company/settings',
  requireAuth,
  requireRole('SUPER_ADMIN', 'COMPANY_ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantContext(req);
      if (!ctx) return void res.status(400).json({ error: 'No tenant context.' });
      const schema = z.object({
        name: z.string().min(2).max(140).optional(),
        email: z.string().email().optional(),
        phone: z.string().min(6).max(30).optional(),
        website: z.string().max(200).optional(),
        taxId: z.string().max(60).optional(),
        timezone: z.string().max(60).optional(),
        currency: z.string().max(10).optional(),
        settings: z.record(z.string(), z.unknown()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'Invalid company settings.' });

      const [updated] = await db
        .update(companies)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(companies.id, ctx.companyId))
        .returning();

      await logActivity({
        companyId: ctx.companyId,
        user: ctx.user,
        action: 'COMPANY_SETTINGS_UPDATED',
        entityType: 'Company',
        entityId: ctx.companyId,
        req,
      });

      res.json({ company: updated });
    } catch (err) {
      console.error('Update company settings error:', err);
      res.status(500).json({ error: 'Unable to update company settings.' });
    }
  },
);
