/**
 * Vercel Serverless Express uygulaması (sıfır SQLite / sıfır Gateway bağımlılığı).
 * Tüm işlemleri doğrudan Discord REST API v10 üzerinden yürütür.
 */
import cookieParser from 'cookie-parser';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { ZodError, type ZodTypeAny } from 'zod';
import {
  clearFailedLogins,
  clearSessionCookies,
  issueSession,
  loginRateLimiter,
  recordFailedLogin,
  REFRESH_COOKIE,
  requireAuth,
  requireCsrf,
  verifyPassword,
  verifyToken,
} from './middleware/auth';
import { discordRestService, RestPanelError, type UploadedFile } from './services/discordRestService';
import {
  createBanSchema,
  editMessageSchema,
  loginSchema,
  memberRoleSchema,
  sendMessageSchema,
  updateCharterSchema,
  updatePrinciplesSchema,
  updateRoleSchema,
} from './validators/panelSchemas';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4.5 * 1024 * 1024, files: 2 },
});

const mediaFields = upload.fields([
  { name: 'image', maxCount: 1 },
  { name: 'video', maxCount: 1 },
]);

function ok(res: Response, data: unknown, status = 200): void {
  res.status(status).json({ success: true, data });
}

function parse<T>(schema: ZodTypeAny, raw: unknown): T {
  return schema.parse(raw) as T;
}

function paramStr(req: Request, key: string): string {
  const raw = req.params[key];
  return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
}

function extractUploads(req: Request): { image?: UploadedFile; video?: UploadedFile } {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  return { image: files?.image?.[0], video: files?.video?.[0] };
}

