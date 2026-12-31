import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { serializeSessionCookie } from '../src/auth/cookies.js';

const initialCookieSecure = config.cookieSecure;

afterEach(() => {
  config.cookieSecure = initialCookieSecure;
});

describe('session cookie transport security', () => {
  it('marks cookies Secure when the request origin is secure', () => {
    config.cookieSecure = false;
    expect(serializeSessionCookie('token', 60, { secure: true })).toContain('; Secure');
  });

  it('supports an explicit Secure override when the request is plain HTTP', () => {
    config.cookieSecure = true;
    expect(serializeSessionCookie('token', 60, { secure: false })).toContain('; Secure');
  });

  it('does not mark cookies Secure for plain HTTP without an override', () => {
    config.cookieSecure = false;
    expect(serializeSessionCookie('token', 60, { secure: false })).not.toContain('; Secure');
  });
});
