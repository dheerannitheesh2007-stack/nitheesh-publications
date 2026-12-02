import { nowIso, query } from '../config/db.js';
import { attachEditionsToBooks } from '../services/bookQueryService.js';
import { mapUserRow } from '../utils/mappers.js';
import { sanitizeUser } from '../utils/sanitizeUser.js';

export async function getReaderProfile(req, res) {
  return res.json({
    success: true,
    user: sanitizeUser(req.user),
  });
}

export async function updateReaderProfile(req, res, next) {
  try {
    const { name, district, state } = req.body;

    const { rows } = await query(
      `UPDATE users
       SET name = ?, district = ?, state = ?, updated_at = ?
       WHERE id = ?
       RETURNING *`,
      [name.trim(), district.trim(), state.trim(), nowIso(), req.user._id]
    );

    const updated = mapUserRow(rows[0]);
    return res.json({
      success: true,
      message: 'Profile updated successfully.',
      user: sanitizeUser(updated),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getReaderDownloads(req, res, next) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const [rowsRes, countRes] = await Promise.all([
      query(
        `SELECT d.*, b.title, b.slug, b.author, b.category, b.cover_image_url, b.status AS book_status
         FROM downloads d
         JOIN books b ON b.id = d.book_id
         WHERE d.reader_id = ?
         ORDER BY d.downloaded_at DESC
         LIMIT ? OFFSET ?`,
        [req.user._id, limit, offset]
      ),
      query('SELECT COUNT(*) AS total FROM downloads WHERE reader_id = ?', [
        req.user._id,
      ]),
    ]);

    const downloads = rowsRes.rows.map((r) => ({
      _id: r.id,
      id: r.id,
      language: r.language,
      downloadedAt: r.downloaded_at,
      bookId: {
        _id: r.book_id,
        id: r.book_id,
        title: r.title,
        slug: r.slug,
        author: r.author,
        category: r.category,
        coverImage: { url: r.cover_image_url || '' },
        status: r.book_status,
      },
    }));

    const total = Number(countRes.rows[0]?.total || 0);
    return res.json({
      success: true,
      downloads,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getReaderReviews(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT r.*, b.title, b.slug, b.author, b.cover_image_url, b.status AS book_status
       FROM reviews r
       JOIN books b ON b.id = r.book_id
       WHERE r.reader_id = ?
       ORDER BY r.created_at DESC`,
      [req.user._id]
    );

    const reviews = rows.map((r) => ({
      _id: r.id,
      id: r.id,
      rating: Number(r.rating),
      reviewText: r.review_text,
      status: r.status,
      createdAt: r.created_at,
      bookId: {
        _id: r.book_id,
        id: r.book_id,
        title: r.title,
        slug: r.slug,
        author: r.author,
        coverImage: { url: r.cover_image_url || '' },
        status: r.book_status,
      },
    }));

    return res.json({
      success: true,
      reviews,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getReaderLikes(req, res, next) {
  try {
    const { rows } = await query(
      `SELECT l.created_at AS liked_at, b.*
       FROM likes l
       JOIN books b ON b.id = l.book_id
       WHERE l.reader_id = ? AND b.status = 'published'
       ORDER BY l.created_at DESC`,
      [req.user._id]
    );

    const books = await attachEditionsToBooks(rows, false);
    const likes = books.map((book, idx) => ({
      likedAt: rows[idx].liked_at,
      book,
    }));

    return res.json({
      success: true,
      likes,
    });
  } catch (error) {
    return next(error);
  }
}
