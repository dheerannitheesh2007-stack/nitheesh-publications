import jwt from 'jsonwebtoken';
import {
  generateUuid,
  isUniqueConstraintError,
  isValidUuid,
  nowIso,
  query,
} from '../config/db.js';
import env from '../config/env.js';
import {
  recalculateBookLikes,
  recalculateBookRating,
} from '../services/bookStatsService.js';
import { openPdfReadStream } from '../services/storageService.js';

function mapPublicReviewRow(row) {
  return {
    _id: row.id,
    id: row.id,
    bookId: row.book_id,
    readerId: {
      _id: row.reader_id,
      id: row.reader_id,
      name: row.reader_name || 'Verified Reader',
    },
    rating: Number(row.rating),
    reviewText: row.review_text,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function downloadBookEdition(req, res, next) {
  try {
    const { id } = req.params;
    const { language } = req.body;

    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }

    const bookRes = await query(
      `SELECT id, slug, status FROM books WHERE id = ? AND status = 'published' LIMIT 1`,
      [id]
    );
    const book = bookRes.rows[0];
    if (!book) {
      return res.status(404).json({
        success: false,
        message: 'Book not found or not currently published.',
      });
    }

    const edRes = await query(
      'SELECT id FROM book_editions WHERE book_id = ? AND language = ? LIMIT 1',
      [book.id, language]
    );
    if (!edRes.rows[0]) {
      return res.status(404).json({
        success: false,
        message: `${language} edition is not available for this book.`,
      });
    }

    const ts = nowIso();
    await query(
      `INSERT INTO downloads (id, book_id, reader_id, language, downloaded_at) VALUES (?, ?, ?, ?, ?)`,
      [generateUuid(), book.id, req.user._id, language, ts]
    );

    const updatedRes = await query(
      `UPDATE books
       SET download_count = download_count + 1, updated_at = ?
       WHERE id = ?
       RETURNING download_count`,
      [ts, book.id]
    );

    const downloadToken = jwt.sign(
      {
        purpose: 'pdf_download',
        bookId: book.id,
        readerId: req.user._id,
        language,
      },
      env.jwtSecret,
      { expiresIn: '2m' }
    );

    const safeSlug = book.slug || 'book';
    const filename = `${safeSlug}-${language.toLowerCase()}.pdf`;

    return res.status(200).json({
      success: true,
      message: `Prepared ${language} PDF download.`,
      filename,
      downloadCount: Number(updatedRes.rows[0]?.download_count || 1),
      downloadPath: `/api/books/${book.id}/download-file?token=${encodeURIComponent(downloadToken)}`,
    });
  } catch (error) {
    return next(error);
  }
}

export async function streamDownloadedPdf(req, res, next) {
  try {
    const { token } = req.query;
    if (!token || typeof token !== 'string') {
      return res.status(401).json({ success: false, message: 'Missing download token.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.jwtSecret);
    } catch {
      return res.status(401).json({ success: false, message: 'Download link expired.' });
    }

    if (
      decoded.purpose !== 'pdf_download' ||
      decoded.bookId !== req.params.id ||
      decoded.readerId !== req.user._id
    ) {
      return res.status(403).json({ success: false, message: 'Invalid download authorization.' });
    }

    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Book unavailable.' });
    }

    const { rows } = await query(
      `SELECT b.slug, be.file_url
       FROM books b
       JOIN book_editions be ON be.book_id = b.id AND be.language = ?
       WHERE b.id = ? AND b.status = 'published'
       LIMIT 1`,
      [decoded.language, req.params.id]
    );

    const row = rows[0];
    if (!row?.file_url) {
      return res.status(404).json({ success: false, message: 'Edition file not found.' });
    }

    const stream = await openPdfReadStream(row.file_url);
    const filename = `${row.slug || 'book'}-${decoded.language.toLowerCase()}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    stream.pipe(res);
  } catch (error) {
    return next(error);
  }
}

export async function likeBook(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }

    const bookCheck = await query(
      `SELECT id FROM books WHERE id = ? AND status = 'published' LIMIT 1`,
      [id]
    );
    if (!bookCheck.rows[0]) {
      return res.status(404).json({
        success: false,
        message: 'Book not found or not published.',
      });
    }

    await query(
      `INSERT INTO likes (id, book_id, reader_id, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (book_id, reader_id) DO NOTHING`,
      [generateUuid(), id, req.user._id, nowIso()]
    );

    const likeCount = await recalculateBookLikes(id);

    return res.status(200).json({
      success: true,
      liked: true,
      likeCount,
    });
  } catch (error) {
    return next(error);
  }
}

export async function unlikeBook(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }

    const bookCheck = await query(
      `SELECT id FROM books WHERE id = ? AND status = 'published' LIMIT 1`,
      [id]
    );
    if (!bookCheck.rows[0]) {
      return res.status(404).json({
        success: false,
        message: 'Book not found or not published.',
      });
    }

    await query('DELETE FROM likes WHERE book_id = ? AND reader_id = ?', [
      id,
      req.user._id,
    ]);
    const likeCount = await recalculateBookLikes(id);

    return res.status(200).json({
      success: true,
      liked: false,
      likeCount,
    });
  } catch (error) {
    return next(error);
  }
}

export async function listBookReviews(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }

    const bookRes = await query(
      `SELECT id, average_rating, review_count FROM books WHERE id = ? AND status = 'published' LIMIT 1`,
      [id]
    );
    const book = bookRes.rows[0];
    if (!book) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 10));
    const offset = (page - 1) * limit;

    const [reviewsRes, countRes, myRevRes] = await Promise.all([
      query(
        `SELECT r.*, u.name AS reader_name
         FROM reviews r
         JOIN users u ON u.id = r.reader_id
         WHERE r.book_id = ? AND r.status = 'visible'
         ORDER BY r.created_at DESC
         LIMIT ? OFFSET ?`,
        [id, limit, offset]
      ),
      query(
        `SELECT COUNT(*) AS total FROM reviews WHERE book_id = ? AND status = 'visible'`,
        [id]
      ),
      req.user?.role === 'reader'
        ? query(
            `SELECT r.*, u.name AS reader_name
             FROM reviews r
             JOIN users u ON u.id = r.reader_id
             WHERE r.book_id = ? AND r.reader_id = ?
             LIMIT 1`,
            [id, req.user._id]
          )
        : Promise.resolve({ rows: [] }),
    ]);

    const total = Number(countRes.rows[0]?.total || 0);

    return res.json({
      success: true,
      averageRating: Number(book.average_rating || 0),
      reviewCount: Number(book.review_count || 0),
      myReview: myRevRes.rows[0] ? mapPublicReviewRow(myRevRes.rows[0]) : null,
      reviews: reviewsRes.rows.map(mapPublicReviewRow),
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

export async function createBookReview(req, res, next) {
  try {
    const { id } = req.params;
    const { rating, reviewText } = req.body;

    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }

    const bookRes = await query(
      `SELECT id FROM books WHERE id = ? AND status = 'published' LIMIT 1`,
      [id]
    );
    if (!bookRes.rows[0]) {
      return res.status(404).json({
        success: false,
        message: 'Book not found or not published.',
      });
    }

    const existing = await query(
      'SELECT id FROM reviews WHERE book_id = ? AND reader_id = ? LIMIT 1',
      [id, req.user._id]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'You have already reviewed this book. You can edit your existing review.',
      });
    }

    const ts = nowIso();
    const { rows } = await query(
      `INSERT INTO reviews (id, book_id, reader_id, rating, review_text, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'visible', ?, ?)
       RETURNING *`,
      [generateUuid(), id, req.user._id, rating, reviewText.trim(), ts, ts]
    );

    const stats = await recalculateBookRating(id);

    return res.status(201).json({
      success: true,
      message: 'Thank you for your review!',
      review: mapPublicReviewRow({ ...rows[0], reader_name: req.user.name }),
      ...stats,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({
        success: false,
        message: 'You have already reviewed this book.',
      });
    }
    return next(error);
  }
}

export async function updateReview(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }

    const found = await query('SELECT * FROM reviews WHERE id = ? LIMIT 1', [
      req.params.id,
    ]);
    const review = found.rows[0];
    if (!review) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }

    if (review.reader_id !== req.user._id) {
      return res.status(403).json({
        success: false,
        message: 'You can only edit your own reviews.',
      });
    }

    const { rating, reviewText } = req.body;
    const { rows } = await query(
      `UPDATE reviews
       SET rating = ?, review_text = ?, updated_at = ?
       WHERE id = ?
       RETURNING *`,
      [rating, reviewText.trim(), nowIso(), review.id]
    );

    const stats = await recalculateBookRating(review.book_id);

    return res.json({
      success: true,
      message: 'Review updated successfully.',
      review: mapPublicReviewRow({ ...rows[0], reader_name: req.user.name }),
      ...stats,
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteReview(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }

    const found = await query('SELECT * FROM reviews WHERE id = ? LIMIT 1', [
      req.params.id,
    ]);
    const review = found.rows[0];
    if (!review) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }

    if (review.reader_id !== req.user._id) {
      return res.status(403).json({
        success: false,
        message: 'You can only delete your own reviews.',
      });
    }

    await query('DELETE FROM reviews WHERE id = ?', [review.id]);
    const stats = await recalculateBookRating(review.book_id);

    return res.json({
      success: true,
      message: 'Review deleted successfully.',
      ...stats,
    });
  } catch (error) {
    return next(error);
  }
}
