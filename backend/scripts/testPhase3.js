import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import bcrypt from 'bcryptjs';
import { generateUuid, query } from '../config/db.js';
import { setupTestSqlite } from './testDbHelper.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase3_test_jwt_secret_key';

const { default: app } = await import('../server.js');
const { setStorageClientForTests } = await import('../services/storageService.js');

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

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_PDF_EN_1 = Buffer.from('%PDF-1.4 English Edition v1');
const VALID_PDF_EN_2 = Buffer.from('%PDF-1.4 English Edition v2');
const VALID_PDF_TA_1 = Buffer.from('%PDF-1.4 Tamil Edition v1');
const VALID_PDF_TA_2 = Buffer.from('%PDF-1.4 Tamil Edition v2');
const FAKE_PDF = Buffer.from('NOT_A_REAL_PDF_CONTENT');

async function runPhase3Tests() {
  console.log('--- Phase 3 Admin Book, Category & Edition Tests (Turso / SQLite) ---');

  const destroyedAssets = [];
  let uploadCounter = 0;

  setStorageClientForTests({
    uploader: {
      upload_stream(options, callback) {
        const chunks = [];
        return new Writable({
          write(chunk, _enc, next) {
            chunks.push(chunk);
            next();
          },
          final(done) {
            uploadCounter += 1;
            const id = `${options.folder}/asset_${uploadCounter}`;
            callback(null, {
              public_id: id,
              secure_url: `https://res.cloudinary.test/${id}`,
              bytes: Buffer.concat(chunks).length,
            });
            done();
          },
        });
      },
      async destroy(publicId, opts) {
        destroyedAssets.push({ publicId, resourceType: opts?.resource_type });
        return { result: 'ok' };
      },
    },
  });

  const db = await setupTestSqlite();
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const adminPass = 'Admin@Phase3Test!';
    await query(
      `INSERT INTO users (id, name, username, email, password_hash, role, status)
       VALUES (?, ?, ?, ?, ?, 'admin', 'active')`,
      [generateUuid(), 'Nitheesh Yuvaraj', 'admin', 'nitheeshyuvaraj07@gmail.com', await bcrypt.hash(adminPass, 10)]
    );

    const loginRes = await fetch(`${baseUrl}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin', password: adminPass }),
    });
    assert.equal(loginRes.status, 200);
    const cookies = extractCookies(loginRes.headers.getSetCookie());
    const authHeaders = {
      Cookie: cookieHeader(cookies),
      'X-CSRF-Token': cookies.np_csrf,
    };

    const catListRes = await fetch(`${baseUrl}/admin/categories`, { headers: authHeaders });
    assert.equal(catListRes.status, 200);
    const catListBody = await catListRes.json();
    assert(catListBody.categories.length >= 9);

    const createCatRes = await fetch(`${baseUrl}/admin/categories`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Inspiring Biographies', description: 'Life stories' }),
    });
    assert.equal(createCatRes.status, 201);
    const createdCat = (await createCatRes.json()).category;
    console.log('✓ Category seeding and creation verified.');

    const badForm = new FormData();
    badForm.append('title', 'Invalid Upload Book');
    badForm.append('author', 'Tester');
    badForm.append('description', 'Testing file validation');
    badForm.append('category', 'Women Empowerment');
    badForm.append('englishPdf', new Blob([FAKE_PDF], { type: 'application/pdf' }), 'fake.pdf');

    const badUploadRes = await fetch(`${baseUrl}/admin/books`, {
      method: 'POST',
      headers: authHeaders,
      body: badForm,
    });
    assert.equal(badUploadRes.status, 400);
    console.log('✓ Invalid PDF signature rejected (400).');

    const bookForm = new FormData();
    bookForm.append('title', 'SHE IS HER OWN REVOLUTION');
    bookForm.append('author', 'Nitheesh Yuvaraj');
    bookForm.append('description', 'An inspiring work on strength, resilience, and empowerment.');
    bookForm.append('category', 'Women Empowerment');
    bookForm.append('status', 'published');
    bookForm.append('featured', 'true');
    bookForm.append('coverImage', new Blob([VALID_PNG], { type: 'image/png' }), 'cover.png');
    bookForm.append('englishPdf', new Blob([VALID_PDF_EN_1], { type: 'application/pdf' }), 'english.pdf');
    bookForm.append('tamilPdf', new Blob([VALID_PDF_TA_1], { type: 'application/pdf' }), 'tamil.pdf');

    const createBookRes = await fetch(`${baseUrl}/admin/books`, {
      method: 'POST',
      headers: authHeaders,
      body: bookForm,
    });
    assert.equal(createBookRes.status, 201);
    let book = (await createBookRes.json()).book;
    assert.equal(book.editions.length, 2);
    const originalEngPublicId = book.editions.find((e) => e.language === 'English').publicId;
    const originalTamPublicId = book.editions.find((e) => e.language === 'Tamil').publicId;
    console.log('✓ Book created with cover, English PDF, and Tamil PDF.');

    const replaceEngForm = new FormData();
    replaceEngForm.append('language', 'English');
    replaceEngForm.append('pdf', new Blob([VALID_PDF_EN_2], { type: 'application/pdf' }), 'english-v2.pdf');

    const replaceEngRes = await fetch(`${baseUrl}/admin/books/${book._id}/editions`, {
      method: 'POST',
      headers: authHeaders,
      body: replaceEngForm,
    });
    assert.equal(replaceEngRes.status, 200);
    book = (await replaceEngRes.json()).book;
    const newEng = book.editions.find((e) => e.language === 'English');
    const unchangedTam = book.editions.find((e) => e.language === 'Tamil');
    assert.notEqual(newEng.publicId, originalEngPublicId);
    assert.equal(unchangedTam.publicId, originalTamPublicId);
    assert(destroyedAssets.some((d) => d.publicId === originalEngPublicId));
    assert(!destroyedAssets.some((d) => d.publicId === originalTamPublicId));
    console.log('✓ Replaced English PDF independently; Tamil PDF preserved.');

    const replaceTamForm = new FormData();
    replaceTamForm.append('language', 'Tamil');
    replaceTamForm.append('pdf', new Blob([VALID_PDF_TA_2], { type: 'application/pdf' }), 'tamil-v2.pdf');

    const replaceTamRes = await fetch(`${baseUrl}/admin/books/${book._id}/editions`, {
      method: 'POST',
      headers: authHeaders,
      body: replaceTamForm,
    });
    assert.equal(replaceTamRes.status, 200);
    book = (await replaceTamRes.json()).book;
    assert.equal(book.editions.find((e) => e.language === 'English').publicId, newEng.publicId);
    const newTam = book.editions.find((e) => e.language === 'Tamil');
    assert.notEqual(newTam.publicId, originalTamPublicId);
    console.log('✓ Replaced Tamil PDF independently; English PDF preserved.');

    const removeEngRes = await fetch(`${baseUrl}/admin/books/${book._id}/editions/English`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(removeEngRes.status, 200);
    book = (await removeEngRes.json()).book;
    assert.equal(book.editions.length, 1);
    assert.equal(book.editions[0].language, 'Tamil');
    assert.equal(book.editions[0].publicId, newTam.publicId);
    console.log('✓ Removed English PDF independently; Tamil PDF remained intact.');

    const updateRes = await fetch(`${baseUrl}/admin/books/${book._id}`, {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: createdCat.name,
        status: 'draft',
      }),
    });
    assert.equal(updateRes.status, 200);
    const updatedBook = (await updateRes.json()).book;
    assert.equal(updatedBook.status, 'draft');
    assert.equal(updatedBook.category, createdCat.name);

    const blockedCatDel = await fetch(`${baseUrl}/admin/categories/${createdCat._id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(blockedCatDel.status, 400);
    console.log('✓ Book update & category delete guard verified.');

    const delBookRes = await fetch(`${baseUrl}/admin/books/${book._id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delBookRes.status, 200);
    assert(destroyedAssets.some((d) => d.publicId === newTam.publicId));
    assert(destroyedAssets.some((d) => d.publicId === book.coverImage.publicId));
    const remaining = await query('SELECT COUNT(*) AS cnt FROM books WHERE id = ?', [book._id]);
    assert.equal(Number(remaining.rows[0].cnt), 0);
    console.log('✓ Book deletion & Cloudinary asset cleanup verified.');
  } finally {
    setStorageClientForTests(null);
    await new Promise((resolve) => server.close(resolve));
    await db.cleanup();
  }
}

runPhase3Tests().catch((err) => {
  console.error('Phase 3 test failed:', err);
  process.exit(1);
});
