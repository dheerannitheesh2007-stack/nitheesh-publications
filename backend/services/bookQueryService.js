import { query } from '../config/db.js';
import { mapBookRow } from '../utils/mappers.js';

export async function attachEditionsToBooks(bookRows, includePrivateFields = true) {
  if (!bookRows || bookRows.length === 0) return [];

  const bookIds = bookRows.map((b) => b.id);
  const placeholders = bookIds.map(() => '?').join(', ');
  const { rows: editionRows } = await query(
    `SELECT * FROM book_editions WHERE book_id IN (${placeholders}) ORDER BY language ASC`,
    bookIds
  );

  const editionsByBook = new Map();
  for (const ed of editionRows) {
    if (!editionsByBook.has(ed.book_id)) {
      editionsByBook.set(ed.book_id, []);
    }
    editionsByBook.get(ed.book_id).push(ed);
  }

  return bookRows.map((row) =>
    mapBookRow(row, editionsByBook.get(row.id) || [], includePrivateFields)
  );
}

export async function getBookWithEditionsById(bookId, includePrivateFields = true) {
  const { rows } = await query('SELECT * FROM books WHERE id = ? LIMIT 1', [bookId]);
  if (!rows[0]) return null;
  const [book] = await attachEditionsToBooks(rows, includePrivateFields);
  return book;
}
