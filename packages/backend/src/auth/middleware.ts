import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../httpError.js';
import type { AuthService } from './service.js';

// Verbs a read-only token may still use - everything else 403s for it (see ApiTokenScope's own
// doc comment in types.ts for why this is a blanket method-based rule, not a per-route allowlist).
const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Gates every route mounted after it. Express 4 does not auto-catch a
 * rejected async middleware - an uncaught throw here would hang the request
 * forever with no response, not surface as a 500 - so this must never let
 * anything escape the try/catch, matching every route handler elsewhere in
 * this codebase.
 */
export function requireAuth(authService: AuthService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { authenticated, tokenScope } = await authService.isAuthenticated(req.headers.cookie, req.headers.authorization);
      if (!authenticated) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      if (tokenScope === 'read-only' && !READ_ONLY_METHODS.has(req.method)) {
        res.status(403).json({ error: 'This token is read-only.' });
        return;
      }
      next();
    } catch {
      res.status(401).json({ error: 'Unauthorized' });
    }
  };
}

/**
 * Per-route step-up gate (unlike requireAuth above, which is mounted once for the whole app) -
 * for a mutation sensitive enough to want more than "has a valid session cookie", e.g. adding a
 * sensitive account change. Expects `currentPassword` in the request body;
 * pair with reauthRateLimiter (routes/auth.ts).
 */
export function requireStepUp(authService: AuthService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const currentPassword = req.body?.currentPassword;
    if (typeof currentPassword !== 'string' || !currentPassword) {
      res.status(400).json({ error: 'currentPassword is required.' });
      return;
    }
    try {
      await authService.verifyStepUp(req.headers.cookie, currentPassword);
      next();
    } catch (err) {
      if (err instanceof HttpError) res.status(err.status).json({ error: err.message });
      else res.status(401).json({ error: 'Unauthorized' });
    }
  };
}
