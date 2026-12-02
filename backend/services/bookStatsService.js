import { nowIso, query } from '../config/db.js';

export async function recalculateBookRating(bookId) {
  const { rows } = await query(
    `SELECT COALESCE(AVG(rating), 0) AS avg_rating, COUNT(*) AS count
     FROM reviews
     WHERE book_id = ? AND status = 'visible'`,
    [bookId]
  );

  const count = Number(rows[0]?.count || 0);
  const avgRaw = Number(rows[0]?.avg_rating || 0);
  const averageRating = count > 0 ? Math.round(avgRaw * 10) / 10 : 0;

  await query(
    `UPDATE books
     SET average_rating = ?, review_count = ?, updated_at = ?
     WHERE id = ?`,
    [averageRating, count, nowIso(), bookId]
  );

  return { averageRating, reviewCount: count };
}

export async function recalculateBookLikes(bookId) {
  const { rows } = await query(
    'SELECT COUNT(*) AS count FROM likes WHERE book_id = ?',
    [bookId]
  );
  const count = Number(rows[0]?.count || 0);

  await query('UPDATE books SET like_count = ?, updated_at = ? WHERE id = ?', [
    count,
    nowIso(),
    bookId,
  ]);

  return count;
}
