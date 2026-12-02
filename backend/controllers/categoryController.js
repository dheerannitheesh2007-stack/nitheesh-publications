import slugify from 'slugify';
import { generateUuid, isValidUuid, nowIso, query } from '../config/db.js';
import { ensureDefaultCategories } from '../services/categorySeedService.js';
import { mapCategoryRow } from '../utils/mappers.js';
import { isCeremonyPendingLaunch } from './ceremonyController.js';

export async function getPublicCategories(req, res, next) {
  try {
    await ensureDefaultCategories();
    const pendingLaunch = await isCeremonyPendingLaunch();
    const { rows } = await query(
      `SELECT c.*, COALESCE(b.cnt, 0) AS book_count
       FROM categories c
       LEFT JOIN (
         SELECT category, COUNT(*) AS cnt
         FROM books
         WHERE status = 'published'
         GROUP BY category
       ) b ON b.category = c.name
       WHERE c.is_active = 1
       ORDER BY c.name ASC`
    );

    return res.json({
      success: true,
      categories: rows.map((row) =>
        mapCategoryRow(pendingLaunch ? { ...row, book_count: 0 } : row)
      ),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAdminCategories(req, res, next) {
  try {
    await ensureDefaultCategories();
    const { rows } = await query(
      `SELECT c.*, COALESCE(b.cnt, 0) AS book_count
       FROM categories c
       LEFT JOIN (
         SELECT category, COUNT(*) AS cnt
         FROM books
         GROUP BY category
       ) b ON b.category = c.name
       ORDER BY c.name ASC`
    );

    return res.json({
      success: true,
      categories: rows.map(mapCategoryRow),
    });
  } catch (error) {
    return next(error);
  }
}

export async function createCategory(req, res, next) {
  try {
    const name = req.body.name.trim();
    const description = (req.body.description || '').trim();
    const slug = slugify(name, { lower: true, strict: true });
    const isActive = req.body.isActive !== false;

    const existing = await query(
      `SELECT id FROM categories WHERE LOWER(name) = LOWER(?) OR slug = ? LIMIT 1`,
      [name, slug]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'A category with this name already exists.',
      });
    }

    const ts = nowIso();
    const { rows } = await query(
      `INSERT INTO categories (id, name, slug, description, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       RETURNING *`,
      [generateUuid(), name, slug, description, isActive, ts, ts]
    );

    return res.status(201).json({
      success: true,
      message: 'Category created successfully.',
      category: mapCategoryRow(rows[0]),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateCategory(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Category not found.' });
    }

    const found = await query('SELECT * FROM categories WHERE id = ? LIMIT 1', [
      req.params.id,
    ]);
    const current = found.rows[0];
    if (!current) {
      return res.status(404).json({ success: false, message: 'Category not found.' });
    }

    const oldName = current.name;
    const nextName = req.body.name ? req.body.name.trim() : current.name;
    const nextSlug = slugify(nextName, { lower: true, strict: true });
    const nextDesc =
      req.body.description !== undefined
        ? req.body.description.trim()
        : current.description;
    const nextActive =
      req.body.isActive !== undefined
        ? Boolean(req.body.isActive)
        : Boolean(current.is_active);

    if (nextName.toLowerCase() !== oldName.toLowerCase()) {
      const conflict = await query(
        `SELECT id FROM categories
         WHERE id <> ? AND (LOWER(name) = LOWER(?) OR slug = ?)
         LIMIT 1`,
        [current.id, nextName, nextSlug]
      );
      if (conflict.rows.length > 0) {
        return res.status(409).json({
          success: false,
          message: 'Another category with this name already exists.',
        });
      }
    }

    const ts = nowIso();
    const { rows } = await query(
      `UPDATE categories
       SET name = ?, slug = ?, description = ?, is_active = ?, updated_at = ?
       WHERE id = ?
       RETURNING *`,
      [nextName, nextSlug, nextDesc, nextActive, ts, current.id]
    );

    if (nextName !== oldName) {
      await query('UPDATE books SET category = ?, updated_at = ? WHERE category = ?', [
        nextName,
        ts,
        oldName,
      ]);
    }

    return res.json({
      success: true,
      message: 'Category updated successfully.',
      category: mapCategoryRow(rows[0]),
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteCategory(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Category not found.' });
    }

    const found = await query('SELECT * FROM categories WHERE id = ? LIMIT 1', [
      req.params.id,
    ]);
    const category = found.rows[0];
    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found.' });
    }

    const countRes = await query(
      'SELECT COUNT(*) AS cnt FROM books WHERE category = ?',
      [category.name]
    );
    const booksUsing = Number(countRes.rows[0]?.cnt || 0);
    if (booksUsing > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete "${category.name}" because ${booksUsing} book(s) use this category. Reassign those books or deactivate the category instead.`,
      });
    }

    await query('DELETE FROM categories WHERE id = ?', [category.id]);
    return res.json({
      success: true,
      message: 'Category deleted successfully.',
    });
  } catch (error) {
    return next(error);
  }
}
