import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

function normalizeEnvValue(raw = '', prefix = '') {
  let out = String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  if (prefix) {
    out = out.replace(new RegExp(`^${prefix}=`, 'i'), '').trim();
  }
  return out;
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  tursoDatabaseUrl: normalizeEnvValue(
    process.env.TURSO_DATABASE_URL ||
      process.env.LIBSQL_DATABASE_URL ||
      process.env.LIBSQL_URL ||
      '',
    'TURSO_DATABASE_URL'
  ),
  tursoAuthToken: normalizeEnvValue(
    process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN || '',
    'TURSO_AUTH_TOKEN'
  ),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  adminJwtExpiresIn: process.env.ADMIN_JWT_EXPIRES_IN || '1d',
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
};

export default env;
