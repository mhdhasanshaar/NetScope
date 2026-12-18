import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import os from 'node:os';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface AdminSession {
  token: string;
  csrfToken: string;
  expiresAt: number;
}

const sessions = new Map<string, AdminSession>();

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscode(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hex] = parts;
  const expected = Buffer.from(hex, 'hex');
  const actual = crypto.scryptSync(passcode, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function createAdminSession(): AdminSession {
  const now = Date.now();
  // Clean expired sessions opportunistically
  for (const [key, sess] of sessions.entries()) {
    if (sess.expiresAt <= now) sessions.delete(key);
  }
  const token = crypto.randomBytes(32).toString('base64url');
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const session: AdminSession = { token, csrfToken, expiresAt: now + SESSION_TTL_MS };
  sessions.set(token, session);
  return session;
}

export function revokeAdminSession(token: string): void {
  sessions.delete(token);
}

export function getAdminSession(token: string | null | undefined): AdminSession | null {
  if (!token) return null;
  const sess = sessions.get(token);
  if (!sess) return null;
  if (sess.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return sess;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

function getAllowedHostnames(): Set<string> {
  const allowed = new Set<string>(['localhost', '127.0.0.1', '[::1]']);

  // Add real local interface IPs (for LAN / Android Termux access)
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const entry of list) {
      if (entry.family === 'IPv4' && entry.address) {
        allowed.add(entry.address);
      }
    }
  }

  // Add APP_URL host when running in hosted preview
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).hostname.toLowerCase());
    } catch {
      // ignore invalid APP_URL
    }
  }

  // Optional explicit extra hosts
  const extra = (process.env.NETSCOPE_ALLOWED_HOSTS || '').split(',');
  for (const h of extra) {
    const clean = h.trim().toLowerCase();
    if (clean) allowed.add(clean);
  }

  return allowed;
}

export function isHostAllowedForDnsRebinding(rawHost: string | undefined): boolean {
  if (!rawHost) return false;
  const clean = rawHost.trim().toLowerCase();
  // Extract hostname without port (handle IPv6 [::1]:3000)
  const hostname = clean.startsWith('[')
    ? clean.slice(0, clean.indexOf(']') + 1)
    : clean.split(':')[0];

  const allowed = getAllowedHostnames();
  if (allowed.has(hostname)) return true;

  // Allow Cloud Run / AI Studio preview hosts when deployed there
  if (hostname.endsWith('.run.app')) return true;

  // Allow private LAN IPv4 addresses directly accessed on home Wi-Fi
  if (/^(192\.168|10\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1]))\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    return true;
  }

  return false;
}

export function dnsRebindingGuard(req: Request, res: Response, next: NextFunction): void {
  const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0].trim()
    : '';
  const host = forwardedHost || req.headers.host;

  if (!isHostAllowedForDnsRebinding(host)) {
    res.status(403).json({
      error: 'Forbidden: untrusted Host header blocked (DNS rebinding protection).',
    });
    return;
  }
  next();
}

export function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  // Require custom header on state-changing requests (blocks HTML form & simple CORS CSRF)
  const clientHeader = req.headers['x-netscope-client'];
  if (clientHeader !== '1') {
    // Allow direct upload stream endpoint from same-origin fetch which sets Content-Type: application/octet-stream
    if (req.path === '/speedtest/upload') {
      next();
      return;
    }
    res.status(403).json({
      error: 'Forbidden: missing anti-CSRF client header (X-NetScope-Client).',
    });
    return;
  }

  // Verify Origin matches Host whenever Origin is sent
  const origin = req.headers.origin;
  if (origin) {
    const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
    const host = (forwardedHost || req.headers.host || '').toLowerCase();
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== host) {
        res.status(403).json({
          error: 'Forbidden: cross-origin state change rejected (CSRF protection).',
        });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Forbidden: invalid Origin header.' });
      return;
    }
  }

  next();
}
