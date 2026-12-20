import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { getStoredAdminHash, setStoredAdminHashIfUnset } from './db.ts';

const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function signAdminToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', exp: expiresAt, nonce: crypto.randomBytes(8).toString('hex') })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

export async function getAdminAuthStatus(): Promise<{
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
}> {
  if (process.env.ADMIN_PASSCODE?.trim()) {
    return { configured: true, source: 'env' };
  }
  const stored = await getStoredAdminHash();
  if (stored) {
    return { configured: true, source: 'claimed' };
  }
  return { configured: false, source: 'unclaimed' };
}

export async function claimInitialAdminPasscode(passcode: string): Promise<{
  ok: boolean;
  error?: string;
  token?: string;
}> {
  if (process.env.ADMIN_PASSCODE?.trim()) {
    return { ok: false, error: 'Пароль администратора уже задан в переменных окружения.' };
  }
  if (typeof passcode !== 'string' || passcode.trim().length < 6) {
    return { ok: false, error: 'Пароль должен содержать минимум 6 символов.' };
  }
  const hash = hashPasscode(passcode.trim());
  const claimed = await setStoredAdminHashIfUnset(hash);
  if (!claimed) {
    return { ok: false, error: 'Пароль администратора уже установлен.' };
  }
  const { token } = signAdminToken();
  return { ok: true, token };
}

export async function loginAdmin(passcode: string): Promise<{
  ok: boolean;
  error?: string;
  token?: string;
}> {
  if (typeof passcode !== 'string' || !passcode.trim()) {
    return { ok: false, error: 'Введите пароль администратора.' };
  }

  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    const a = Buffer.from(passcode.trim());
    const b = Buffer.from(envPass);
    const matches = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!matches) {
      return { ok: false, error: 'Неверный пароль администратора.' };
    }
    return { ok: true, token: signAdminToken().token };
  }

  const stored = await getStoredAdminHash();
  if (!stored) {
    return { ok: false, error: 'Сначала задайте пароль администратора при первом запуске.' };
  }
  if (!verifyPasscodeHash(passcode.trim(), stored)) {
    return { ok: false, error: 'Неверный пароль администратора.' };
  }
  return { ok: true, token: signAdminToken().token };
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Требуется авторизация администратора.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Сессия истекла или недействительна.' });
    return;
  }
  next();
}
