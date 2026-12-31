import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Shared signing/verification core for signed, expiring admin authentication payloads. Extracted
 * from backend/src/auth/crypto.ts, its first and current consumer.
 *
 * Token format: "<base64url payload>.<base64url HMAC-SHA256 signature>".
 */
export function signPayload<T extends { purpose: string }>(secret: string, payload: T): string {
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(payloadPart).digest('base64url');
  return `${payloadPart}.${signature}`;
}

/**
 * Never throws - a malformed, unsigned, expired, or wrong-purpose token is
 * just an unauthenticated request, not a server error.
 *
 * The `purpose` check prevents a token signed for one use from being accepted
 * for another, even when both use the same secret or a token is pasted into a
 * different cookie slot. The discriminator is part of the signed payload,
 * not the cookie name.
 */
export function verifyPayload<T extends { purpose: string }>(secret: string, token: string | undefined, purpose: T['purpose']): T | null {
  if (!token) return null;
  const dotIndex = token.indexOf('.');
  if (dotIndex < 0) return null;
  const payloadPart = token.slice(0, dotIndex);
  const signaturePart = token.slice(dotIndex + 1);

  try {
    const expectedSignature = createHmac('sha256', secret).update(payloadPart).digest();
    const actualSignature = Buffer.from(signaturePart, 'base64url');
    if (actualSignature.length !== expectedSignature.length) return null;
    if (!timingSafeEqual(actualSignature, expectedSignature)) return null;

    const payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as T;
    if (payload.purpose !== purpose) return null;
    if (typeof (payload as unknown as { expiresAt?: unknown }).expiresAt !== 'number' || (payload as unknown as { expiresAt: number }).expiresAt < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
