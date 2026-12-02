import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { generateUuid, query } from '../config/db.js';
import { setupTestSqlite } from './testDbHelper.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase2_test_jwt_secret_key_64_chars';
process.env.LOGIN_RATE_LIMIT_MAX = '10';

const { default: app } = await import('../server.js');

function extractCookies(setCookieHeaders = []) {
  const map = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(';');
    const eqIndex = pair.indexOf('=');
    if (eqIndex > 0) {
      map[pair.slice(0, eqIndex).trim()] = pair.slice(eqIndex + 1).trim();
    }
  }
  return map;
}

function cookieHeaderString(cookieMap) {
  return Object.entries(cookieMap)
    .filter(([, val]) => val !== '')
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function runPhase2Tests() {
  console.log('--- Phase 2 Authentication & RBAC Verification (Turso / SQLite) ---');
  const db = await setupTestSqlite();

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const adminPass = 'Admin@Pass123!';
    const adminHash = await bcrypt.hash(adminPass, 10);
    await query(
      `INSERT INTO users (id, name, username, email, password_hash, role, status)
       VALUES (?, ?, ?, ?, ?, 'admin', 'active')`,
      [generateUuid(), 'Nitheesh Yuvaraj', 'nitheesh_admin', 'admin@nitheeshpublications.test', adminHash]
    );

    const badReg = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'A',
        mobile: '12345',
        district: 'Chennai',
        state: 'Tamil Nadu',
        password: 'weak',
        confirmPassword: 'mismatch',
      }),
    });
    assert.equal(badReg.status, 400);
    console.log('✓ Invalid reader registration rejected (400).');

    const readerPass = 'Reader@Pass123!';
    const validReg = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kavya Ramesh',
        mobile: '9876543210',
        district: 'Madurai',
        state: 'Tamil Nadu',
        password: readerPass,
        confirmPassword: readerPass,
        role: 'admin',
      }),
    });
    assert.equal(validReg.status, 201);
    const regBody = await validReg.json();
    assert.equal(regBody.user.role, 'reader');
    assert.equal(regBody.user.passwordHash, undefined);
    console.log('✓ Reader registration succeeded with forced role=reader and bcrypt hash.');

    const dupReg = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Duplicate User',
        mobile: '9876543210',
        district: 'Coimbatore',
        state: 'Tamil Nadu',
        password: readerPass,
        confirmPassword: readerPass,
      }),
    });
    assert.equal(dupReg.status, 409);
    console.log('✓ Duplicate mobile registration blocked (409).');

    const unauthAdmin = await fetch(`${baseUrl}/admin/dashboard`);
    assert.equal(unauthAdmin.status, 401);
    console.log('✓ Unauthenticated admin request blocked (401).');

    const wrongLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876543210', password: 'Wrong@Password1' }),
    });
    assert.equal(wrongLogin.status, 401);
    console.log('✓ Invalid reader login rejected (401).');

    const readerLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876543210', password: readerPass }),
    });
    assert.equal(readerLogin.status, 200);
    const setCookies = readerLogin.headers.getSetCookie();
    assert(setCookies.some((c) => c.startsWith('np_auth=') && c.includes('HttpOnly')));
    const readerCookies = extractCookies(setCookies);
    assert(readerCookies.np_auth);
    assert(readerCookies.np_csrf);
    console.log('✓ Reader login succeeded with HttpOnly cookie & CSRF cookie.');

    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: cookieHeaderString(readerCookies) },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.authenticated, true);
    assert.equal(meBody.user.role, 'reader');
    console.log('✓ GET /api/auth/me verified for logged-in reader.');

    const readerAsAdmin = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { Cookie: cookieHeaderString(readerCookies) },
    });
    assert.equal(readerAsAdmin.status, 403);
    console.log('✓ Reader blocked from admin route (403 Forbidden).');

    const noCsrfPwd = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeaderString(readerCookies),
      },
      body: JSON.stringify({
        currentPassword: readerPass,
        newPassword: 'NewReader@Pass123!',
        confirmPassword: 'NewReader@Pass123!',
      }),
    });
    assert.equal(noCsrfPwd.status, 403);
    console.log('✓ CSRF protection blocked mutation without X-CSRF-Token (403).');

    const withCsrfPwd = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeaderString(readerCookies),
        'X-CSRF-Token': readerCookies.np_csrf,
      },
      body: JSON.stringify({
        currentPassword: readerPass,
        newPassword: 'NewReader@Pass123!',
        confirmPassword: 'NewReader@Pass123!',
      }),
    });
    assert.equal(withCsrfPwd.status, 200);
    console.log('✓ Password change succeeded with valid CSRF token (200).');

    const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: cookieHeaderString(readerCookies),
        'X-CSRF-Token': readerCookies.np_csrf,
      },
    });
    assert.equal(logoutRes.status, 200);
    const clearedCookies = extractCookies(logoutRes.headers.getSetCookie());
    assert.equal(clearedCookies.np_auth, '');
    console.log('✓ Reader logout cleared auth cookies.');

    const adminLogin = await fetch(`${baseUrl}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'nitheesh_admin',
        password: adminPass,
      }),
    });
    assert.equal(adminLogin.status, 200);
    const adminCookies = extractCookies(adminLogin.headers.getSetCookie());
    const adminDash = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { Cookie: cookieHeaderString(adminCookies) },
    });
    assert.equal(adminDash.status, 200);
    const adminMe = await fetch(`${baseUrl}/admin/me`, {
      headers: { Cookie: cookieHeaderString(adminCookies) },
    });
    assert.equal(adminMe.status, 200);
    assert.equal((await adminMe.json()).user.role, 'admin');
    console.log('✓ Admin login & /api/admin/dashboard verified (200).');

    let gotRateLimited = false;
    for (let i = 0; i < 12; i++) {
      const res = await fetch(`${baseUrl}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'nitheesh_admin', password: 'WrongPassword!' }),
      });
      if (res.status === 429) {
        gotRateLimited = true;
        break;
      }
    }
    assert.equal(gotRateLimited, true);
    console.log('✓ Login rate limiter verified (HTTP 429).');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.cleanup();
  }
}

runPhase2Tests().catch((err) => {
  console.error('Phase 2 verification failed:', err);
  process.exit(1);
});
