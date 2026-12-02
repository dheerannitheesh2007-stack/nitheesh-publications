import bcrypt from 'bcryptjs';
import readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import {
  connectDatabase,
  disconnectDatabase,
  generateUuid,
  nowIso,
  query,
} from '../config/db.js';

const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*(),.?":{}|<>_\-\\[\]/~`+=;]).{8,72}$/;

async function promptForMissingFields() {
  const rl = readline.createInterface({ input, output });
  try {
    const name =
      process.env.ADMIN_SEED_NAME || (await rl.question('Admin Full Name: '));
    const username =
      process.env.ADMIN_SEED_USERNAME || (await rl.question('Admin Username: '));
    const email =
      process.env.ADMIN_SEED_EMAIL || (await rl.question('Admin Email: '));
    const password =
      process.env.ADMIN_SEED_PASSWORD || (await rl.question('Admin Password: '));
    return { name, username, email, password };
  } finally {
    rl.close();
  }
}

async function seedAdmin() {
  const shouldUpdate = process.argv.includes('--update');
  const dbResult = await connectDatabase();
  if (!dbResult.connected) {
    console.error(
      'Cannot seed admin: Turso / SQLite is not connected. Set TURSO_DATABASE_URL in backend/.env.'
    );
    process.exit(1);
  }

  try {
    const existing = await query(
      `SELECT id, username, email FROM users WHERE role = 'admin' LIMIT 1`
    );
    if (existing.rows[0] && !shouldUpdate) {
      console.log(
        `Admin account already exists (${existing.rows[0].email || existing.rows[0].username}). Skipping seed.`
      );
      return;
    }

    const { name, username, email, password } = await promptForMissingFields();
    const cleanPassword = (password || '').trim();

    if (!name?.trim() || !username?.trim() || !email?.trim() || !cleanPassword) {
      console.error('All fields (name, username, email, password) are required.');
      process.exit(1);
    }

    if (!STRONG_PASSWORD_REGEX.test(cleanPassword) || cleanPassword.includes('replace_with_')) {
      console.error(
        'Password must be 8–72 characters with uppercase, lowercase, number, and special character (and not a placeholder).'
      );
      process.exit(1);
    }

    const passwordHash = await bcrypt.hash(cleanPassword, 12);
    const ts = nowIso();

    if (existing.rows[0] && shouldUpdate) {
      const { rows } = await query(
        `UPDATE users
         SET name = ?, username = ?, email = ?, password_hash = ?, updated_at = ?
         WHERE id = ?
         RETURNING username, email`,
        [
          name.trim(),
          username.trim().toLowerCase(),
          email.trim().toLowerCase(),
          passwordHash,
          ts,
          existing.rows[0].id,
        ]
      );
      console.log(
        `✓ Admin credentials updated successfully: ${rows[0].username} (${rows[0].email})`
      );
      return;
    }

    const { rows } = await query(
      `INSERT INTO users (id, name, username, email, password_hash, role, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'admin', 'active', ?, ?)
       RETURNING username, email`,
      [
        generateUuid(),
        name.trim(),
        username.trim().toLowerCase(),
        email.trim().toLowerCase(),
        passwordHash,
        ts,
        ts,
      ]
    );

    console.log(
      `✓ Initial admin created successfully: ${rows[0].username} (${rows[0].email})`
    );
  } finally {
    await disconnectDatabase();
  }
}

seedAdmin().catch((err) => {
  console.error('Admin seed failed:', err);
  process.exit(1);
});
