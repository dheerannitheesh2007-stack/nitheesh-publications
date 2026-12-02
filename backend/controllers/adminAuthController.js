import bcrypt from 'bcryptjs';
import { query } from '../config/db.js';
import env from '../config/env.js';
import { clearAuthCookies, setAuthCookies } from '../utils/cookies.js';
import { parseDurationToMs, signAuthToken } from '../utils/jwt.js';
import { mapUserRow } from '../utils/mappers.js';
import { sanitizeUser } from '../utils/sanitizeUser.js';

export async function loginAdmin(req, res, next) {
  try {
    const identifier = req.body.identifier.trim().toLowerCase();
    const { password } = req.body;

    const { rows } = await query(
      `SELECT * FROM users
       WHERE role = 'admin' AND (LOWER(username) = ? OR LOWER(email) = ?)
       LIMIT 1`,
      [identifier, identifier]
    );
    const adminRow = rows[0];

    if (!adminRow) {
      return res.status(401).json({
        success: false,
        message: 'Invalid administrator credentials.',
      });
    }

    if (adminRow.status === 'suspended') {
      return res.status(403).json({
        success: false,
        message: 'Administrator account is disabled.',
      });
    }

    const isMatch = await bcrypt.compare(password, adminRow.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid administrator credentials.',
      });
    }

    const admin = mapUserRow(adminRow);
    const token = signAuthToken(
      { sub: admin._id, role: admin.role },
      env.adminJwtExpiresIn
    );
    const maxAgeMs = parseDurationToMs(env.adminJwtExpiresIn, 24 * 60 * 60 * 1000);
    setAuthCookies(res, token, maxAgeMs);

    return res.status(200).json({
      success: true,
      message: 'Administrator login successful.',
      user: sanitizeUser(admin),
    });
  } catch (error) {
    return next(error);
  }
}

export async function logoutAdmin(req, res) {
  clearAuthCookies(res);
  return res.status(200).json({
    success: true,
    message: 'Administrator logged out successfully.',
  });
}

export async function getAdminSession(req, res) {
  return res.status(200).json({
    success: true,
    user: sanitizeUser(req.user),
  });
}
