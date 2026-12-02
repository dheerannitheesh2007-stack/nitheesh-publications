import crypto from 'crypto';
import { generateUuid, nowIso, query } from '../config/db.js';
import { mapEnquiryRow } from '../utils/mappers.js';
import { isCeremonyPendingLaunch } from './ceremonyController.js';

const ACTIVE_WINDOW_MS = 180 * 1000;

export async function getPublicStats(req, res, next) {
  try {
    const activeSince = new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString();

    const [pendingLaunch, booksRes, readersRes, downloadsRes, reviewsRes, activeRes] =
      await Promise.all([
        isCeremonyPendingLaunch(),
        query(`SELECT COUNT(*) AS cnt FROM books WHERE status = 'published'`),
        query(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'reader' AND status = 'active'`),
        query(`SELECT COUNT(*) AS cnt FROM downloads`),
        query(`SELECT COUNT(*) AS cnt FROM reviews WHERE status = 'visible'`),
        query(`SELECT COUNT(*) AS cnt FROM active_sessions WHERE last_active_at >= ?`, [
          activeSince,
        ]),
      ]);

    return res.json({
      success: true,
      stats: {
        totalPublishedBooks: pendingLaunch ? 0 : Number(booksRes.rows[0]?.cnt || 0),
        totalRegisteredReaders: Number(readersRes.rows[0]?.cnt || 0),
        totalDownloads: Number(downloadsRes.rows[0]?.cnt || 0),
        totalReviews: Number(reviewsRes.rows[0]?.cnt || 0),
        activeVisitors: Number(activeRes.rows[0]?.cnt || 0),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function recordHeartbeat(req, res, next) {
  try {
    const rawSessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim().length >= 8
        ? req.body.sessionId.trim().slice(0, 64)
        : crypto.randomUUID();

    const now = nowIso();
    const staleCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const activeSince = new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString();

    await query(
      `INSERT INTO active_sessions (session_id, user_id, last_active_at)
       VALUES (?, ?, ?)
       ON CONFLICT (session_id)
       DO UPDATE SET user_id = excluded.user_id, last_active_at = excluded.last_active_at`,
      [rawSessionId, req.user?._id || null, now]
    );

    await query('DELETE FROM active_sessions WHERE last_active_at < ?', [staleCutoff]);

    const { rows } = await query(
      'SELECT COUNT(*) AS cnt FROM active_sessions WHERE last_active_at >= ?',
      [activeSince]
    );

    return res.json({
      success: true,
      sessionId: rawSessionId,
      activeVisitors: Number(rows[0]?.cnt || 0),
    });
  } catch (error) {
    return next(error);
  }
}

export async function submitEnquiry(req, res, next) {
  try {
    const { name, mobile, email, subject, message } = req.body;
    const ts = nowIso();

    const { rows } = await query(
      `INSERT INTO enquiries (id, name, mobile, email, subject, message, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
       RETURNING *`,
      [
        generateUuid(),
        name.trim(),
        mobile.trim(),
        email.trim().toLowerCase(),
        subject.trim(),
        message.trim(),
        ts,
        ts,
      ]
    );

    const enquiry = mapEnquiryRow(rows[0]);
    return res.status(201).json({
      success: true,
      message:
        'Thank you for contacting NITHEESH PUBLICATIONS. Your enquiry has been received.',
      enquiryId: enquiry._id,
    });
  } catch (error) {
    return next(error);
  }
}
