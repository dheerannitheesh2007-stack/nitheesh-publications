import { isValidUuid, nowIso, query } from '../config/db.js';
import { recalculateBookRating } from '../services/bookStatsService.js';
import { mapEnquiryRow, mapUserRow } from '../utils/mappers.js';
import { sanitizeUser } from '../utils/sanitizeUser.js';

function getLastNMonthsLabels(n = 6) {
  const months = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    });
    months.push({ key, label });
  }
  return months;
}

export async function getAdminDashboardStats(req, res, next) {
  try {
    const now = new Date();
    const startOfToday = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    ).toISOString();
    const startOfMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    ).toISOString();
    const sixMonthsAgo = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)
    ).toISOString();
    const activeSince = new Date(Date.now() - 180 * 1000).toISOString();

    const [
      bookCountsRes,
      readerCountsRes,
      downloadCountsRes,
      likesCountRes,
      reviewsCountRes,
      enquiryCountsRes,
      activeRes,
      mostDownloadedRes,
      highestRatedRes,
      mostLikedRes,
      monthlyDlRowsRes,
      monthlyRegRowsRes,
      ratingAvgRes,
    ] = await Promise.all([
      query(`
        SELECT
          COUNT(*) AS total_books,
          COALESCE(SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END), 0) AS published_books,
          COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft_books,
          COALESCE(SUM(CASE WHEN status = 'unpublished' THEN 1 ELSE 0 END), 0) AS unpublished_books
        FROM books
      `),
      query(
        `SELECT
           COUNT(*) AS registered_readers,
           COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS daily_registrations,
           COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS monthly_registrations
         FROM users
         WHERE role = 'reader'`,
        [startOfToday, startOfMonth]
      ),
      query(
        `SELECT
           COUNT(*) AS total_downloads,
           COALESCE(SUM(CASE WHEN downloaded_at >= ? THEN 1 ELSE 0 END), 0) AS daily_downloads
         FROM downloads`,
        [startOfToday]
      ),
      query('SELECT COUNT(*) AS cnt FROM likes'),
      query('SELECT COUNT(*) AS cnt FROM reviews'),
      query(`
        SELECT
          COUNT(*) AS total_enquiries,
          COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_enquiries
        FROM enquiries
      `),
      query('SELECT COUNT(*) AS cnt FROM active_sessions WHERE last_active_at >= ?', [
        activeSince,
      ]),
      query(`
        SELECT id, title, author, category, download_count, like_count, average_rating, review_count
        FROM books
        WHERE status = 'published'
        ORDER BY download_count DESC
        LIMIT 5
      `),
      query(`
        SELECT id, title, author, category, average_rating, review_count, download_count
        FROM books
        WHERE status = 'published' AND review_count > 0
        ORDER BY average_rating DESC, review_count DESC
        LIMIT 5
      `),
      query(`
        SELECT id, title, author, category, like_count, download_count
        FROM books
        WHERE status = 'published'
        ORDER BY like_count DESC
        LIMIT 5
      `),
      query('SELECT downloaded_at FROM downloads WHERE downloaded_at >= ?', [
        sixMonthsAgo,
      ]),
      query(`SELECT created_at FROM users WHERE role = 'reader' AND created_at >= ?`, [
        sixMonthsAgo,
      ]),
      query(`SELECT COALESCE(AVG(rating), 0) AS avg FROM reviews WHERE status = 'visible'`),
    ]);

    const dlMap = {};
    for (const row of monthlyDlRowsRes.rows) {
      const d = new Date(row.downloaded_at);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      dlMap[key] = (dlMap[key] || 0) + 1;
    }

    const regMap = {};
    for (const row of monthlyRegRowsRes.rows) {
      const d = new Date(row.created_at);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      regMap[key] = (regMap[key] || 0) + 1;
    }

    const months = getLastNMonthsLabels(6);
    const monthlyDownloads = months.map((m) => ({
      month: m.label,
      count: dlMap[m.key] || 0,
    }));
    const monthlyRegistrations = months.map((m) => ({
      month: m.label,
      count: regMap[m.key] || 0,
    }));

    const bc = bookCountsRes.rows[0] || {};
    const rc = readerCountsRes.rows[0] || {};
    const dc = downloadCountsRes.rows[0] || {};
    const ec = enquiryCountsRes.rows[0] || {};
    const overallAvg = Number(ratingAvgRes.rows[0]?.avg || 0);

    const mapCompactBook = (b) => ({
      _id: b.id,
      id: b.id,
      title: b.title,
      author: b.author,
      category: b.category,
      downloadCount: Number(b.download_count || 0),
      likeCount: Number(b.like_count || 0),
      averageRating: Number(b.average_rating || 0),
      reviewCount: Number(b.review_count || 0),
    });

    return res.json({
      success: true,
      overview: {
        totalBooks: Number(bc.total_books || 0),
        publishedBooks: Number(bc.published_books || 0),
        draftBooks: Number(bc.draft_books || 0),
        unpublishedBooks: Number(bc.unpublished_books || 0),
        registeredReaders: Number(rc.registered_readers || 0),
        dailyRegistrations: Number(rc.daily_registrations || 0),
        monthlyRegistrations: Number(rc.monthly_registrations || 0),
        totalDownloads: Number(dc.total_downloads || 0),
        dailyDownloads: Number(dc.daily_downloads || 0),
        totalLikes: Number(likesCountRes.rows[0]?.cnt || 0),
        totalReviews: Number(reviewsCountRes.rows[0]?.cnt || 0),
        totalEnquiries: Number(ec.total_enquiries || 0),
        pendingEnquiries: Number(ec.pending_enquiries || 0),
        activeVisitors: Number(activeRes.rows[0]?.cnt || 0),
        overallAverageRating: Math.round(overallAvg * 10) / 10,
      },
      charts: {
        monthlyDownloads,
        monthlyRegistrations,
        mostDownloadedBooks: mostDownloadedRes.rows.map(mapCompactBook),
        highestRatedBooks: highestRatedRes.rows.map(mapCompactBook),
        mostLikedBooks: mostLikedRes.rows.map(mapCompactBook),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function listReaders(req, res, next) {
  try {
    const {
      search = '',
      district = '',
      state = '',
      status = '',
      page = '1',
      limit = '20',
    } = req.query;

    const conditions = [`role = 'reader'`];
    const params = [];

    if (district.trim()) {
      params.push(district.trim());
      conditions.push(`LOWER(district) = LOWER(?)`);
    }
    if (state.trim()) {
      params.push(state.trim());
      conditions.push(`LOWER(state) = LOWER(?)`);
    }
    if (status && ['active', 'suspended'].includes(status)) {
      params.push(status);
      conditions.push(`status = ?`);
    }
    if (search.trim()) {
      const pattern = `%${search.trim().toLowerCase()}%`;
      params.push(pattern, pattern);
      conditions.push(`(LOWER(name) LIKE ? OR LOWER(mobile) LIKE ?)`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    const [readersRes, countRes, distRes, stateRes] = await Promise.all([
      query(
        `SELECT * FROM users ${whereClause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, limitNum, offset]
      ),
      query(`SELECT COUNT(*) AS total FROM users ${whereClause}`, params),
      query(
        `SELECT DISTINCT district FROM users WHERE role = 'reader' AND district <> '' ORDER BY district ASC`
      ),
      query(
        `SELECT DISTINCT state FROM users WHERE role = 'reader' AND state <> '' ORDER BY state ASC`
      ),
    ]);

    const total = Number(countRes.rows[0]?.total || 0);

    return res.json({
      success: true,
      readers: readersRes.rows.map((r) => sanitizeUser(mapUserRow(r))),
      filters: {
        districts: distRes.rows.map((r) => r.district),
        states: stateRes.rows.map((r) => r.state),
      },
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getReaderDetailsAdmin(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Reader not found.' });
    }

    const readerRes = await query(
      `SELECT * FROM users WHERE id = ? AND role = 'reader' LIMIT 1`,
      [req.params.id]
    );
    const readerRow = readerRes.rows[0];
    if (!readerRow) {
      return res.status(404).json({ success: false, message: 'Reader not found.' });
    }

    const [dlRes, revRes] = await Promise.all([
      query(
        `SELECT d.*, b.title, b.author
         FROM downloads d
         JOIN books b ON b.id = d.book_id
         WHERE d.reader_id = ?
         ORDER BY d.downloaded_at DESC
         LIMIT 50`,
        [readerRow.id]
      ),
      query(
        `SELECT r.*, b.title, b.author
         FROM reviews r
         JOIN books b ON b.id = r.book_id
         WHERE r.reader_id = ?
         ORDER BY r.created_at DESC
         LIMIT 50`,
        [readerRow.id]
      ),
    ]);

    return res.json({
      success: true,
      reader: sanitizeUser(mapUserRow(readerRow)),
      downloads: dlRes.rows.map((d) => ({
        _id: d.id,
        id: d.id,
        language: d.language,
        downloadedAt: d.downloaded_at,
        bookId: { _id: d.book_id, title: d.title, author: d.author },
      })),
      reviews: revRes.rows.map((r) => ({
        _id: r.id,
        id: r.id,
        rating: Number(r.rating),
        reviewText: r.review_text,
        status: r.status,
        createdAt: r.created_at,
        bookId: { _id: r.book_id, title: r.title, author: r.author },
      })),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateReaderStatusAdmin(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Reader not found.' });
    }
    const { status } = req.body;
    if (!['active', 'suspended'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status must be active or suspended.',
      });
    }

    const { rows } = await query(
      `UPDATE users SET status = ?, updated_at = ?
       WHERE id = ? AND role = 'reader'
       RETURNING *`,
      [status, nowIso(), req.params.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ success: false, message: 'Reader not found.' });
    }

    return res.json({
      success: true,
      message: `Reader account marked as ${status}.`,
      reader: sanitizeUser(mapUserRow(rows[0])),
    });
  } catch (error) {
    return next(error);
  }
}

export async function listAdminReviews(req, res, next) {
  try {
    const {
      search = '',
      bookId = '',
      status = '',
      page = '1',
      limit = '20',
    } = req.query;

    const conditions = [];
    const params = [];

    if (bookId && isValidUuid(bookId)) {
      params.push(bookId);
      conditions.push(`r.book_id = ?`);
    }
    if (status && ['visible', 'hidden'].includes(status)) {
      params.push(status);
      conditions.push(`r.status = ?`);
    }
    if (search.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      conditions.push(`LOWER(r.review_text) LIKE ?`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    const [revRes, countRes] = await Promise.all([
      query(
        `SELECT r.*, b.title AS book_title, b.author AS book_author, u.name AS reader_name, u.mobile AS reader_mobile
         FROM reviews r
         JOIN books b ON b.id = r.book_id
         JOIN users u ON u.id = r.reader_id
         ${whereClause}
         ORDER BY r.created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, limitNum, offset]
      ),
      query(`SELECT COUNT(*) AS total FROM reviews r ${whereClause}`, params),
    ]);

    const reviews = revRes.rows.map((r) => ({
      _id: r.id,
      id: r.id,
      rating: Number(r.rating),
      reviewText: r.review_text,
      status: r.status,
      createdAt: r.created_at,
      bookId: { _id: r.book_id, title: r.book_title, author: r.book_author },
      readerId: { _id: r.reader_id, name: r.reader_name, mobile: r.reader_mobile },
    }));

    const total = Number(countRes.rows[0]?.total || 0);

    return res.json({
      success: true,
      reviews,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateReviewVisibilityAdmin(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }
    const { status } = req.body;
    if (!['visible', 'hidden'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Review status must be visible or hidden.',
      });
    }

    const { rows } = await query(
      `UPDATE reviews SET status = ?, updated_at = ? WHERE id = ? RETURNING *`,
      [status, nowIso(), req.params.id]
    );
    const review = rows[0];
    if (!review) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }

    await recalculateBookRating(review.book_id);

    return res.json({
      success: true,
      message: `Review marked as ${status}.`,
      review: {
        _id: review.id,
        id: review.id,
        status: review.status,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteReviewAdmin(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }
    const { rows } = await query(
      'DELETE FROM reviews WHERE id = ? RETURNING book_id',
      [req.params.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }
    await recalculateBookRating(rows[0].book_id);

    return res.json({
      success: true,
      message: 'Review deleted successfully.',
    });
  } catch (error) {
    return next(error);
  }
}

export async function listEnquiriesAdmin(req, res, next) {
  try {
    const { status = '', search = '', page = '1', limit = '20' } = req.query;
    const conditions = [];
    const params = [];

    if (status && ['pending', 'resolved'].includes(status)) {
      params.push(status);
      conditions.push(`status = ?`);
    }
    if (search.trim()) {
      const pattern = `%${search.trim().toLowerCase()}%`;
      params.push(pattern, pattern, pattern);
      conditions.push(`(LOWER(name) LIKE ? OR LOWER(email) LIKE ? OR LOWER(subject) LIKE ?)`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    const [enqRes, countRes] = await Promise.all([
      query(
        `SELECT * FROM enquiries ${whereClause}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, limitNum, offset]
      ),
      query(`SELECT COUNT(*) AS total FROM enquiries ${whereClause}`, params),
    ]);

    const total = Number(countRes.rows[0]?.total || 0);

    return res.json({
      success: true,
      enquiries: enqRes.rows.map(mapEnquiryRow),
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateEnquiryStatusAdmin(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Enquiry not found.' });
    }
    const { status } = req.body;
    if (!['pending', 'resolved'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Enquiry status must be pending or resolved.',
      });
    }

    const { rows } = await query(
      `UPDATE enquiries SET status = ?, updated_at = ? WHERE id = ? RETURNING *`,
      [status, nowIso(), req.params.id]
    );
    if (!rows[0]) {
      return res.status(404).json({ success: false, message: 'Enquiry not found.' });
    }

    return res.json({
      success: true,
      message: `Enquiry marked as ${status}.`,
      enquiry: mapEnquiryRow(rows[0]),
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteEnquiryAdmin(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Enquiry not found.' });
    }
    const { rows } = await query('DELETE FROM enquiries WHERE id = ? RETURNING id', [
      req.params.id,
    ]);
    if (!rows[0]) {
      return res.status(404).json({ success: false, message: 'Enquiry not found.' });
    }
    return res.json({
      success: true,
      message: 'Enquiry deleted successfully.',
    });
  } catch (error) {
    return next(error);
  }
}
