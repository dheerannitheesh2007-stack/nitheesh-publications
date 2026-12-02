import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { generateUuid, query } from '../config/db.js';
import { setupTestSqlite } from './testDbHelper.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase5_test_jwt_secret';

const { default: app } = await import('../server.js');

function extractCookies(setCookieHeaders = []) {
  const map = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(';');
    const eqIndex = pair.indexOf('=');
    if (eqIndex > 0) {
      map[pair.slice(0, eqIndex).trim()] = pair.slice(eqIndex + 1).trim();
    }
  }
  return map;
}

function cookieHeader(map) {
  return Object.entries(map)
    .filter(([, val]) => val !== '')
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function loginAsReader(baseUrl, mobile, password) {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mobile, password }),
  });
  assert.equal(res.status, 200);
  const cookies = extractCookies(res.headers.getSetCookie());
  return {
    Cookie: cookieHeader(cookies),
    'X-CSRF-Token': cookies.np_csrf,
  };
}

async function runPhase5Tests() {
  console.log('--- Phase 5 Reader Features Verification (Turso / SQLite) ---');
  const db = await setupTestSqlite();

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const pwdHash = await bcrypt.hash('Reader@123!', 10);
    await query(
      `INSERT INTO users (id, name, mobile, district, state, password_hash, role)
       VALUES (?, ?, ?, ?, ?, ?, 'reader'), (?, ?, ?, ?, ?, ?, 'reader')`,
      [generateUuid(), 'Reader One', '9876543210', 'Madurai', 'Tamil Nadu', pwdHash, generateUuid(), 'Reader Two', '9876543211', 'Salem', 'Tamil Nadu', pwdHash]
    );

    const bookId = generateUuid();
    await query(
      `INSERT INTO books (id, title, slug, author, description, category, status)
       VALUES (?, ?, ?, ?, ?, ?, 'published')`,
      [bookId, 'SHE IS HER OWN REVOLUTION', 'she-is-her-own-revolution', 'Nitheesh Yuvaraj', 'Empowering book.', 'Women Empowerment']
    );
    await query(
      `INSERT INTO book_editions (id, book_id, language, file_url, public_id, file_size, file_format)
       VALUES (?, ?, 'English', 'https://res.cloudinary.test/en.pdf', 'en_pub', 55000, 'pdf')`,
      [generateUuid(), bookId]
    );

    const draftBookId = generateUuid();
    await query(
      `INSERT INTO books (id, title, slug, author, description, category, status)
       VALUES (?, 'Unpublished Draft', 'unpublished-draft', 'Author', 'Draft.', 'Education', 'draft')`,
      [draftBookId]
    );
    await query(
      `INSERT INTO book_editions (id, book_id, language, file_url, public_id, file_size, file_format)
       VALUES (?, ?, 'English', 'https://res.cloudinary.test/draft.pdf', 'draft_pub', 1000, 'pdf')`,
      [generateUuid(), draftBookId]
    );

    const unauthDl = await fetch(`${baseUrl}/books/${bookId}/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'English' }),
    });
    assert.equal(unauthDl.status, 401);
    console.log('✓ Unauthorized download blocked (401).');

    const r1Headers = await loginAsReader(baseUrl, '9876543210', 'Reader@123!');
    const r2Headers = await loginAsReader(baseUrl, '9876543211', 'Reader@123!');

    const draftDl = await fetch(`${baseUrl}/books/${draftBookId}/download`, {
      method: 'POST',
      headers: { ...r1Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'English' }),
    });
    assert.equal(draftDl.status, 404);

    const missingLangDl = await fetch(`${baseUrl}/books/${bookId}/download`, {
      method: 'POST',
      headers: { ...r1Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'Tamil' }),
    });
    assert.equal(missingLangDl.status, 404);
    console.log('✓ Unpublished book & missing edition download blocked (404).');

    const okDl = await fetch(`${baseUrl}/books/${bookId}/download`, {
      method: 'POST',
      headers: { ...r1Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'English' }),
    });
    assert.equal(okDl.status, 200);
    const dlBody = await okDl.json();
    assert.equal(dlBody.downloadCount, 1);
    assert(dlBody.downloadPath.includes('token='));

    const stolenDl = await fetch(`http://127.0.0.1:${port}${dlBody.downloadPath}`, {
      headers: r2Headers,
    });
    assert.equal(stolenDl.status, 403);
    console.log('✓ Valid download logged & cross-reader token theft blocked (403).');

    await fetch(`${baseUrl}/books/${bookId}/like`, { method: 'POST', headers: r1Headers });
    const likeDup = await fetch(`${baseUrl}/books/${bookId}/like`, {
      method: 'POST',
      headers: r1Headers,
    });
    assert.equal((await likeDup.json()).likeCount, 1);

    const unlikeRes = await fetch(`${baseUrl}/books/${bookId}/like`, {
      method: 'DELETE',
      headers: r1Headers,
    });
    assert.equal((await unlikeRes.json()).likeCount, 0);
    await fetch(`${baseUrl}/books/${bookId}/like`, { method: 'POST', headers: r1Headers });
    console.log('✓ Likes & unlikes verified without duplicates.');

    const rev1Res = await fetch(`${baseUrl}/books/${bookId}/reviews`, {
      method: 'POST',
      headers: { ...r1Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 5, reviewText: 'Inspiring and insightful read!' }),
    });
    assert.equal(rev1Res.status, 201);
    const rev1 = await rev1Res.json();
    assert.equal(rev1.averageRating, 5);
    assert.equal(rev1.reviewCount, 1);

    const revDup = await fetch(`${baseUrl}/books/${bookId}/reviews`, {
      method: 'POST',
      headers: { ...r1Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 4, reviewText: 'Second review attempt' }),
    });
    assert.equal(revDup.status, 409);

    const hijackRev = await fetch(`${baseUrl}/reviews/${rev1.review._id}`, {
      method: 'PUT',
      headers: { ...r2Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 1, reviewText: 'Hijack attempt' }),
    });
    assert.equal(hijackRev.status, 403);

    await fetch(`${baseUrl}/reviews/${rev1.review._id}`, {
      method: 'PUT',
      headers: { ...r1Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 4, reviewText: 'Updated thoughtful review.' }),
    });
    const rev2Res = await fetch(`${baseUrl}/books/${bookId}/reviews`, {
      method: 'POST',
      headers: { ...r2Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 2, reviewText: 'Not my preferred style.' }),
    });
    const rev2 = await rev2Res.json();
    assert.equal(rev2.averageRating, 3);
    assert.equal(rev2.reviewCount, 2);

    const delRev2 = await fetch(`${baseUrl}/reviews/${rev2.review._id}`, {
      method: 'DELETE',
      headers: r2Headers,
    });
    assert.equal((await delRev2.json()).averageRating, 4);
    console.log('✓ Ratings, reviews, ownership checks, and average calculation verified.');

    const profRes = await fetch(`${baseUrl}/reader/profile`, {
      method: 'PUT',
      headers: { ...r1Headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Reader One Updated',
        district: 'Trichy',
        state: 'Tamil Nadu',
        role: 'admin',
      }),
    });
    assert.equal(profRes.status, 200);
    const profBody = await profRes.json();
    assert.equal(profBody.user.name, 'Reader One Updated');
    assert.equal(profBody.user.role, 'reader');

    const [dlHist, myRevs, myLikes] = await Promise.all([
      fetch(`${baseUrl}/reader/downloads`, { headers: r1Headers }).then((r) => r.json()),
      fetch(`${baseUrl}/reader/reviews`, { headers: r1Headers }).then((r) => r.json()),
      fetch(`${baseUrl}/reader/likes`, { headers: r1Headers }).then((r) => r.json()),
    ]);
    assert.equal(dlHist.downloads.length, 1);
    assert.equal(myRevs.reviews.length, 1);
    assert.equal(myLikes.likes.length, 1);
    console.log('✓ Reader dashboard (profile, downloads, reviews, likes) verified.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.cleanup();
  }
}

runPhase5Tests().catch((err) => {
  console.error('Phase 5 test failed:', err);
  process.exit(1);
});
