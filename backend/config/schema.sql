CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mobile TEXT UNIQUE,
  username TEXT UNIQUE,
  email TEXT UNIQUE,
  district TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('reader', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_users_role_status ON users (role, status);
CREATE INDEX IF NOT EXISTS idx_users_location ON users (district, state);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users (created_at DESC);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  author TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  cover_image_url TEXT NOT NULL DEFAULT '',
  cover_image_public_id TEXT NOT NULL DEFAULT '',
  publication_date TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'unpublished')),
  featured INTEGER NOT NULL DEFAULT 0,
  download_count INTEGER NOT NULL DEFAULT 0,
  like_count INTEGER NOT NULL DEFAULT 0,
  average_rating REAL NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_books_status_featured ON books (status, featured, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_books_status_category ON books (status, category);
CREATE INDEX IF NOT EXISTS idx_books_status_downloads ON books (status, download_count DESC);
CREATE INDEX IF NOT EXISTS idx_books_status_rating ON books (status, average_rating DESC);

CREATE TABLE IF NOT EXISTS book_editions (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  language TEXT NOT NULL CHECK (language IN ('English', 'Tamil')),
  file_url TEXT NOT NULL,
  public_id TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  file_format TEXT NOT NULL DEFAULT 'pdf',
  original_name TEXT NOT NULL DEFAULT '',
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (book_id, language)
);

CREATE INDEX IF NOT EXISTS idx_book_editions_language ON book_editions (language);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  reader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (book_id, reader_id)
);

CREATE INDEX IF NOT EXISTS idx_reviews_book_status ON reviews (book_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_reader ON reviews (reader_id, created_at DESC);

CREATE TABLE IF NOT EXISTS likes (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  reader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (book_id, reader_id)
);

CREATE INDEX IF NOT EXISTS idx_likes_reader ON likes (reader_id, created_at DESC);

CREATE TABLE IF NOT EXISTS downloads (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  reader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  language TEXT NOT NULL CHECK (language IN ('English', 'Tamil')),
  downloaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_downloads_book ON downloads (book_id, downloaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_downloads_reader ON downloads (reader_id, downloaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_downloads_time ON downloads (downloaded_at DESC);

CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries (status, created_at DESC);

CREATE TABLE IF NOT EXISTS active_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  last_active_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_active_sessions_last_active ON active_sessions (last_active_at);

CREATE TABLE IF NOT EXISTS launch_ceremony (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  event_title TEXT NOT NULL DEFAULT 'Grand First Book Launching Inauguration',
  ceremony_note TEXT NOT NULL DEFAULT 'We are happy to announce that Mrs. Kirthika Shivkumar is going to launch our first book.',
  chief_guest_name TEXT NOT NULL DEFAULT 'Mrs. Kirthika Shivkumar',
  chief_guest_title TEXT NOT NULL DEFAULT 'Managing Director, Arram charity Trust',
  chief_guest_photo_url TEXT NOT NULL DEFAULT '/uploads/ceremony/default-guest.jpeg',
  chief_guest_photo_public_id TEXT NOT NULL DEFAULT '',
  launch_date_time TEXT NOT NULL DEFAULT '2026-12-25T09:00:00+05:30',
  book_id TEXT REFERENCES books(id) ON DELETE SET NULL,
  ribbon_cut INTEGER NOT NULL DEFAULT 0,
  ribbon_cut_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
