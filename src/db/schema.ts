import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. SubscriptionPlans
export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  targetAudience: text('target_audience').notNull(),
  monthlyPrice: numeric('monthly_price', { precision: 12, scale: 2 }).notNull(),
  annualPrice: numeric('annual_price', { precision: 12, scale: 2 }).notNull(),
  maxTechnicians: integer('max_technicians').notNull().default(10),
  maxCustomers: integer('max_customers').notNull().default(250),
  maxWorkOrdersPerMonth: integer('max_work_orders_per_month').notNull().default(500),
  features: jsonb('features').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 2. Companies
export const companies = pgTable(
  'companies',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    industry: text('industry').notNull(),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    website: text('website'),
    taxId: text('tax_id'),
    currency: text('currency').notNull().default('USD'),
    timezone: text('timezone').notNull().default('UTC'),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | SUSPENDED | TRIAL
    subscriptionPlanId: integer('subscription_plan_id').references(() => subscriptionPlans.id),
    subscriptionStatus: text('subscription_status').notNull().default('ACTIVE'),
    subscriptionRenewsAt: timestamp('subscription_renews_at', { withTimezone: true }),
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_companies_status').on(t.status)],
);

// 3. Users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID or internal UUID for email/OTP registered accounts
    companyId: integer('company_id').references(() => companies.id),
    fullName: text('full_name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone'),
    passwordHash: text('password_hash'),
    primaryRole: text('primary_role').notNull().default('CUSTOMER'), // SUPER_ADMIN | COMPANY_ADMIN | TECHNICIAN | CUSTOMER
    emailVerified: boolean('email_verified').notNull().default(false),
    phoneVerified: boolean('phone_verified').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_users_company').on(t.companyId),
    index('idx_users_phone').on(t.phone),
  ],
);

// 4. Roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // SUPER_ADMIN | COMPANY_ADMIN | TECHNICIAN | CUSTOMER
  name: text('name').notNull(),
  description: text('description').notNull(),
  permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 5. UserRoles
export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: integer('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uniq_user_role_company').on(t.userId, t.roleId, t.companyId)],
);

// 6. CustomerProfiles
export const customerProfiles = pgTable(
  'customer_profiles',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    customerCode: text('customer_code').notNull(),
    accountType: text('account_type').notNull().default('COMMERCIAL'), // COMMERCIAL | RESIDENTIAL | ENTERPRISE
    organizationName: text('organization_name'),
    contactName: text('contact_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    billingNotes: text('billing_notes'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_customer_profiles_company').on(t.companyId),
    uniqueIndex('uniq_customer_code_company').on(t.companyId, t.customerCode),
  ],
);

// 7. TechnicianProfiles
export const technicianProfiles = pgTable(
  'technician_profiles',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    employeeCode: text('employee_code').notNull(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    skills: jsonb('skills').$type<string[]>().notNull().default([]),
    certifications: text('certifications'),
    availabilityStatus: text('availability_status').notNull().default('AVAILABLE'), // AVAILABLE | ON_JOB | OFF_DUTY | ON_LEAVE
    attendanceStatus: text('attendance_status').notNull().default('CHECKED_IN'), // CHECKED_IN | CHECKED_OUT | ABSENT
    hourlyRate: numeric('hourly_rate', { precision: 10, scale: 2 }).notNull().default('75.00'),
    baseLatitude: numeric('base_latitude', { precision: 10, scale: 6 }),
    baseLongitude: numeric('base_longitude', { precision: 10, scale: 6 }),
    activeJobsCount: integer('active_jobs_count').notNull().default(0),
    completedJobsCount: integer('completed_jobs_count').notNull().default(0),
    averageRating: numeric('average_rating', { precision: 3, scale: 2 }).notNull().default('5.00'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_technicians_company').on(t.companyId),
    uniqueIndex('uniq_tech_code_company').on(t.companyId, t.employeeCode),
  ],
);

// 8. Addresses
export const addresses = pgTable(
  'addresses',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    customerId: integer('customer_id').references(() => customerProfiles.id, { onDelete: 'cascade' }),
    label: text('label').notNull().default('Primary Site'),
    streetLine1: text('street_line_1').notNull(),
    streetLine2: text('street_line_2'),
    city: text('city').notNull(),
    state: text('state').notNull(),
    postalCode: text('postal_code').notNull(),
    country: text('country').notNull().default('United States'),
    latitude: numeric('latitude', { precision: 10, scale: 6 }),
    longitude: numeric('longitude', { precision: 10, scale: 6 }),
    isDefault: boolean('is_default').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_addresses_company').on(t.companyId),
    index('idx_addresses_customer').on(t.customerId),
  ],
);

