import crypto from 'crypto';
import fs from 'fs';
import fsPromises from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import env from './env.js';
import { ensureDefaultCategories } from '../services/categorySeedService.js';
import { getOrCreateCeremonyRow } from '../controllers/ceremonyController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_SQLITE_FILE = path.resolve(__dirname, '../local.db');
const LEGACY_MONGO_SNAPSHOT = path.resolve(__dirname, '../.mongodata.json');

let dbClient = null;
let dbConnected = false;
let dbName = null;
let lastError = null;
let activeEngine = 'Turso SQLite';
let activeConnectPromise = null;

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export const isValidId = isValidUuid;

export function generateUuid() {
  return crypto.randomUUID();
}

export function nowIso() {
  return new Date().toISOString();
}

export function isUniqueConstraintError(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '');
  return (
    code.startsWith('SQLITE_CONSTRAINT') ||
    msg.includes('UNIQUE constraint failed') ||
    msg.includes('SQLITE_CONSTRAINT')
  );
}

function normalizeSqlArgs(params = []) {
  return params.map((val) => {
    if (val === undefined || val === null) return null;
    if (val instanceof Date) return val.toISOString();
    if (typeof val === 'boolean') return val ? 1 : 0;
    return val;
  });
}

export function getClient() {
  if (!dbClient) {
    const err = new Error('Database is not connected.');
    err.statusCode = 503;
    throw err;
  }
  return dbClient;
}

export async function query(sql, params = []) {
  const result = await getClient().execute({
    sql,
    args: normalizeSqlArgs(params),
  });
  return {
    rows: (result.rows || []).map((row) => ({ ...row })),
    rowsAffected: result.rowsAffected ?? 0,
  };
}

export function getDatabaseStatus() {
  return {
    engine: activeEngine,
    connected: dbConnected,
    state: dbConnected ? 'connected' : 'disconnected',
    name: dbName,
    ...(lastError ? { detail: lastError } : {}),
  };
}

export function setTestDatabaseClient(customClient, name = 'nitheesh_publications_test') {
  dbClient = customClient;
  activeEngine = 'Turso SQLite';
  dbConnected = Boolean(customClient);
  dbName = customClient ? name : null;
  lastError = null;
}

export async function initializeSchema(targetClient = getClient()) {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = await fsPromises.readFile(schemaPath, 'utf8');
  await targetClient.execute('PRAGMA foreign_keys = ON');
  await targetClient.executeMultiple(sql);
}

