import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/security.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export type AppRole = 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'TECHNICIAN' | 'CUSTOMER';

export interface AuthenticatedUser {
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

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

const VALID_ROLES: AppRole[] = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'TECHNICIAN', 'CUSTOMER'];

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    let dbUser: typeof users.$inferSelect | undefined;

    if (token.startsWith('ff.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Unauthorized: Session expired or invalid' });
        return;
      }
      const rows = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
      dbUser = rows[0];
    } else {
      const decoded = await adminAuth.verifyIdToken(token);
      const email = (decoded.email || '').toLowerCase();
      const fullName = decoded.name || email.split('@')[0] || 'FixFlow User';

      const existingByUid = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
      if (existingByUid[0]) {
        dbUser = existingByUid[0];
      } else if (email) {
        const existingByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (existingByEmail[0]) {
          const updated = await db
            .update(users)
            .set({ uid: decoded.uid, emailVerified: true, lastLoginAt: new Date() })
            .where(eq(users.id, existingByEmail[0].id))
            .returning();
          dbUser = updated[0];
        } else {
          // Determine initial role: first Google user or workspace owner becomes SUPER_ADMIN
          const existingAdmins = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.primaryRole, 'SUPER_ADMIN'))
            .limit(1);
          const role: AppRole =
            existingAdmins.length === 0 || email === 'g70102997@gmail.com'
              ? 'SUPER_ADMIN'
              : 'CUSTOMER';

          const inserted = await db
            .insert(users)
            .values({
              uid: decoded.uid,
              email,
              fullName,
              primaryRole: role,
              emailVerified: Boolean(decoded.email_verified),
              isActive: true,
              lastLoginAt: new Date(),
            })
            .onConflictDoUpdate({
              target: users.uid,
              set: { lastLoginAt: new Date(), emailVerified: true },
            })
            .returning();
          dbUser = inserted[0];
        }
      }
    }

    if (!dbUser || !dbUser.isActive) {
      res.status(401).json({ error: 'Unauthorized: Account inactive or not found' });
      return;
    }

    const primaryRole = (VALID_ROLES.includes(dbUser.primaryRole as AppRole)
      ? dbUser.primaryRole
      : 'CUSTOMER') as AppRole;

    // Allow verified SUPER_ADMIN to scope preview into a specific company/role cleanly via headers
    let effectiveRole: AppRole = primaryRole;
    let effectiveCompanyId: number | null = dbUser.companyId;

    if (primaryRole === 'SUPER_ADMIN') {
      const previewRoleHeader = req.headers['x-fixflow-preview-role'];
      const previewCompanyHeader = req.headers['x-fixflow-preview-company'];
      if (typeof previewRoleHeader === 'string' && VALID_ROLES.includes(previewRoleHeader as AppRole)) {
        effectiveRole = previewRoleHeader as AppRole;
      }
      if (typeof previewCompanyHeader === 'string' && /^\d+$/.test(previewCompanyHeader)) {
        effectiveCompanyId = Number(previewCompanyHeader);
      }
    }

    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      phone: dbUser.phone,
      primaryRole,
      effectiveRole,
      companyId: dbUser.companyId,
      effectiveCompanyId,
      emailVerified: dbUser.emailVerified,
      phoneVerified: dbUser.phoneVerified,
    };
    next();
  } catch (error) {
    console.error('Authentication verification failed:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid authentication credentials' });
  }
}

export function requireRole(...allowedRoles: AppRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.effectiveRole)) {
      res.status(403).json({
        error: `Forbidden: Requires one of [${allowedRoles.join(', ')}]`,
      });
      return;
    }
    next();
  };
}

export function assertTenantAccess(user: AuthenticatedUser, targetCompanyId: number | null): boolean {
  if (user.effectiveRole === 'SUPER_ADMIN') return true;
  if (!user.effectiveCompanyId || !targetCompanyId) return false;
  return user.effectiveCompanyId === targetCompanyId;
}
