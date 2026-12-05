import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash, scryptSync } from 'crypto';

// sessions.ts reads /etc/wg-forge/web.conf via fs.readFileSync. We mock the
// module so tests can drive the conf contents without touching the filesystem.
const readFileSync = vi.fn();
const existsSync = vi.fn();
vi.mock('fs', () => ({
  readFileSync: (...args: unknown[]) => readFileSync(...args),
  existsSync: (...args: unknown[]) => existsSync(...args)
}));

import {
  verifyPassword,
  createSession,
  validateSession,
  deleteSession,
  loginBlocked,
  recordLoginFailure,
  clearLoginFailures
} from './sessions';

// Build a hash the way older setups did: <salt>:<sha256(salt + password)>.
function hashFor(salt: string, password: string): string {
  const hash = createHash('sha256').update(salt + password).digest('hex');
  return `${salt}:${hash}`;
}

// Build a hash the way current setups do: scrypt:<salt>:<key>.
function scryptFor(salt: string, password: string): string {
  return `scrypt:${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

// Produced by the node snippet in cmd_setup_web for the password ' p@ss "x" '.
const SETUP_HASH =
  'scrypt:993623da02f45a3acbc7200e8a4167cc:9f91f1689cf3f17b7bbb0d16519bc5371322f58e3b1b8301d42b2deef69df8c706f86c927a12bc70529c1d8d78661c5aab2d3cc02c1fb6f02c29add1153ca361';

function setConf(conf: Record<string, string>): void {
  const text = Object.entries(conf)
    .map(([k, v]) => `${k}="${v}"`)
    .join('\n');
  readFileSync.mockReturnValue(text);
}

beforeEach(() => {
  readFileSync.mockReset();
  existsSync.mockReset();
  existsSync.mockReturnValue(true);
});

describe('verifyPassword', () => {
  it('accepts the correct username and password', () => {
    setConf({ WEB_USER: 'admin', WEB_PASS_HASH: hashFor('deadbeef', 's3cret') });
    expect(verifyPassword('admin', 's3cret')).toBe(true);
  });

  it('rejects a wrong password', () => {
    setConf({ WEB_USER: 'admin', WEB_PASS_HASH: hashFor('deadbeef', 's3cret') });
    expect(verifyPassword('admin', 'wrong')).toBe(false);
  });

  it('rejects a wrong username', () => {
    setConf({ WEB_USER: 'admin', WEB_PASS_HASH: hashFor('deadbeef', 's3cret') });
    expect(verifyPassword('root', 's3cret')).toBe(false);
  });

  it('rejects when no password hash is configured', () => {
    setConf({ WEB_USER: 'admin' });
    expect(verifyPassword('admin', '')).toBe(false);
    expect(verifyPassword('admin', 'anything')).toBe(false);
  });

  it('accepts an scrypt hash', () => {
    setConf({ WEB_USER: 'admin', WEB_PASS_HASH: scryptFor('a1b2c3', ' s3cret pass ') });
    expect(verifyPassword('admin', ' s3cret pass ')).toBe(true);
    expect(verifyPassword('admin', 's3cret pass')).toBe(false);
  });

  it('accepts a hash produced by the setup script', () => {
    setConf({ WEB_USER: 'admin', WEB_PASS_HASH: SETUP_HASH });
    expect(verifyPassword('admin', ' p@ss "x" ')).toBe(true);
  });

  it('rejects a malformed scrypt hash', () => {
    setConf({ WEB_USER: 'admin', WEB_PASS_HASH: 'scrypt:a1b2c3:abc' });
    expect(verifyPassword('admin', 'abc')).toBe(false);
  });

  it('parses conf values whether or not they are quoted', () => {
    readFileSync.mockReturnValue(
      `WEB_USER=admin\nWEB_PASS_HASH=${hashFor('abc123', 'pw')}`
    );
    expect(verifyPassword('admin', 'pw')).toBe(true);
  });
});

describe('session lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a token that validates immediately', () => {
    const token = createSession();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(validateSession(token)).toBe(true);
  });

  it('issues a unique token each time', () => {
    expect(createSession()).not.toBe(createSession());
  });

  it('rejects an undefined or unknown token', () => {
    expect(validateSession(undefined)).toBe(false);
    expect(validateSession('not-a-real-token')).toBe(false);
  });

  it('expires a token after the 24h TTL', () => {
    const token = createSession();
    vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
    expect(validateSession(token)).toBe(false);
  });

  it('keeps a token valid just before the TTL', () => {
    const token = createSession();
    vi.advanceTimersByTime(24 * 60 * 60 * 1000 - 1000);
    expect(validateSession(token)).toBe(true);
  });

  it('invalidates a token after deleteSession', () => {
    const token = createSession();
    deleteSession(token);
    expect(validateSession(token)).toBe(false);
  });
});

describe('login throttling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('blocks an address after five failures', () => {
    for (let i = 0; i < 4; i++) recordLoginFailure('10.0.0.1');
    expect(loginBlocked('10.0.0.1')).toBe(false);
    recordLoginFailure('10.0.0.1');
    expect(loginBlocked('10.0.0.1')).toBe(true);
    expect(loginBlocked('10.0.0.2')).toBe(false);
  });

  it('unblocks after the lockout period', () => {
    for (let i = 0; i < 5; i++) recordLoginFailure('10.0.0.3');
    vi.advanceTimersByTime(15 * 60 * 1000 + 1);
    expect(loginBlocked('10.0.0.3')).toBe(false);
  });

  it('clears failures after a successful login', () => {
    for (let i = 0; i < 4; i++) recordLoginFailure('10.0.0.4');
    clearLoginFailures('10.0.0.4');
    recordLoginFailure('10.0.0.4');
    expect(loginBlocked('10.0.0.4')).toBe(false);
  });
});