// 9. ServiceCategories
export const serviceCategories = pgTable(
  'service_categories',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    code: text('code').notNull(),
    description: text('description'),
    defaultHourlyRate: numeric('default_hourly_rate', { precision: 10, scale: 2 }).notNull().default('95.00'),
    slaHours: integer('sla_hours').notNull().default(24),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_service_categories_company').on(t.companyId),
    uniqueIndex('uniq_service_cat_code').on(t.companyId, t.code),
  ],
);

// 10. Assets
export const assets = pgTable(
  'assets',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    addressId: integer('address_id').references(() => addresses.id, { onDelete: 'set null' }),
    assetTag: text('asset_tag').notNull(),
    name: text('name').notNull(),
    manufacturer: text('manufacturer'),
    modelNumber: text('model_number'),
    serialNumber: text('serial_number'),
    categoryName: text('category_name'),
    installedAt: timestamp('installed_at', { withTimezone: true }),
    warrantyExpiresAt: timestamp('warranty_expires_at', { withTimezone: true }),
    status: text('status').notNull().default('OPERATIONAL'), // OPERATIONAL | NEEDS_SERVICE | DECOMMISSIONED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_assets_company').on(t.companyId),
    index('idx_assets_customer').on(t.customerId),
    uniqueIndex('uniq_asset_tag_company').on(t.companyId, t.assetTag),
  ],
);

// 11. ServiceRequests
export const serviceRequests = pgTable(
  'service_requests',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    requestCode: text('request_code').notNull(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => serviceCategories.id),
    assetId: integer('asset_id').references(() => assets.id, { onDelete: 'set null' }),
    addressId: integer('address_id').references(() => addresses.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    priority: text('priority').notNull().default('MEDIUM'), // LOW | MEDIUM | HIGH | EMERGENCY
    status: text('status').notNull().default('NEW'), // NEW | UNDER_REVIEW | APPROVED | TECHNICIAN_ASSIGNED | IN_PROGRESS | WAITING_FOR_PARTS | COMPLETED | CANCELLED
    serviceLocationText: text('service_location_text').notNull(),
    latitude: numeric('latitude', { precision: 10, scale: 6 }),
    longitude: numeric('longitude', { precision: 10, scale: 6 }),
    preferredDate: timestamp('preferred_date', { withTimezone: true }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_sr_company_status').on(t.companyId, t.status),
    index('idx_sr_customer').on(t.customerId),
    uniqueIndex('uniq_sr_code_company').on(t.companyId, t.requestCode),
  ],
);

// 12. RequestAttachments
export const requestAttachments = pgTable(
  'request_attachments',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    serviceRequestId: integer('service_request_id').references(() => serviceRequests.id, { onDelete: 'cascade' }),
    workOrderId: integer('work_order_id'),
    stage: text('stage').notNull().default('PROBLEM'), // PROBLEM | BEFORE_SERVICE | AFTER_SERVICE
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    dataUrl: text('data_url').notNull(),
    caption: text('caption'),
    uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_attachments_sr').on(t.serviceRequestId),
    index('idx_attachments_wo').on(t.workOrderId),
  ],
);

