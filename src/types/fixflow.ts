export type AppRole = 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'TECHNICIAN' | 'CUSTOMER';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  primaryRole: AppRole;
  effectiveRole: AppRole;
  companyId: number | null;
  effectiveCompanyId: number | null;
  emailVerified: boolean;
  phoneVerified: boolean;
}

export interface CompanySummary {
  id: number;
  slug?: string;
  name: string;
  industry: string;
  email?: string;
  phone?: string;
  website?: string | null;
  taxId?: string | null;
  currency?: string;
  timezone?: string;
  status: string;
  subscriptionPlanId?: number | null;
  subscriptionStatus?: string;
  planName?: string | null;
  monthlyPrice?: string | null;
  settings?: Record<string, unknown>;
  createdAt?: string;
}

export interface SubscriptionPlan {
  id: number;
  code: string;
  name: string;
  targetAudience: string;
  monthlyPrice: string;
  annualPrice: string;
  maxTechnicians: number;
  maxCustomers: number;
  maxWorkOrdersPerMonth: number;
  features: string[];
  isActive: boolean;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}
