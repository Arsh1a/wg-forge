import { createHash, randomBytes, timingSafeEqual } from 'crypto';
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

export function verifyPassword(username: string, password: string): boolean {
  const conf = getWebConf();
  const [salt, hash] = (conf['WEB_PASS_HASH'] ?? '').split(':');
  if (!salt || !hash) return false;
  const check = createHash('sha256').update(salt + password).digest('hex');
  const userOk = constantTimeEqual(username ?? '', conf['WEB_USER'] ?? '');
  const passOk = constantTimeEqual(check, hash);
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