// 13. WorkOrders
export const workOrders = pgTable(
  'work_orders',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    workOrderNumber: text('work_order_number').notNull(),
    serviceRequestId: integer('service_request_id')
      .notNull()
      .references(() => serviceRequests.id, { onDelete: 'cascade' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    technicianId: integer('technician_id').references(() => technicianProfiles.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('SCHEDULED'), // SCHEDULED | ACCEPTED | EN_ROUTE | IN_PROGRESS | WAITING_FOR_PARTS | COMPLETED | APPROVED_BY_MANAGER | CANCELLED
    priority: text('priority').notNull().default('MEDIUM'),
    scheduledStart: timestamp('scheduled_start', { withTimezone: true }),
    scheduledEnd: timestamp('scheduled_end', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    durationMinutes: integer('duration_minutes').default(0),
    labourHours: numeric('labour_hours', { precision: 6, scale: 2 }).notNull().default('0.00'),
    serviceNotes: text('service_notes'),
    partsRequestNotes: text('parts_request_notes'),
    managerApprovedAt: timestamp('manager_approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_wo_company_status').on(t.companyId, t.status),
    index('idx_wo_technician').on(t.technicianId),
    uniqueIndex('uniq_wo_number_company').on(t.companyId, t.workOrderNumber),
  ],
);

// 14. WorkOrderTasks
export const workOrderTasks = pgTable(
  'work_order_tasks',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    workOrderId: integer('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    isCompleted: boolean('is_completed').notNull().default(false),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('idx_wo_tasks_wo').on(t.workOrderId)],
);

// 15. TechnicianAssignments
export const technicianAssignments = pgTable(
  'technician_assignments',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    workOrderId: integer('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    technicianId: integer('technician_id')
      .notNull()
      .references(() => technicianProfiles.id, { onDelete: 'cascade' }),
    assignedByUserId: integer('assigned_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    responseStatus: text('response_status').notNull().default('PENDING'), // PENDING | ACCEPTED | REJECTED
    rejectionReason: text('rejection_reason'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (t) => [
    index('idx_tech_assign_wo').on(t.workOrderId),
    index('idx_tech_assign_tech').on(t.technicianId),
  ],
);

// 16. TechnicianAvailability
export const technicianAvailability = pgTable(
  'technician_availability',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    technicianId: integer('technician_id')
      .notNull()
      .references(() => technicianProfiles.id, { onDelete: 'cascade' }),
    dateStr: text('date_str').notNull(), // YYYY-MM-DD
    shiftStart: text('shift_start').notNull().default('08:00'),
    shiftEnd: text('shift_end').notNull().default('17:00'),
    status: text('status').notNull().default('AVAILABLE'), // AVAILABLE | BOOKED | LEAVE
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_tech_avail_tech_date').on(t.technicianId, t.dateStr)],
);

// 17. MaintenancePlans
export const maintenancePlans = pgTable(
  'maintenance_plans',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    assetId: integer('asset_id').references(() => assets.id, { onDelete: 'set null' }),
    categoryId: integer('category_id')
      .notNull()
      .references(() => serviceCategories.id),
    name: text('name').notNull(),
    description: text('description'),
    intervalType: text('interval_type').notNull().default('MONTHLY'), // DAILY | WEEKLY | MONTHLY | YEARLY
    intervalCount: integer('interval_count').notNull().default(1),
    checklist: jsonb('checklist').$type<string[]>().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_maint_plans_company').on(t.companyId)],
);

// 18. MaintenanceSchedules
export const maintenanceSchedules = pgTable(
  'maintenance_schedules',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    planId: integer('plan_id')
      .notNull()
      .references(() => maintenancePlans.id, { onDelete: 'cascade' }),
    assignedTechnicianId: integer('assigned_technician_id').references(() => technicianProfiles.id, {
      onDelete: 'set null',
    }),
    nextDueAt: timestamp('next_due_at', { withTimezone: true }).notNull(),
    lastCompletedAt: timestamp('last_completed_at', { withTimezone: true }),
    reminderDaysBefore: integer('reminder_days_before').notNull().default(3),
    status: text('status').notNull().default('UPCOMING'), // UPCOMING | DUE | OVERDUE | COMPLETED | PAUSED
    generatedWorkOrderId: integer('generated_work_order_id').references(() => workOrders.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_maint_sched_company_due').on(t.companyId, t.nextDueAt),
  ],
);

// 19. InventoryCategories
export const inventoryCategories = pgTable(
  'inventory_categories',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uniq_inv_cat_name').on(t.companyId, t.name)],
);

// 20. SpareParts
export const spareParts = pgTable(
  'spare_parts',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    categoryId: integer('category_id').references(() => inventoryCategories.id, { onDelete: 'set null' }),
    sku: text('sku').notNull(),
    name: text('name').notNull(),
    manufacturer: text('manufacturer'),
    unit: text('unit').notNull().default('pcs'),
    stockQuantity: integer('stock_quantity').notNull().default(0),
    minStockLevel: integer('min_stock_level').notNull().default(5),
    unitCost: numeric('unit_cost', { precision: 12, scale: 2 }).notNull(),
    sellingPrice: numeric('selling_price', { precision: 12, scale: 2 }).notNull(),
    warehouseBin: text('warehouse_bin'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_spare_parts_company').on(t.companyId),
    uniqueIndex('uniq_spare_part_sku').on(t.companyId, t.sku),
  ],
);

// 21. InventoryTransactions
export const inventoryTransactions = pgTable(
  'inventory_transactions',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    sparePartId: integer('spare_part_id')
      .notNull()
      .references(() => spareParts.id, { onDelete: 'cascade' }),
    workOrderId: integer('work_order_id').references(() => workOrders.id, { onDelete: 'set null' }),
    transactionType: text('transaction_type').notNull(), // INCOMING | USED | ADJUSTMENT
    quantityDelta: integer('quantity_delta').notNull(),
    unitCostSnapshot: numeric('unit_cost_snapshot', { precision: 12, scale: 2 }).notNull(),
    referenceNote: text('reference_note'),
    performedByUserId: integer('performed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_inv_tx_company_part').on(t.companyId, t.sparePartId)],
);

// 22. UsedSpareParts
export const usedSpareParts = pgTable(
  'used_spare_parts',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    workOrderId: integer('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    sparePartId: integer('spare_part_id')
      .notNull()
      .references(() => spareParts.id),
    quantity: integer('quantity').notNull(),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    totalPrice: numeric('total_price', { precision: 12, scale: 2 }).notNull(),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_used_parts_wo').on(t.workOrderId)],
);

// 23. Quotations
export const quotations = pgTable(
  'quotations',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    quotationNumber: text('quotation_number').notNull(),
    serviceRequestId: integer('service_request_id')
      .notNull()
      .references(() => serviceRequests.id, { onDelete: 'cascade' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    labourTotal: numeric('labour_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    partsTotal: numeric('parts_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('10.00'),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    grandTotal: numeric('grand_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    status: text('status').notNull().default('SENT'), // DRAFT | SENT | APPROVED | REJECTED
    validUntil: timestamp('valid_until', { withTimezone: true }),
    notes: text('notes'),
    customerRespondedAt: timestamp('customer_responded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_quotations_company').on(t.companyId),
    uniqueIndex('uniq_quote_num_company').on(t.companyId, t.quotationNumber),
  ],
);

// 24. QuotationItems
export const quotationItems = pgTable(
  'quotation_items',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    quotationId: integer('quotation_id')
      .notNull()
      .references(() => quotations.id, { onDelete: 'cascade' }),
    itemType: text('item_type').notNull().default('LABOUR'), // LABOUR | PART | FEE
    description: text('description').notNull(),
    quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull().default('1.00'),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [index('idx_quote_items_quote').on(t.quotationId)],
);

// 25. Invoices
export const invoices = pgTable(
  'invoices',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    invoiceNumber: text('invoice_number').notNull(),
    workOrderId: integer('work_order_id').references(() => workOrders.id, { onDelete: 'set null' }),
    quotationId: integer('quotation_id').references(() => quotations.id, { onDelete: 'set null' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    status: text('status').notNull().default('UNPAID'), // UNPAID | PARTIAL | PAID | OVERDUE | VOID
    dueDate: timestamp('due_date', { withTimezone: true }).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_invoices_company_status').on(t.companyId, t.status),
    uniqueIndex('uniq_invoice_num_company').on(t.companyId, t.invoiceNumber),
  ],
);

// 26. InvoiceItems
export const invoiceItems = pgTable(
  'invoice_items',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    itemType: text('item_type').notNull().default('LABOUR'),
    description: text('description').notNull(),
    quantity: numeric('quantity', { precision: 10, scale: 2 }).notNull().default('1.00'),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (t) => [index('idx_invoice_items_inv').on(t.invoiceId)],
);

// 27. Payments
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    invoiceId: integer('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    paymentReference: text('payment_reference').notNull().unique(),
    gateway: text('gateway').notNull().default('RAZORPAY_TEST'), // RAZORPAY_TEST | CARD | BANK_TRANSFER | UPI
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('USD'),
    status: text('status').notNull().default('CAPTURED'), // PENDING | CAPTURED | FAILED | REFUNDED
    paidAt: timestamp('paid_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_payments_company').on(t.companyId)],
);

// 28. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    recipientUserId: integer('recipient_user_id').references(() => users.id, { onDelete: 'cascade' }),
    targetRole: text('target_role'),
    category: text('category').notNull(), // SERVICE_REQUEST | ASSIGNMENT | WORK_ORDER | QUOTATION | INVOICE | PAYMENT | MAINTENANCE | LOW_STOCK
    title: text('title').notNull(),
    message: text('message').notNull(),
    channel: text('channel').notNull().default('IN_APP'), // IN_APP | EMAIL | SMS
    isRead: boolean('is_read').notNull().default(false),
    entityType: text('entity_type'),
    entityId: integer('entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_notif_company_read').on(t.companyId, t.isRead),
    index('idx_notif_user').on(t.recipientUserId),
  ],
);

// 29. CustomerFeedback
export const customerFeedback = pgTable(
  'customer_feedback',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    workOrderId: integer('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customerProfiles.id, { onDelete: 'cascade' }),
    technicianId: integer('technician_id').references(() => technicianProfiles.id, { onDelete: 'set null' }),
    overallRating: integer('overall_rating').notNull(),
    technicianRating: integer('technician_rating').notNull(),
    serviceQualityRating: integer('service_quality_rating').notNull(),
    comments: text('comments'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_feedback_company').on(t.companyId),
    uniqueIndex('uniq_feedback_wo').on(t.workOrderId),
  ],
);

// 30. ServiceReports
export const serviceReports = pgTable(
  'service_reports',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    reportNumber: text('report_number').notNull(),
    workOrderId: integer('work_order_id')
      .notNull()
      .references(() => workOrders.id, { onDelete: 'cascade' }),
    technicianId: integer('technician_id').references(() => technicianProfiles.id, { onDelete: 'set null' }),
    diagnosisSummary: text('diagnosis_summary').notNull(),
    workPerformed: text('work_performed').notNull(),
    recommendations: text('recommendations'),
    customerSignOffName: text('customer_sign_off_name'),
    completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uniq_service_report_wo').on(t.workOrderId),
    uniqueIndex('uniq_service_report_num').on(t.companyId, t.reportNumber),
  ],
);

// 31. OTPVerifications
export const otpVerifications = pgTable(
  'otp_verifications',
  {
    id: serial('id').primaryKey(),
    identifier: text('identifier').notNull(), // email or phone
    channel: text('channel').notNull().default('EMAIL'), // EMAIL | SMS
    purpose: text('purpose').notNull().default('LOGIN'), // LOGIN | VERIFY_EMAIL | VERIFY_PHONE | PASSWORD_RESET
    otpHash: text('otp_hash').notNull(), // salted SHA-256 hash, never plaintext
    salt: text('salt').notNull(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    resendAvailableAt: timestamp('resend_available_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_otp_identifier_purpose').on(t.identifier, t.purpose)],
);

// 32. ActivityLogs
export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_activity_company_time').on(t.companyId, t.createdAt),
  ],
);

// Supporting table for public Contact Us inquiries & platform system settings
export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  settingValue: jsonb('setting_value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
