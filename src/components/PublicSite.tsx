import { useEffect, useState } from 'react';
import { ArrowRight, Check, KeyRound, Mail, Phone, ShieldCheck } from 'lucide-react';
import { apiFetch, setMemorySessionToken } from '../lib/api.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import type { SubscriptionPlan } from '../types/fixflow.ts';

export type PublicPage =
  | 'landing'
  | 'services'
  | 'pricing'
  | 'about'
  | 'contact'
  | 'login'
  | 'register'
  | 'otp'
  | 'forgot-password';

const HERO_IMG = '/src/assets/images/hero_field_service_1796886994665.jpg';
const HVAC_IMG = '/src/assets/images/service_hvac_maintenance_1796886995559.jpg';
const ELEC_IMG = '/src/assets/images/service_electrical_systems_1796886995750.jpg';
const FAC_IMG = '/src/assets/images/service_facility_equipment_1796886995978.jpg';

function ResilientImage({ src, alt, className }: { src: string; alt: string; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className={`${className} flex items-center justify-center bg-[#0B192C] text-slate-300 text-sm p-6`}>
        <span>{alt}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function PublicSite({
  page,
  setPage,
  onAuthenticated,
  onToast,
}: {
  page: PublicPage;
  setPage: (p: PublicPage) => void;
  onAuthenticated: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [companies, setCompanies] = useState<{ id: number; name: string; industry: string }[]>([]);
  const [hasSuperAdmin, setHasSuperAdmin] = useState(true);
  const [billingCadence, setBillingCadence] = useState<'monthly' | 'annual'>('monthly');

  // Auth states
  const [loginMode, setLoginMode] = useState<'password' | 'otp' | 'claim'>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpChannel, setOtpChannel] = useState<'EMAIL' | 'SMS'>('EMAIL');
  const [otpPurpose, setOtpPurpose] = useState<'LOGIN' | 'VERIFY_EMAIL' | 'PASSWORD_RESET'>('LOGIN');
  const [otpSent, setOtpSent] = useState(false);
  const [sandboxOtpNotice, setSandboxOtpNotice] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);

  // Registration states
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regOrg, setRegOrg] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regCity, setRegCity] = useState('San Francisco');
  const [regCompanyId, setRegCompanyId] = useState<number>(1);

  // First-run Super Admin claim states
  const [claimName, setClaimName] = useState('');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimPassword, setClaimPassword] = useState('');

  // Contact form states
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    company: '',
    teamSize: '15–40 technicians',
    message: '',
  });
  const [contactSubmitted, setContactSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ plans: SubscriptionPlan[]; companies: { id: number; name: string; industry: string }[] }>(
        '/api/public/overview',
        { skipAuth: true },
      ),
      apiFetch<{ hasSuperAdmin: boolean; companies: { id: number; name: string; industry: string }[] }>(
        '/api/auth/bootstrap-status',
        { skipAuth: true },
      ),
    ])
      .then(([overview, boot]) => {
        if (!active) return;
        setPlans(overview.plans);
        setCompanies(boot.companies);
        setHasSuperAdmin(boot.hasSuperAdmin);
        if (boot.companies[0]) setRegCompanyId(boot.companies[0].id);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleGoogleLogin() {
    setBusy(true);
    try {
      setMemorySessionToken(null);
      await signInWithGoogle();
      await onAuthenticated();
      onToast('success', 'Signed in with Google.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier, password }),
      });
      setMemorySessionToken(res.token);
      await onAuthenticated();
      onToast('success', 'Authenticated successfully.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp(targetIdentifier: string, channel: 'EMAIL' | 'SMS', purpose: 'LOGIN' | 'VERIFY_EMAIL' | 'PASSWORD_RESET') {
    setBusy(true);
    setSandboxOtpNotice(null);
    try {
      const res = await apiFetch<{ message: string; previewCode?: string }>('/api/auth/otp/request', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier: targetIdentifier, channel, purpose }),
      });
      setOtpSent(true);
      if (res.previewCode) {
        setSandboxOtpNotice(`Preview Sandbox Delivery (${channel}): Code ${res.previewCode} (valid 5 min)`);
      }
      onToast('success', res.message);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not issue OTP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/otp/verify', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier, otp: otpCode, purpose: otpPurpose }),
      });
      setMemorySessionToken(res.token);
      await onAuthenticated();
      onToast('success', 'OTP verified. Welcome to FixFlow.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCustomerRegister(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSandboxOtpNotice(null);
    try {
      const res = await apiFetch<{ message: string; email: string; otp?: { previewCode?: string } }>(
        '/api/auth/register',
        {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({
            fullName: regName,
            email: regEmail,
            phone: regPhone,
            password: regPassword,
            companyId: regCompanyId,
            organizationName: regOrg || undefined,
            streetLine1: regAddress || undefined,
            city: regCity,
          }),
        },
      );
      setIdentifier(res.email);
      setOtpPurpose('VERIFY_EMAIL');
      setOtpSent(true);
      if (res.otp?.previewCode) {
        setSandboxOtpNotice(`Preview Sandbox Delivery (EMAIL): Code ${res.otp.previewCode} (valid 5 min)`);
      }
      setPage('otp');
      onToast('success', res.message);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordReset(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/password-reset', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier, otp: otpCode, newPassword }),
      });
      onToast('success', res.message);
      setOtpCode('');
      setNewPassword('');
      setOtpSent(false);
      setPage('login');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleClaimSuperAdmin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/claim-admin', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          fullName: claimName,
          email: claimEmail,
          password: claimPassword,
        }),
      });
      setMemorySessionToken(res.token);
      await onAuthenticated();
      onToast('success', 'Super Admin account initialized.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to claim admin account.');
    } finally {
      setBusy(false);
    }
  }

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/public/contact', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(contactForm),
      });
      setContactSubmitted(true);
      onToast('success', res.message);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to submit inquiry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-8 px-6 py-4">
          <button
            type="button"
            onClick={() => setPage('landing')}
            className="text-xl font-bold tracking-tight text-[#0B192C] whitespace-nowrap shrink-0 cursor-pointer"
          >
            FixFlow
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setPage('services')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                page === 'services' ? 'text-[#1D4ED8]' : 'hover:text-[#0B192C]'
              }`}
            >
              Services
            </button>
            <button
              type="button"
              onClick={() => setPage('pricing')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                page === 'pricing' ? 'text-[#1D4ED8]' : 'hover:text-[#0B192C]'
              }`}
            >
              Pricing
            </button>
            <button
              type="button"
              onClick={() => setPage('about')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                page === 'about' ? 'text-[#1D4ED8]' : 'hover:text-[#0B192C]'
              }`}
            >
              About Us
            </button>
            <button
              type="button"
              onClick={() => setPage('contact')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                page === 'contact' ? 'text-[#1D4ED8]' : 'hover:text-[#0B192C]'
              }`}
            >
              Contact
            </button>
            <button
              type="button"
              onClick={() => setPage('login')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                page === 'login' ? 'text-[#1D4ED8]' : 'hover:text-[#0B192C]'
              }`}
            >
              Sign In
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setPage('login')}
              className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Launch Workspace
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {page === 'landing' && (
          <>
            {/* Hero Section: 2-Column Split with items-stretch */}
            <section className="mx-auto max-w-[1240px] px-6 py-16 lg:py-20">
              <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
                <div className="flex flex-col justify-center lg:col-span-6">
                  <p className="text-xs font-medium text-slate-500">
                    Multi-Company Field Service Platform · HVAC · Electrical · IT · Facilities
                  </p>
                  <h1 className="mt-4 text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-tight text-[#0B192C]">
                    Dispatch technicians, close work orders, and collect payment in one system.
                  </h1>
                  <p className="mt-5 max-w-[56ch] text-base leading-relaxed text-slate-600">
                    FixFlow centralizes customer service requests, preventive maintenance schedules,
                    spare parts inventory, technician field reports, quotations, and invoicing with
                    strict multi-tenant isolation for every service company.
                  </p>

                  <div className="mt-8 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setPage('login')}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#0B192C] px-5 py-3 text-sm font-medium text-white hover:bg-[#162C4B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Open Role Workspace
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPage('register')}
                      className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Register Customer Account
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <div className="h-full min-h-[340px] overflow-hidden rounded-xl border border-slate-200 bg-[#0B192C]">
                    <ResilientImage
                      src={HERO_IMG}
                      alt="Field engineer inspecting commercial rooftop chiller unit with diagnostic tablet"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
              </div>

              {/* Full-width 4-column quantitative proof strip directly below hero split */}
              <div className="mt-12 grid grid-cols-2 gap-6 border-t border-b border-slate-200 py-8 lg:grid-cols-4">
                <div>
                  <p className="font-mono text-2xl font-semibold text-[#0B192C] tabular-nums">32</p>
                  <p className="mt-1 text-sm text-slate-600">Normalized PostgreSQL tables with tenant isolation</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-semibold text-[#0B192C] tabular-nums">4 Roles</p>
                  <p className="mt-1 text-sm text-slate-600">Super Admin, Company Admin, Technician, Customer</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-semibold text-[#0B192C] tabular-nums">38%</p>
                  <p className="mt-1 text-sm text-slate-600">Faster invoice turnaround from completed field visits</p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-semibold text-[#0B192C] tabular-nums">5 min</p>
                  <p className="mt-1 text-sm text-slate-600">Hashed OTP expiry with lockout and reuse prevention</p>
                </div>
              </div>
            </section>

            {/* Editorial Numbered Operational Modules */}
            <section className="bg-white border-t border-slate-200 py-20">
              <div className="mx-auto max-w-[1240px] px-6">
                <div className="max-w-2xl">
                  <h2 className="text-3xl font-bold tracking-tight text-[#0B192C]">
                    Built for daily field operations from request intake to signed completion report.
                  </h2>
                  <p className="mt-3 text-base text-slate-600">
                    Every workflow transition is validated on the server, logged to the company audit
                    trail, and surfaced immediately across manager, technician, and customer portals.
                  </p>
                </div>

                <div className="mt-12 grid grid-cols-1 gap-x-10 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
                  {[
                    {
                      num: '01.',
                      title: 'Service Request & Work Order Dispatch',
                      desc: 'Customers submit categorized requests with priority and photos. Managers approve, schedule work orders, and assign skilled technicians with OpenStreetMap site context.',
                    },
                    {
                      num: '02.',
                      title: 'Technician Field Execution',
                      desc: 'Technicians accept or reject assignments, check off task steps, upload before and after photos, log spare parts used, and submit digital completion reports.',
                    },
                    {
                      num: '03.',
                      title: 'Preventive Maintenance Automation',
                      desc: 'Configure daily, weekly, monthly, or yearly asset maintenance schedules, flag overdue visits, and convert due plans into work orders in one action.',
                    },
                    {
                      num: '04.',
                      title: 'Spare Parts Ledger & Low-Stock Alerts',
                      desc: 'Every part recorded on a work order deducts warehouse inventory automatically, logs an audit transaction, and notifies managers below minimum thresholds.',
                    },
                    {
                      num: '05.',
                      title: 'Quotations, PDF Invoices & Payments',
                      desc: 'Issue itemized estimates for customer approval, generate PDF invoices upon manager sign-off, and record Razorpay test or card settlements.',
                    },
                    {
                      num: '06.',
                      title: 'Multi-Tenant Security & Audit Logs',
                      desc: 'Company-level database isolation, salted password and OTP hashing, role-restricted API routes, and timestamped operational audit trails.',
                    },
                  ].map((item) => (
                    <div key={item.num} className="border-t border-slate-200 pt-5">
                      <h3 className="text-base font-semibold text-[#0B192C]">
                        <span className="font-mono text-[#1D4ED8] mr-2">{item.num}</span>
                        {item.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Domain Showcase with Documentary Photography */}
            <section className="mx-auto max-w-[1240px] px-6 py-20">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
                <div>
                  <h2 className="text-3xl font-bold tracking-tight text-[#0B192C]">
                    Industries running on FixFlow
                  </h2>
                  <p className="mt-2 text-base text-slate-600">
                    Purpose-built asset registries and SLA tracking for commercial maintenance contractors.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPage('services')}
                  className="text-sm font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Explore all service workflows →
                </button>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-3">
                {[
                  {
                    img: HVAC_IMG,
                    kicker: 'Commercial HVAC · Chiller Plants',
                    title: 'Air Handling & Mechanical Maintenance',
                    copy: 'Track differential pressure readings, filter bank swaps, refrigerant stock, and seasonal chiller overhauls.',
                  },
                  {
                    img: ELEC_IMG,
                    kicker: 'Switchgear · Industrial Power',
                    title: 'Electrical Systems & Thermography',
                    copy: 'Schedule breaker torque inspections, emergency fault callouts, and safety checklist sign-offs.',
                  },
                  {
                    img: FAC_IMG,
                    kicker: 'Data Centers · IT & Facilities',
                    title: 'Mission-Critical Equipment Uptime',
                    copy: 'Maintain precision cooling, backup generators, and multi-site asset histories with transparent customer reporting.',
                  },
                ].map((card) => (
                  <article key={card.title} className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                      <ResilientImage src={card.img} alt={card.title} className="h-full w-full object-cover" />
                    </div>
                    <div className="flex flex-1 flex-col p-6">
                      <p className="text-xs text-slate-500">{card.kicker}</p>
                      <h3 className="mt-2 text-lg font-semibold text-[#0B192C]">{card.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">{card.copy}</p>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {/* Dark Navy Proof & Conversion Band */}
            <section className="bg-[#0B192C] py-20 text-white">
              <div className="mx-auto flex max-w-[1240px] flex-col items-start justify-between gap-10 px-6 lg:flex-row lg:items-center">
                <div className="max-w-2xl">
                  <p className="text-xs text-blue-300">End-to-End Accountability · Zero Spreadsheet Drift</p>
                  <h2 className="mt-3 text-3xl font-bold tracking-tight text-white">
                    Replace disconnected dispatch sheets with one multi-tenant operating system.
                  </h2>
                  <p className="mt-3 text-base text-slate-300">
                    Sign in with Google or register a customer account to experience real PostgreSQL
                    workflows across Super Admin, Company Admin, Technician, and Customer portals.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPage('login')}
                    className="rounded-lg bg-[#2563EB] px-5 py-3 text-sm font-medium text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sign In to Workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage('pricing')}
                    className="rounded-lg border border-slate-600 px-5 py-3 text-sm font-medium text-slate-100 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Compare Plans
                  </button>
                </div>
              </div>
            </section>
          </>
        )}

        {page === 'services' && (
          <section className="mx-auto max-w-[1240px] px-6 py-16">
            <p className="text-xs text-slate-500">FixFlow Capabilities · 13 Integrated Modules</p>
            <h1 className="mt-2 text-4xl font-bold tracking-tight text-[#0B192C]">
              Field Service & Maintenance Lifecycle
            </h1>
            <p className="mt-4 max-w-2xl text-base text-slate-600">
              Designed around the real 17-step operational loop from OTP customer registration to
              post-visit feedback and financial reporting.
            </p>

            <div className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-2">
              {[
                {
                  step: '01. Customer Intake & Asset Tracking',
                  body: 'Customers log in via Email/SMS OTP, choose their equipment asset, upload problem images, and track live request status without phone tag.',
                },
                {
                  step: '02. Dispatch & OpenStreetMap Routing',
                  body: 'Service managers review incoming requests, verify technician availability and skills, and view customer locations and routes on an interactive OpenStreetMap board.',
                },
                {
                  step: '03. Field Execution & Spare Parts Ledger',
                  body: 'Technicians accept jobs, complete task checklists, attach before/after documentation photos, record consumed parts, and file digital completion reports.',
                },
                {
                  step: '04. Quotations, Auto-Invoicing & Payments',
                  body: 'Customers approve estimates online. Once a manager signs off on a finished work order, FixFlow computes labor + parts + tax into a downloadable PDF invoice ready for payment.',
                },
              ].map((block) => (
                <div key={block.step} className="rounded-lg border border-slate-200 bg-white p-7">
                  <h2 className="text-lg font-semibold text-[#0B192C]">{block.step}</h2>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-600">{block.body}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {page === 'pricing' && (
          <section className="mx-auto max-w-[1240px] px-6 py-16">
            <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
              <div>
                <p className="text-xs text-slate-500">Transparent Subscription Tiers · Stored in PostgreSQL</p>
                <h1 className="mt-2 text-4xl font-bold tracking-tight text-[#0B192C]">
                  Predictable pricing for growing field teams
                </h1>
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/80 p-1 self-start">
                <button
                  type="button"
                  onClick={() => setBillingCadence('monthly')}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    billingCadence === 'monthly'
                      ? 'bg-white text-[#0B192C] shadow-sm'
                      : 'text-slate-600 hover:text-[#0B192C]'
                  }`}
                >
                  Monthly Billing
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCadence('annual')}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    billingCadence === 'annual'
                      ? 'bg-white text-[#0B192C] shadow-sm'
                      : 'text-slate-600 hover:text-[#0B192C]'
                  }`}
                >
                  Annual (2 Months Free)
                </button>
              </div>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
              {plans.map((plan) => {
                const price =
                  billingCadence === 'monthly'
                    ? Number(plan.monthlyPrice)
                    : Math.round(Number(plan.annualPrice) / 12);
                const featured = plan.code === 'GROWTH';
                return (
                  <div
                    key={plan.id}
                    className={`flex flex-col rounded-lg border p-7 ${
                      featured
                        ? 'border-[#1D4ED8] bg-white'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <p className="text-xs text-slate-500">{plan.targetAudience}</p>
                    <h2 className="mt-2 text-xl font-bold text-[#0B192C]">{plan.name}</h2>
                    <div className="mt-5 flex items-baseline gap-1">
                      <span className="font-mono text-4xl font-bold text-[#0B192C] tabular-nums">
                        ${price}
                      </span>
                      <span className="text-sm text-slate-500">/ month</span>
                    </div>
                    <p className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
                      Up to {plan.maxTechnicians} technicians · {plan.maxCustomers.toLocaleString()} customers ·{' '}
                      {plan.maxWorkOrdersPerMonth.toLocaleString()} WO/mo
                    </p>

                    <ul className="mt-6 flex-1 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-700">
                      {(plan.features || []).map((f) => (
                        <li key={f} className="flex items-start gap-2.5">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>

                    <button
                      type="button"
                      onClick={() => setPage('contact')}
                      className={`mt-7 w-full rounded-lg px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                        featured
                          ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                          : 'bg-[#0B192C] text-white hover:bg-[#162C4B]'
                      }`}
                    >
                      Request Onboarding
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {page === 'about' && (
          <section className="mx-auto max-w-[1000px] px-6 py-16">
            <p className="text-xs text-slate-500">About FixFlow · Engineering Architecture</p>
            <h1 className="mt-2 text-4xl font-bold tracking-tight text-[#0B192C]">
              Field service reliability starts with clean operational data.
            </h1>
            <p className="mt-5 text-base leading-relaxed text-slate-600">
              FixFlow was engineered for commercial HVAC contractors, industrial electrical firms,
              managed IT teams, and facility operators who outgrow ad-hoc spreadsheets and paper job
              tickets. Our multi-tenant architecture isolates every organization&apos;s customer
              assets, technician rosters, warehouse stock, and financial ledgers at the database
              layer.
            </p>
            <div className="mt-10 grid grid-cols-1 gap-6 border-t border-slate-200 pt-10 md:grid-cols-3">
              <div>
                <h2 className="text-base font-semibold text-[#0B192C]">Tenant Isolation First</h2>
                <p className="mt-2 text-sm text-slate-600">
                  Every business entity carries an indexed company foreign key verified on every API
                  request so no organization can access another tenant&apos;s records.
                </p>
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#0B192C]">Auditable Lifecycle</h2>
                <p className="mt-2 text-sm text-slate-600">
                  Service request and work order status transitions are validated by a server-side
                  state machine and written to the immutable activity log.
                </p>
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#0B192C]">OpenAPI Documented</h2>
                <p className="mt-2 text-sm text-slate-600">
                  Inspect the live OpenAPI 3.0 specification at <code className="font-mono text-xs">/api/openapi.json</code> for
                  external ERP and webhook integrations.
                </p>
              </div>
            </div>
          </section>
        )}

        {page === 'contact' && (
          <section className="mx-auto max-w-[820px] px-6 py-16">
            <p className="text-xs text-slate-500">Contact Us · Enterprise Onboarding</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0B192C]">
              Schedule a FixFlow deployment consultation
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Tell us about your technician roster, preventive maintenance volume, and billing workflow.
            </p>

            {contactSubmitted ? (
              <div className="mt-8 rounded-lg border border-emerald-200 bg-emerald-50 p-6 text-sm text-emerald-900">
                <p className="font-semibold">Inquiry recorded</p>
                <p className="mt-1">
                  Your message has been logged in our platform database. Our team will follow up at{' '}
                  <span className="font-medium">{contactForm.email}</span>.
                </p>
                <button
                  type="button"
                  onClick={() => setContactSubmitted(false)}
                  className="mt-4 text-xs font-medium text-emerald-800 underline cursor-pointer"
                >
                  Send another inquiry
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleContactSubmit}
                className="mt-8 space-y-5 rounded-lg border border-slate-200 bg-white p-8"
              >
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Full Name</label>
                    <input
                      required
                      value={contactForm.name}
                      onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      placeholder="Alex Carter"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Work Email</label>
                    <input
                      required
                      type="email"
                      value={contactForm.email}
                      onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      placeholder="alex@company.com"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Company Name</label>
                    <input
                      required
                      value={contactForm.company}
                      onChange={(e) => setContactForm({ ...contactForm, company: e.target.value })}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                      placeholder="Summit Mechanical LLC"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Field Team Size</label>
                    <select
                      value={contactForm.teamSize}
                      onChange={(e) => setContactForm({ ...contactForm, teamSize: e.target.value })}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                    >
                      <option>1–10 technicians</option>
                      <option>15–40 technicians</option>
                      <option>41–150 technicians</option>
                      <option>150+ multi-branch</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Operational Requirements</label>
                  <textarea
                    required
                    rows={4}
                    value={contactForm.message}
                    onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                    placeholder="Describe your service categories, preventive maintenance contracts, or ERP integration needs..."
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Submitting...' : 'Submit Inquiry'}
                </button>
              </form>
            )}
          </section>
        )}

        {/* ======================== AUTH SCREENS ======================== */}
        {(page === 'login' || page === 'register' || page === 'otp' || page === 'forgot-password') && (
          <section className="mx-auto max-w-[520px] px-6 py-14">
            <div className="rounded-xl border border-slate-200 bg-white p-8">
              {page === 'login' && (
                <>
                  <h1 className="text-2xl font-bold text-[#0B192C]">Sign in to FixFlow</h1>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Access your Super Admin, Company Admin, Technician, or Customer workspace.
                  </p>

                  {/* Google OAuth Sign-In (Firebase Auth) */}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGoogleLogin}
                    className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-lg bg-[#0B192C] px-4 py-3 text-sm font-medium text-white hover:bg-[#162C4B] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4 text-blue-300" />
                    Continue with Google Account
                  </button>

                  <div className="my-6 flex items-center gap-3 text-xs text-slate-400">
                    <div className="h-px flex-1 bg-slate-200" />
                    <span>or authenticate with credentials / OTP</span>
                    <div className="h-px flex-1 bg-slate-200" />
                  </div>

                  {/* Mode Switcher */}
                  <div className="mb-5 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setLoginMode('password')}
                      className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        loginMode === 'password' ? 'bg-white text-[#0B192C] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Password Login
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginMode('otp');
                        setOtpPurpose('LOGIN');
                      }}
                      className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        loginMode === 'otp' ? 'bg-white text-[#0B192C] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      6-Digit OTP Login
                    </button>
                    {!hasSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => setLoginMode('claim')}
                        className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          loginMode === 'claim' ? 'bg-white text-[#0B192C] shadow-sm' : 'text-slate-600'
                        }`}
                      >
                        First-Run Admin
                      </button>
                    )}
                  </div>

                  {loginMode === 'password' && (
                    <form onSubmit={handlePasswordLogin} className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Email or Phone Number</label>
                        <input
                          required
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="name@company.com"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between">
                          <label className="block text-xs font-medium text-slate-700">Password</label>
                          <button
                            type="button"
                            onClick={() => {
                              setOtpPurpose('PASSWORD_RESET');
                              setOtpSent(false);
                              setPage('forgot-password');
                            }}
                            className="text-xs text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        </div>
                        <input
                          required
                          type="password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                      >
                        {busy ? 'Signing in...' : 'Sign In'}
                      </button>
                    </form>
                  )}

                  {loginMode === 'otp' && (
                    <form onSubmit={handleVerifyOtp} className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Registered Email or Mobile</label>
                        <input
                          required
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="dmorales@harborviewtower.example"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setOtpChannel('EMAIL')}
                          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer ${
                            otpChannel === 'EMAIL'
                              ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                              : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          <Mail className="h-3.5 w-3.5" /> Email OTP
                        </button>
                        <button
                          type="button"
                          onClick={() => setOtpChannel('SMS')}
                          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer ${
                            otpChannel === 'SMS'
                              ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                              : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          <Phone className="h-3.5 w-3.5" /> SMS OTP
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={busy || !identifier.trim()}
                        onClick={() => handleRequestOtp(identifier, otpChannel, 'LOGIN')}
                        className="w-full rounded-lg border border-[#1D4ED8] px-4 py-2 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
                      >
                        {otpSent ? 'Resend 6-Digit OTP' : 'Send 6-Digit OTP'}
                      </button>

                      {sandboxOtpNotice && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                          {sandboxOtpNotice}
                        </div>
                      )}

                      {otpSent && (
                        <>
                          <div>
                            <label className="block text-xs font-medium text-slate-700">Enter 6-Digit Code</label>
                            <input
                              required
                              maxLength={6}
                              value={otpCode}
                              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                              placeholder="000000"
                              className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-base tracking-[0.35em] focus:border-[#1D4ED8] focus:outline-none"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={busy || otpCode.length !== 6}
                            className="w-full rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                          >
                            Verify & Sign In
                          </button>
                        </>
                      )}
                    </form>
                  )}

                  {loginMode === 'claim' && !hasSuperAdmin && (
                    <form onSubmit={handleClaimSuperAdmin} className="space-y-4">
                      <p className="text-xs text-slate-600">
                        First-run setup: initialize the platform Super Admin account with your chosen password.
                      </p>
                      <input
                        required
                        value={claimName}
                        onChange={(e) => setClaimName(e.target.value)}
                        placeholder="Full Name"
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                      <input
                        required
                        type="email"
                        value={claimEmail}
                        onChange={(e) => setClaimEmail(e.target.value)}
                        placeholder="Admin Email"
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                      <input
                        required
                        minLength={8}
                        type="password"
                        value={claimPassword}
                        onChange={(e) => setClaimPassword(e.target.value)}
                        placeholder="Password (min 8 characters)"
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                      >
                        Initialize Super Admin
                      </button>
                    </form>
                  )}

                  <p className="mt-6 text-center text-xs text-slate-500">
                    New customer?{' '}
                    <button
                      type="button"
                      onClick={() => setPage('register')}
                      className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Register for customer portal
                    </button>
                  </p>
                </>
              )}

              {page === 'register' && (
                <>
                  <h1 className="text-2xl font-bold text-[#0B192C]">Customer Registration</h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Create your service portal account and verify via 6-digit OTP.
                  </p>
                  <form onSubmit={handleCustomerRegister} className="mt-6 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Service Company</label>
                      <select
                        value={regCompanyId}
                        onChange={(e) => setRegCompanyId(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      >
                        {companies.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.industry})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Full Name</label>
                        <input
                          required
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Organization (Optional)</label>
                        <input
                          value={regOrg}
                          onChange={(e) => setRegOrg(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Email</label>
                        <input
                          required
                          type="email"
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Mobile Number</label>
                        <input
                          required
                          value={regPhone}
                          onChange={(e) => setRegPhone(e.target.value)}
                          placeholder="+14155550199"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700">Service Street Address</label>
                        <input
                          value={regAddress}
                          onChange={(e) => setRegAddress(e.target.value)}
                          placeholder="500 Howard St, Suite 400"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">City</label>
                        <input
                          value={regCity}
                          onChange={(e) => setRegCity(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Password (min 8 chars)</label>
                      <input
                        required
                        minLength={8}
                        type="password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Creating Account...' : 'Create Account & Send OTP'}
                    </button>
                  </form>
                  <p className="mt-5 text-center text-xs text-slate-500">
                    Already registered?{' '}
                    <button
                      type="button"
                      onClick={() => setPage('login')}
                      className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Sign in
                    </button>
                  </p>
                </>
              )}

              {page === 'otp' && (
                <>
                  <h1 className="text-2xl font-bold text-[#0B192C]">Verify Your Account</h1>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Enter the 6-digit verification code sent to <span className="font-medium text-[#0B192C]">{identifier}</span>.
                  </p>
                  {sandboxOtpNotice && (
                    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                      {sandboxOtpNotice}
                    </div>
                  )}
                  <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
                    <input
                      required
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-full rounded-lg border border-slate-300 px-4 py-3 text-center font-mono text-xl tracking-[0.4em]"
                    />
                    <button
                      type="submit"
                      disabled={busy || otpCode.length !== 6}
                      className="w-full rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                    >
                      Verify OTP & Continue
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestOtp(identifier, 'EMAIL', otpPurpose)}
                      className="w-full text-xs text-slate-500 hover:text-[#1D4ED8] cursor-pointer"
                    >
                      Resend verification code
                    </button>
                  </form>
                </>
              )}

              {page === 'forgot-password' && (
                <>
                  <div className="flex items-center gap-2 text-[#1D4ED8]">
                    <KeyRound className="h-5 w-5" />
                    <h1 className="text-xl font-bold text-[#0B192C]">Reset Password via OTP</h1>
                  </div>
                  <p className="mt-1.5 text-sm text-slate-600">
                    Request a one-time 6-digit reset code to set a new password securely.
                  </p>
                  <form onSubmit={handlePasswordReset} className="mt-6 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Account Email or Phone</label>
                      <input
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy || !identifier.trim()}
                      onClick={() => handleRequestOtp(identifier, 'EMAIL', 'PASSWORD_RESET')}
                      className="w-full rounded-lg border border-[#1D4ED8] px-4 py-2 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
                    >
                      Send Password Reset Code
                    </button>
                    {sandboxOtpNotice && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                        {sandboxOtpNotice}
                      </div>
                    )}
                    {otpSent && (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-slate-700">6-Digit Reset Code</label>
                          <input
                            required
                            maxLength={6}
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-base tracking-[0.3em]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700">New Password (min 8 chars)</label>
                          <input
                            required
                            minLength={8}
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busy}
                          className="w-full rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] cursor-pointer"
                        >
                          Confirm New Password
                        </button>
                      </>
                    )}
                  </form>
                  <button
                    type="button"
                    onClick={() => setPage('login')}
                    className="mt-4 block w-full text-center text-xs text-slate-500 hover:text-[#0B192C] cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1240px] flex-col items-start justify-between gap-4 px-6 py-8 text-xs text-slate-500 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-[#0B192C]">FixFlow</span>
            <span>·</span>
            <span>Smart Field Service & Maintenance Management</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => setPage('services')} className="hover:text-[#0B192C] cursor-pointer">
              Services
            </button>
            <button type="button" onClick={() => setPage('pricing')} className="hover:text-[#0B192C] cursor-pointer">
              Pricing
            </button>
            <button type="button" onClick={() => setPage('about')} className="hover:text-[#0B192C] cursor-pointer">
              About
            </button>
            <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="hover:text-[#0B192C]">
              OpenAPI Spec
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
