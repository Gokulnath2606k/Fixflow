import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  addresses,
  companies,
  customerProfiles,
  otpVerifications,
  roles,
  userRoles,
  users,
} from '../../db/schema.ts';
import {
  generateSixDigitOtp,
  hashOtp,
  hashPassword,
  signSessionToken,
  verifyOtpHash,
  verifyPassword,
} from '../../lib/security.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { ensureDatabaseSeeded } from '../../db/seed.ts';
import { createNotification, generateCode, logActivity } from '../helpers.ts';

export const authRouter = Router();

const registerSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().min(7).max(24),
  password: z.string().min(8).max(128),
  companyId: z.number().int().positive(),
  organizationName: z.string().max(120).optional(),
  streetLine1: z.string().min(3).max(180).optional(),
  city: z.string().min(2).max(80).optional(),
  state: z.string().min(2).max(50).optional(),
  postalCode: z.string().min(3).max(20).optional(),
});

const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(1),
});

const otpRequestSchema = z.object({
  identifier: z.string().min(3),
  channel: z.enum(['EMAIL', 'SMS']).default('EMAIL'),
  purpose: z.enum(['LOGIN', 'VERIFY_EMAIL', 'VERIFY_PHONE', 'PASSWORD_RESET']).default('LOGIN'),
});

const otpVerifySchema = z.object({
  identifier: z.string().min(3),
  otp: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits'),
  purpose: z.enum(['LOGIN', 'VERIFY_EMAIL', 'VERIFY_PHONE', 'PASSWORD_RESET']).default('LOGIN'),
});

const passwordResetSchema = z.object({
  identifier: z.string().min(3),
  otp: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(128),
});

const claimAdminSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

async function issueHashedOtp(identifier: string, channel: 'EMAIL' | 'SMS', purpose: string) {
  const normalized = identifier.trim().toLowerCase();

  // Check cooldown (30 seconds)
  const latest = await db
    .select()
    .from(otpVerifications)
    .where(and(eq(otpVerifications.identifier, normalized), eq(otpVerifications.purpose, purpose)))
    .orderBy(desc(otpVerifications.createdAt))
    .limit(1);

  if (latest[0] && latest[0].resendAvailableAt > new Date()) {
    const waitSec = Math.ceil((latest[0].resendAvailableAt.getTime() - Date.now()) / 1000);
    return { cooldownSeconds: waitSec };
  }

  const code = generateSixDigitOtp();
  const salt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(code, salt);
  const now = Date.now();

  await db.insert(otpVerifications).values({
    identifier: normalized,
    channel,
    purpose,
    otpHash,
    salt,
    attempts: 0,
    maxAttempts: 5,
    expiresAt: new Date(now + 5 * 60_000),
    resendAvailableAt: new Date(now + 30_000),
  });

  const isExternalGatewayConfigured =
    (channel === 'EMAIL' && Boolean(process.env['SMTP_HOST'])) ||
    (channel === 'SMS' && Boolean(process.env['SMS_PROVIDER_URL']));

  if (!isExternalGatewayConfigured) {
    console.info(`[FixFlow OTP Delivery Sandbox] ${channel} (${purpose}) -> ${normalized}: ${code}`);
  }

  return {
    expiresInSeconds: 300,
    cooldownSeconds: 0,
    deliveryMode: isExternalGatewayConfigured ? 'LIVE_GATEWAY' : 'PREVIEW_SANDBOX',
    // Surfaced strictly in non-production preview when no SMTP/SMS gateway is configured
    previewCode:
      !isExternalGatewayConfigured && process.env['NODE_ENV'] !== 'production' ? code : undefined,
  };
}

authRouter.get('/bootstrap-status', async (_req, res) => {
  try {
    await ensureDatabaseSeeded();
    const superAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.primaryRole, 'SUPER_ADMIN'))
      .limit(1);
    const activeCompanies = await db
      .select({ id: companies.id, name: companies.name, industry: companies.industry })
      .from(companies)
      .where(eq(companies.status, 'ACTIVE'));
    res.json({
      hasSuperAdmin: superAdmins.length > 0,
      companies: activeCompanies,
    });
  } catch (err) {
    console.error('Bootstrap status failed:', err);
    res.status(500).json({ error: 'Unable to check workspace status.' });
  }
});

