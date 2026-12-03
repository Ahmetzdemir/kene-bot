/**
 * Squad Türk Keneşi — Uzaktan Web Yönetim Paneli HTTP sunucusu.
 */
import type http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import type { Client } from 'discord.js';
import express from 'express';
import helmet from 'helmet';
import { createLogger } from '../utils/logger';
import { errorHandler } from './controllers/panelController';
import { getPanelPassword } from './middleware/auth';
import { createApiRoutes } from './routes/apiRoutes';
import { createAuthRoutes } from './routes/authRoutes';

const log = createLogger('web');

export function createWebApp(client: Client): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Güvenlik başlıkları (XSS, clickjacking, MIME sniffing, CSP)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://cdn.discordapp.com', 'https://media.discordapp.net'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Sıkı CORS: yalnızca PANEL_ORIGIN tanımlıysa izin verilir (wildcard * ASLA yok)
  const allowedOrigin = process.env.PANEL_ORIGIN?.trim();
  if (allowedOrigin) {
    app.use((req, res, next) => {
      if (req.headers.origin === allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token, X-Requested-With');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      }
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
      next();
    });
  }

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  // Sağlık kontrolü (kimliksiz)
  app.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      data: { status: 'ok', botReady: client.isReady(), guilds: client.guilds.cache.size },
    });
  });

  app.use('/api/auth', createAuthRoutes());
  app.use('/api', createApiRoutes(client));

  // Statik yönetim paneli arayüzü
  const publicDir = path.resolve(process.cwd(), 'public', 'panel');
  app.use(express.static(publicDir, { index: 'index.html' }));

  // SPA fallback (yalnızca /api dışındaki GET istekleri)
  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use(errorHandler);
  return app;
}

export function startWebPanel(client: Client): http.Server | null {
  if (process.env.PANEL_ENABLED === 'false') {
    log.info('PANEL_ENABLED=false olduğu için web yönetim paneli başlatılmadı.');
    return null;
  }

  // Açılışta şifre kontrolü (yoksa loga tek kullanımlık şifre yazar)
  getPanelPassword();

  const port = Number(process.env.PANEL_PORT ?? 3847);
  const host = process.env.PANEL_HOST?.trim() || '0.0.0.0';
  const app = createWebApp(client);

  const server = app.listen(port, host, () => {
    log.info(`Web Yönetim Paneli hazır: http://localhost:${port} (dinleme: ${host}:${port})`);
  });

  server.on('error', (err) => {
    log.error('Web Yönetim Paneli başlatılamadı', err);
  });

  return server;
}
