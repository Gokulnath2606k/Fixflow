import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  generateSixDigitOtp,
  hashOtp,
  hashPassword,
  isValidServiceRequestTransition,
  isValidWorkOrderTransition,
  signSessionToken,
  verifyOtpHash,
  verifyPassword,
  verifySessionToken,
} from '../src/lib/security.ts';
import { assertTenantAccess, type AuthenticatedUser } from '../src/middleware/auth.ts';

test('scrypt password hashing verifies valid passwords and rejects wrong ones', () => {
  const hash = hashPassword('FieldOps#2026!');
  assert.ok(hash.includes(':'));
  assert.notEqual(hash, 'FieldOps#2026!');
  assert.equal(verifyPassword('FieldOps#2026!', hash), true);
  assert.equal(verifyPassword('WrongPass123', hash), false);
});

test('6-digit OTP generation and salted SHA-256 verification', () => {
  const otp = generateSixDigitOtp();
  assert.match(otp, /^\d{6}$/);
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = hashOtp(otp, salt);
  assert.notEqual(digest, otp);
  assert.equal(verifyOtpHash(otp, salt, digest), true);
  assert.equal(verifyOtpHash('000000', salt, digest), otp === '000000');
});

test('HMAC session token signs, verifies, and rejects tampered payloads', () => {
  const token = signSessionToken({
    userId: 42,
    uid: 'user-42',
    email: 'tech@apex.example',
    role: 'TECHNICIAN',
    companyId: 1,
  });
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.userId, 42);
  assert.equal(verified.role, 'TECHNICIAN');
  assert.equal(verified.companyId, 1);

  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.equal(verifySessionToken(tampered), null);
});

test('multi-tenant isolation blocks cross-company access for non-super-admins', () => {
  const tenantACompanyAdmin: AuthenticatedUser = {
    id: 10,
    uid: 'u-10',
    email: 'admin@tenant-a.example',
    fullName: 'Admin A',
    phone: null,
    primaryRole: 'COMPANY_ADMIN',
    effectiveRole: 'COMPANY_ADMIN',
    companyId: 1,
    effectiveCompanyId: 1,
    emailVerified: true,
    phoneVerified: true,
  };
  const superAdmin: AuthenticatedUser = {
    ...tenantACompanyAdmin,
    id: 1,
    primaryRole: 'SUPER_ADMIN',
    effectiveRole: 'SUPER_ADMIN',
    companyId: null,
    effectiveCompanyId: null,
  };

  assert.equal(assertTenantAccess(tenantACompanyAdmin, 1), true);
  assert.equal(assertTenantAccess(tenantACompanyAdmin, 2), false);
  assert.equal(assertTenantAccess(superAdmin, 2), true);
});

test('service request and work order state machines enforce valid workflow transitions', () => {
  assert.equal(isValidServiceRequestTransition('NEW', 'APPROVED'), true);
  assert.equal(isValidServiceRequestTransition('NEW', 'COMPLETED'), false);
  assert.equal(isValidServiceRequestTransition('COMPLETED', 'IN_PROGRESS'), false);

  assert.equal(isValidWorkOrderTransition('SCHEDULED', 'ACCEPTED'), true);
  assert.equal(isValidWorkOrderTransition('IN_PROGRESS', 'COMPLETED'), true);
  assert.equal(isValidWorkOrderTransition('COMPLETED', 'APPROVED_BY_MANAGER'), true);
  assert.equal(isValidWorkOrderTransition('APPROVED_BY_MANAGER', 'IN_PROGRESS'), false);
});
