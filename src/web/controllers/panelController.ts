/**
 * Web Yönetim Paneli HTTP Controller katmanı.
 */
import type { Client } from 'discord.js';
import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import {
  clearFailedLogins,
  clearSessionCookies,
  issueSession,
  recordFailedLogin,
  REFRESH_COOKIE,
  verifyPassword,
  verifyToken,
} from '../middleware/auth';
import { panelService, PanelError, type UploadedFile } from '../services/panelService';
import {
  createBanSchema,
  editMessageSchema,
  loginSchema,
  memberRoleSchema,
  sendMessageSchema,
  updateCharterSchema,
  updatePrinciplesSchema,
  updateRoleSchema,
} from '../validators/panelSchemas';

function ok(res: Response, data: unknown, status = 200): void {
  res.status(status).json({ success: true, data });
}

function parseBody<T>(schema: ZodTypeAny, raw: unknown): T {
  return schema.parse(raw) as T;
}

function extractUploads(req: Request): { image?: UploadedFile; video?: UploadedFile } {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  return {
    image: files?.image?.[0],
    video: files?.video?.[0],
  };
}

function paramStr(req: Request, key: string): string {
  const raw = req.params[key];
  return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
}

export function asyncHandler(fn: (req: Request, res: Response) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || 'form';
      if (!fields[key]) fields[key] = issue.message;
    }
    res.status(400).json({ success: false, error: err.issues[0]?.message ?? 'Geçersiz form verisi.', fields });
    return;
  }
  if (err instanceof PanelError) {
    res.status(err.status).json({ success: false, error: err.message });
    return;
  }
  if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'LIMIT_FILE_SIZE') {
    res.status(400).json({ success: false, error: 'Yüklenen dosya boyutu izin verilen sınırı aşıyor.' });
    return;
  }
  res.status(500).json({ success: false, error: (err as Error)?.message || 'Sunucu içi beklenmeyen bir hata oluştu.' });
}

/* ------------------------------------------------------------------ */
/* Auth controller                                                     */
/* ------------------------------------------------------------------ */

export const authController = {
  login: asyncHandler((req, res) => {
    const { password } = parseBody<{ password: string }>(loginSchema, req.body);
    if (!verifyPassword(password)) {
      recordFailedLogin(req);
      throw new PanelError(401, 'Panel şifresi hatalı.');
    }
    clearFailedLogins(req);
    const session = issueSession(req, res);
    ok(res, { accessToken: session.accessToken, expiresIn: session.expiresIn, csrfToken: session.csrfToken });
  }),

  refresh: asyncHandler((req, res) => {
    const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!raw || !verifyToken(raw, 'refresh')) {
      clearSessionCookies(req, res);
      throw new PanelError(401, 'Oturum yenilenemedi; lütfen tekrar giriş yapın.');
    }
    const session = issueSession(req, res);
    ok(res, { accessToken: session.accessToken, expiresIn: session.expiresIn, csrfToken: session.csrfToken });
  }),

  logout: asyncHandler((req, res) => {
    clearSessionCookies(req, res);
    ok(res, { loggedOut: true });
  }),
};

/* ------------------------------------------------------------------ */
/* Panel controller                                                    */
/* ------------------------------------------------------------------ */

export function createPanelController(client: Client) {
  return {
    listGuilds: asyncHandler((_req, res) => {
      ok(res, panelService.listGuilds(client));
    }),

    overview: asyncHandler(async (req, res) => {
      ok(res, await panelService.getOverview(client, paramStr(req, 'guildId')));
    }),

    listChannels: asyncHandler(async (req, res) => {
      ok(res, await panelService.listTextChannels(client, paramStr(req, 'guildId')));
    }),

    listBotMessages: asyncHandler(async (req, res) => {
      ok(res, await panelService.listBotMessages(client, paramStr(req, 'guildId'), paramStr(req, 'channelId')));
    }),

    sendMessage: asyncHandler(async (req, res) => {
      const input = parseBody<Parameters<typeof panelService.sendMessage>[2]>(sendMessageSchema, req.body);
      const data = await panelService.sendMessage(client, paramStr(req, 'guildId'), input, extractUploads(req));
      ok(res, data, 201);
    }),

    editMessage: asyncHandler(async (req, res) => {
      const input = parseBody<Parameters<typeof panelService.editBotMessage>[2]>(editMessageSchema, req.body);
      ok(res, await panelService.editBotMessage(client, paramStr(req, 'guildId'), input));
    }),

    getCharter: asyncHandler((req, res) => {
      ok(res, panelService.getCharter(paramStr(req, 'guildId')));
    }),

    updateCharter: asyncHandler(async (req, res) => {
      const input = parseBody<Parameters<typeof panelService.updateCharter>[2]>(updateCharterSchema, req.body);
      ok(res, await panelService.updateCharter(client, paramStr(req, 'guildId'), input));
    }),

    getPrinciples: asyncHandler((req, res) => {
      ok(res, panelService.getPrinciples(paramStr(req, 'guildId')));
    }),

    updatePrinciples: asyncHandler(async (req, res) => {
      const input = parseBody<Parameters<typeof panelService.updatePrinciples>[2]>(updatePrinciplesSchema, req.body);
      ok(res, await panelService.updatePrinciples(client, paramStr(req, 'guildId'), input));
    }),

    refreshTicketPanel: asyncHandler(async (req, res) => {
      ok(res, await panelService.refreshTicketPanel(client, paramStr(req, 'guildId')));
    }),

    listRoles: asyncHandler(async (req, res) => {
      ok(res, await panelService.listRoles(client, paramStr(req, 'guildId')));
    }),

    updateRole: asyncHandler(async (req, res) => {
      const input = parseBody<Parameters<typeof panelService.updateRole>[3]>(updateRoleSchema, req.body);
      ok(res, await panelService.updateRole(client, paramStr(req, 'guildId'), paramStr(req, 'roleId'), input));
    }),

    listMembers: asyncHandler(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const roleId = typeof req.query.roleId === 'string' ? req.query.roleId : '';
      ok(res, await panelService.listMembers(client, paramStr(req, 'guildId'), q, roleId));
    }),

    setMemberRole: asyncHandler(async (req, res) => {
      const input = parseBody<{ roleId: string; action: 'add' | 'remove' }>(memberRoleSchema, req.body);
      ok(res, await panelService.setMemberRole(client, paramStr(req, 'guildId'), paramStr(req, 'memberId'), input.roleId, input.action));
    }),

    listBans: asyncHandler((req, res) => {
      ok(res, panelService.listBans(paramStr(req, 'guildId')));
    }),

    createBan: asyncHandler(async (req, res) => {
      const input = parseBody<Parameters<typeof panelService.createBan>[2]>(createBanSchema, req.body);
      ok(res, await panelService.createBan(client, paramStr(req, 'guildId'), input, extractUploads(req)), 201);
    }),

    deleteBan: asyncHandler((req, res) => {
      const banId = Number(paramStr(req, 'banId'));
      if (!Number.isSafeInteger(banId) || banId <= 0) throw new PanelError(400, 'Geçersiz ban numarası.');
      ok(res, panelService.deleteBan(paramStr(req, 'guildId'), banId));
    }),

    listTickets: asyncHandler((req, res) => {
      ok(res, panelService.listTickets(paramStr(req, 'guildId')));
    }),

    listProposals: asyncHandler((req, res) => {
      ok(res, panelService.listProposals(paramStr(req, 'guildId')));
    }),
  };
}
