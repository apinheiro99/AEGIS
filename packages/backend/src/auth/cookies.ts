import { config } from '../config.js';
import type { RequestOrigin } from './requestOrigin.js';

export const COOKIE_NAME = 'nonraid_session';

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

function attributes(maxAgeSec: number, origin: RequestOrigin): string {
  const parts = [`Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=${maxAgeSec}`];
  // config.cookieSecure is the manual override (see its doc comment); origin.secure is Express's
  // own per-request read of the connection, proxy-aware when config.trustProxy is on - either one
  // being true is enough to mark the cookie Secure.
  if (config.cookieSecure || origin.secure) parts.push('Secure');
  return parts.join('; ');
}

export function serializeSessionCookie(token: string, maxAgeSec: number, origin: RequestOrigin): string {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; ${attributes(maxAgeSec, origin)}`;
}

export function serializeClearCookie(origin: RequestOrigin): string {
  return `${COOKIE_NAME}=; ${attributes(0, origin)}`;
}
