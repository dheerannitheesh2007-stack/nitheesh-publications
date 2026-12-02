import { getDatabaseStatus } from '../config/db.js';
import env from '../config/env.js';

export async function getHealth(req, res) {
  const dbStatus = getDatabaseStatus();

  res.status(200).json({
    success: true,
    service: 'NITHEESH PUBLICATIONS API',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    database: {
      engine: dbStatus.engine,
      connected: dbStatus.connected,
      state: dbStatus.state,
      name: dbStatus.name,
      ...(!dbStatus.connected && dbStatus.detail
        ? { detail: String(dbStatus.detail) }
        : {}),
    },
  });
}
