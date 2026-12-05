import { readFileSync, existsSync } from 'fs';
import { execFileSync } from 'child_process';

const CLIENTS_FILE = '/etc/wireguard/clients.conf';
const LIMITS_FILE  = '/etc/wireguard/limits.conf';
const TOTAL_FILE   = '/etc/wireguard/total_bandwidth.conf';
const FORGE_CONF   = '/etc/wg-forge/config.conf';

interface PeerDump {
  lastHandshake: number;
  rx: number;
  tx: number;
}

interface LimitEntry {
  limitBytes: number;
  usedBytes: number;
  lastCounter: number;
  status: string;
  expiryEpoch: number;
}

export interface Client {
  name: string;
  pubkey: string;
  ip: string;
  status: string;
  limitBytes: number;
  limitHuman: string;
  usedBytes: number;
  usedHuman: string;
  lifetimeBytes: number;
  lifetimeHuman: string;
  usagePct: string | null;
  lastSeen: string;
  expiryEpoch: number;
  expiresHuman: string;
}

function readLines(path: string): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'));
}

function parseConf(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(path)) return out;
  readFileSync(path, 'utf8').split('\n').forEach((line) => {
    const m = line.match(/^(\w+)="?([^"]*)"?$/);
    if (m) out[m[1]] = m[2];
  });
  return out;
}

function bytesToHuman(b: number): string {
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  if (b >= 1048576)    return (b / 1048576).toFixed(2) + ' MB';
  if (b >= 1024)       return (b / 1024).toFixed(2) + ' KB';
  return b + ' B';
}

// Human-readable time left until an expiry epoch (seconds). 0 = no expiry.
function expiryToHuman(epoch: number): string {
  if (!epoch) return 'never';
  const d = epoch - Math.floor(Date.now() / 1000);
  if (d <= 0)       return 'expired';
  if (d < 3600)     return `${Math.floor(d / 60)}m left`;
  if (d < 86400)    return `${Math.floor(d / 3600)}h left`;
  return `${Math.floor(d / 86400)}d left`;
}

// Usage counted toward the limit, plus whatever the peer has transferred since
// checklimits last recorded it. A counter below the last value seen means the
// peer was re-added, so it counts from zero.
function currentUsage(lim: LimitEntry | undefined, raw: number | null): number {
  const used = lim?.usedBytes ?? 0;
  if (raw === null) return used;
  const last = lim?.lastCounter ?? used;
  return used + (raw >= last ? raw - last : raw);
}

function getWgDump(iface: string): string {
  try {
    return execFileSync('wg', ['show', iface, 'dump'], { encoding: 'utf8' });
  } catch {
    return '';
  }
}

export function getConfig(): Record<string, string> {
  return parseConf(FORGE_CONF);
}

// Render a client .conf from the server config. DNS falls back to 8.8.8.8 and
// AllowedIPs to 0.0.0.0/0 (full tunnel) for installs created before WG_DNS /
// WG_ALLOWED_IPS existed.
export function buildClientConfig(
  cfg: Record<string, string>,
  privateKey: string,
  address: string
): string {
  return [
    '[Interface]',
    `PrivateKey = ${privateKey}`,
    `Address = ${address}`,
    `DNS = ${cfg['WG_DNS'] || '8.8.8.8'}`,
    '',
    '[Peer]',
    `PublicKey = ${cfg['VPS_PUBKEY'] ?? ''}`,
    `Endpoint = ${cfg['VPS_ENDPOINT'] ?? ''}`,
    `AllowedIPs = ${cfg['WG_ALLOWED_IPS'] || '0.0.0.0/0'}`,
    'PersistentKeepalive = 25'
  ].join('\n');
}