function wrap(fn: (req: Request, res: Response) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

export function createVercelApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false, // Statik CSP başlıkları vercel.json üzerinden uygulanır
      crossOriginEmbedderPolicy: false,
    }),
  );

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

  app.get(
    '/api/health',
    wrap(async (_req, res) => ok(res, await discordRestService.health())),
  );

  /* Auth rotaları -------------------------------------------------- */
  const authRouter = Router();
  authRouter.post(
    '/login',
    loginRateLimiter,
    wrap((req, res) => {
      const { password } = parse<{ password: string }>(loginSchema, req.body);
      if (!verifyPassword(password)) {
        recordFailedLogin(req);
        throw new RestPanelError(401, 'Panel şifresi hatalı.');
      }
      clearFailedLogins(req);
      ok(res, issueSession(req, res));
    }),
  );
  authRouter.post(
    '/refresh',
    wrap((req, res) => {
      const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
      if (!raw || !verifyToken(raw, 'refresh')) {
        clearSessionCookies(req, res);
        throw new RestPanelError(401, 'Oturum yenilenemedi; lütfen tekrar giriş yapın.');
      }
      ok(res, issueSession(req, res));
    }),
  );
  authRouter.post(
    '/logout',
    requireCsrf,
    wrap((req, res) => {
      clearSessionCookies(req, res);
      ok(res, { loggedOut: true });
    }),
  );
  app.use('/api/auth', authRouter);

  /* Korumalı REST API rotaları ------------------------------------- */
  const api = Router();
  api.use(requireAuth, requireCsrf);

  api.get('/guilds', wrap(async (_req, res) => ok(res, await discordRestService.listGuilds())));
  api.get('/guilds/:guildId/overview', wrap(async (req, res) => ok(res, await discordRestService.getOverview(paramStr(req, 'guildId')))));
  api.get('/guilds/:guildId/channels', wrap(async (req, res) => ok(res, await discordRestService.listTextChannels(paramStr(req, 'guildId')))));
  api.get(
    '/guilds/:guildId/channels/:channelId/messages',
    wrap(async (req, res) => ok(res, await discordRestService.listBotMessages(paramStr(req, 'guildId'), paramStr(req, 'channelId')))),
  );
  api.post(
    '/guilds/:guildId/messages',
    mediaFields,
    wrap(async (req, res) => {
      const input = parse<Parameters<typeof discordRestService.sendMessage>[1]>(sendMessageSchema, req.body);
      ok(res, await discordRestService.sendMessage(paramStr(req, 'guildId'), input, extractUploads(req)), 201);
    }),
  );
  api.patch(
    '/guilds/:guildId/messages',
    wrap(async (req, res) => {
      const input = parse<Parameters<typeof discordRestService.editBotMessage>[1]>(editMessageSchema, req.body);
      ok(res, await discordRestService.editBotMessage(paramStr(req, 'guildId'), input));
    }),
  );

  api.get('/guilds/:guildId/charter', wrap(async (req, res) => ok(res, await discordRestService.getCharter(paramStr(req, 'guildId')))));
  api.put(
    '/guilds/:guildId/charter',
    wrap(async (req, res) => {
      const input = parse<Parameters<typeof discordRestService.updateCharter>[1]>(updateCharterSchema, req.body);
      ok(res, await discordRestService.updateCharter(paramStr(req, 'guildId'), input));
    }),
  );
  api.get('/guilds/:guildId/principles', wrap(async (req, res) => ok(res, await discordRestService.getPrinciples(paramStr(req, 'guildId')))));
  api.put(
    '/guilds/:guildId/principles',
    wrap(async (req, res) => {
      const input = parse<Parameters<typeof discordRestService.updatePrinciples>[1]>(updatePrinciplesSchema, req.body);
      ok(res, await discordRestService.updatePrinciples(paramStr(req, 'guildId'), input));
    }),
  );
  api.post(
    '/guilds/:guildId/ticket-panel/refresh',
    wrap(async (req, res) => ok(res, await discordRestService.refreshTicketPanel(paramStr(req, 'guildId')))),
  );

  api.get('/guilds/:guildId/roles', wrap(async (req, res) => ok(res, await discordRestService.listRoles(paramStr(req, 'guildId')))));
  api.patch(
    '/guilds/:guildId/roles/:roleId',
    wrap(async (req, res) => {
      const input = parse<Parameters<typeof discordRestService.updateRole>[2]>(updateRoleSchema, req.body);
      ok(res, await discordRestService.updateRole(paramStr(req, 'guildId'), paramStr(req, 'roleId'), input));
    }),
  );
  api.get(
    '/guilds/:guildId/members',
    wrap(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const roleId = typeof req.query.roleId === 'string' ? req.query.roleId : '';
      ok(res, await discordRestService.listMembers(paramStr(req, 'guildId'), q, roleId));
    }),
  );
  api.post(
    '/guilds/:guildId/members/:memberId/roles',
    wrap(async (req, res) => {
      const input = parse<{ roleId: string; action: 'add' | 'remove' }>(memberRoleSchema, req.body);
      ok(res, await discordRestService.setMemberRole(paramStr(req, 'guildId'), paramStr(req, 'memberId'), input.roleId, input.action));
    }),
  );

  api.get('/guilds/:guildId/bans', wrap(async (req, res) => ok(res, await discordRestService.listBans(paramStr(req, 'guildId')))));
  api.post(
    '/guilds/:guildId/bans',
    mediaFields,
    wrap(async (req, res) => {
      const input = parse<Parameters<typeof discordRestService.createBan>[1]>(createBanSchema, req.body);
      ok(res, await discordRestService.createBan(paramStr(req, 'guildId'), input, extractUploads(req)), 201);
    }),
  );
  api.delete(
    '/guilds/:guildId/bans/:banId',
    wrap(async (req, res) => ok(res, await discordRestService.deleteBan(paramStr(req, 'guildId'), paramStr(req, 'banId')))),
  );
  api.get('/guilds/:guildId/tickets', wrap(async (req, res) => ok(res, await discordRestService.listTickets(paramStr(req, 'guildId')))));
  api.get('/guilds/:guildId/proposals', wrap(async (_req, res) => ok(res, await discordRestService.listProposals())));

  app.use('/api', api);

  /* Hata yakalayıcı ------------------------------------------------ */
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ success: false, error: err.issues[0]?.message ?? 'Geçersiz form verisi.' });
      return;
    }
    if (err instanceof RestPanelError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ success: false, error: 'Vercel yükleme sınırı 4.5 MB’dir; daha küçük bir dosya veya bağlantı kullanın.' });
      return;
    }
    res.status(500).json({ success: false, error: (err as Error)?.message || 'Beklenmeyen sunucu hatası.' });
  });

  return app;
}

export const vercelApp = createVercelApp();
export default vercelApp;
