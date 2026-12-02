import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isValidUuid, nowIso, query } from '../config/db.js';
import { getBookWithEditionsById } from '../services/bookQueryService.js';
import { generatePromoAssetsForCeremony } from '../services/promoGeneratorService.js';
import {
  deleteStoredAsset,
  LOCAL_UPLOADS_ROOT,
  uploadChiefGuestPhoto,
} from '../services/storageService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PROMO_DIR = path.resolve(__dirname, '../assets/promo');
const PROMO_POSTER_FILE = 'inauguration-poster.png';
const PROMO_VIDEO_FILE = 'inauguration-promo.mp4';

function resolvePromoAssetPath(filename) {
  const configuredPath = path.join(LOCAL_UPLOADS_ROOT, 'promo', filename);
  if (fs.existsSync(configuredPath)) return configuredPath;
  const fallbackPath = path.join(DEFAULT_PROMO_DIR, filename);
  if (fs.existsSync(fallbackPath)) return fallbackPath;
  return null;
}

function getPromoMediaSummary() {
  const posterPath = resolvePromoAssetPath(PROMO_POSTER_FILE);
  const videoPath = resolvePromoAssetPath(PROMO_VIDEO_FILE);
  const posterVer = posterPath ? Math.floor(fs.statSync(posterPath).mtimeMs) : '';
  const videoVer = videoPath ? Math.floor(fs.statSync(videoPath).mtimeMs) : '';
  return {
    posterUrl: posterPath ? `/uploads/promo/${PROMO_POSTER_FILE}?v=${posterVer}` : '',
    videoUrl: videoPath ? `/uploads/promo/${PROMO_VIDEO_FILE}?v=${videoVer}` : '',
    posterDownloadUrl: '/api/admin/ceremony/promo/poster/download',
    videoDownloadUrl: '/api/admin/ceremony/promo/video/download',
  };
}

export async function isCeremonyPendingLaunch() {
  try {
    const { rows } = await query(
      'SELECT ribbon_cut FROM launch_ceremony WHERE id = 1 LIMIT 1'
    );
    if (!rows[0]) return false;
    return !Boolean(rows[0].ribbon_cut);
  } catch {
    return false;
  }
}

const UPDATED_CEREMONY_NOTE =
  'We are happy to announce that Mrs. Kirthika Shivkumar is going to launch our first book.';

export async function getOrCreateCeremonyRow() {
  await query(
    `INSERT INTO launch_ceremony (id)
     VALUES (1)
     ON CONFLICT (id) DO NOTHING`
  );
  const ts = nowIso();
  await query(
    `UPDATE launch_ceremony
     SET ceremony_note = ?,
         updated_at = ?
     WHERE id = 1
       AND (ceremony_note LIKE 'We are happy to invite you to the ceremonial silk-ribbon%'
            OR ceremony_note LIKE 'Join us for the ceremonial silk ribbon%'
            OR ceremony_note = 'We are happy to announce that Kirthika Shivkumar is going to launch our first book.')`,
    [UPDATED_CEREMONY_NOTE, ts]
  );
  await query(
    `UPDATE launch_ceremony
     SET chief_guest_name = 'Mrs. Kirthika Shivkumar',
         updated_at = ?
     WHERE id = 1
       AND TRIM(chief_guest_name) IN ('Kirthika Shivkumar', 'Mrs.Kirthika Shivkumar')`,
    [ts]
  );
  const { rows } = await query('SELECT * FROM launch_ceremony WHERE id = 1 LIMIT 1');
  return rows[0];
}

async function resolveCeremonyBook(bookId, includePrivate = false) {
  if (bookId) {
    const selected = await getBookWithEditionsById(bookId, includePrivate);
    if (selected) return selected;
  }

  const { rows } = await query(
    `SELECT id FROM books
     ORDER BY
       CASE WHEN status = 'published' THEN 0 ELSE 1 END,
       publication_date ASC,
       created_at ASC
     LIMIT 1`
  );
  if (!rows[0]) return null;
  return getBookWithEditionsById(rows[0].id, includePrivate);
}

function mapCeremonyPayload(row, book) {
  return {
    eventTitle: row.event_title,
    ceremonyNote: row.ceremony_note,
    chiefGuestName: row.chief_guest_name,
    chiefGuestTitle: row.chief_guest_title,
    chiefGuestPhotoUrl: row.chief_guest_photo_url || '',
    launchDateTime: row.launch_date_time,
    bookId: row.book_id || book?._id || null,
    ribbonCut: Boolean(row.ribbon_cut),
    ribbonCutAt: row.ribbon_cut_at || null,
    updatedAt: row.updated_at,
    book: book || null,
    promo: getPromoMediaSummary(),
  };
}

