/**
 * Web Yönetim Paneli kimlik doğrulama & CSRF güvenlik katmanı.
 *
 * - Kısa ömürlü Access Token (15 dk): yalnizca istemci belleğinde tutulur (localStorage KULLANILMAZ).
 * - Refresh Token (7 gün): HttpOnly + SameSite=Strict çerezde saklanır, yenilemede rotate edilir.
 * - CSRF koruması: non-GET isteklerinde X-Requested-With + double-submit X-CSRF-Token doğrulaması.
 * - Giriş hız sınırlayıcı: IP başına 15 dakikada en fazla 12 deneme.
 */
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { createLogger } from '../../utils/logger';

const log = createLogger('web:auth');

export const REFRESH_COOKIE = 'kenes_refresh';
export const CSRF_COOKIE = 'kenes_csrf';

const ACCESS_TTL_SEC = 15 * 60; // 15 dakika
const REFRESH_TTL_SEC = 7 * 24 * 60 * 60; // 7 gün

interface TokenPayload {
  sub: 'panel-admin';
  typ: 'access' | 'refresh';
  iat: number;
  exp: number;
  jti: string;
}

let cachedSecret: string | null = null;
let cachedPassword: string | null = null;

function getSecret(): string {
  if (cachedSecret) return cachedSecret;
  const fromEnv = process.env.PANEL_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 24) {
    cachedSecret = fromEnv;
    return cachedSecret;
  }
  cachedSecret = crypto.randomBytes(32).toString('hex');
  log.warn('PANEL_SECRET tanımlı değil veya kısa; bu çalışma için geçici oturum anahtarı üretildi.');
  return cachedSecret;
}

export function getPanelPassword(): string {
  if (cachedPassword) return cachedPassword;
  const fromEnv = process.env.PANEL_PASSWORD?.trim();
  if (fromEnv) {
    cachedPassword = fromEnv;
    return cachedPassword;
  }
  cachedPassword = crypto.randomBytes(12).toString('base64url');
  log.warn(`PANEL_PASSWORD tanımlı değil! Bu oturum için tek kullanımlık şifre üretildi: ${cachedPassword}`);
  return cachedPassword;
}

/** Zamanlama saldırılarına dayanıklı parola karşılaştırması. */
export function verifyPassword(input: string): boolean {
  const expected = getPanelPassword();
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function signToken(typ: 'access' | 'refresh', ttlSec: number): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: TokenPayload = {
    sub: 'panel-admin',
    typ,
    iat: nowSec,
    exp: nowSec + ttlSec,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getSecret()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token: string, expectedType: 'access' | 'refresh'): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts as [string, string, string];
  const expectedSig = crypto.createHmac('sha256', getSecret()).update(`${header}.${body}`).digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (parsed.typ !== expectedType || parsed.sub !== 'panel-admin') return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function issueSession(req: Request, res: Response): { accessToken: string; expiresIn: number; csrfToken: string } {
  const accessToken = signToken('access', ACCESS_TTL_SEC);
  const refreshToken = signToken('refresh', REFRESH_TTL_SEC);
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';

  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: REFRESH_TTL_SEC * 1000,
  });

  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false, // İstemci double-submit başlığı (X-CSRF-Token) için okur
    secure: isSecure,
    sameSite: 'strict',
    path: '/',
    maxAge: REFRESH_TTL_SEC * 1000,
  });

  return { accessToken, expiresIn: ACCESS_TTL_SEC, csrfToken };
}

export function clearSessionCookies(req: Request, res: Response): void {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: isSecure, sameSite: 'strict', path: '/api/auth' });
  res.clearCookie(CSRF_COOKIE, { httpOnly: false, secure: isSecure, sameSite: 'strict', path: '/' });
}

/* ------------------------------------------------------------------ */
/* Giriş hız sınırlayıcı (brute-force koruması)                        */
/* ------------------------------------------------------------------ */

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 12;
const attemptsByIp = new Map<string, { count: number; resetAt: number }>();

export function loginRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const record = attemptsByIp.get(ip);

  if (record && record.resetAt > now && record.count >= MAX_LOGIN_ATTEMPTS) {
    const waitMin = Math.ceil((record.resetAt - now) / 60_000);
    res.status(429).json({
      success: false,
      error: `Çok fazla başarısız giriş denemesi. Lütfen ${waitMin} dakika sonra tekrar deneyin.`,
    });
    return;
  }
  next();
}

export function recordFailedLogin(req: Request): void {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const current = attemptsByIp.get(ip);
  if (!current || current.resetAt <= now) {
    attemptsByIp.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    current.count++;
  }
}

export function clearFailedLogins(req: Request): void {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  attemptsByIp.delete(ip);
}

/* ------------------------------------------------------------------ */
/* Route middleware'leri                                               */
/* ------------------------------------------------------------------ */

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    res.status(401).json({ success: false, error: 'Oturum gerekli. Lütfen giriş yapın.' });
    return;
  }
  const token = auth.slice('Bearer '.length).trim();
  const payload = verifyToken(token, 'access');
  if (!payload) {
    res.status(401).json({ success: false, error: 'Oturum süresi doldu veya geçersiz.' });
    return;
  }
  next();
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const cookieToken = req.cookies?.[CSRF_COOKIE] as string | undefined;
  const headerToken = req.headers['x-csrf-token'] as string | undefined;
  const customHeader = req.headers['x-requested-with'];

  if (customHeader !== 'KenesPanel' || !cookieToken || !headerToken) {
    res.status(403).json({ success: false, error: 'CSRF güvenlik doğrulaması başarısız.' });
    return;
  }
  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ success: false, error: 'CSRF anahtarı uyuşmuyor.' });
    return;
  }
  next();
}
