# FixFlow — Smart Field Service & Maintenance Management SaaS

FixFlow is a multi-company Field Service & Maintenance Management SaaS platform built for HVAC contractors, commercial electrical maintenance providers, IT field teams, and facility operations companies.

## Architecture Overview

```text
[React + Tailwind + Chart.js + Leaflet OpenStreetMap SPA]
                        |  HTTPS / Bearer Auth (Firebase ID Token or HMAC Session)
                        v
[Express TypeScript REST API (/api/*) + OpenAPI 3.0 Spec (/api/openapi.json)]
        |               |                        |
   [RBAC & Tenant]  [OTP & Scrypt Auth]   [Drizzle ORM Layer]
                        |                        |
                        +-----------+------------+
                                    v
             [Cloud SQL PostgreSQL — 32 Normalized Relational Tables]
```

## Core Capabilities

- **4 Role-Based Workspaces**: Super Admin, Company Admin / Service Manager, Technician, and Customer portals with server-enforced RBAC and company-level tenant isolation.
- **Authentication & OTP Security**: Google Sign-In (Firebase Auth), Email/Password login with scrypt hashing & brute-force lockout, Email & SMS 6-digit hashed OTP verification (5-minute expiry, cooldown, max attempts, single-use consumption), and OTP-verified password reset.
- **End-to-End Service Workflow**: Customer request creation -> Manager review & approval -> Work order scheduling & technician dispatch -> OpenStreetMap site & route view -> Technician accept/reject, task checklist, before/after photo uploads, spare parts consumption -> Completion report -> Manager approval -> Auto-generated PDF invoice -> Razorpay Test / Card / UPI settlement -> Customer 1–5 star feedback.
- **Preventive Maintenance & Inventory**: Recurring schedules (daily/weekly/monthly/yearly) with one-click work-order generation, warehouse stock ledger, and automated low-stock alerts.
- **Analytics & Exports**: Chart.js dashboards, date-filtered operational reports, CSV export, and downloadable PDF invoices & service reports.

## Relational Database Schema (32 Core Tables)

`subscription_plans`, `companies`, `users`, `roles`, `user_roles`, `customer_profiles`, `technician_profiles`, `addresses`, `service_categories`, `assets`, `service_requests`, `request_attachments`, `work_orders`, `work_order_tasks`, `technician_assignments`, `technician_availability`, `maintenance_plans`, `maintenance_schedules`, `inventory_categories`, `spare_parts`, `inventory_transactions`, `used_spare_parts`, `quotations`, `quotation_items`, `invoices`, `invoice_items`, `payments`, `notifications`, `customer_feedback`, `service_reports`, `otp_verifications`, `activity_logs` (plus `system_settings`).

## Running Locally & Testing

```bash
npm install
npm run test
npm run lint
npm run build
npm run dev
```

OpenAPI specification is served live at `/api/openapi.json`.