async function importLocalSnapshotIfEmpty() {
  if (!fs.existsSync(LEGACY_MONGO_SNAPSHOT)) return;
  const userCount = await query('SELECT COUNT(*) AS cnt FROM users');
  if (Number(userCount.rows[0]?.cnt || 0) > 0) return;

  try {
    const snap = JSON.parse(fs.readFileSync(LEGACY_MONGO_SNAPSHOT, 'utf8'));

    for (const u of snap.User || []) {
      await query(
        `INSERT OR IGNORE INTO users
          (id, name, mobile, username, email, district, state, password_hash, role, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          u._id || generateUuid(),
          u.name,
          u.mobile || null,
          u.username || null,
          u.email || null,
          u.district || '',
          u.state || '',
          u.passwordHash,
          u.role || 'reader',
          u.status || 'active',
          u.createdAt || nowIso(),
          u.updatedAt || nowIso(),
        ]
      );
    }

    for (const c of snap.Category || []) {
      await query(
        `INSERT OR IGNORE INTO categories (id, name, slug, description, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          c._id || generateUuid(),
          c.name,
          c.slug,
          c.description || '',
          c.isActive !== false,
          c.createdAt || nowIso(),
          c.updatedAt || nowIso(),
        ]
      );
    }

    for (const b of snap.Book || []) {
      const bookId = b._id || generateUuid();
      await query(
        `INSERT OR IGNORE INTO books
          (id, title, slug, author, description, category, cover_image_url, cover_image_public_id,
           publication_date, status, featured, download_count, like_count, average_rating, review_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          bookId,
          b.title,
          b.slug,
          b.author,
          b.description,
          b.category,
          b.coverImage?.url || '',
          b.coverImage?.publicId || '',
          b.publicationDate || nowIso(),
          b.status || 'draft',
          Boolean(b.featured),
          Number(b.downloadCount || 0),
          Number(b.likeCount || 0),
          Number(b.averageRating || 0),
          Number(b.reviewCount || 0),
          b.createdAt || nowIso(),
          b.updatedAt || nowIso(),
        ]
      );

      for (const ed of b.editions || []) {
        await query(
          `INSERT OR IGNORE INTO book_editions
            (id, book_id, language, file_url, public_id, file_size, file_format, original_name, uploaded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            generateUuid(),
            bookId,
            ed.language,
            ed.fileUrl,
            ed.publicId,
            Number(ed.fileSize),
            ed.fileFormat || 'pdf',
            ed.originalName || '',
            ed.uploadedAt || nowIso(),
          ]
        );
      }
    }

    for (const l of snap.Like || []) {
      await query(
        `INSERT OR IGNORE INTO likes (id, book_id, reader_id, created_at) VALUES (?, ?, ?, ?)`,
        [l._id || generateUuid(), l.bookId, l.readerId, l.createdAt || nowIso()]
      );
    }

    for (const r of snap.Review || []) {
      await query(
        `INSERT OR IGNORE INTO reviews (id, book_id, reader_id, rating, review_text, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r._id || generateUuid(),
          r.bookId,
          r.readerId,
          Number(r.rating),
          r.reviewText,
          r.status || 'visible',
          r.createdAt || nowIso(),
          r.updatedAt || nowIso(),
        ]
      );
    }

    for (const d of snap.Download || []) {
      await query(
        `INSERT OR IGNORE INTO downloads (id, book_id, reader_id, language, downloaded_at)
         VALUES (?, ?, ?, ?, ?)`,
        [d._id || generateUuid(), d.bookId, d.readerId, d.language, d.downloadedAt || nowIso()]
      );
    }

    for (const e of snap.Enquiry || []) {
      await query(
        `INSERT OR IGNORE INTO enquiries (id, name, mobile, email, subject, message, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          e._id || generateUuid(),
          e.name,
          e.mobile,
          e.email,
          e.subject,
          e.message,
          e.status || 'pending',
          e.createdAt || nowIso(),
          e.updatedAt || nowIso(),
        ]
      );
    }

    for (const lc of snap.LaunchCeremony || []) {
      await query(
        `INSERT OR IGNORE INTO launch_ceremony
          (id, event_title, ceremony_note, chief_guest_name, chief_guest_title, chief_guest_photo_url,
           chief_guest_photo_public_id, launch_date_time, book_id, ribbon_cut, ribbon_cut_at, created_at, updated_at)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          lc.eventTitle,
          lc.ceremonyNote,
          lc.chiefGuestName,
          lc.chiefGuestTitle,
          lc.chiefGuestPhotoUrl || '/uploads/ceremony/default-guest.jpeg',
          lc.chiefGuestPhotoPublicId || '',
          lc.launchDateTime,
          lc.bookId || null,
          Boolean(lc.ribbonCut),
          lc.ribbonCutAt || null,
          lc.createdAt || nowIso(),
          lc.updatedAt || nowIso(),
        ]
      );
    }

    console.log('[DB] Imported existing local data into SQLite (local.db).');
  } catch (err) {
    console.warn('[DB] Local snapshot import warning:', err.message);
  }
}

async function ensureInitialAdminFromEnv() {
  const name = (process.env.ADMIN_SEED_NAME || '').trim();
  const username = (process.env.ADMIN_SEED_USERNAME || '').trim().toLowerCase();
  const email = (process.env.ADMIN_SEED_EMAIL || '').trim().toLowerCase();
  const password = (process.env.ADMIN_SEED_PASSWORD || '').trim();

  if (
    !name ||
    !username ||
    !email ||
    !password ||
    password.length < 8 ||
    password.includes('replace_with_') ||
    password.includes('<your-') ||
    password.includes('<paste-') ||
    password.includes('<replace-')
  ) {
    return;
  }

  const existing = await query(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`);
  if (existing.rows.length > 0) return;

  const passwordHash = await bcrypt.hash(password, 12);
  await query(
    `INSERT INTO users (id, name, username, email, password_hash, role, status)
     VALUES (?, ?, ?, ?, ?, 'admin', 'active')`,
    [generateUuid(), name, username, email, passwordHash]
  );
  console.log(`[DB] Bootstrapped initial admin user (${username}) from environment variables.`);
}

export async function connectDatabase() {
  if (dbConnected) {
    return { connected: true, dbName };
  }
  if (activeConnectPromise) {
    return activeConnectPromise;
  }

  activeConnectPromise = (async () => {
    const rawUrl = (env.tursoDatabaseUrl || '').trim();
    const hasRemoteUrl =
      Boolean(rawUrl) &&
      !rawUrl.includes('<') &&
      !rawUrl.includes('replace_with_');

    if (!hasRemoteUrl) {
      if (env.nodeEnv === 'production') {
        const msg =
          'TURSO_DATABASE_URL is not configured. Add Turso SQLite in Vercel Storage -> Create Database -> Turso.';
        console.error(`[DB] ${msg}`);
        dbConnected = false;
        lastError = msg;
        return { connected: false, reason: msg };
      }

      try {
        const { createClient } = await import('@libsql/client');
        const fileUrl = `file:${LOCAL_SQLITE_FILE.replace(/\\/g, '/')}`;
        dbClient = createClient({ url: fileUrl });
        activeEngine = 'Turso SQLite (Local Dev)';
        dbName = 'nitheesh_publications_local';

        await initializeSchema(dbClient);
        await importLocalSnapshotIfEmpty();
        await ensureDefaultCategories();
        await getOrCreateCeremonyRow();
        await ensureInitialAdminFromEnv();

        dbConnected = true;
        lastError = null;
        console.log(`[DB] Connected to local SQLite (${LOCAL_SQLITE_FILE})`);
        return { connected: true, dbName };
      } catch (error) {
        dbConnected = false;
        lastError = error.message;
        console.error('[DB] Local SQLite startup error:', error.message);
        return { connected: false, reason: error.message };
      }
    }

    if (!/^(libsql|https|wss):\/\//i.test(rawUrl)) {
      const detected = rawUrl.split(':')[0] || '(invalid)';
      const msg = `Invalid TURSO_DATABASE_URL format (got "${detected}..." instead of "libsql://..." or "https://...").`;
      dbConnected = false;
      lastError = msg;
      console.error(`[DB] ${msg}`);
      return { connected: false, reason: msg };
    }

    try {
      const { createClient } = await import('@libsql/client/web');
      dbClient = createClient({
        url: rawUrl,
        authToken: env.tursoAuthToken || undefined,
      });

      await dbClient.execute('SELECT 1');
      activeEngine = 'Turso SQLite';
      dbName = new URL(rawUrl.replace(/^libsql:/i, 'https:')).hostname || 'turso';

      await initializeSchema(dbClient);
      await ensureDefaultCategories();
      await getOrCreateCeremonyRow();
      await ensureInitialAdminFromEnv();

      dbConnected = true;
      lastError = null;
      console.log(`[DB] Connected to Turso Cloud SQLite (${dbName})`);
      return { connected: true, dbName };
    } catch (error) {
      dbConnected = false;
      lastError = error.message;
      console.error('[DB] Turso connection error:', error.message);
      return { connected: false, reason: error.message };
    }
  })();

  try {
    return await activeConnectPromise;
  } finally {
    activeConnectPromise = null;
  }
}

export async function disconnectDatabase() {
  if (dbClient && typeof dbClient.close === 'function') {
    dbClient.close();
  }
  dbClient = null;
  dbConnected = false;
  dbName = null;
}
