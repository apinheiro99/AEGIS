import { Router, type Response } from 'express';
import type { ActivityStore } from '../activity/index.js';
import type { AuthService } from '../auth/index.js';
import { loginRateLimiter, requireStepUp, reauthRateLimiter } from '../auth/index.js';
import { requestOrigin } from '../auth/requestOrigin.js';
import {
  validateApiTokenNameInput,
  validateApiTokenScopeInput,
  validateLoginInput,
  validatePasswordChangeInput,
  validateSetupInput,
} from '../auth/validate.js';
import { HttpError } from '../httpError.js';

function handleError(err: unknown, res: Response) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
  } else {
    res.status(502).json({ error: (err as Error).message });
  }
}

export function authRouter(authService: AuthService, activity: ActivityStore): Router {
  const router = Router();

  router.get('/auth/status', async (req, res) => {
    try {
      res.json(await authService.status(req.headers.cookie));
    } catch (err) {
      handleError(err, res);
    }
  });

  router.post('/auth/setup', async (req, res) => {
    try {
      const { username, password } = validateSetupInput(req.body);
      const { cookie, body } = await authService.setup(username, password, requestOrigin(req));
      res.append('Set-Cookie', cookie);
      res.status(201).json(body);
    } catch (err) {
      handleError(err, res);
    }
  });

  router.post('/auth/login', loginRateLimiter, async (req, res) => {
    try {
      const { username, password } = validateLoginInput(req.body);
      const { cookie, body } = await authService.login(username, password, requestOrigin(req));
      res.append('Set-Cookie', cookie);
      res.json(body);
    } catch (err) {
      handleError(err, res);
    }
  });

  router.post('/auth/logout', (req, res) => {
    const { cookie } = authService.logout(requestOrigin(req));
    res.append('Set-Cookie', cookie);
    res.json({ configured: true, authenticated: false });
  });

  router.put('/auth/password', reauthRateLimiter, async (req, res) => {
    try {
      const { currentPassword, newPassword } = validatePasswordChangeInput(req.body);
      const { cookie, body } = await authService.changePassword(req.headers.cookie, currentPassword, newPassword, requestOrigin(req));
      res.append('Set-Cookie', cookie);
      res.json(body);
    } catch (err) {
      handleError(err, res);
    }
  });

  // --- API tokens (CLI/scripting auth) - session-gated, see AuthService.createApiToken ---

  // Minting a token grants durable, non-interactive API access, so it gets the step-up re-auth
  // gate (currentPassword) rather than just a valid session cookie. Revocation only removes
  // access - a strictly safety-positive action - so it stays plain-session-gated below, by design.
  router.post('/auth/tokens', reauthRateLimiter, requireStepUp(authService), async (req, res) => {
    try {
      const name = validateApiTokenNameInput(req.body);
      const scope = validateApiTokenScopeInput(req.body);
      const result = await authService.createApiToken(req.headers.cookie, name, scope);
      activity.log(`API token "${name}" created (${scope})`, 'green').catch(() => {});
      res.status(201).json(result);
    } catch (err) {
      handleError(err, res);
    }
  });

  router.get('/auth/tokens', async (req, res) => {
    try {
      res.json(await authService.listApiTokens(req.headers.cookie));
    } catch (err) {
      handleError(err, res);
    }
  });

  router.delete('/auth/tokens/:id', async (req, res) => {
    try {
      await authService.revokeApiToken(req.headers.cookie, req.params.id);
      activity.log('API token revoked', 'amber').catch(() => {});
      res.json({ ok: true });
    } catch (err) {
      handleError(err, res);
    }
  });

  return router;
}
