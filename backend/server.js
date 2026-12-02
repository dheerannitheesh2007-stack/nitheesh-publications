import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import env from './config/env.js';
import { connectDatabase, getDatabaseStatus } from './config/db.js';
import healthRoutes from './routes/healthRoutes.js';
import authRoutes from './routes/authRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import bookRoutes from './routes/bookRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import readerRoutes from './routes/readerRoutes.js';
import { enquiryRouter, publicRouter } from './routes/publicRoutes.js';
import { verifyCsrf } from './middleware/authMiddleware.js';
import { notFoundHandler, errorHandler } from './middleware/errorMiddleware.js';
import { LOCAL_UPLOADS_ROOT } from './services/storageService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const frontendDistPath = path.resolve(__dirname, '../frontend/dist');
const frontendIndexPath = path.join(frontendDistPath, 'index.html');
const shouldServeFrontend =
  process.env.SERVE_FRONTEND !== 'false' && fs.existsSync(frontendIndexPath);

const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
        mediaSrc: ["'self'", 'blob:', 'data:'],
        connectSrc: ["'self'"],
      },
    },
  })
);

const allowedOrigins = [
  ...env.clientUrl
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
  process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : '',
  process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : '',
].filter(Boolean);

const VERCEL_PROJECT_ORIGIN_REGEX = /^https:\/\/nitheesh-publications(-[a-z0-9-]+)?\.vercel\.app$/i;

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        allowedOrigins.includes(origin) ||
        VERCEL_PROJECT_ORIGIN_REGEX.test(origin)
      ) {
        return callback(null, true);
      }
      const err = new Error('Origin not allowed by CORS');
      err.statusCode = 403;
      return callback(err);
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use(
  '/uploads/covers',
  express.static(path.join(LOCAL_UPLOADS_ROOT, 'covers'), {
    maxAge: '7d',
    etag: true,
  })
);
app.use(
  '/uploads/ceremony',
  express.static(path.join(LOCAL_UPLOADS_ROOT, 'ceremony'), {
    maxAge: '7d',
    etag: true,
  }),
  express.static(path.resolve(__dirname, 'assets/ceremony'), {
    maxAge: '7d',
    etag: true,
  })
);
app.use(
  '/uploads/promo',
  express.static(path.join(LOCAL_UPLOADS_ROOT, 'promo'), {
    maxAge: '7d',
    etag: true,
  }),
  express.static(path.resolve(__dirname, 'assets/promo'), {
    maxAge: '7d',
    etag: true,
  })
);

if (env.nodeEnv !== 'test') {
  app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));
}

app.get('/api', (req, res) => {
  res.json({
    success: true,
    name: 'NITHEESH PUBLICATIONS API',
    tagline: 'Knowledge Through Words, Inspiration Through Books',
    healthCheck: '/api/health',
  });
});

app.use('/api', async (req, res, next) => {
  if (env.nodeEnv !== 'test' && !getDatabaseStatus().connected) {
    const result = await connectDatabase();
    if (!result.connected && req.path !== '/health') {
      return res.status(503).json({
        success: false,
        message: 'Database is not connected yet. Please add Turso SQLite in Vercel Storage.',
      });
    }
  }
  return next();
});
app.use('/api/health', healthRoutes);
app.use('/api', verifyCsrf);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/books', bookRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/reader', readerRoutes);
app.use('/api/public', publicRouter);
app.use('/api/enquiries', enquiryRouter);
app.use('/api/*', notFoundHandler);

if (shouldServeFrontend) {
  app.use(express.static(frontendDistPath));
  app.get('*', (req, res) => {
    res.sendFile(frontendIndexPath);
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      success: true,
      name: 'NITHEESH PUBLICATIONS API',
      tagline: 'Knowledge Through Words, Inspiration Through Books',
      healthCheck: '/api/health',
    });
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

export async function startServer() {
  if (env.nodeEnv === 'production' && (!env.jwtSecret || env.jwtSecret.length < 32)) {
    console.error('[Security] Fatal: JWT_SECRET must be at least 32 characters in production.');
    process.exit(1);
  }
  await connectDatabase();
  return app.listen(env.port, () => {
    console.log(
      `[Server] NITHEESH PUBLICATIONS running at http://localhost:${env.port} (${env.nodeEnv})`
    );
  });
}

if (process.argv[1] && process.argv[1].endsWith('server.js')) {
  startServer();
}

export default app;