authRouter.post('/claim-admin', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = claimAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
      return;
    }

    const existingSuperAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.primaryRole, 'SUPER_ADMIN'))
      .limit(1);

    if (existingSuperAdmins.length > 0) {
      res.status(409).json({ error: 'Super Admin account has already been configured.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [created] = await db
      .insert(users)
      .values({
        uid: `local-${crypto.randomUUID()}`,
        fullName: parsed.data.fullName.trim(),
        email,
        passwordHash: hashPassword(parsed.data.password),
        primaryRole: 'SUPER_ADMIN',
        emailVerified: true,
        phoneVerified: true,
        isActive: true,
        lastLoginAt: new Date(),
      })
      .returning();

    const [saRole] = await db.select().from(roles).where(eq(roles.code, 'SUPER_ADMIN')).limit(1);
    if (saRole) {
      await db.insert(userRoles).values({ userId: created.id, roleId: saRole.id }).onConflictDoNothing();
    }

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      email: created.email,
      role: 'SUPER_ADMIN',
      companyId: null,
    });

    await logActivity({
      actorName: created.fullName,
      actorRole: 'SUPER_ADMIN',
      action: 'SUPER_ADMIN_CLAIMED',
      entityType: 'User',
      entityId: created.id,
      req,
    });

    res.status(201).json({
      token,
      user: {
        id: created.id,
        email: created.email,
        fullName: created.fullName,
        primaryRole: 'SUPER_ADMIN',
        effectiveRole: 'SUPER_ADMIN',
        companyId: null,
      },
    });
  } catch (err) {
    console.error('Claim admin error:', err);
    res.status(500).json({ error: 'Failed to create Super Admin account.' });
  }
});

authRouter.post('/register', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const phone = parsed.data.phone.trim();

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const targetCo = await db
      .select()
      .from(companies)
      .where(and(eq(companies.id, parsed.data.companyId), eq(companies.status, 'ACTIVE')))
      .limit(1);
    if (!targetCo[0]) {
      res.status(400).json({ error: 'Selected service company is unavailable.' });
      return;
    }

    const [createdUser] = await db
      .insert(users)
      .values({
        uid: `cust-${crypto.randomUUID()}`,
        companyId: targetCo[0].id,
        fullName: parsed.data.fullName.trim(),
        email,
        phone,
        passwordHash: hashPassword(parsed.data.password),
        primaryRole: 'CUSTOMER',
        emailVerified: false,
        phoneVerified: false,
        isActive: true,
      })
      .returning();

    const [custRole] = await db.select().from(roles).where(eq(roles.code, 'CUSTOMER')).limit(1);
    if (custRole) {
      await db
        .insert(userRoles)
        .values({ userId: createdUser.id, roleId: custRole.id, companyId: targetCo[0].id })
        .onConflictDoNothing();
    }

    const [custProfile] = await db
      .insert(customerProfiles)
      .values({
        companyId: targetCo[0].id,
        userId: createdUser.id,
        customerCode: generateCode('CUST'),
        accountType: parsed.data.organizationName ? 'COMMERCIAL' : 'RESIDENTIAL',
        organizationName: parsed.data.organizationName || parsed.data.fullName,
        contactName: parsed.data.fullName.trim(),
        email,
        phone,
      })
      .returning();

    if (parsed.data.streetLine1) {
      await db.insert(addresses).values({
        companyId: targetCo[0].id,
        customerId: custProfile.id,
        label: 'Primary Service Address',
        streetLine1: parsed.data.streetLine1,
        city: parsed.data.city || 'San Francisco',
        state: parsed.data.state || 'CA',
        postalCode: parsed.data.postalCode || '94105',
        latitude: '37.774900',
        longitude: '-122.419400',
      });
    }

    const otpMeta = await issueHashedOtp(email, 'EMAIL', 'VERIFY_EMAIL');

    await createNotification({
      companyId: targetCo[0].id,
      targetRole: 'COMPANY_ADMIN',
      category: 'SERVICE_REQUEST',
      title: 'New Customer Registered',
      message: `${createdUser.fullName} (${email}) joined the customer portal.`,
      entityType: 'CustomerProfile',
      entityId: custProfile.id,
    });

    await logActivity({
      companyId: targetCo[0].id,
      actorName: createdUser.fullName,
      actorRole: 'CUSTOMER',
      action: 'CUSTOMER_REGISTERED',
      entityType: 'CustomerProfile',
      entityId: custProfile.id,
      req,
    });

    res.status(201).json({
      message: 'Registration successful. Please verify your 6-digit OTP to activate your session.',
      email,
      otp: otpMeta,
    });
  } catch (err) {
    console.error('Customer registration failed:', err);
    res.status(500).json({ error: 'Unable to complete registration right now.' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide your email/phone and password.' });
      return;
    }

    const idVal = parsed.data.identifier.trim().toLowerCase();
    const [found] = await db
      .select()
      .from(users)
      .where(or(eq(users.email, idVal), eq(users.phone, parsed.data.identifier.trim())))
      .limit(1);

    if (!found || !found.isActive) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    if (found.lockedUntil && found.lockedUntil > new Date()) {
      res.status(429).json({
        error: 'Account temporarily locked due to too many failed attempts. Try again later or use OTP reset.',
      });
      return;
    }

    if (!verifyPassword(parsed.data.password, found.passwordHash)) {
      const nextAttempts = found.failedLoginAttempts + 1;
      const lockedUntil = nextAttempts >= 5 ? new Date(Date.now() + 15 * 60_000) : null;
      await db
        .update(users)
        .set({ failedLoginAttempts: nextAttempts, lockedUntil })
        .where(eq(users.id, found.id));
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(eq(users.id, found.id));

    const token = signSessionToken({
      userId: found.id,
      uid: found.uid,
      email: found.email,
      role: found.primaryRole,
      companyId: found.companyId,
    });

    await logActivity({
      companyId: found.companyId,
      actorName: found.fullName,
      actorRole: found.primaryRole,
      action: 'USER_LOGIN',
      entityType: 'User',
      entityId: found.id,
      metadata: { method: 'PASSWORD' },
      req,
    });

    res.json({
      token,
      user: {
        id: found.id,
        uid: found.uid,
        email: found.email,
        fullName: found.fullName,
        phone: found.phone,
        primaryRole: found.primaryRole,
        effectiveRole: found.primaryRole,
        companyId: found.companyId,
        emailVerified: found.emailVerified,
        phoneVerified: found.phoneVerified,
      },
    });
  } catch (err) {
    console.error('Login failed:', err);
    res.status(500).json({ error: 'Login failed due to a server error.' });
  }
});

