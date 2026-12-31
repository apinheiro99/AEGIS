import { API_BASE_URL } from './config';
import { request } from './request';
import type { ImportResult } from '../types/nmdApi';
import type { BackupCategoryId, LocalBackupList, NetLiveRate, RestartServicesResult, RestoreCommitResult, RestorePreview, SystemStats } from '../types/systemApi';

export const systemApi = {
  getStats: () => request<SystemStats>('/api/system'),
  getNetLive: () => request<NetLiveRate>('/api/system/net-live'),
  runBackupNow: () => request<{ bytes: number }>('/api/system/backup/run-now', { method: 'POST' }),
  previewConfigRestore: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<RestorePreview>('/api/system/backup/restore/preview', { method: 'POST', body: form });
  },
  commitConfigRestore: (token: string, categories: BackupCategoryId[]) =>
    request<RestoreCommitResult>('/api/system/backup/restore/commit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, categories }),
    }),
  listLocalBackups: () => request<LocalBackupList>('/api/system/backup/local/list'),
  previewLocalBackupRestore: (name: string) =>
    request<RestorePreview>('/api/system/backup/local/restore/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    }),
  // Manual retry for the reload a restore already attempts automatically - see
  // backend/src/routes/system.ts's own comment on why this needs its own endpoint.
  reloadDriver: () => request<{ result: ImportResult }>('/api/system/reload-driver', { method: 'POST' }),
  // The config-restore result screen's single "make everything take effect" action. Resolves once
  // SMB/NFS/driver-reload have run; AEGIS's own restart happens after that and drops the
  // connection, so the caller polls getStats() separately to know when it's actually back.
  restartServices: () => request<RestartServicesResult>('/api/system/restart-services', { method: 'POST' }),

  bootDiskConfigBackupUrl: () => `${API_BASE_URL}/api/system/boot-disk/backup/config`,
};
