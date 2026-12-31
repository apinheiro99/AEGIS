import { request } from './request';
import type { AppSettings, AppSettingsUpdate, NotificationEventDef } from '../types/settingsApi';

export const settingsApi = {
  getSettings: () => request<AppSettings>('/api/settings'),
  updateSettings: (patch: AppSettingsUpdate) =>
    request<AppSettings>('/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  getNotificationEvents: () => request<NotificationEventDef[]>('/api/settings/notification-events'),
  getPathSuggestions: (path: string) => request<{ suggestions: string[] }>(`/api/settings/path-suggestions?path=${encodeURIComponent(path)}`),
};