authRouter.post('/otp/request', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = otpRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid OTP request payload.' });
      return;
    }

    const identifier = parsed.data.identifier.trim();
    const normalized = identifier.toLowerCase();

    const [found] = await db
      .select()
      .from(users)
      .where(or(eq(users.email, normalized), eq(users.phone, identifier)))
      .limit(1);

    if (!found) {
      res.status(404).json({ error: 'No registered account found for this email or phone number.' });
      return;
    }

    const result = await issueHashedOtp(normalized, parsed.data.channel, parsed.data.purpose);
    if (result.cooldownSeconds && result.cooldownSeconds > 0) {
      res.status(429).json({
        error: `Please wait ${result.cooldownSeconds} seconds before requesting another OTP.`,
        cooldownSeconds: result.cooldownSeconds,
      });
      return;
    }

    res.json({
      message: `A 6-digit verification code has been issued via ${parsed.data.channel}. Expires in 5 minutes.`,
      ...result,
    });
  } catch (err) {
    console.error('OTP request failed:', err);
    res.status(500).json({ error: 'Unable to issue OTP at this time.' });
  }
});

authRouter.post('/otp/verify', async (req, res) => {
  try {
    await ensureDatabaseSeeded();
    const parsed = otpVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid 6-digit OTP code.' });
      return;
    }

    const identifier = parsed.data.identifier.trim();
    const normalized = identifier.toLowerCase();

    const [record] = await db
      .select()
      .from(otpVerifications)
      .where(
        and(
          eq(otpVerifications.identifier, normalized),
          eq(otpVerifications.purpose, parsed.data.purpose),
          isNull(otpVerifications.consumedAt),
        ),
      )
      .orderBy(desc(otpVerifications.createdAt))
      .limit(1);

    if (!record) {
      res.status(400).json({ error: 'No active verification code found. Please request a new OTP.' });
      return;
    }

    if (record.expiresAt < new Date()) {
      res.status(400).json({ error: 'Verification code has expired. Please request a new OTP.' });
      return;
    }

    if (record.attempts >= record.maxAttempts) {
      res.status(429).json({ error: 'Maximum verification attempts exceeded. Please request a new OTP.' });
      return;
    }

    const valid = verifyOtpHash(parsed.data.otp, record.salt, record.otpHash);
    if (!valid) {
      await db
        .update(otpVerifications)
        .set({ attempts: record.attempts + 1 })
        .where(eq(otpVerifications.id, record.id));
      res.status(400).json({
        error: `Incorrect code. ${Math.max(0, record.maxAttempts - record.attempts - 1)} attempts remaining.`,
      });
      return;
    }

    // Consume OTP so it can never be reused
    await db
      .update(otpVerifications)
      .set({ consumedAt: new Date() })
      .where(eq(otpVerifications.id, record.id));

    const [found] = await db
      .select()
      .from(users)
      .where(or(eq(users.email, normalized), eq(users.phone, identifier)))
      .limit(1);

    if (!found) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    await db
      .update(users)
      .set({
        emailVerified: record.channel === 'EMAIL' ? true : found.emailVerified,
        phoneVerified: record.channel === 'SMS' ? true : found.phoneVerified,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      })
      .where(eq(users.id, found.id));

    const token = signSessionToken({
      userId: found.id,
      uid: found.uid,
      email: found.email,
      role: found.primaryRole,
      companyId: found.companyId,
    });

    await logActivity({
      companyId: found.companyId,
      actorName: found.fullName,
      actorRole: found.primaryRole,
      action: 'OTP_VERIFIED',
      entityType: 'User',
      entityId: found.id,
      metadata: { purpose: parsed.data.purpose, channel: record.channel },
      req,
    });

    res.json({
      message: 'OTP verified successfully.',
      token,
      user: {
        id: found.id,
        uid: found.uid,
        email: found.email,
        fullName: found.fullName,
        phone: found.phone,
        primaryRole: found.primaryRole,
        effectiveRole: found.primaryRole,
        companyId: found.companyId,
        emailVerified: true,
        phoneVerified: found.phoneVerified || record.channel === 'SMS',
      },
    });
  } catch (err) {
    console.error('OTP verify failed:', err);
    res.status(500).json({ error: 'Unable to verify OTP.' });
  }
});

