import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { config } from '../src/config.js';
import { COOKIE_NAME } from '../src/auth/cookies.js';
import { requireAuth, requireStepUp } from '../src/auth/middleware.js';
import { loginRateLimiter, reauthRateLimiter } from '../src/auth/rateLimiter.js';
import type { AuthService } from '../src/auth/service.js';

function responseDouble() {
  let statusCode = 200;
  let body: unknown;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(value: unknown) { body = value; return this; },
  } as unknown as Response;
  return { res, result: () => ({ statusCode, body }) };
}

function requestDouble(values: Partial<Request> = {}) {
  return { method: 'GET', headers: {}, body: {}, ip: '198.51.100.1', ...values } as Request;
}

describe('authentication middleware contracts', () => {
  it('rejects missing credentials and accepts a session or read-only GET', async () => {
    const isAuthenticated = vi.fn()
      .mockResolvedValueOnce({ authenticated: false, tokenScope: null })
      .mockResolvedValueOnce({ authenticated: true, tokenScope: null })
      .mockResolvedValueOnce({ authenticated: true, tokenScope: 'read-only' });
    const middleware = requireAuth({ isAuthenticated } as unknown as AuthService);

    const denied = responseDouble();
    const deniedNext = vi.fn();
    await middleware(requestDouble(), denied.res, deniedNext as NextFunction);
    expect(denied.result()).toStrictEqual({ statusCode: 401, body: { error: 'Unauthorized' } });
    expect(deniedNext).not.toHaveBeenCalled();

    const sessionNext = vi.fn();
    await middleware(requestDouble({ headers: { cookie: `${COOKIE_NAME}=session` } } as Partial<Request>), responseDouble().res, sessionNext as NextFunction);
    expect(sessionNext).toHaveBeenCalledOnce();

    const readNext = vi.fn();
    await middleware(requestDouble({ method: 'GET', headers: { authorization: 'Bearer read-token' } } as Partial<Request>), responseDouble().res, readNext as NextFunction);
    expect(readNext).toHaveBeenCalledOnce();
  });

  it('rejects read-only mutations and accepts full-scope bearer mutations', async () => {
    const isAuthenticated = vi.fn()
      .mockResolvedValueOnce({ authenticated: true, tokenScope: 'read-only' })
      .mockResolvedValueOnce({ authenticated: true, tokenScope: 'full' });
    const middleware = requireAuth({ isAuthenticated } as unknown as AuthService);

    const denied = responseDouble();
    const deniedNext = vi.fn();
    await middleware(requestDouble({ method: 'POST' }), denied.res, deniedNext as NextFunction);
    expect(denied.result()).toStrictEqual({ statusCode: 403, body: { error: 'This token is read-only.' } });
    expect(deniedNext).not.toHaveBeenCalled();

    const fullNext = vi.fn();
    await middleware(requestDouble({ method: 'POST', headers: { authorization: 'Bearer full-token' } }), responseDouble().res, fullNext as NextFunction);
    expect(fullNext).toHaveBeenCalledOnce();
  });

  it('requires current password and forwards successful step-up verification', async () => {
    const verifyStepUp = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('Current password is incorrect.'), { status: 401 }))
      .mockResolvedValueOnce(undefined);
    const middleware = requireStepUp({ verifyStepUp } as unknown as AuthService);

    const missing = responseDouble();
    const missingNext = vi.fn();
    await middleware(requestDouble({ body: {} }), missing.res, missingNext as NextFunction);
    expect(missing.result()).toStrictEqual({ statusCode: 400, body: { error: 'currentPassword is required.' } });
    expect(missingNext).not.toHaveBeenCalled();

    const wrong = responseDouble();
    const wrongNext = vi.fn();
    await middleware(requestDouble({ body: { currentPassword: 'wrong' } }), wrong.res, wrongNext as NextFunction);
    expect(wrong.result()).toStrictEqual({ statusCode: 401, body: { error: 'Unauthorized' } });
    expect(wrongNext).not.toHaveBeenCalled();

    const correctNext = vi.fn();
    await middleware(requestDouble({ body: { currentPassword: 'correct' } }), responseDouble().res, correctNext as NextFunction);
    expect(correctNext).toHaveBeenCalledOnce();
  });

  it('keeps login and reauthentication rate-limit counters independent', () => {
    const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    const loginReq = requestDouble({ ip });
    const reauthReq = requestDouble({ ip });
    const invoke = (limiter: typeof loginRateLimiter, req: Request) => {
      const res = responseDouble();
      const next = vi.fn();
      limiter(req, res.res, next as NextFunction);
      return { next, result: res.result() };
    };

    for (let attempt = 0; attempt < config.loginRateLimitMax; attempt += 1) {
      expect(invoke(loginRateLimiter, loginReq).next).toHaveBeenCalledOnce();
    }
    expect(invoke(loginRateLimiter, loginReq).result.statusCode).toBe(429);
    for (let attempt = 0; attempt < config.reauthRateLimitMax; attempt += 1) {
      expect(invoke(reauthRateLimiter, reauthReq).next).toHaveBeenCalledOnce();
    }
    expect(invoke(reauthRateLimiter, reauthReq).result.statusCode).toBe(429);
  });
});
