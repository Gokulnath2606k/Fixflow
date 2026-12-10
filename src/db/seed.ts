import crypto from 'node:crypto';
import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  addresses,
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
  roles,
  serviceCategories,
  serviceReports,
  serviceRequests,
  spareParts,
  subscriptionPlans,
  systemSettings,
  technicianAssignments,
  technicianAvailability,
  technicianProfiles,
  usedSpareParts,
  userRoles,
  users,
  workOrders,
  workOrderTasks,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const existingPlans = await db.select({ total: count() }).from(subscriptionPlans);
  if ((existingPlans[0]?.total ?? 0) > 0) {
    return;
  }

  // 1. Seed Roles
  const insertedRoles = await db
    .insert(roles)
    .values([
      {
        code: 'SUPER_ADMIN',
        name: 'Super Admin',
        description: 'Platform-wide governance over companies, subscriptions, reports, and system settings.',
        permissions: [
          'companies:manage',
          'plans:manage',
          'platform:analytics',
          'platform:settings',
          'audit:read_all',
        ],
      },
      {
        code: 'COMPANY_ADMIN',
        name: 'Company Admin',
        description: 'Full operational management for a single company tenant.',
        permissions: [
          'customers:manage',
          'technicians:manage',
          'requests:manage',
          'work_orders:manage',
          'maintenance:manage',
          'inventory:manage',
          'billing:manage',
          'reports:read',
          'company:settings',
        ],
      },
      {
        code: 'TECHNICIAN',
        name: 'Technician',
        description: 'Field execution, job acceptance, image uploads, spare part usage, and service completion reports.',
        permissions: [
          'jobs:read_assigned',
          'jobs:respond',
          'jobs:update_status',
          'parts:record_used',
          'reports:submit',
        ],
      },
      {
        code: 'CUSTOMER',
        name: 'Customer',
        description: 'Service request submission, live tracking, quotation approval, invoice payment, and feedback.',
        permissions: [
          'requests:create_own',
          'requests:read_own',
          'quotations:respond_own',
          'invoices:pay_own',
          'feedback:submit_own',
        ],
      },
    ])
    .onConflictDoNothing()
    .returning();

  const roleMap = new Map(insertedRoles.map((r) => [r.code, r.id]));

  // 2. Seed Subscription Plans
  const insertedPlans = await db
    .insert(subscriptionPlans)
    .values([
      {
        code: 'STARTER',
        name: 'Starter Field Ops',
        targetAudience: 'For early-stage service teams up to 10 technicians',
        monthlyPrice: '79.00',
        annualPrice: '790.00',
        maxTechnicians: 10,
        maxCustomers: 250,
        maxWorkOrdersPerMonth: 400,
        features: [
          'Service request intake & dispatch board',
          'Customer & asset registry',
          'Quotation & PDF invoice generation',
          'Email OTP customer portal',
        ],
      },
      {
        code: 'GROWTH',
        name: 'Growth Operations',
        targetAudience: 'For scaling HVAC, electrical & IT maintenance teams',
        monthlyPrice: '199.00',
        annualPrice: '1990.00',
        maxTechnicians: 40,
        maxCustomers: 1500,
        maxWorkOrdersPerMonth: 2500,
        features: [
          'Preventive maintenance scheduling & auto work orders',
          'Spare parts inventory & low-stock alerts',
          'OpenStreetMap dispatch & job route view',
          'Razorpay payment recording & analytics exports',
        ],
      },
      {
        code: 'ENTERPRISE',
        name: 'Enterprise Multi-Site',
        targetAudience: 'For multi-branch facility management organizations',
        monthlyPrice: '449.00',
        annualPrice: '4490.00',
        maxTechnicians: 250,
        maxCustomers: 10000,
        maxWorkOrdersPerMonth: 25000,
        features: [
          'Dedicated SLA compliance tracking & audit logs',
          'Custom roles, SMS + SMTP gateway integration',
          'Multi-warehouse parts ledger & technician KPIs',
          'Priority onboarding & OpenAPI webhooks',
        ],
      },
    ])
    .returning();

  const growthPlan = insertedPlans.find((p) => p.code === 'GROWTH') ?? insertedPlans[0];
  const enterprisePlan = insertedPlans.find((p) => p.code === 'ENTERPRISE') ?? insertedPlans[0];

  // 3. Seed 2 Companies (Tenant A & Tenant B for strict tenant isolation)
  const [apexCo, gridLineCo] = await db
    .insert(companies)
    .values([
      {
        slug: 'apex-climate-mechanical',
        name: 'Apex Climate & Mechanical',
        industry: 'HVAC & Commercial Mechanical',
        email: 'dispatch@apexclimate.example',
        phone: '+1-415-555-0140',
        website: 'https://apexclimate.example',
        taxId: 'US-TAX-94-3318201',
        currency: 'USD',
        timezone: 'America/Los_Angeles',
        status: 'ACTIVE',
        subscriptionPlanId: enterprisePlan.id,
        subscriptionStatus: 'ACTIVE',
        subscriptionRenewsAt: new Date(Date.now() + 26 * 86400_000),
        settings: {
          defaultTaxRate: 8.5,
          invoicePrefix: 'ACM-INV',
          workOrderPrefix: 'ACM-WO',
          autoNotifyManagers: true,
        },
      },
      {
        slug: 'gridline-electrical-services',
        name: 'GridLine Electrical Services',
        industry: 'Industrial Electrical & Switchgear',
        email: 'ops@gridline-elec.example',
        phone: '+1-312-555-0192',
        website: 'https://gridline-elec.example',
        taxId: 'US-TAX-36-8841022',
        currency: 'USD',
        timezone: 'America/Chicago',
        status: 'ACTIVE',
        subscriptionPlanId: growthPlan.id,
        subscriptionStatus: 'ACTIVE',
        subscriptionRenewsAt: new Date(Date.now() + 18 * 86400_000),
        settings: {
          defaultTaxRate: 9.0,
          invoicePrefix: 'GLE-INV',
          workOrderPrefix: 'GLE-WO',
          autoNotifyManagers: true,
        },
      },
    ])
    .returning();

  // 4. Seed Directory Users (non-loginable profiles unless activated/claimed or signed in via Google/OTP)
  const [apexAdmin, apexTech1, apexTech2, apexCust1User, apexCust2User, gridAdmin, gridTech1] =
    await db
      .insert(users)
      .values([
        {
          uid: `seed-${crypto.randomUUID()}`,
          companyId: apexCo.id,
          fullName: 'Rachel Lin',
          email: 'rachel.lin@apexclimate.example',
          phone: '+14155550141',
          primaryRole: 'COMPANY_ADMIN',
          emailVerified: true,
          phoneVerified: true,
        },
        {
          uid: `seed-${crypto.randomUUID()}`,
          companyId: apexCo.id,
          fullName: 'Marcus Vance',
          email: 'marcus.vance@apexclimate.example',
          phone: '+14155550142',
          primaryRole: 'TECHNICIAN',
          emailVerified: true,
          phoneVerified: true,
        },
        {
          uid: `seed-${crypto.randomUUID()}`,
          companyId: apexCo.id,
          fullName: 'Priya Nair',
          email: 'priya.nair@apexclimate.example',
          phone: '+14155550143',
          primaryRole: 'TECHNICIAN',
          emailVerified: true,
          phoneVerified: true,
        },
        {
          uid: `seed-${crypto.randomUUID()}`,
          companyId: apexCo.id,
          fullName: 'David Morales',
          email: 'dmorales@harborviewtower.example',
          phone: '+14155550150',
          primaryRole: 'CUSTOMER',
          emailVerified: true,
          phoneVerified: true,
        },
        {
          uid: `seed-${crypto.randomUUID()}`,
          companyId: apexCo.id,
          fullName: 'Hannah Sato',
          email: 'hsato@pacificbiolab.example',
          phone: '+14155550151',
          primaryRole: 'CUSTOMER',
          emailVerified: true,
          phoneVerified: false,
        },
        {
          uid: `seed-${crypto.randomUUID()}`,
          companyId: gridLineCo.id,
          fullName: 'Derek Kowalski',
          email: 'dkowalski@gridline-elec.example',
          phone: '+13125550193',
          primaryRole: 'COMPANY_ADMIN',
          emailVerified: true,
          phoneVerified: true,
        },
        {
          uid: `seed-${crypto.randomUUID()}`,
          companyId: gridLineCo.id,
          fullName: 'Elena Alvarez',
          email: 'ealvarez@gridline-elec.example',
          phone: '+13125550194',
          primaryRole: 'TECHNICIAN',
          emailVerified: true,
          phoneVerified: true,
        },
      ])
      .returning();

  // Bind UserRoles
  const userRoleRows = [
    { userId: apexAdmin.id, roleId: roleMap.get('COMPANY_ADMIN')!, companyId: apexCo.id },
    { userId: apexTech1.id, roleId: roleMap.get('TECHNICIAN')!, companyId: apexCo.id },
    { userId: apexTech2.id, roleId: roleMap.get('TECHNICIAN')!, companyId: apexCo.id },
    { userId: apexCust1User.id, roleId: roleMap.get('CUSTOMER')!, companyId: apexCo.id },
    { userId: apexCust2User.id, roleId: roleMap.get('CUSTOMER')!, companyId: apexCo.id },
    { userId: gridAdmin.id, roleId: roleMap.get('COMPANY_ADMIN')!, companyId: gridLineCo.id },
    { userId: gridTech1.id, roleId: roleMap.get('TECHNICIAN')!, companyId: gridLineCo.id },
  ];
  await db.insert(userRoles).values(userRoleRows).onConflictDoNothing();

  // 5. Service Categories
  const [catHvac, catChiller, catControls, catElectrical, gridCatSwitch] = await db
    .insert(serviceCategories)
    .values([
      {
        companyId: apexCo.id,
        name: 'Commercial HVAC',
        code: 'HVAC',
        description: 'Rooftop air handlers, VRF systems, and duct balancing.',
        defaultHourlyRate: '115.00',
        slaHours: 12,
      },
      {
        companyId: apexCo.id,
        name: 'Chiller Plants',
        code: 'CHIL',
        description: 'Centrifugal & screw chillers, cooling towers, and hydronic pumps.',
        defaultHourlyRate: '145.00',
        slaHours: 6,
      },
      {
        companyId: apexCo.id,
        name: 'BMS & Controls',
        code: 'BMS',
        description: 'Building management sensors, BACnet controllers, and VFDs.',
        defaultHourlyRate: '130.00',
        slaHours: 24,
      },
      {
        companyId: apexCo.id,
        name: 'Emergency Electrical',
        code: 'ELEC',
        description: 'Compressor starters, disconnect breakers, and power quality checks.',
        defaultHourlyRate: '135.00',
        slaHours: 4,
      },
      {
        companyId: gridLineCo.id,
        name: 'HV Switchgear',
        code: 'SWGR',
        description: 'Medium-voltage breaker inspection, thermography, and relay calibration.',
        defaultHourlyRate: '160.00',
        slaHours: 8,
      },
    ])
    .returning();

  // 6. Customers & Addresses & Assets
  const [custHarbor, custPacific, custMeridian, gridCustMidwest] = await db
    .insert(customerProfiles)
    .values([
      {
        companyId: apexCo.id,
        userId: apexCust1User.id,
        customerCode: 'CUST-1001',
        accountType: 'ENTERPRISE',
        organizationName: 'Harborview Commercial Tower',
        contactName: 'David Morales',
        email: 'dmorales@harborviewtower.example',
        phone: '+14155550150',
        billingNotes: 'Net 15 commercial contract. Rooftop access badge at security desk.',
      },
      {
        companyId: apexCo.id,
        userId: apexCust2User.id,
        customerCode: 'CUST-1002',
        accountType: 'COMMERCIAL',
        organizationName: 'Pacific BioLabs Campus',
        contactName: 'Hannah Sato',
        email: 'hsato@pacificbiolab.example',
        phone: '+14155550151',
        billingNotes: 'Cleanroom pressure tolerance +/- 2 Pa. Mandatory after-service sign-off.',
      },
      {
        companyId: apexCo.id,
        customerCode: 'CUST-1003',
        accountType: 'COMMERCIAL',
        organizationName: 'Meridian Data Center Bay 4',
        contactName: 'Owen Park',
        email: 'opark@meridiandc.example',
        phone: '+14155550159',
        billingNotes: '24/7 critical cooling SLA.',
      },
      {
        companyId: gridLineCo.id,
        customerCode: 'CUST-2001',
        accountType: 'ENTERPRISE',
        organizationName: 'Midwest Logistics Hub',
        contactName: 'Carla Reyes',
        email: 'creyes@midwestlogistics.example',
        phone: '+13125550188',
        billingNotes: 'Substation inspection window Saturdays 06:00-14:00.',
      },
    ])
    .returning();

  const [addrHarbor, addrPacific, addrMeridian, addrMidwest] = await db
    .insert(addresses)
    .values([
      {
        companyId: apexCo.id,
        customerId: custHarbor.id,
        label: 'Harborview Tower Mechanical Deck',
        streetLine1: '525 Market St, Floor 28',
        city: 'San Francisco',
        state: 'CA',
        postalCode: '94105',
        latitude: '37.790512',
        longitude: '-122.399210',
      },
      {
        companyId: apexCo.id,
        customerId: custPacific.id,
        label: 'Pacific BioLabs Building B',
        streetLine1: '1400 Oyster Point Blvd',
        city: 'South San Francisco',
        state: 'CA',
        postalCode: '94080',
        latitude: '37.663410',
        longitude: '-122.388740',
      },
      {
        companyId: apexCo.id,
        customerId: custMeridian.id,
        label: 'Meridian DC Chiller Yard',
        streetLine1: '2150 Walsh Ave',
        city: 'Santa Clara',
        state: 'CA',
        postalCode: '95050',
        latitude: '37.372820',
        longitude: '-121.964310',
      },
      {
        companyId: gridLineCo.id,
        customerId: gridCustMidwest.id,
        label: 'Midwest Hub Main Switchroom',
        streetLine1: '4200 W 47th St',
        city: 'Chicago',
        state: 'IL',
        postalCode: '60632',
        latitude: '41.808120',
        longitude: '-87.728910',
      },
    ])
    .returning();

  const [assetChiller1, assetAhu3, assetCrac34] = await db
    .insert(assets)
    .values([
      {
        companyId: apexCo.id,
        customerId: custHarbor.id,
        addressId: addrHarbor.id,
        assetTag: 'AST-CH-01',
        name: 'Trane CenTraVac 400T Chiller #1',
        manufacturer: 'Trane',
        modelNumber: 'CVHF-400',
        serialNumber: 'TRN-88410-A',
        categoryName: 'Chiller Plants',
        status: 'NEEDS_SERVICE',
      },
      {
        companyId: apexCo.id,
        customerId: custPacific.id,
        addressId: addrPacific.id,
        assetTag: 'AST-AHU-03',
        name: 'Cleanroom Air Handling Unit AHU-03',
        manufacturer: 'Carrier',
        modelNumber: '39M-CleanAir',
        serialNumber: 'CAR-22901-C',
        categoryName: 'Commercial HVAC',
        status: 'OPERATIONAL',
      },
      {
        companyId: apexCo.id,
        customerId: custMeridian.id,
        addressId: addrMeridian.id,
        assetTag: 'AST-CRAC-34A',
        name: 'Verti-Cool Precision CRAC Unit 34A',
        manufacturer: 'Vertiv',
        modelNumber: 'DS-105',
        serialNumber: 'VRT-34A-992',
        categoryName: 'BMS & Controls',
        status: 'OPERATIONAL',
      },
    ])
    .returning();

  // 7. Technicians & Availability
  const [techMarcus, techPriya, techElena] = await db
    .insert(technicianProfiles)
    .values([
      {
        companyId: apexCo.id,
        userId: apexTech1.id,
        employeeCode: 'TECH-01',
        fullName: 'Marcus Vance',
        email: 'marcus.vance@apexclimate.example',
        phone: '+14155550142',
        skills: ['Chiller Plants', 'Commercial HVAC', 'EPA Universal'],
        certifications: 'EPA Section 608 Universal, OSHA 30',
        availabilityStatus: 'ON_JOB',
        attendanceStatus: 'CHECKED_IN',
        hourlyRate: '135.00',
        baseLatitude: '37.781200',
        baseLongitude: '-122.408500',
        activeJobsCount: 2,
        completedJobsCount: 48,
        averageRating: '4.92',
      },
      {
        companyId: apexCo.id,
        userId: apexTech2.id,
        employeeCode: 'TECH-02',
        fullName: 'Priya Nair',
        email: 'priya.nair@apexclimate.example',
        phone: '+14155550143',
        skills: ['BMS & Controls', 'Emergency Electrical', 'Commercial HVAC'],
        certifications: 'BACnet Certified Integrator, Master Electrician',
        availabilityStatus: 'AVAILABLE',
        attendanceStatus: 'CHECKED_IN',
        hourlyRate: '125.00',
        baseLatitude: '37.756800',
        baseLongitude: '-122.419100',
        activeJobsCount: 1,
        completedJobsCount: 39,
        averageRating: '4.85',
      },
      {
        companyId: gridLineCo.id,
        userId: gridTech1.id,
        employeeCode: 'TECH-201',
        fullName: 'Elena Alvarez',
        email: 'ealvarez@gridline-elec.example',
        phone: '+13125550194',
        skills: ['HV Switchgear', 'Infrared Thermography'],
        certifications: 'NETA Level III, NFPA 70E',
        availabilityStatus: 'AVAILABLE',
        attendanceStatus: 'CHECKED_IN',
        hourlyRate: '155.00',
        baseLatitude: '41.878100',
        baseLongitude: '-87.629800',
        activeJobsCount: 1,
        completedJobsCount: 61,
        averageRating: '4.96',
      },
    ])
    .returning();

  const todayStr = new Date().toISOString().slice(0, 10);
  await db.insert(technicianAvailability).values([
    {
      companyId: apexCo.id,
      technicianId: techMarcus.id,
      dateStr: todayStr,
      shiftStart: '07:30',
      shiftEnd: '16:30',
      status: 'BOOKED',
      notes: 'Assigned to Harborview Tower Chiller #1',
    },
    {
      companyId: apexCo.id,
      technicianId: techPriya.id,
      dateStr: todayStr,
      shiftStart: '08:00',
      shiftEnd: '17:00',
      status: 'AVAILABLE',
      notes: 'Ready for downtown & peninsula BMS dispatch',
    },
  ]);

  // 8. Inventory Categories & Spare Parts
  const [invComp, invSens, invElec] = await db
    .insert(inventoryCategories)
    .values([
      { companyId: apexCo.id, name: 'Compressors & Valves', description: 'Expansion valves, solenoids, and seals.' },
      { companyId: apexCo.id, name: 'Sensors & Actuators', description: 'Pressure transducers, temp probes, damper motors.' },
      { companyId: apexCo.id, name: 'Electrical & Contactors', description: '3-pole contactors, VFD fuses, relays.' },
    ])
    .returning();

  const [partTransducer, partValve, partFilter, partContactor] = await db
    .insert(spareParts)
    .values([
      {
        companyId: apexCo.id,
        categoryId: invSens.id,
        sku: 'PT-420-TRN',
        name: 'Differential Pressure Transducer 0-50 PSI',
        manufacturer: 'Honeywell',
        unit: 'pcs',
        stockQuantity: 14,
        minStockLevel: 5,
        unitCost: '112.00',
        sellingPrice: '185.00',
        warehouseBin: 'A-12',
      },
      {
        companyId: apexCo.id,
        categoryId: invComp.id,
        sku: 'EXV-880-DAN',
        name: 'Electronic Expansion Valve Kit',
        manufacturer: 'Danfoss',
        unit: 'kit',
        stockQuantity: 3,
        minStockLevel: 5,
        unitCost: '240.00',
        sellingPrice: '390.00',
        warehouseBin: 'B-04',
      },
      {
        companyId: apexCo.id,
        categoryId: invComp.id,
        sku: 'FLT-HEPA-99',
        name: 'MERV-16 Cleanroom Filter Bank',
        manufacturer: 'Camfil',
        unit: 'pack',
        stockQuantity: 22,
        minStockLevel: 8,
        unitCost: '68.00',
        sellingPrice: '120.00',
        warehouseBin: 'C-01',
      },
      {
        companyId: apexCo.id,
        categoryId: invElec.id,
        sku: 'CNT-3P-60A',
        name: '3-Pole 60A Heavy Duty Contactor',
        manufacturer: 'Schneider Electric',
        unit: 'pcs',
        stockQuantity: 2,
        minStockLevel: 6,
        unitCost: '54.00',
        sellingPrice: '98.00',
        warehouseBin: 'D-09',
      },
    ])
    .returning();

  // 9. Service Requests across lifecycle stages
  const [sr1, sr2, sr3, sr4, gridSr1] = await db
    .insert(serviceRequests)
    .values([
      {
        companyId: apexCo.id,
        requestCode: 'SR-2026-041',
        customerId: custHarbor.id,
        categoryId: catChiller.id,
        assetId: assetChiller1.id,
        addressId: addrHarbor.id,
        title: 'Chiller #1 Evaporator Pressure Fault & High Approach Temp',
        description: 'BMS flagged low evaporator approach delta on Chiller #1 during peak afternoon cooling load. Requires transducer calibration and expansion valve check.',
        priority: 'EMERGENCY',
        status: 'IN_PROGRESS',
        serviceLocationText: '525 Market St, Floor 28, San Francisco, CA 94105',
        latitude: '37.790512',
        longitude: '-122.399210',
        preferredDate: new Date(Date.now() + 2 * 3600_000),
        createdByUserId: apexCust1User.id,
      },
      {
        companyId: apexCo.id,
        requestCode: 'SR-2026-042',
        customerId: custPacific.id,
        categoryId: catHvac.id,
        assetId: assetAhu3.id,
        addressId: addrPacific.id,
        title: 'AHU-03 Cleanroom Static Pressure Drift',
        description: 'Supply duct static pressure dropped 0.15 in.WC below setpoint. Requesting filter bank replacement and damper actuator inspection.',
        priority: 'HIGH',
        status: 'APPROVED',
        serviceLocationText: '1400 Oyster Point Blvd, South San Francisco, CA 94080',
        latitude: '37.663410',
        longitude: '-122.388740',
        preferredDate: new Date(Date.now() + 24 * 3600_000),
        createdByUserId: apexCust2User.id,
      },
      {
        companyId: apexCo.id,
        requestCode: 'SR-2026-043',
        customerId: custMeridian.id,
        categoryId: catControls.id,
        assetId: assetCrac34.id,
        addressId: addrMeridian.id,
        title: 'CRAC Unit 34A Quarterly BMS Calibration & Belt Service',
        description: 'Completed scheduled calibration, verified chilled water valve modulation, and replaced worn blower contactor.',
        priority: 'MEDIUM',
        status: 'COMPLETED',
        serviceLocationText: '2150 Walsh Ave, Santa Clara, CA 95050',
        latitude: '37.372820',
        longitude: '-121.964310',
        preferredDate: new Date(Date.now() - 4 * 86400_000),
        createdByUserId: apexAdmin.id,
      },
      {
        companyId: apexCo.id,
        requestCode: 'SR-2026-044',
        customerId: custHarbor.id,
        categoryId: catElectrical.id,
        assetId: assetChiller1.id,
        addressId: addrHarbor.id,
        title: 'Secondary Condenser Pump VFD Trip Alarm',
        description: 'Condenser pump #2 VFD logged overcurrent fault twice overnight. Needs insulation resistance test and starter inspection.',
        priority: 'HIGH',
        status: 'NEW',
        serviceLocationText: '525 Market St, Floor 28, San Francisco, CA 94105',
        latitude: '37.790512',
        longitude: '-122.399210',
        preferredDate: new Date(Date.now() + 48 * 3600_000),
        createdByUserId: apexCust1User.id,
      },
      {
        companyId: gridLineCo.id,
        requestCode: 'SR-GL-011',
        customerId: gridCustMidwest.id,
        categoryId: gridCatSwitch.id,
        addressId: addrMidwest.id,
        title: 'Main 13.8kV Switchgear Infrared Thermography',
        description: 'Annual thermal scan and breaker contact torque audit for Midwest Hub.',
        priority: 'MEDIUM',
        status: 'TECHNICIAN_ASSIGNED',
        serviceLocationText: '4200 W 47th St, Chicago, IL 60632',
        latitude: '41.808120',
        longitude: '-87.728910',
        preferredDate: new Date(Date.now() + 36 * 3600_000),
        createdByUserId: gridAdmin.id,
      },
    ])
    .returning();

  // 10. Work Orders, Tasks & Assignments
  const [wo1, wo2, wo3] = await db
    .insert(workOrders)
    .values([
      {
        companyId: apexCo.id,
        workOrderNumber: 'ACM-WO-1041',
        serviceRequestId: sr1.id,
        customerId: custHarbor.id,
        technicianId: techMarcus.id,
        status: 'IN_PROGRESS',
        priority: 'EMERGENCY',
        scheduledStart: new Date(Date.now() - 2 * 3600_000),
        scheduledEnd: new Date(Date.now() + 2 * 3600_000),
        startedAt: new Date(Date.now() - 90 * 60_000),
        labourHours: '2.50',
        serviceNotes: 'Confirmed transducer drift of -4.8 PSI. Replacing PT-420 sensor and validating subcooling.',
      },
      {
        companyId: apexCo.id,
        workOrderNumber: 'ACM-WO-1039',
        serviceRequestId: sr3.id,
        customerId: custMeridian.id,
        technicianId: techPriya.id,
        status: 'APPROVED_BY_MANAGER',
        priority: 'MEDIUM',
        scheduledStart: new Date(Date.now() - 4 * 86400_000),
        scheduledEnd: new Date(Date.now() - 4 * 86400_000 + 3 * 3600_000),
        startedAt: new Date(Date.now() - 4 * 86400_000),
        completedAt: new Date(Date.now() - 4 * 86400_000 + 165 * 60_000),
        durationMinutes: 165,
        labourHours: '2.75',
        serviceNotes: 'Replaced 3-pole contactor, recalibrated return air probes, verified 18.2°C supply setpoint.',
        managerApprovedAt: new Date(Date.now() - 3 * 86400_000),
      },
      {
        companyId: gridLineCo.id,
        workOrderNumber: 'GLE-WO-2011',
        serviceRequestId: gridSr1.id,
        customerId: gridCustMidwest.id,
        technicianId: techElena.id,
        status: 'SCHEDULED',
        priority: 'MEDIUM',
        scheduledStart: new Date(Date.now() + 36 * 3600_000),
        scheduledEnd: new Date(Date.now() + 40 * 3600_000),
        labourHours: '0.00',
        serviceNotes: 'Scheduled Saturday thermography window.',
      },
    ])
    .returning();

  await db.insert(workOrderTasks).values([
    { companyId: apexCo.id, workOrderId: wo1.id, title: 'Lockout/tagout Chiller #1 control circuit', isCompleted: true, completedAt: new Date(Date.now() - 75 * 60_000), sortOrder: 1 },
    { companyId: apexCo.id, workOrderId: wo1.id, title: 'Replace differential pressure transducer PT-420', isCompleted: true, completedAt: new Date(Date.now() - 40 * 60_000), sortOrder: 2 },
    { companyId: apexCo.id, workOrderId: wo1.id, title: 'Verify 45-minute stabilized approach delta under load', isCompleted: false, sortOrder: 3 },
    { companyId: apexCo.id, workOrderId: wo2.id, title: 'Inspect CRAC Unit 34A blower contactor & lugs', isCompleted: true, completedAt: new Date(Date.now() - 4 * 86400_000), sortOrder: 1 },
    { companyId: apexCo.id, workOrderId: wo2.id, title: 'Calibrate BACnet temperature & humidity sensors', isCompleted: true, completedAt: new Date(Date.now() - 4 * 86400_000), sortOrder: 2 },
  ]);

  await db.insert(technicianAssignments).values([
    {
      companyId: apexCo.id,
      workOrderId: wo1.id,
      technicianId: techMarcus.id,
      assignedByUserId: apexAdmin.id,
      responseStatus: 'ACCEPTED',
      respondedAt: new Date(Date.now() - 3 * 3600_000),
    },
    {
      companyId: apexCo.id,
      workOrderId: wo2.id,
      technicianId: techPriya.id,
      assignedByUserId: apexAdmin.id,
      responseStatus: 'ACCEPTED',
      respondedAt: new Date(Date.now() - 5 * 86400_000),
    },
    {
      companyId: gridLineCo.id,
      workOrderId: wo3.id,
      technicianId: techElena.id,
      assignedByUserId: gridAdmin.id,
      responseStatus: 'PENDING',
    },
  ]);

  // 11. Used Spare Parts & Inventory Transactions
  await db.insert(usedSpareParts).values([
    {
      companyId: apexCo.id,
      workOrderId: wo1.id,
      sparePartId: partTransducer.id,
      quantity: 1,
      unitPrice: '185.00',
      totalPrice: '185.00',
      recordedByUserId: apexTech1.id,
    },
    {
      companyId: apexCo.id,
      workOrderId: wo2.id,
      sparePartId: partContactor.id,
      quantity: 1,
      unitPrice: '98.00',
      totalPrice: '98.00',
      recordedByUserId: apexTech2.id,
    },
  ]);

  await db.insert(inventoryTransactions).values([
    {
      companyId: apexCo.id,
      sparePartId: partTransducer.id,
      workOrderId: wo1.id,
      transactionType: 'USED',
      quantityDelta: -1,
      unitCostSnapshot: '112.00',
      referenceNote: 'Consumed on ACM-WO-1041',
      performedByUserId: apexTech1.id,
    },
    {
      companyId: apexCo.id,
      sparePartId: partContactor.id,
      workOrderId: wo2.id,
      transactionType: 'USED',
      quantityDelta: -1,
      unitCostSnapshot: '54.00',
      referenceNote: 'Consumed on ACM-WO-1039',
      performedByUserId: apexTech2.id,
    },
    {
      companyId: apexCo.id,
      sparePartId: partFilter.id,
      transactionType: 'INCOMING',
      quantityDelta: 20,
      unitCostSnapshot: '68.00',
      referenceNote: 'PO-2026-881 supplier restock',
      performedByUserId: apexAdmin.id,
    },
  ]);

  // 12. Maintenance Plans & Schedules
  const [plan1, plan2] = await db
    .insert(maintenancePlans)
    .values([
      {
        companyId: apexCo.id,
        customerId: custHarbor.id,
        assetId: assetChiller1.id,
        categoryId: catChiller.id,
        name: 'Monthly Chiller Plant Oil & Approach Inspection',
        description: 'Preventive oil analysis, condenser tube delta-T check, and refrigerant sight-glass inspection.',
        intervalType: 'MONTHLY',
        intervalCount: 1,
        checklist: ['Log suction/discharge pressures', 'Inspect oil level & heater', 'Verify condenser water flow'],
      },
      {
        companyId: apexCo.id,
        customerId: custPacific.id,
        assetId: assetAhu3.id,
        categoryId: catHvac.id,
        name: 'Bi-Weekly Cleanroom HEPA Differential Audit',
        description: 'Verify differential pressure gauges across pre-filter and final HEPA stages.',
        intervalType: 'WEEKLY',
        intervalCount: 2,
        checklist: ['Record Magnehelic readings', 'Check belt tension', 'Inspect condensate drain pan'],
      },
    ])
    .returning();

  await db.insert(maintenanceSchedules).values([
    {
      companyId: apexCo.id,
      planId: plan1.id,
      assignedTechnicianId: techMarcus.id,
      nextDueAt: new Date(Date.now() - 2 * 86400_000), // Overdue
      lastCompletedAt: new Date(Date.now() - 32 * 86400_000),
      reminderDaysBefore: 3,
      status: 'OVERDUE',
    },
    {
      companyId: apexCo.id,
      planId: plan2.id,
      assignedTechnicianId: techPriya.id,
      nextDueAt: new Date(Date.now() + 4 * 86400_000), // Upcoming
      lastCompletedAt: new Date(Date.now() - 10 * 86400_000),
      reminderDaysBefore: 2,
      status: 'UPCOMING',
    },
  ]);

  // 13. Quotations & Items
  const [quote1] = await db
    .insert(quotations)
    .values([
      {
        companyId: apexCo.id,
        quotationNumber: 'QT-2026-019',
        serviceRequestId: sr2.id,
        customerId: custPacific.id,
        labourTotal: '345.00',
        partsTotal: '240.00',
        taxRate: '8.50',
        taxAmount: '49.73',
        grandTotal: '634.73',
        status: 'SENT',
        validUntil: new Date(Date.now() + 14 * 86400_000),
        notes: 'Includes 3 hours cleanroom HVAC technician labor and 2x MERV-16 filter bank packs.',
      },
    ])
    .returning();

  await db.insert(quotationItems).values([
    {
      companyId: apexCo.id,
      quotationId: quote1.id,
      itemType: 'LABOUR',
      description: 'Commercial HVAC Diagnostic & Static Pressure Calibration (3 hrs)',
      quantity: '3.00',
      unitPrice: '115.00',
      lineTotal: '345.00',
    },
    {
      companyId: apexCo.id,
      quotationId: quote1.id,
      itemType: 'PART',
      description: 'MERV-16 Cleanroom Filter Bank (FLT-HEPA-99)',
      quantity: '2.00',
      unitPrice: '120.00',
      lineTotal: '240.00',
    },
  ]);

  // 14. Service Report, Invoices, Payments, Customer Feedback
  await db.insert(serviceReports).values([
    {
      companyId: apexCo.id,
      reportNumber: 'SRPT-2026-039',
      workOrderId: wo2.id,
      technicianId: techPriya.id,
      diagnosisSummary: 'Chattering blower contactor caused intermittent airflow alarms on CRAC 34A.',
      workPerformed: 'Replaced 3-pole 60A contactor, tightened load lugs to spec, calibrated supply/return BACnet sensors.',
      recommendations: 'Schedule condenser coil wash prior to summer peak load.',
      customerSignOffName: 'Owen Park',
      completedAt: new Date(Date.now() - 4 * 86400_000 + 165 * 60_000),
    },
  ]);

  const [invPaid, invUnpaid] = await db
    .insert(invoices)
    .values([
      {
        companyId: apexCo.id,
        invoiceNumber: 'ACM-INV-5012',
        workOrderId: wo2.id,
        customerId: custMeridian.id,
        subtotal: '455.50',
        taxAmount: '38.72',
        totalAmount: '494.22',
        paidAmount: '494.22',
        status: 'PAID',
        dueDate: new Date(Date.now() + 10 * 86400_000),
        issuedAt: new Date(Date.now() - 3 * 86400_000),
        paidAt: new Date(Date.now() - 2 * 86400_000),
        notes: 'Completed CRAC Unit 34A calibration and contactor replacement.',
      },
      {
        companyId: apexCo.id,
        invoiceNumber: 'ACM-INV-5013',
        workOrderId: wo1.id,
        customerId: custHarbor.id,
        subtotal: '522.50',
        taxAmount: '44.41',
        totalAmount: '566.91',
        paidAmount: '0.00',
        status: 'UNPAID',
        dueDate: new Date(Date.now() + 14 * 86400_000),
        issuedAt: new Date(Date.now() - 1 * 86400_000),
        notes: 'Emergency chiller callout & Honeywell differential pressure transducer replacement.',
      },
    ])
    .returning();

  await db.insert(invoiceItems).values([
    {
      companyId: apexCo.id,
      invoiceId: invPaid.id,
      itemType: 'LABOUR',
      description: 'BMS & Controls Technician Labor (2.75 hrs)',
      quantity: '2.75',
      unitPrice: '130.00',
      lineTotal: '357.50',
    },
    {
      companyId: apexCo.id,
      invoiceId: invPaid.id,
      itemType: 'PART',
      description: '3-Pole 60A Heavy Duty Contactor (CNT-3P-60A)',
      quantity: '1.00',
      unitPrice: '98.00',
      lineTotal: '98.00',
    },
    {
      companyId: apexCo.id,
      invoiceId: invUnpaid.id,
      itemType: 'LABOUR',
      description: 'Emergency Chiller Engineer Labor (2.5 hrs)',
      quantity: '2.50',
      unitPrice: '135.00',
      lineTotal: '337.50',
    },
    {
      companyId: apexCo.id,
      invoiceId: invUnpaid.id,
      itemType: 'PART',
      description: 'Differential Pressure Transducer 0-50 PSI (PT-420-TRN)',
      quantity: '1.00',
      unitPrice: '185.00',
      lineTotal: '185.00',
    },
  ]);

  await db.insert(payments).values([
    {
      companyId: apexCo.id,
      invoiceId: invPaid.id,
      customerId: custMeridian.id,
      paymentReference: 'RZP-TEST-982410',
      gateway: 'RAZORPAY_TEST',
      amount: '494.22',
      currency: 'USD',
      status: 'CAPTURED',
      paidAt: new Date(Date.now() - 2 * 86400_000),
    },
  ]);

  await db.insert(customerFeedback).values([
    {
      companyId: apexCo.id,
      workOrderId: wo2.id,
      customerId: custMeridian.id,
      technicianId: techPriya.id,
      overallRating: 5,
      technicianRating: 5,
      serviceQualityRating: 5,
      comments: 'Priya diagnosed the intermittent contactor rapidly and left detailed calibration logs for our compliance binder.',
    },
  ]);

  // 15. Notifications, Activity Logs & System Settings
  await db.insert(notifications).values([
    {
      companyId: apexCo.id,
      targetRole: 'COMPANY_ADMIN',
      category: 'LOW_STOCK',
      title: 'Low Inventory Alert: 3-Pole 60A Heavy Duty Contactor',
      message: 'Stock dropped to 2 pcs (minimum threshold: 6 pcs). Reorder recommended.',
      channel: 'IN_APP',
      entityType: 'SPARE_PART',
      entityId: partContactor.id,
    },
    {
      companyId: apexCo.id,
      targetRole: 'COMPANY_ADMIN',
      category: 'LOW_STOCK',
      title: 'Low Inventory Alert: Electronic Expansion Valve Kit',
      message: 'Stock is at 3 kits (minimum threshold: 5 kits).',
      channel: 'IN_APP',
      entityType: 'SPARE_PART',
      entityId: partValve.id,
    },
    {
      companyId: apexCo.id,
      targetRole: 'COMPANY_ADMIN',
      category: 'MAINTENANCE',
      title: 'Overdue Preventive Maintenance: Harborview Chiller #1',
      message: 'Monthly Chiller Plant Oil & Approach Inspection is 2 days overdue.',
      channel: 'EMAIL',
      entityType: 'MAINTENANCE_SCHEDULE',
      entityId: plan1.id,
    },
    {
      companyId: apexCo.id,
      recipientUserId: apexCust2User.id,
      targetRole: 'CUSTOMER',
      category: 'QUOTATION',
      title: 'Quotation QT-2026-019 Ready for Approval',
      message: 'Review and approve the $634.73 estimate for AHU-03 Cleanroom Static Pressure Drift.',
      channel: 'EMAIL',
      entityType: 'QUOTATION',
      entityId: quote1.id,
    },
  ]);

  await db.insert(activityLogs).values([
    {
      companyId: apexCo.id,
      userId: apexCust1User.id,
      actorName: 'David Morales',
      actorRole: 'CUSTOMER',
      action: 'SERVICE_REQUEST_CREATED',
      entityType: 'ServiceRequest',
      entityId: sr1.requestCode,
      metadata: { priority: 'EMERGENCY', title: sr1.title },
    },
    {
      companyId: apexCo.id,
      userId: apexAdmin.id,
      actorName: 'Rachel Lin',
      actorRole: 'COMPANY_ADMIN',
      action: 'TECHNICIAN_ASSIGNED',
      entityType: 'WorkOrder',
      entityId: wo1.workOrderNumber,
      metadata: { technician: techMarcus.fullName },
    },
    {
      companyId: apexCo.id,
      userId: apexTech2.id,
      actorName: 'Priya Nair',
      actorRole: 'TECHNICIAN',
      action: 'WORK_ORDER_COMPLETED',
      entityType: 'WorkOrder',
      entityId: wo2.workOrderNumber,
      metadata: { durationMinutes: 165 },
    },
    {
      companyId: apexCo.id,
      userId: apexAdmin.id,
      actorName: 'Rachel Lin',
      actorRole: 'COMPANY_ADMIN',
      action: 'PAYMENT_CAPTURED',
      entityType: 'Invoice',
      entityId: invPaid.invoiceNumber,
      metadata: { amount: '494.22', gateway: 'RAZORPAY_TEST' },
    },
  ]);

  await db
    .insert(systemSettings)
    .values([
      {
        settingKey: 'platform_config',
        settingValue: {
          platformName: 'FixFlow Field Service Cloud',
          supportEmail: 'support@fixflow.example',
          otpExpiryMinutes: 5,
          maxLoginAttempts: 5,
          enableSmsOtp: true,
          enableRazorpayTestMode: true,
          defaultCurrency: 'USD',
        },
      },
    ])
    .onConflictDoNothing();
}
