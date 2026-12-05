import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { existsSync, readFileSync } from 'fs';

const WEB_CONF = '/etc/wg-forge/web.conf';
const SESSION_TTL = 24 * 60 * 60 * 1000;
const sessions = new Map<string, number>();

function getWebConf(): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(WEB_CONF)) return out;
  readFileSync(WEB_CONF, 'utf8').split('\n').forEach((line) => {
    const m = line.match(/^(\w+)="?([^"]*)"?$/);
    if (m) out[m[1]] = m[2];
  });
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

// Setup stores "scrypt:<salt>:<key>". Older setups stored
// "<salt>:<sha256(salt + password)>", which is still accepted.
function checkPasswordHash(stored: string, password: string): boolean {
  const parts = stored.split(':');
  if (parts.length === 3 && parts[0] === 'scrypt') {
    const [, salt, key] = parts;
    if (!salt || !/^[0-9a-f]{128}$/.test(key)) return false;
    return constantTimeEqual(scryptSync(password, salt, 64).toString('hex'), key);
  }
  if (parts.length !== 2) return false;
  const [salt, hash] = parts;
  if (!salt || !hash) return false;
  return constantTimeEqual(createHash('sha256').update(salt + password).digest('hex'), hash);
}

export function verifyPassword(username: string, password: string): boolean {
  const conf = getWebConf();
  const passOk = checkPasswordHash(conf['WEB_PASS_HASH'] ?? '', password ?? '');
  const userOk = constantTimeEqual(username ?? '', conf['WEB_USER'] ?? '');
  return userOk && passOk;
}

function sweepSessions(): void {
  const now = Date.now();
  for (const [token, expiry] of sessions) {
    if (now > expiry) sessions.delete(token);
  }
}

export function createSession(): string {
  sweepSessions();
  const token = randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + SESSION_TTL);
  return token;
}

export function validateSession(token: string | undefined): boolean {
  if (!token) return false;
  const expiry = sessions.get(token);
  if (!expiry || Date.now() > expiry) {
    sessions.delete(token);
    return false;
  }
  return true;
}

export function deleteSession(token: string): void {
  sessions.delete(token);
}

const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCKOUT = 15 * 60 * 1000;
const loginFailures = new Map<string, { count: number; until: number }>();

export function loginBlocked(address: string): boolean {
  const entry = loginFailures.get(address);
  if (!entry) return false;
  if (Date.now() > entry.until) {
    loginFailures.delete(address);
    return false;
  }
  return entry.count >= MAX_LOGIN_FAILURES;
}

export function recordLoginFailure(address: string): void {
  const now = Date.now();
  for (const [key, entry] of loginFailures) {
    if (now > entry.until) loginFailures.delete(key);
  }
  const count = (loginFailures.get(address)?.count ?? 0) + 1;
  loginFailures.set(address, { count, until: now + LOGIN_LOCKOUT });
}

export function clearLoginFailures(address: string): void {
  loginFailures.delete(address);
}
