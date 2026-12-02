# NITHEESH PUBLICATIONS

**Tagline:** Knowledge Through Words, Inspiration Through Books  
**Owner:** Nitheesh Yuvaraj  
**Contact Mobile:** 9344828072  
**Contact Email:** nitheeshyuvaraj07@gmail.com

A full-stack online book publishing platform featuring a public reader website, bilingual independent English & Tamil PDF editions, secure reader accounts, likes, ratings & reviews, download tracking, live visitor presence, and a secure administrator dashboard.

---

## Technology Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, React Router, Axios, Lucide React
- **Backend:** Node.js, Express.js, JWT (HTTP-only cookies + double-submit CSRF), bcryptjs, express-rate-limit, express-validator, Multer
- **Database:** Turso Cloud SQLite (`@libsql/client`, schema in [schema.sql](file:///e:/book/backend/config/schema.sql))
- **Cloud Storage:** Cloudinary (Book cover images + independent English & Tamil PDF editions)
- **Hosting Targets:** Vercel (`Services` deploying both Frontend & Backend) + Turso SQLite

---

## Local Installation & Running

### 1. Configure Backend (`backend/.env`)
```bash
cd backend
cp .env.example .env
```
Fill in:
- `TURSO_DATABASE_URL` & `TURSO_AUTH_TOKEN` — Optional locally (leave blank to use `backend/local.db` SQLite automatically; Vercel **Storage -> Turso** injects both automatically in production)
- `JWT_SECRET` — Strong random secret (64+ characters recommended)
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- `CLIENT_URL=http://localhost:5173`

Install & run (schema tables & default categories are automatically initialized on startup):
```bash
npm install
npm run dev
```

### 2. Create Initial Admin Account (One-Time Secure Seed)
Never hardcode admin passwords in source files. Run:
```bash
cd backend
npm run seed:admin
```
You can supply `ADMIN_SEED_NAME`, `ADMIN_SEED_USERNAME`, `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD` in `backend/.env` or enter them interactively when prompted.

### 3. Configure & Run Frontend (`frontend/.env`)
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```
Open `http://localhost:5173` for the public website and `http://localhost:5173/admin/login` for the admin portal.

### 4. Run Automated Verification Suites
```bash
cd backend
npm run test:all
```
```bash
cd frontend
npm run build
```

---

## Production Deployment Guide (Vercel + Turso Cloud SQLite + Cloudinary)

### 1. Import Project on Vercel (`Services`)
1. Import this repository on Vercel keeping Root Directory `./` and Preset `Services` (configured via root [vercel.json](file:///e:/book/vercel.json)).
2. Under **Storage -> Create Database -> Turso**, create & connect a free Turso database — Vercel injects `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` automatically.
3. Add `NODE_ENV=production`, `JWT_SECRET` (32+ chars), `ADMIN_SEED_*`, and `CLOUDINARY_*` environment variables, then Redeploy.

### 2. Cloudinary
1. Create a Cloudinary account and note `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.

### 3. Verify Health & Admin Login
1. Open `GET https://<your-vercel-url>/api/health` and confirm `"database":{"engine":"Turso SQLite","connected":true}`.
2. Open `/admin/login` and sign in using your `ADMIN_SEED_USERNAME` / `ADMIN_SEED_EMAIL` and `ADMIN_SEED_PASSWORD`.

### 4. Frontend on Vercel
1. Import the repository on Vercel with Root Directory `frontend` (`frontend/vercel.json` handles SPA routing).
2. Set `VITE_API_URL=https://<your-render-url>/api`.
3. Ensure `CLIENT_URL` on Render matches your exact Vercel URL (`https://...`) so CORS and cross-site secure HTTP-only cookies work smoothly.
