import bcrypt from 'bcryptjs';
import {
  generateUuid,
  isUniqueConstraintError,
  nowIso,
  query,
} from '../config/db.js';
import env from '../config/env.js';
import {
  clearAuthCookies,
  issueCsrfCookie,
  setAuthCookies,
} from '../utils/cookies.js';
import { parseDurationToMs, signAuthToken } from '../utils/jwt.js';
import { mapUserRow } from '../utils/mappers.js';
import { sanitizeUser } from '../utils/sanitizeUser.js';

export async function getCsrfToken(req, res) {
  const csrfToken = issueCsrfCookie(res);
  res.json({ success: true, csrfToken });
}

export async function registerReader(req, res, next) {
  try {
    const { name, mobile, district, state, password } = req.body;
    const cleanMobile = mobile.trim();

    const existing = await query('SELECT id FROM users WHERE mobile = ? LIMIT 1', [
      cleanMobile,
    ]);
    if (existing.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'An account with this mobile number is already registered.',
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const id = generateUuid();
    const ts = nowIso();

    // Role is strictly forced to 'reader'
    const { rows } = await query(
      `INSERT INTO users (id, name, mobile, district, state, password_hash, role, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'reader', 'active', ?, ?)
       RETURNING *`,
      [id, name.trim(), cleanMobile, district.trim(), state.trim(), passwordHash, ts, ts]
    );

    const user = mapUserRow(rows[0]);
    return res.status(201).json({
      success: true,
      message: 'Registration successful! You can now log in with your mobile number.',
      user: sanitizeUser(user),
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({
        success: false,
        message: 'An account with this mobile number is already registered.',
      });
    }
    return next(error);
  }
}

export async function loginReader(req, res, next) {
  try {
    const cleanMobile = req.body.mobile.trim();
    const { password } = req.body;

    const { rows } = await query(
      `SELECT * FROM users WHERE mobile = ? AND role = 'reader' LIMIT 1`,
      [cleanMobile]
    );
    const userRow = rows[0];

    if (!userRow) {
      return res.status(401).json({
        success: false,
        message: 'Invalid mobile number or password.',
      });
    }

    if (userRow.status === 'suspended') {
      return res.status(403).json({
        success: false,
        message: 'Your reader account has been suspended. Please contact support.',
      });
    }

    const isPasswordValid = await bcrypt.compare(password, userRow.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid mobile number or password.',
      });
    }

    const user = mapUserRow(userRow);
    const token = signAuthToken(
      { sub: user._id, role: user.role },
      env.jwtExpiresIn
    );
    const maxAgeMs = parseDurationToMs(env.jwtExpiresIn);
    setAuthCookies(res, token, maxAgeMs);

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      user: sanitizeUser(user),
    });
  } catch (error) {
    return next(error);
  }
}

export async function logout(req, res) {
  clearAuthCookies(res);
  return res.status(200).json({
    success: true,
    message: 'Logged out successfully.',
  });
}

export async function getMe(req, res) {
  if (!req.user) {
    return res.status(200).json({
      success: true,
      authenticated: false,
      user: null,
    });
  }
  return res.status(200).json({
    success: true,
    authenticated: true,
    user: sanitizeUser(req.user),
  });
}

export async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    const { rows } = await query('SELECT * FROM users WHERE id = ? LIMIT 1', [
      req.user._id,
    ]);
    const userRow = rows[0];

    if (!userRow) {
      return res.status(404).json({
        success: false,
        message: 'Account not found.',
      });
    }

    const isMatch = await bcrypt.compare(currentPassword, userRow.password_hash);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect.',
      });
    }

    const isSame = await bcrypt.compare(newPassword, userRow.password_hash);
    if (isSame) {
      return res.status(400).json({
        success: false,
        message: 'New password must be different from your current password.',
      });
    }

    const nextHash = await bcrypt.hash(newPassword, 12);
    await query('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [
      nextHash,
      nowIso(),
      req.user._id,
    ]);

    return res.status(200).json({
      success: true,
      message: 'Password updated successfully.',
    });
  } catch (error) {
    return next(error);
  }
}