export function getClients(): Client[] {
  const cfg  = getConfig();
  const dump = getWgDump(cfg['WG_INTERFACE'] ?? 'wg0');
  const peers: Record<string, PeerDump> = {};

  dump.split('\n').forEach((line) => {
    const parts = line.split('\t');
    if (parts.length < 8) return;
    const [pubkey, , , , lastHandshake, rx, tx] = parts;
    peers[pubkey] = {
      lastHandshake: Number(lastHandshake),
      rx: Number(rx),
      tx: Number(tx)
    };
  });

  const limits: Record<string, LimitEntry> = {};
  readLines(LIMITS_FILE).forEach((l) => {
    const [name, limitBytes, usedBytes, status, expiry, lastCounter] = l.split(':');
    limits[name] = {
      limitBytes: Number(limitBytes),
      usedBytes: Number(usedBytes) || 0,
      lastCounter: lastCounter ? Number(lastCounter) : Number(usedBytes) || 0,
      status,
      expiryEpoch: Number(expiry) || 0
    };
  });

  const totals: Record<string, number> = {};
  readLines(TOTAL_FILE).forEach((l) => {
    const [name, bytes] = l.split(':');
    totals[name] = Number(bytes);
  });

  return readLines(CLIENTS_FILE).map((l) => {
    const [name, pubkey, ip] = l.split(':');
    const peer    = peers[pubkey] ?? {};
    const lim     = limits[name] ?? {};
    const raw     = peers[pubkey] ? peers[pubkey].rx + peers[pubkey].tx : null;
    const used    = currentUsage(limits[name], raw);
    const lifetime = totals[name] ?? 0;

    let lastSeen = 'never';
    if ((peer as PeerDump).lastHandshake) {
      const ago = Math.floor(Date.now() / 1000) - (peer as PeerDump).lastHandshake;
      if (ago < 60)        lastSeen = `${ago}s ago`;
      else if (ago < 3600) lastSeen = `${Math.floor(ago / 60)}m ago`;
      else                 lastSeen = `${Math.floor(ago / 3600)}h ago`;
    }

    return {
      name,
      pubkey,
      ip: ip?.replace('/32', '') ?? '',
      status:        lim.status ?? 'active',
      limitBytes:    lim.limitBytes ?? 0,
      limitHuman:    lim.limitBytes ? bytesToHuman(lim.limitBytes) : 'unlimited',
      usedBytes:     used,
      usedHuman:     bytesToHuman(used),
      lifetimeBytes: lifetime,
      lifetimeHuman: bytesToHuman(lifetime),
      usagePct:      lim.limitBytes
        ? Math.min(100, (used / lim.limitBytes) * 100).toFixed(1)
        : null,
      lastSeen,
      expiryEpoch:   lim.expiryEpoch ?? 0,
      expiresHuman:  expiryToHuman(lim.expiryEpoch ?? 0)
    };
  });
}

// Arguments are passed as an argv array rather than a command string so that
// nothing coming from a request can be interpreted by a shell.
export function runForge(args: string[]): string {
  return execFileSync('wg-forge', args, { encoding: 'utf8' });
}

// The CLI prints its errors to stdout as lines starting with "✗", so look for
// one in either stream of a failed run before falling back to the raw message.
export function forgeError(e: unknown): string {
  const err = (e ?? {}) as { stdout?: unknown; stderr?: unknown; message?: unknown };
  const output = `${err.stderr ?? ''}\n${err.stdout ?? ''}`;
  const line = output
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.startsWith('✗'));
  if (line) return line.replace(/^✗\s*/, '');
  const stderr = String(err.stderr ?? '').trim();
  if (stderr) return stderr;
  return typeof err.message === 'string' && err.message ? err.message : 'Command failed';
}

export const CLIENT_NAME_RE = /^[a-zA-Z0-9._-]+$/;
// Must accept exactly what the CLI's human_to_bytes and duration_to_seconds do.
export const SIZE_RE = /^[0-9]+(\.[0-9]+)?\s*(([kmgt])(i?b)?|b)?$/i;
export const DURATION_RE = /^[0-9]+[wdhms]?$/i;