authRouter.post('/password-reset', async (req, res) => {
  try {
    const parsed = passwordResetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide identifier, 6-digit OTP, and password (min 8 chars).' });
      return;
    }
    const identifier = parsed.data.identifier.trim();
    const normalized = identifier.toLowerCase();

    const [record] = await db
      .select()
      .from(otpVerifications)
      .where(
        and(
          eq(otpVerifications.identifier, normalized),
          eq(otpVerifications.purpose, 'PASSWORD_RESET'),
          isNull(otpVerifications.consumedAt),
        ),
      )
      .orderBy(desc(otpVerifications.createdAt))
      .limit(1);

    if (!record || record.expiresAt < new Date() || record.attempts >= record.maxAttempts) {
      res.status(400).json({ error: 'Reset code is invalid or expired.' });
      return;
    }

    if (!verifyOtpHash(parsed.data.otp, record.salt, record.otpHash)) {
      await db
        .update(otpVerifications)
        .set({ attempts: record.attempts + 1 })
        .where(eq(otpVerifications.id, record.id));
      res.status(400).json({ error: 'Invalid reset code.' });
      return;
    }

    await db
      .update(otpVerifications)
      .set({ consumedAt: new Date() })
      .where(eq(otpVerifications.id, record.id));

    const [updated] = await db
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.newPassword),
        failedLoginAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date(),
      })
      .where(or(eq(users.email, normalized), eq(users.phone, identifier)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    await logActivity({
      companyId: updated.companyId,
      actorName: updated.fullName,
      actorRole: updated.primaryRole,
      action: 'PASSWORD_RESET',
      entityType: 'User',
      entityId: updated.id,
      req,
    });

    res.json({ message: 'Password updated successfully. You may now sign in.' });
  } catch (err) {
    console.error('Password reset failed:', err);
    res.status(500).json({ error: 'Unable to reset password.' });
  }
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const user = req.authUser!;
    let company = null;
    if (user.effectiveCompanyId) {
      const rows = await db
        .select()
        .from(companies)
        .where(eq(companies.id, user.effectiveCompanyId))
        .limit(1);
      company = rows[0] ?? null;
    }
    const allCompanies =
      user.primaryRole === 'SUPER_ADMIN'
        ? await db.select().from(companies).orderBy(companies.id)
        : [];

    res.json({
      user,
      company,
      companies: allCompanies,
    });
  } catch (err) {
    console.error('Profile fetch failed:', err);
    res.status(500).json({ error: 'Unable to load profile.' });
  }
});

authRouter.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120).optional(),
      phone: z.string().min(7).max(24).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        ...(parsed.data.fullName ? { fullName: parsed.data.fullName.trim() } : {}),
        ...(parsed.data.phone ? { phone: parsed.data.phone.trim() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.authUser!.id))
      .returning();

    res.json({ user: updated });
  } catch (err) {
    console.error('Profile update failed:', err);
    res.status(500).json({ error: 'Unable to update profile.' });
  }
});

authRouter.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  await logActivity({
    user: req.authUser,
    action: 'USER_LOGOUT',
    entityType: 'User',
    entityId: req.authUser!.id,
    req,
  });
  res.json({ message: 'Signed out successfully.' });
});