export async function getPublicCeremony(req, res, next) {
  try {
    const row = await getOrCreateCeremonyRow();
    // Do not expose the inaugural book on the public site until the ribbon is officially cut
    const book = row.ribbon_cut ? await resolveCeremonyBook(row.book_id, false) : null;
    return res.json({
      success: true,
      ceremony: mapCeremonyPayload(row, book),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAdminCeremony(req, res, next) {
  try {
    const row = await getOrCreateCeremonyRow();
    const [book, allBooksRes] = await Promise.all([
      resolveCeremonyBook(row.book_id, true),
      query(
        `SELECT id, title, slug, author, category, status, featured, cover_image_url, publication_date
         FROM books
         ORDER BY created_at ASC`
      ),
    ]);

    const books = allBooksRes.rows.map((b) => ({
      _id: b.id,
      title: b.title,
      slug: b.slug,
      author: b.author,
      category: b.category,
      status: b.status,
      featured: Boolean(b.featured),
      coverImage: { url: b.cover_image_url || '' },
      publicationDate: b.publication_date,
    }));

    return res.json({
      success: true,
      ceremony: mapCeremonyPayload(row, book),
      books,
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateAdminCeremony(req, res, next) {
  let newlyUploadedPhoto = null;
  try {
    const current = await getOrCreateCeremonyRow();
    const {
      eventTitle,
      ceremonyNote,
      chiefGuestName,
      chiefGuestTitle,
      launchDateTime,
      bookId,
      removeChiefGuestPhoto,
    } = req.body;

    const nextEventTitle =
      eventTitle !== undefined && eventTitle.trim()
        ? eventTitle.trim().slice(0, 200)
        : current.event_title;
    const nextCeremonyNote =
      ceremonyNote !== undefined
        ? ceremonyNote.trim().slice(0, 1200)
        : current.ceremony_note;
    const nextGuestName =
      chiefGuestName !== undefined && chiefGuestName.trim()
        ? chiefGuestName.trim().slice(0, 120)
        : current.chief_guest_name;
    const nextGuestTitle =
      chiefGuestTitle !== undefined
        ? chiefGuestTitle.trim().slice(0, 160)
        : current.chief_guest_title;

    let nextLaunchDate = current.launch_date_time;
    if (launchDateTime !== undefined && String(launchDateTime).trim() !== '') {
      const parsed = new Date(launchDateTime);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({
          success: false,
          message: 'Please provide a valid launch date and time.',
        });
      }
      nextLaunchDate = parsed;
    }

    let nextBookId = current.book_id;
    if (bookId !== undefined) {
      const trimmedBookId = String(bookId).trim();
      if (!trimmedBookId) {
        nextBookId = null;
      } else {
        if (!isValidUuid(trimmedBookId)) {
          return res.status(400).json({
            success: false,
            message: 'Invalid book selection.',
          });
        }
        const check = await query('SELECT id FROM books WHERE id = ? LIMIT 1', [
          trimmedBookId,
        ]);
        if (!check.rows[0]) {
          return res.status(404).json({
            success: false,
            message: 'Selected inaugural book was not found.',
          });
        }
        nextBookId = trimmedBookId;
      }
    }

    let nextPhotoUrl = current.chief_guest_photo_url;
    let nextPhotoPublicId = current.chief_guest_photo_public_id;
    const oldPhotoPublicId = current.chief_guest_photo_public_id;
    const shouldRemovePhoto =
      String(removeChiefGuestPhoto || '').toLowerCase() === 'true';

    if (req.file) {
      newlyUploadedPhoto = await uploadChiefGuestPhoto(req.file);
      nextPhotoUrl = newlyUploadedPhoto.url;
      nextPhotoPublicId = newlyUploadedPhoto.publicId;
    } else if (shouldRemovePhoto) {
      nextPhotoUrl = '';
      nextPhotoPublicId = '';
    }

    const { rows } = await query(
      `UPDATE launch_ceremony
       SET event_title = ?,
           ceremony_note = ?,
           chief_guest_name = ?,
           chief_guest_title = ?,
           chief_guest_photo_url = ?,
           chief_guest_photo_public_id = ?,
           launch_date_time = ?,
           book_id = ?,
           updated_at = ?
       WHERE id = 1
       RETURNING *`,
      [
        nextEventTitle,
        nextCeremonyNote,
        nextGuestName,
        nextGuestTitle,
        nextPhotoUrl,
        nextPhotoPublicId,
        nextLaunchDate,
        nextBookId,
        nowIso(),
      ]
    );

    if ((newlyUploadedPhoto || shouldRemovePhoto) && oldPhotoPublicId) {
      await deleteStoredAsset(oldPhotoPublicId, 'image');
    }

    const updatedRow = rows[0];
    const [promoGenResult, book] = await Promise.all([
      generatePromoAssetsForCeremony(updatedRow).catch((err) => ({
        regenerated: false,
        error: err?.message,
      })),
      resolveCeremonyBook(updatedRow.book_id, true),
    ]);

    return res.json({
      success: true,
      message: promoGenResult?.regenerated
        ? 'Ceremony details, HD Promo Poster, and Narrated Promo Video updated successfully.'
        : 'Inaugural ceremony details updated successfully.',
      ceremony: mapCeremonyPayload(updatedRow, book),
    });
  } catch (error) {
    if (newlyUploadedPhoto?.publicId) {
      await deleteStoredAsset(newlyUploadedPhoto.publicId, 'image');
    }
    return next(error);
  }
}

export async function cutCeremonyRibbon(req, res, next) {
  try {
    const current = await getOrCreateCeremonyRow();
    const resolvedBook = await resolveCeremonyBook(current.book_id, true);
    const targetBookId = resolvedBook?._id || current.book_id || null;
    const ts = nowIso();

    if (targetBookId) {
      await query(
        `UPDATE books
         SET status = 'published',
             featured = 1,
             publication_date = ?,
             updated_at = ?
         WHERE id = ?`,
        [current.launch_date_time || ts, ts, targetBookId]
      );
    }

    const { rows } = await query(
      `UPDATE launch_ceremony
       SET ribbon_cut = 1,
           ribbon_cut_at = ?,
           book_id = COALESCE(book_id, ?),
           updated_at = ?
       WHERE id = 1
       RETURNING *`,
      [ts, targetBookId, ts]
    );

    const updatedRow = rows[0];
    const book = await resolveCeremonyBook(updatedRow.book_id, true);

    return res.json({
      success: true,
      message: targetBookId
        ? 'Ceremonial ribbon cut! The inaugural first book is now officially published.'
        : 'Ceremonial ribbon cut! Publish or assign a book to feature it in the ceremony.',
      ceremony: mapCeremonyPayload(updatedRow, book),
    });
  } catch (error) {
    return next(error);
  }
}

export async function resetCeremonyRibbon(req, res, next) {
  try {
    const current = await getOrCreateCeremonyRow();
    const ts = nowIso();
    if (current.book_id) {
      await query(
        `UPDATE books
         SET status = 'draft',
             updated_at = ?
         WHERE id = ?`,
        [ts, current.book_id]
      );
    }

    const { rows } = await query(
      `UPDATE launch_ceremony
       SET ribbon_cut = 0,
           ribbon_cut_at = NULL,
           updated_at = ?
       WHERE id = 1
       RETURNING *`,
      [ts]
    );

    const updatedRow = rows[0];
    const book = await resolveCeremonyBook(updatedRow.book_id, true);

    return res.json({
      success: true,
      message: 'Ceremony ribbon re-staged and book hidden until official launch.',
      ceremony: mapCeremonyPayload(updatedRow, book),
    });
  } catch (error) {
    return next(error);
  }
}

export async function downloadPromoPoster(req, res, next) {
  try {
    const filePath = resolvePromoAssetPath(PROMO_POSTER_FILE);
    if (!filePath) {
      return res.status(404).json({
        success: false,
        message: 'Inauguration promo poster file is not available yet.',
      });
    }
    return res.download(filePath, 'nitheesh-publications-inauguration-poster.png');
  } catch (error) {
    return next(error);
  }
}

export async function downloadPromoVideo(req, res, next) {
  try {
    const filePath = resolvePromoAssetPath(PROMO_VIDEO_FILE);
    if (!filePath) {
      return res.status(404).json({
        success: false,
        message: 'Inauguration promo video file is not available yet.',
      });
    }
    return res.download(filePath, 'nitheesh-publications-inauguration-promo.mp4');
  } catch (error) {
    return next(error);
  }
}
