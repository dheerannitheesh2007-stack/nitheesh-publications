import assert from 'node:assert/strict';
import { generateUuid, query } from '../config/db.js';
import { ensureDefaultCategories } from '../services/categorySeedService.js';
import { setupTestSqlite } from './testDbHelper.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase4_test_jwt_secret';

const { default: app } = await import('../server.js');

async function runPhase4Tests() {
  console.log('--- Phase 4 Public Reader Website API Verification (Turso / SQLite) ---');
  const db = await setupTestSqlite();
  await ensureDefaultCategories();

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const pubId = generateUuid();
    const pubRes = await query(
      `INSERT INTO books (id, title, slug, author, description, category, status, featured, download_count, average_rating, review_count)
       VALUES (?, ?, ?, ?, ?, ?, 'published', 1, 25, 4.8, 5)
       RETURNING *`,
      [
        pubId,
        'SHE IS HER OWN REVOLUTION',
        'she-is-her-own-revolution',
        'Nitheesh Yuvaraj',
        'Empowering stories and ideas.',
        'Women Empowerment',
      ]
    );
    const pubBook = pubRes.rows[0];

    await query(
      `INSERT INTO book_editions (id, book_id, language, file_url, public_id, file_size, file_format)
       VALUES (?, ?, 'English', 'https://private.cloudinary.test/secret-english.pdf', 'secret/english', 102400, 'pdf')`,
      [generateUuid(), pubBook.id]
    );

    const draftBookId = generateUuid();
    await query(
      `INSERT INTO books (id, title, slug, author, description, category, status, featured)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', 1)`,
      [draftBookId, 'Hidden Draft Work', 'hidden-draft-work', 'Author Two', 'Should not appear publicly.', 'Education']
    );

    await query(
      `INSERT INTO users (id, name, mobile, district, state, password_hash, role)
       VALUES (?, ?, ?, ?, ?, 'hash', 'reader')`,
      [generateUuid(), 'Reader One', '9876501234', 'Chennai', 'Tamil Nadu']
    );

    const listRes = await fetch(`${baseUrl}/books?language=English&sort=most_downloaded`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.books.length, 1);
    assert.equal(listBody.books[0].title, 'SHE IS HER OWN REVOLUTION');
    assert.equal(listBody.books[0].editions[0].fileUrl, undefined);
    assert.equal(listBody.books[0].editions[0].publicId, undefined);
    console.log('✓ Public book listing filters unpublished books and protects storage URLs.');

    const draftRes = await fetch(`${baseUrl}/books/${draftBookId}`);
    assert.equal(draftRes.status, 404);
    const pubDetailRes = await fetch(`${baseUrl}/books/${pubBook.slug}`);
    assert.equal(pubDetailRes.status, 200);
    console.log('✓ Draft book blocked (404) & published book detail resolved by slug (200).');

    const hbRes = await fetch(`${baseUrl}/public/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'visitor-session-12345' }),
    });
    assert.equal(hbRes.status, 200);
    assert.equal((await hbRes.json()).activeVisitors, 1);

    const statsRes = await fetch(`${baseUrl}/public/stats`);
    assert.equal(statsRes.status, 200);
    const statsBody = await statsRes.json();
    assert.equal(statsBody.stats.totalPublishedBooks, 1);
    assert.equal(statsBody.stats.totalRegisteredReaders, 1);
    assert.equal(statsBody.stats.activeVisitors, 1);
    console.log('✓ Active visitor heartbeat and real SQLite stats verified.');

    const badEnq = await fetch(`${baseUrl}/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'A', mobile: '123', email: 'bad', subject: 'Hi', message: 'short' }),
    });
    assert.equal(badEnq.status, 400);

    const goodEnq = await fetch(`${baseUrl}/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Arjun Kumar',
        mobile: '9876543211',
        email: 'arjun@example.com',
        subject: 'Bulk college order',
        message: 'We would like to request 50 copies in Tamil and English.',
      }),
    });
    assert.equal(goodEnq.status, 201);
    const enqCount = await query('SELECT COUNT(*) AS cnt FROM enquiries');
    assert.equal(Number(enqCount.rows[0].cnt), 1);
    console.log('✓ Contact enquiry validation and persistence verified.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.cleanup();
  }
}

runPhase4Tests().catch((err) => {
  console.error('Phase 4 test failed:', err);
  process.exit(1);
});
