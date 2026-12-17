import { request } from './request';
import type { EmptyDiskBatchJobState, EmptyDiskJobState, EmptyDiskPlanSummary } from '../types/emptyDisk';

export const emptyDiskApi = {
  plan: (slot: number) => request<EmptyDiskPlanSummary>(`/api/disks/${slot}/empty/plan`, { method: 'POST' }),
  start: (slot: number) => request<{ ok: boolean; message: string }>(`/api/disks/${slot}/empty/start`, { method: 'POST' }),
  remove: (slot: number) => request<{ ok: boolean; message: string }>(`/api/disks/${slot}/remove/start`, { method: 'POST' }),
  startBatch: (slots: number[]) => request<{ ok: boolean; message: string }>('/api/disks/empty/batch/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slots }),
  }),
  batchStatus: () => request<EmptyDiskBatchJobState>('/api/disks/empty/batch/status'),
  commitBatch: (slots: number[]) => request<{ ok: boolean; message: string }>('/api/disks/empty/batch/commit', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slots }),
  }),
  cancel: () => request<{ ok: boolean; message: string }>('/api/disks/empty/cancel', { method: 'POST' }),
  status: () => request<EmptyDiskJobState>('/api/disks/empty/status'),
};
