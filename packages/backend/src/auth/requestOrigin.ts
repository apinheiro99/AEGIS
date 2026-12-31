import type { Request } from 'express';

// The bit of an inbound request cookie-secure derivation needs. `secure` is Express's proxy-aware
// getter - it reads X-Forwarded-Proto once config.trustProxy has set 'trust proxy' (see index.ts).
export interface RequestOrigin {
  secure: boolean;
}

export function requestOrigin(req: Request): RequestOrigin {
  return { secure: req.secure };
}
