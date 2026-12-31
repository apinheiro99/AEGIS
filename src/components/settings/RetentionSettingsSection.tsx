import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../../hooks/useSettings';
import type { AppSettings } from '../../types/settingsApi';
import {
  createRetentionAutosave,
  formatJournalSizeGb,
  parseOptionalJournalSizeGb,
  parsePositiveRetentionDays,
  type RetentionAutosaveStatus,
} from '../../utils/retentionAutosave';

type RetentionPatch = Partial<AppSettings['retention']>;
type RetentionField = 'metricsDays' | 'activityDays' | 'systemLogDays' | 'systemLogMaxUseBytes';

export function RetentionSettingsSection() {
  const { t } = useTranslation('pages');
  const { settings, update } = useSettings();
  const [metricsDays, setMetricsDays] = useState('');
  const [activityDays, setActivityDays] = useState('');
  const [systemLogDays, setSystemLogDays] = useState('');
  const [systemLogMaxGb, setSystemLogMaxGb] = useState('');
  const [status, setStatus] = useState<RetentionAutosaveStatus>('idle');
  const [validationErrors, setValidationErrors] = useState<Partial<Record<RetentionField, string>>>({});
  const initialized = useRef(false);
  const autosave = useRef<ReturnType<typeof createRetentionAutosave<RetentionPatch>> | null>(null);

  useEffect(() => {
    const coordinator = createRetentionAutosave<RetentionPatch>(
      (patch) => update({ retention: patch }),
      setStatus,
      500,
      (pending, next) => ({ ...pending, ...next }),
    );
    autosave.current = coordinator;
    return () => {
      coordinator.dispose();
      autosave.current = null;
    };
  }, [update]);

  useEffect(() => {
    if (!settings || initialized.current) return;
    setMetricsDays(String(settings.retention.metricsDays));
    setActivityDays(String(settings.retention.activityDays));
    setSystemLogDays(String(settings.retention.systemLogDays));
    setSystemLogMaxGb(formatJournalSizeGb(settings.retention.systemLogMaxUseBytes));
    initialized.current = true;
  }, [settings]);

  const scheduleDay = (key: 'metricsDays' | 'activityDays' | 'systemLogDays', value: string, setDraft: (value: string) => void) => {
    setDraft(value);
    const parsed = parsePositiveRetentionDays(value);
    if (parsed === null) {
      setValidationErrors((previous) => ({ ...previous, [key]: t('SettingsPage.retention.invalidDays') }));
      return;
    }
    setValidationErrors((previous) => ({ ...previous, [key]: undefined }));
    autosave.current?.schedule({ [key]: parsed });
  };

  const scheduleMaxSize = (value: string) => {
    setSystemLogMaxGb(value);
    const parsed = parseOptionalJournalSizeGb(value);
    if (parsed === undefined) {
      setValidationErrors((previous) => ({ ...previous, systemLogMaxUseBytes: t('SettingsPage.retention.invalidMaxSize') }));
      return;
    }
    setValidationErrors((previous) => ({ ...previous, systemLogMaxUseBytes: undefined }));
    autosave.current?.schedule({ systemLogMaxUseBytes: parsed });
  };

  const statusText = status === 'idle' ? '' : t(`SettingsPage.retention.${status}`);
  const fieldError = (key: RetentionField) => validationErrors[key] && (
    <div id={`retention-error-${key}`} className="status-note status-note--error">{validationErrors[key]}</div>
  );

  return (
    <section className="retention-settings" aria-labelledby="retention-settings-title">
      <div className="settings-card__title settings-card__title--with-link">
        <span id="retention-settings-title">{t('SettingsPage.retention.title')}</span>
        {status !== 'idle' && (
          <span
            className={`backup-retention-pill backup-retention-pill--${status}`}
            role="status"
            aria-atomic="true"
          >
            {statusText}
          </span>
        )}
      </div>
      <div className="toggle-row__desc retention-settings__global-note">
        {t('SettingsPage.retention.globalJournalNote')}
      </div>
      <div className="retention-settings__fields">
        <label className="field">
          <span className="settings-field__label">{t('SettingsPage.retention.metricsDays')}</span>
          <input
            className="history-input"
            type="number"
            min={1}
            step={1}
            value={metricsDays}
            onChange={(event) => scheduleDay('metricsDays', event.target.value, setMetricsDays)}
            disabled={!settings}
            aria-invalid={Boolean(validationErrors.metricsDays)}
            aria-describedby={validationErrors.metricsDays ? 'retention-error-metricsDays' : undefined}
          />
          {fieldError('metricsDays')}
        </label>
        <label className="field">
          <span className="settings-field__label">{t('SettingsPage.retention.activityDays')}</span>
          <input
            className="history-input"
            type="number"
            min={1}
            step={1}
            value={activityDays}
            onChange={(event) => scheduleDay('activityDays', event.target.value, setActivityDays)}
            disabled={!settings}
            aria-invalid={Boolean(validationErrors.activityDays)}
            aria-describedby={validationErrors.activityDays ? 'retention-error-activityDays' : undefined}
          />
          {fieldError('activityDays')}
        </label>
        <label className="field">
          <span className="settings-field__label">{t('SettingsPage.retention.systemLogDays')}</span>
          <input
            className="history-input"
            type="number"
            min={1}
            step={1}
            value={systemLogDays}
            onChange={(event) => scheduleDay('systemLogDays', event.target.value, setSystemLogDays)}
            disabled={!settings}
            aria-invalid={Boolean(validationErrors.systemLogDays)}
            aria-describedby={validationErrors.systemLogDays ? 'retention-error-systemLogDays' : undefined}
          />
          {fieldError('systemLogDays')}
        </label>
        <label className="field">
          <span className="settings-field__label">{t('SettingsPage.retention.maxSizeGb')}</span>
          <input
            className="history-input"
            type="number"
            min={0.000000001}
            step="any"
            value={systemLogMaxGb}
            onChange={(event) => scheduleMaxSize(event.target.value)}
            disabled={!settings}
            aria-invalid={Boolean(validationErrors.systemLogMaxUseBytes)}
            aria-describedby={validationErrors.systemLogMaxUseBytes ? 'retention-error-systemLogMaxUseBytes' : undefined}
          />
          {fieldError('systemLogMaxUseBytes')}
        </label>
      </div>
    </section>
  );
}
