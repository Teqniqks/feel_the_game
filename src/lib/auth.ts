import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { verifyTotpCode } from './totp';

const SCRYPT_KEY_LEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const COOKIE_NAME_SECURE = '__Host-ftg_admin';
const COOKIE_NAME_LOCAL = 'ftg_admin';

const revokedSessionIds = new Map<string, number>();

let dotEnvLoaded = false;

/**
 * Loads `.env` values lazily when running under Node/Bun without `--env-file`.
 * Existing process.env values always take precedence.
 */
function ensureDotEnvLoaded(): void {
  if (dotEnvLoaded) return;
  dotEnvLoaded = true;
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;

  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      if (!/^[A-Z0-9_]+$/.test(key)) continue;
      if (process.env[key] !== undefined && process.env[key] !== '') continue;
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    // Ignore unreadable .env
  }
}

export interface AuthConfig {
  username: string;
  passwordHash: string;
  sessionSecret: string;
  totpSecret: string;
  totpEnabled: boolean;
  isConfigured: boolean;
}

export function loadAuthConfig(env?: Record<string, string | undefined>): AuthConfig {
  if (!env) ensureDotEnvLoaded();
  const source = env ?? process.env;

  const username = (source.ADMIN_USERNAME || 'admin').trim();
  const passwordHash = (source.ADMIN_PASSWORD_HASH || '').trim();
  const sessionSecret = (source.ADMIN_SESSION_SECRET || '').trim();
  const totpSecret = (source.ADMIN_TOTP_SECRET || '').trim();

  const hashLooksValid = /^scrypt\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/.test(passwordHash);
  const secretLooksValid = sessionSecret.length >= 32;
  const totpEnabled = totpSecret.replace(/[^A-Za-z2-7]/g, '').length >= 16;

  return {
    username,
    passwordHash,
    sessionSecret,
    totpSecret,
    totpEnabled,
    isConfigured: hashLooksValid && secretLooksValid && username.length > 0,
  };
}

export function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, SCRYPT_PARAMS);
  return `scrypt$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;

  try {
    const salt = Buffer.from(parts[1], 'base64');
    const expected = Buffer.from(parts[2], 'base64');
    if (salt.length < 16 || expected.length !== SCRYPT_KEY_LEN) return false;
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, SCRYPT_PARAMS);
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyAdminCredentials(
  config: AuthConfig,
  input: { username: string; password: string; totp?: string }
): boolean {
  if (!config.isConfigured) return false;

  // Always run both checks so timing does not leak which field failed
  const userOk = safeEqualString(input.username.trim(), config.username);
  const passOk = verifyPassword(input.password, config.passwordHash);
  if (!userOk || !passOk) return false;

  if (config.totpEnabled) {
    return verifyTotpCode(config.totpSecret, input.totp ?? '');
  }

  return true;
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(payloadB64, 'utf8')
    .digest('base64url');
}

function pruneRevokedSessions(nowSec: number): void {
  for (const [sid, exp] of revokedSessionIds.entries()) {
    if (exp <= nowSec) revokedSessionIds.delete(sid);
  }
}

export function createSessionToken(
  username: string,
  secret: string
): { token: string; session: App.AdminSession } {
  const nowSec = Math.floor(Date.now() / 1000);
  const session: App.AdminSession = {
    sid: crypto.randomBytes(16).toString('base64url'),
    usr: username,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
    csrf: crypto.randomBytes(24).toString('base64url'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64, secret);
  return { token: `${payloadB64}.${sig}`, session };
}

export function verifySessionToken(
  token: string | null | undefined,
  secret: string
): App.AdminSession | null {
  if (!token || !secret) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;

  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payloadB64 || !sig) return null;

  const expectedSig = signPayload(payloadB64, secret);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as App.AdminSession;
    const nowSec = Math.floor(Date.now() / 1000);
    pruneRevokedSessions(nowSec);

    if (
      !parsed ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.usr !== 'string' ||
      typeof parsed.csrf !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }

    if (parsed.exp <= nowSec) return null;
    if (revokedSessionIds.has(parsed.sid)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSession(session: App.AdminSession): void {
  revokedSessionIds.set(session.sid, session.exp);
}

export function verifyCsrfToken(
  session: App.AdminSession,
  headerToken: string | null
): boolean {
  if (!headerToken) return false;
  return safeEqualString(headerToken, session.csrf);
}

export function isHttpsRequest(request: Request): boolean {
  if (process.env.FTG_SECURE_COOKIES === 'true') return true;
  const proto = request.headers.get('x-forwarded-proto');
  if (proto && proto.split(',')[0].trim().toLowerCase() === 'https') return true;
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function parseCookies(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    map.set(k, v);
  }
  return map;
}

export function getSessionFromRequest(request: Request): App.AdminSession | null {
  const config = loadAuthConfig();
  if (!config.isConfigured) return null;

  const cookies = parseCookies(request.headers.get('cookie'));
  const secure = isHttpsRequest(request);
  const token = secure
    ? cookies.get(COOKIE_NAME_SECURE) ?? cookies.get(COOKIE_NAME_LOCAL)
    : cookies.get(COOKIE_NAME_LOCAL) ?? cookies.get(COOKIE_NAME_SECURE);

  return verifySessionToken(token, config.sessionSecret);
}

export function buildSessionCookieHeader(request: Request, token: string): string {
  const secure = isHttpsRequest(request);
  const name = secure ? COOKIE_NAME_SECURE : COOKIE_NAME_LOCAL;
  const attrs = [
    `${name}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function buildClearSessionCookieHeaders(): string[] {
  return [
    `${COOKIE_NAME_SECURE}=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0`,
    `${COOKIE_NAME_LOCAL}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  ];
}
