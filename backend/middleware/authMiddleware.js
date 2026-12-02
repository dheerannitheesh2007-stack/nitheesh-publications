import { isValidUuid, query } from '../config/db.js';
import { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME } from '../utils/cookies.js';
import { verifyAuthToken } from '../utils/jwt.js';
import { mapUserRow } from '../utils/mappers.js';

export async function authenticate(req, res, next) {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please log in.',
      });
    }

    const decoded = verifyAuthToken(token);
    if (!isValidUuid(decoded.sub)) {
      return res.status(401).json({
        success: false,
        message: 'Session invalid. Please log in again.',
      });
    }

    const { rows } = await query('SELECT * FROM users WHERE id = ? LIMIT 1', [
      decoded.sub,
    ]);
    const user = mapUserRow(rows[0]);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Session invalid. Please log in again.',
      });
    }

    if (user.status === 'suspended') {
      return res.status(403).json({
        success: false,
        message: 'Your account has been suspended. Please contact NITHEESH PUBLICATIONS.',
      });
    }

    if (decoded.role !== user.role) {
      return res.status(401).json({
        success: false,
        message: 'Session role mismatch. Please log in again.',
      });
    }

    req.user = user;
    return next();
  } catch {
    return res.status(401).json({
      success: false,
      message: 'Session expired or invalid. Please log in again.',
    });
  }
}

export async function optionalAuth(req, res, next) {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) {
      req.user = null;
      return next();
    }
    const decoded = verifyAuthToken(token);
    if (!isValidUuid(decoded.sub)) {
      req.user = null;
      return next();
    }
    const { rows } = await query('SELECT * FROM users WHERE id = ? LIMIT 1', [
      decoded.sub,
    ]);
    const user = mapUserRow(rows[0]);
    if (user && user.status === 'active' && decoded.role === user.role) {
      req.user = user;
    } else {
      req.user = null;
    }
  } catch {
    req.user = null;
  }
  return next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You do not have permission to perform this action.',
      });
    }
    return next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function verifyCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const hasAuthCookie = Boolean(req.cookies?.[AUTH_COOKIE_NAME]);
  if (!hasAuthCookie) {
    return next();
  }

  const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME];
  const csrfHeader = req.headers['x-csrf-token'];

  if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
    return res.status(403).json({
      success: false,
      message: 'Invalid or missing CSRF token. Please refresh the page and try again.',
    });
  }

  return next();
}
