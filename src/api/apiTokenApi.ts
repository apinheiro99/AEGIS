import { request } from './request';
import type { ApiTokenEntry, ApiTokenScope, CreatedApiToken } from '../types/apiTokenApi';

export const apiTokenApi = {
  list: () => request<ApiTokenEntry[]>('/api/auth/tokens'),
  // currentPassword required - minting a token grants durable, non-interactive API access, so this
  // is step-up gated server-side (see routes/auth.ts).
  // scope defaults to 'full' server-side if omitted, but this UI always sends one explicitly.
  create: (name: string, scope: ApiTokenScope, currentPassword: string) =>
    request<CreatedApiToken>('/api/auth/tokens', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, scope, currentPassword }),
    }),
  // Session-gated only, not step-up - revoking only removes access (see routes/auth.ts).
  revoke: (id: string) =>
    request<{ ok: boolean }>(`/api/auth/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
