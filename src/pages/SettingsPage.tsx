import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '../api/authApi';
import { nmdApi } from '../api/nmdApi';
import { systemApi } from '../api/systemApi';
import { ApiTokensSection } from '../components/settings/ApiTokensSection';
import { ConfigRestoreWizard } from '../components/settings/ConfigRestoreWizard';
import { ImportArrayWizard } from '../components/settings/ImportArrayWizard';
import { LogsSection } from '../components/settings/LogsSection';
import { RetentionSettingsSection } from '../components/settings/RetentionSettingsSection';
import { NotificationEventToggles } from '../components/settings/NotificationEventToggles';
import { RestoreFromLocalWizard } from '../components/settings/RestoreFromLocalWizard';
import { ScheduleFields } from '../components/settings/ScheduleFields';
import { ServicesSection } from '../components/settings/ServicesSection';
import { UpdateSection } from '../components/settings/UpdateSection';
import { PathAutocomplete } from '../components/shared/PathAutocomplete';
import { ReloadDriverPrompt } from '../components/shared/ReloadDriverPrompt';
import { StepUpModal } from '../components/shared/StepUpModal';
import { ToggleSwitch } from '../components/shared/ToggleSwitch';
import { useSettings } from '../hooks/useSettings';
import { useSystemStats } from '../hooks/useSystemStats';
import { type ThemePreference, useTheme } from '../hooks/useTheme';
import { SUPPORTED_LANGUAGES, useLanguage } from '../hooks/useLanguage';
import { deriveProtection } from '../selectors/status';
import { useOnboarding } from '../state/OnboardingContext';
import { useArrayStatus } from '../state/useArrayStatus';
import { useAuth } from '../state/useAuth';
import type { NotificationChannelToggle, NotificationEventType } from '../types/settingsApi';
import type { BackupCategoryId } from '../types/systemApi';
import { formatMemLabel, formatUptime } from '../utils/format';
import { createRetentionAutosave } from '../utils/retentionAutosave';

const SECTIONS = [
  { id: 'about' },
  { id: 'appearance' },
  { id: 'array' },
  { id: 'backups' },
  { id: 'network' },
  { id: 'notifications' },
  { id: 'parity' },
  { id: 'shares' },
  { id: 'recovery' },
  { id: 'security' },
  { id: 'services' },
  { id: 'logs' },
  { id: 'update' },
] as const;

// Every valid deep-link target, e.g. /settings#recovery - kept as a real Set (not just trusting
// the hash) so an arbitrary/stale/typo'd hash falls back to the default section instead of
// silently leaving the sidebar on "About" while some other card is actually showing.
const SECTION_IDS = new Set<string>(SECTIONS.map((s) => s.id));

// Resolves the section a hash like "#parity" names, falling back to the default when the hash is
// absent or doesn't match a real section (a stale link, a typo). Shared by the initial state (so a
// direct load of /settings#parity renders straight into Parity, no flash of About first) and the
// location.hash effect below (so a Link/back-forward navigation while already on /settings, which
// doesn't remount, still lands on the right section).
function sectionFromHash(hash: string): (typeof SECTIONS)[number]['id'] {
  const id = hash.replace(/^#/, '');
  return id && SECTION_IDS.has(id) ? (id as (typeof SECTIONS)[number]['id']) : 'about';
}

export function SettingsPage() {
  const { t } = useTranslation('pages');
  const location = useLocation();
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState<(typeof SECTIONS)[number]['id']>(() => sectionFromHash(window.location.hash));
  // Sidebar search - filters SECTIONS down to whichever ones actually contain the query, read
  // straight from each card's own rendered text (settingsMainRef, matched via each card's
  // data-section-id) rather than a hand-maintained index of every field's title/description. Every
  // settings-card always renders regardless of activeSection (see `settings-hidden`, a display:none
  // class, not a conditional unmount) specifically so this can find text in a section that isn't
  // the one currently showing - textContent works on a display:none element exactly like a visible
  // one. null = no active search, show every section (the normal, everyday state).
  const [settingsSearch, setSettingsSearch] = useState('');
  const [matchingSectionIds, setMatchingSectionIds] = useState<Set<string> | null>(null);
  const settingsMainRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const query = settingsSearch.trim().toLowerCase();
    if (!query) {
      setMatchingSectionIds(null);
      return;
    }
    const matches = new Set<string>();
    settingsMainRef.current?.querySelectorAll<HTMLElement>('[data-section-id]').forEach((el) => {
      const id = el.dataset.sectionId;
      if (id && el.textContent?.toLowerCase().includes(query)) matches.add(id);
    });
    setMatchingSectionIds(matches);
  }, [settingsSearch]);
  // Which Recovery-hub restore dialog is open, if any - `source` picks upload vs. local
  // (ConfigRestoreWizard vs. RestoreFromLocalWizard, both sharing the same review/confirm/result flow
  // once a preview comes back), `focusCategory` set to 'array' for the "recover just the array" entry
  // points, which reuse the exact same two sources rather than a separate flow - see
  // ConfigRestoreWizard's own doc comment on that prop.
  const [restoreDialog, setRestoreDialog] = useState<{ source: 'upload' | 'local'; focusCategory?: BackupCategoryId } | null>(null);
  // Deep-linking, e.g. the "Recovery ->" links on the Backups cards: /settings#recovery. Reacts to
  // location.hash rather than only running once on mount, since clicking a Link to a new hash
  // while already on /settings is a same-component navigation (no remount) in this SPA. Also
  // catches browser back/forward between sections, since selectSection() below pushes a real
  // history entry per section.
  useEffect(() => {
    setActiveSection(sectionFromHash(location.hash));
  }, [location.hash]);
  // The other direction: picking a section from the sidebar updates the URL to match, so a reload
  // (or just copying the address bar) lands back on the same section instead of always resetting to
  // About. A real history entry per section (not `replace`) so back/forward step through them too,
  // consistent with the "Recovery ->" links already doing a normal push navigation.
  const selectSection = (id: (typeof SECTIONS)[number]['id']) => {
    setActiveSection(id);
    navigate(`#${id}`);
  };
  const { settings, loadState, error, saving, saveError, update } = useSettings();
  const { preference: themePreference, setPreference: setThemePreference } = useTheme();
  const { language, setLanguage } = useLanguage();
  const stats = useSystemStats();
  const { status, refresh: refreshArrayStatus } = useArrayStatus();
  const { replay } = useOnboarding();
  const { refreshStatus: refreshAuthStatus } = useAuth();
  const dataDisks = (status?.disks ?? []).filter((d) => d.type === 'data').map((d) => ({ slot: d.slot, label: t('SettingsPage.backups.diskLabel', { slot: d.slot }) }));

  const [labelDraft, setLabelDraft] = useState('');
  const [labelResult, setLabelResult] = useState<string | null>(null);
  const [labelError, setLabelError] = useState<string | null>(null);
  const [labelSaving, setLabelSaving] = useState(false);

  const [eventTypesDraft, setEventTypesDraft] = useState<Record<NotificationEventType, NotificationChannelToggle>>({} as Record<NotificationEventType, NotificationChannelToggle>);

  const [minFreeSpaceDraft, setMinFreeSpaceDraft] = useState('');
  const [minFreeSpaceSaving, setMinFreeSpaceSaving] = useState(false);
  const [minFreeSpaceError, setMinFreeSpaceError] = useState<string | null>(null);

  const [trustProxyAddressDraft, setTrustProxyAddressDraft] = useState('');


  const [paritySchedEnabled, setParitySchedEnabled] = useState(false);
  const [paritySchedFrequency, setParitySchedFrequency] = useState<'daily' | 'weekly' | 'monthly' | 'cron'>('weekly');
  const [paritySchedDay, setParitySchedDay] = useState(0);
  const [paritySchedDayOfMonth, setParitySchedDayOfMonth] = useState(1);
  const [paritySchedHour, setParitySchedHour] = useState(2);
  const [paritySchedSaving, setParitySchedSaving] = useState(false);

  const [cpuTempThresholdDraft, setCpuTempThresholdDraft] = useState('');
  const [diskTempThresholdDraft, setDiskTempThresholdDraft] = useState('');
  const [cpuTempThresholdSaving, setCpuTempThresholdSaving] = useState(false);
  const [diskTempThresholdSaving, setDiskTempThresholdSaving] = useState(false);
  const [cpuTempThresholdError, setCpuTempThresholdError] = useState<string | null>(null);
  const [diskTempThresholdError, setDiskTempThresholdError] = useState<string | null>(null);

  const [backupSchedEnabled, setBackupSchedEnabled] = useState(false);
  const [backupSchedScope, setBackupSchedScope] = useState<'config' | 'configAppdata'>('config');
  const [backupSchedHour, setBackupSchedHour] = useState(3);
  const [backupDestMode, setBackupDestMode] = useState<'boot' | 'array' | 'custom'>('custom');
  const [backupDestDiskSlot, setBackupDestDiskSlot] = useState<number | null>(null);
  const [backupDestCustomPath, setBackupDestCustomPath] = useState('');
  const [backupRetentionDraft, setBackupRetentionDraft] = useState('7');
  const [backupRetentionStatus, setBackupRetentionStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const backupRetentionAutosave = useRef<ReturnType<typeof createRetentionAutosave<number>> | null>(null);
  const [backupSchedSaving, setBackupSchedSaving] = useState(false);
  const [backupSchedError, setBackupSchedError] = useState<string | null>(null);
  const [backupRunning, setBackupRunning] = useState(false);
  const [backupRunResult, setBackupRunResult] = useState<string | null>(null);
  const [backupRunError, setBackupRunError] = useState<string | null>(null);

  const [showImportWizard, setShowImportWizard] = useState(false);

  const [newPasswordDraft, setNewPasswordDraft] = useState('');
  const [confirmPasswordDraft, setConfirmPasswordDraft] = useState('');
  const [confirmingPasswordChange, setConfirmingPasswordChange] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Only seed the drafts the first time data arrives - re-syncing on every
  // later status/settings poll would clobber whatever the user is mid-typing
  // (hit this live: typing right after navigating, before the first status
  // fetch resolved, silently reverted the field).
  const labelInitialized = useRef(false);
  const minFreeSpaceInitialized = useRef(false);
  const trustProxyAddressInitialized = useRef(false);
  const eventTypesInitialized = useRef(false);
  const paritySchedInitialized = useRef(false);
  const tempThresholdInitialized = useRef(false);
  const backupSchedInitialized = useRef(false);

  useEffect(() => {
    if (status && !labelInitialized.current) {
      setLabelDraft(status.array.label);
      labelInitialized.current = true;
    }
  }, [status]);

  useEffect(() => {
    if (settings && !eventTypesInitialized.current) {
      setEventTypesDraft(settings.notifications.eventTypes);
      eventTypesInitialized.current = true;
    }
  }, [settings]);

  useEffect(() => {
    if (settings && !minFreeSpaceInitialized.current) {
      setMinFreeSpaceDraft(String(settings.minFreeSpaceGb));
      minFreeSpaceInitialized.current = true;
    }
  }, [settings]);

  useEffect(() => {
    if (settings && !trustProxyAddressInitialized.current) {
      setTrustProxyAddressDraft(settings.trustProxyAddress);
      trustProxyAddressInitialized.current = true;
    }
  }, [settings]);

  useEffect(() => {
    if (settings && !paritySchedInitialized.current) {
      setParitySchedEnabled(settings.paritySchedule.enabled);
      setParitySchedFrequency(settings.paritySchedule.frequency);
      setParitySchedDay(settings.paritySchedule.dayOfWeek);
      setParitySchedDayOfMonth(settings.paritySchedule.dayOfMonth);
      setParitySchedHour(settings.paritySchedule.hour);
      paritySchedInitialized.current = true;
    }
  }, [settings]);

  useEffect(() => {
    if (settings && !tempThresholdInitialized.current) {
      setCpuTempThresholdDraft(String(settings.tempAlerts.cpuWarnAboveCelsius));
      setDiskTempThresholdDraft(String(settings.tempAlerts.diskWarnAboveCelsius));
      tempThresholdInitialized.current = true;
    }
  }, [settings]);

  useEffect(() => {
    if (settings && !backupSchedInitialized.current) {
      setBackupSchedEnabled(settings.backupSchedule.enabled);
      setBackupSchedScope(settings.backupSchedule.scope);
      setBackupSchedHour(settings.backupSchedule.hour);
      setBackupDestMode(settings.backupSchedule.destination.mode);
      setBackupDestDiskSlot(settings.backupSchedule.destination.diskSlot);
      setBackupDestCustomPath(settings.backupSchedule.destination.customPath);
      setBackupRetentionDraft(String(settings.backupSchedule.retentionDays));
      backupSchedInitialized.current = true;
    }
  }, [settings]);

  useEffect(() => {
    const coordinator = createRetentionAutosave<number>(
      (retentionDays) => update({ backupSchedule: { retentionDays } }),
      setBackupRetentionStatus,
    );
    backupRetentionAutosave.current = coordinator;
    return () => {
      coordinator.dispose();
      backupRetentionAutosave.current = null;
    };
  }, [update]);

  useEffect(() => {
    if (!settings || !backupSchedInitialized.current) return;
    const retentionDays = Number(backupRetentionDraft);
    if (!Number.isSafeInteger(retentionDays) || retentionDays < 1) return;
    if (retentionDays === settings.backupSchedule.retentionDays) return;
    backupRetentionAutosave.current?.schedule(retentionDays);
  }, [backupRetentionDraft, settings]);

  const arrayStarted = status?.array.state === 'STARTED';

  const saveLabel = async () => {
    setLabelSaving(true);
    setLabelError(null);
    setLabelResult(null);
    try {
      const result = await nmdApi.setLabel(labelDraft.trim());
      setLabelResult(result.message);
    } catch (err) {
      setLabelError((err as Error).message);
    } finally {
      setLabelSaving(false);
    }
  };

  const toggleEventChannel = (eventType: NotificationEventType, channel: keyof NotificationChannelToggle, enabled: boolean) => {
    setEventTypesDraft((prev) => ({
      ...prev,
      [eventType]: { ...prev[eventType], [channel]: enabled },
    }));
    update({
      notifications: { eventTypes: { [eventType]: { [channel]: enabled } } },
    });
  };


  const toggleMoveOnEnospc = async () => {
    if (!settings) return;
    const next = !settings.moveOnEnospc;
    if (!next) {
      const confirmed = window.confirm(
        'Disable Move on ENOSPC?\n\nIf a write fills the physical disk mergerfs selected, the write can fail with “No space left on device” even when other disks in the pool still have free space. Large media copies are especially vulnerable.\n\nDisable anyway?'
      );
      if (!confirmed) return;
    }
    await update({ moveOnEnospc: next });
  };

  const saveMinFreeSpace = async () => {
    const value = Number(minFreeSpaceDraft);
    if (!Number.isInteger(value) || value < 0) {
      setMinFreeSpaceError(t('SettingsPage.shares.minFreeSpaceError'));
      return;
    }
    setMinFreeSpaceSaving(true);
    setMinFreeSpaceError(null);
    await update({ minFreeSpaceGb: value });
    setMinFreeSpaceSaving(false);
  };

  // Validation itself happens server-side (resolveTrustProxyValue, backend/src/auth/trustProxy.ts
  // - a hostname needs a real DNS lookup, not something worth duplicating here) - update() itself
  // never throws (it swallows failures into the shared saving/saveError below), so that's what
  // actually surfaces a bad address, same as every other settings field in this file.
  const saveTrustProxyAddress = () => update({ trustProxyAddress: trustProxyAddressDraft.trim() });

  const saveParitySchedule = async () => {
    setParitySchedSaving(true);
    await update({
      paritySchedule: {
        enabled: paritySchedEnabled,
        frequency: paritySchedFrequency,
        dayOfWeek: paritySchedDay,
        dayOfMonth: paritySchedDayOfMonth,
        hour: paritySchedHour,
      },
    });
    setParitySchedSaving(false);
  };

  const saveCpuTempThreshold = async () => {
    const value = Number(cpuTempThresholdDraft);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      setCpuTempThresholdError(t('SettingsPage.notifications.tempThresholdError'));
      return;
    }
    setCpuTempThresholdSaving(true);
    setCpuTempThresholdError(null);
    await update({ tempAlerts: { cpuWarnAboveCelsius: value } });
    setCpuTempThresholdSaving(false);
  };

  const saveDiskTempThreshold = async () => {
    const value = Number(diskTempThresholdDraft);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      setDiskTempThresholdError(t('SettingsPage.notifications.tempThresholdError'));
      return;
    }
    setDiskTempThresholdSaving(true);
    setDiskTempThresholdError(null);
    await update({ tempAlerts: { diskWarnAboveCelsius: value } });
    setDiskTempThresholdSaving(false);
  };

  const saveBackupSchedule = async () => {
    if (backupDestMode === 'array' && backupDestDiskSlot === null) {
      setBackupSchedError(t('SettingsPage.backups.destDiskError'));
      return;
    }
    if (backupDestMode === 'custom' && !backupDestCustomPath.trim()) {
      setBackupSchedError(t('SettingsPage.backups.destPathError'));
      return;
    }
    setBackupSchedSaving(true);
    setBackupSchedError(null);
    await update({
      backupSchedule: {
        enabled: backupSchedEnabled,
        scope: backupSchedScope,
        frequency: 'daily',
        hour: backupSchedHour,
        cronExpression: '',
        destination: {
          mode: backupDestMode,
          diskSlot: backupDestMode === 'array' ? backupDestDiskSlot : null,
          customPath: backupDestCustomPath.trim(),
        },
      },
    });
    setBackupSchedSaving(false);
  };

  const runBackupNow = async () => {
    setBackupRunning(true);
    setBackupRunError(null);
    setBackupRunResult(null);
    try {
      const { bytes } = await systemApi.runBackupNow();
      const sizeLabel = bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
      setBackupRunResult(t('SettingsPage.backups.backupWrittenResult', { size: sizeLabel }));
    } catch (err) {
      setBackupRunError((err as Error).message);
    } finally {
      setBackupRunning(false);
    }
  };

  // Validates the new/confirm pair client-side, then hands off to the StepUpModal for the actual
  // current-password re-verification - see changePassword's onConfirm in the JSX below.
  const startPasswordChange = () => {
    if (newPasswordDraft !== confirmPasswordDraft) {
      setPasswordError(t('SettingsPage.security.passwordMismatchError'));
      return;
    }
    setPasswordError(null);
    setConfirmingPasswordChange(true);
  };

  return (
    <div className="page">
      <div className="page-title">{t('SettingsPage.pageTitle')}</div>

      {loadState === 'error' && <div className="status-note status-note--error">{error}</div>}

      <div className="settings-layout">
        <aside className="settings-sidebar">
          <input
            type="text"
            className="history-input settings-search"
            value={settingsSearch}
            onChange={(e) => setSettingsSearch(e.target.value)}
            placeholder={t('SettingsPage.searchPlaceholder')}
            aria-label={t('SettingsPage.searchPlaceholder')}
          />
          {matchingSectionIds && matchingSectionIds.size === 0 ? (
            <div className="settings-search-empty">{t('SettingsPage.searchNoResults')}</div>
          ) : (
            SECTIONS.filter((s) => !matchingSectionIds || matchingSectionIds.has(s.id)).map((s) => (
              <button key={s.id} type="button" className={`category-item${activeSection === s.id ? ' category-item--active' : ''}`} onClick={() => selectSection(s.id)}>
                {t(`SettingsPage.sections.${s.id}`)}
              </button>
            ))
          )}
        </aside>

        <div className="settings-main" ref={settingsMainRef}>
          <div className={`settings-card${activeSection === 'about' ? '' : ' settings-hidden'}`} data-section-id="about">
            <div className="settings-card__title">{t('SettingsPage.about.title')}</div>
            <div className="settings-info-grid">
              <InfoRow label={t('SettingsPage.about.hostnameLabel')} value={stats?.hostname ?? '-'} />
              <InfoRow label={t('SettingsPage.about.uptimeLabel')} value={stats ? formatUptime(stats.uptimeSeconds) : '-'} />
              <InfoRow label={t('SettingsPage.about.cpuLabel')} value={stats ? `${Math.round(stats.cpuPercent)}%` : '-'} />
              <InfoRow label={t('SettingsPage.about.memoryLabel')} value={stats ? formatMemLabel(stats.memUsedBytes, stats.memTotalBytes) : '-'} />
              <InfoRow label={t('SettingsPage.about.arrayLabelLabel')} value={status?.array.label || '(unset)'} />
              <InfoRow label={t('SettingsPage.about.arrayHealthLabel')} value={status ? deriveProtection(status).short : '-'} />
              <InfoRow label={t('SettingsPage.about.arraySizeLabel')} value={status ? `${status.array.size.data_disk_count} ${t('SettingsPage.about.dataDiskUnit')}${status.array.size.data_disk_count === 1 ? '' : 's'}, ${status.array.size.data_gb} ${t('SettingsPage.about.gbUnit')}` : '-'} />
              <InfoRow label={t('SettingsPage.about.superblockLabel')} value={status?.array.superblock ?? '-'} mono />
            </div>

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.about.timeFormatFieldTitle')}</div>
              <div className="settings-field__row">
                <select className="history-input" style={{ width: '100%' }} value={settings?.timeFormat ?? '12h'} onChange={(e) => update({ timeFormat: e.target.value as '12h' | '24h' })} disabled={!settings || saving}>
                  <option value="12h">{t('SettingsPage.about.timeFormat12h')}</option>
                  <option value="24h">{t('SettingsPage.about.timeFormat24h')}</option>
                </select>
              </div>
            </div>

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.about.setupTourTitle')}</div>
              <div className="toggle-row__desc">{t('SettingsPage.about.setupTourDesc')}</div>
              <button type="button" className="btn" style={{ marginTop: 6 }} onClick={replay}>
                {t('SettingsPage.about.replayButton')}
              </button>
            </div>

          </div>

          <div className={`settings-card${activeSection === 'network' ? '' : ' settings-hidden'}`} data-section-id="network">
            <div className="settings-card__title">{t('SettingsPage.network.title')}</div>
            <div className="toggle-row__desc" style={{ marginBottom: 10 }}>
              {t('SettingsPage.network.ifaceAddressesDesc')}
            </div>
            {!stats ? (
              <div className="status-note">{t('SettingsPage.network.loading')}</div>
            ) : stats.networkInterfaces.length === 0 ? (
              <div className="status-note">{t('SettingsPage.network.noInterfaces')}</div>
            ) : (
              stats.networkInterfaces.map((iface, i) => (
                <div key={iface.name} className={`toggle-row${i > 0 ? ' toggle-row--bordered' : ''}`}>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      width: '100%',
                    }}
                  >
                    <div className="toggle-row__title">{iface.name}</div>
                    <InfoRow label={t('SettingsPage.network.ipv4Label')} value={iface.ipv4.join(', ') || '-'} mono />
                    <InfoRow label={t('SettingsPage.network.ipv6Label')} value={iface.ipv6.join(', ') || '-'} mono />
                    <InfoRow label={t('SettingsPage.network.macLabel')} value={iface.mac ?? '-'} mono />
                  </div>
                </div>
              ))
            )}
          </div>

          <div className={`settings-card${activeSection === 'appearance' ? '' : ' settings-hidden'}`} data-section-id="appearance">
            <div className="settings-card__title">{t('SettingsPage.appearance.title')}</div>
            <div className="settings-field">
              <div className="toggle-row__title">{t('SettingsPage.appearance.themeLabel')}</div>
              <div className="settings-field__row">
                <select className="history-input" value={themePreference} onChange={(e) => setThemePreference(e.target.value as ThemePreference)}>
                  <option value="system">{t('SettingsPage.appearance.themeSystem')}</option>
                  <option value="light">{t('SettingsPage.appearance.themeLight')}</option>
                  <option value="dark">{t('SettingsPage.appearance.themeDark')}</option>
                </select>
              </div>
            </div>
            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.appearance.languageLabel')}</div>
              <div className="toggle-row__desc">{t('SettingsPage.appearance.languageDesc')}</div>
              <div className="settings-field__row">
                <select className="history-input" value={language} onChange={(e) => setLanguage(e.target.value)}>
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className={`settings-card${activeSection === 'array' ? '' : ' settings-hidden'}`} data-section-id="array">
            <div className="settings-card__title">{t('SettingsPage.array.title')}</div>
            <div className="toggle-row">
              <div>
                <div className="toggle-row__title">{t('SettingsPage.array.turboWriteTitle')}</div>
                <div className="toggle-row__desc">{t('SettingsPage.array.turboWriteDesc')}</div>
              </div>
              <ToggleSwitch on={settings?.turboWrite ?? false} onToggle={() => settings && update({ turboWrite: !settings.turboWrite })} label={t('SettingsPage.array.turboWriteTitle')} disabled={!settings || saving} />
            </div>
            {saveError && <div className="status-note status-note--error">{saveError}</div>}

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.array.spinDownTitle')}</div>
              <div className="toggle-row__desc">{t('SettingsPage.array.spinDownDesc')}</div>
              <div className="settings-field__row">
                <select
                  className="history-input"
                  value={settings?.spinDownTimeoutMinutes ?? 0}
                  onChange={(e) => update({ spinDownTimeoutMinutes: Number(e.target.value) })}
                  disabled={!settings || saving}
                >
                  <option value={0}>{t('SettingsPage.array.spinDownNever')}</option>
                  <option value={5}>{t('SettingsPage.array.spinDownMinutes', { count: 5 })}</option>
                  <option value={10}>{t('SettingsPage.array.spinDownMinutes', { count: 10 })}</option>
                  <option value={15}>{t('SettingsPage.array.spinDownMinutes', { count: 15 })}</option>
                  <option value={20}>{t('SettingsPage.array.spinDownMinutes', { count: 20 })}</option>
                  <option value={30}>{t('SettingsPage.array.spinDownMinutes', { count: 30 })}</option>
                  <option value={60}>{t('SettingsPage.array.spinDownHours', { count: 1 })}</option>
                  <option value={120}>{t('SettingsPage.array.spinDownHours', { count: 2 })}</option>
                  <option value={180}>{t('SettingsPage.array.spinDownHours', { count: 3 })}</option>
                  <option value={240}>{t('SettingsPage.array.spinDownHours', { count: 4 })}</option>
                  <option value={300}>{t('SettingsPage.array.spinDownHours', { count: 5 })}</option>
                </select>
              </div>
            </div>

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.array.arrayLabelFieldTitle')}</div>
              <div className="settings-field__row">
                <input className="history-input" style={{ width: '100%' }} value={labelDraft} onChange={(e) => setLabelDraft(e.target.value)} placeholder={t('SettingsPage.array.arrayLabelPlaceholder')} disabled={!status} />
                <button type="button" className="btn" disabled={labelSaving || !status} onClick={saveLabel}>
                  {labelSaving ? t('SettingsPage.saving') : t('SettingsPage.save')}
                </button>
              </div>
              {arrayStarted && <div className="toggle-row__desc">{t('SettingsPage.array.arrayMustBeStoppedDesc')}</div>}
              {labelResult && <div className="status-note">{labelResult}</div>}
              {labelError && <div className="status-note status-note--error">{labelError}</div>}
            </div>

            <div className="toggle-row toggle-row--bordered">
              <div>
                <div className="toggle-row__title">{t('SettingsPage.array.superblockPathTitle')}</div>
                <div className="toggle-row__desc toggle-row__desc--mono">{status?.array.superblock ?? '-'}</div>
              </div>
            </div>

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.array.reloadDriverTitle')}</div>
              <div className="toggle-row__desc">{t('SettingsPage.array.reloadDriverDesc')}</div>
              <div className="settings-field__row" style={{ marginTop: 8 }}>
                <ReloadDriverPrompt description={t('SettingsPage.array.reloadDriverPromptDesc')} onReloaded={refreshArrayStatus} />
              </div>
            </div>
          </div>

          <div className={`settings-card${activeSection === 'services' ? '' : ' settings-hidden'}`} data-section-id="services">
            <div className="settings-card__title">{t('SettingsPage.sections.services')}</div>
            <ServicesSection />
          </div>

          <div className={`settings-card${activeSection === 'logs' ? '' : ' settings-hidden'}`} data-section-id="logs">
            <div className="settings-card__title">{t('SettingsPage.logs.title')}</div>
            <RetentionSettingsSection />
            <LogsSection active={activeSection === 'logs'} />
          </div>

          <div className={`settings-card${activeSection === 'parity' ? '' : ' settings-hidden'}`} data-section-id="parity">
            <div className="settings-card__title">{t('SettingsPage.parity.title')}</div>
            <div className="toggle-row">
              <div>
                <div className="toggle-row__title">{t('SettingsPage.parity.autoCheckTitle')}</div>
                <div className="toggle-row__desc">{t('SettingsPage.parity.autoCheckDesc')}</div>
              </div>
              <ToggleSwitch on={paritySchedEnabled} onToggle={() => setParitySchedEnabled((v) => !v)} label={t('SettingsPage.parity.autoCheckTitle')} disabled={!settings} />
            </div>
            <div className="settings-field toggle-row--bordered">
              <ScheduleFields frequency={paritySchedFrequency} onFrequencyChange={setParitySchedFrequency} dayOfWeek={paritySchedDay} onDayOfWeekChange={setParitySchedDay} dayOfMonth={paritySchedDayOfMonth} onDayOfMonthChange={setParitySchedDayOfMonth} hour={paritySchedHour} onHourChange={setParitySchedHour} hour12={settings?.timeFormat !== '24h'} disabled={!settings} />
              <div className="settings-field__row">
                <button type="button" className="btn" disabled={paritySchedSaving || !settings} onClick={saveParitySchedule}>
                  {paritySchedSaving ? t('SettingsPage.saving') : t('SettingsPage.save')}
                </button>
              </div>
            </div>
          </div>

          <div className={`settings-card${activeSection === 'shares' ? '' : ' settings-hidden'}`} data-section-id="shares">
            <div className="settings-card__title">{t('SettingsPage.shares.title')}</div>
            <div className="toggle-row">
              <div>
                <div className="toggle-row__title">Move on ENOSPC</div>
                <div className="toggle-row__desc">If a selected disk fills during a write, move the file to another eligible disk and continue instead of failing the write while the pool still has free space.</div>
              </div>
              <ToggleSwitch on={settings?.moveOnEnospc ?? true} onToggle={toggleMoveOnEnospc} label="Move on ENOSPC" disabled={!settings} />
            </div>
            {!settings?.moveOnEnospc && (
              <div className="status-note status-note--error">Move on ENOSPC is disabled. A large copy can fail with “No space left on device” when the chosen disk fills even if other pool disks still have free space.</div>
            )}
            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.shares.minFreeSpaceTitle')}</div>
              <div className="toggle-row__desc">{t('SettingsPage.shares.minFreeSpaceDesc')}</div>
              <div className="settings-field__row">
                <input className="history-input" type="number" min={0} step={1} value={minFreeSpaceDraft} onChange={(e) => setMinFreeSpaceDraft(e.target.value)} disabled={!settings} />
                <button type="button" className="btn" disabled={minFreeSpaceSaving || !settings} onClick={saveMinFreeSpace}>
                  {minFreeSpaceSaving ? t('SettingsPage.saving') : t('SettingsPage.save')}
                </button>
              </div>
              {minFreeSpaceError && <div className="status-note status-note--error">{minFreeSpaceError}</div>}
            </div>
          </div>

          <div className={`settings-card${activeSection === 'backups' ? '' : ' settings-hidden'}`} data-section-id="backups">
            <div className="settings-card__title settings-card__title--with-link">
              <span>{t('SettingsPage.backups.title')}</span>
              <div className="settings-card__title-actions">
                {backupRetentionStatus !== 'idle' && (
                  <span className={`backup-retention-pill backup-retention-pill--${backupRetentionStatus}`} role="status">
                    {t(`SettingsPage.backups.retention${backupRetentionStatus[0].toUpperCase()}${backupRetentionStatus.slice(1)}`)}
                  </span>
                )}
                <Link to="/settings#recovery" className="settings-card__title-link">
                  {t('SettingsPage.backups.recoveryLink')}
                </Link>
              </div>
            </div>
            <div className="toggle-row">
              <div>
                <div className="toggle-row__title">{t('SettingsPage.backups.autoBackupTitle')}</div>
                <div className="toggle-row__desc">
                  {t('SettingsPage.backups.autoBackupDesc1')}
                  <br />
                  {t('SettingsPage.backups.autoBackupDesc2')}
                </div>
              </div>
              <ToggleSwitch on={backupSchedEnabled} onToggle={() => setBackupSchedEnabled((v) => !v)} label={t('SettingsPage.backups.autoBackupTitle')} disabled={!settings} />
            </div>

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.backups.backUpNowTitle')}</div>
              <div className="settings-field__row">
                <button type="button" className="btn" disabled={backupRunning || !settings} onClick={runBackupNow} title={t('SettingsPage.backups.backUpNowTooltip')}>
                  {backupRunning && <span className="spinner" aria-hidden="true" />}
                  {backupRunning ? t('SettingsPage.backups.backingUpButton') : t('SettingsPage.backups.backUpNowButton')}
                </button>
                <a className="btn" href={systemApi.bootDiskConfigBackupUrl()} download title={t('SettingsPage.backups.downloadCopyTooltip')}>
                  {t('SettingsPage.backups.downloadCopyButton')}
                </a>
              </div>
              {backupRunResult && <div className="status-note">{backupRunResult}</div>}
              {backupRunError && <div className="status-note status-note--error">{backupRunError}</div>}
            </div>

            {backupSchedEnabled && (
              <>
                <div className="settings-field toggle-row--bordered">
                  <label className="field" style={{ maxWidth: 280 }}>
                    <span className="settings-field__label">{t('SettingsPage.backups.whatToBackUpLabel')}</span>
                    <select className="history-input" value={backupSchedScope} onChange={(e) => setBackupSchedScope(e.target.value as 'config' | 'configAppdata')} disabled={!settings}>
                      <option value="config">{t('SettingsPage.backups.scopeConfig')}</option>
                      <option value="configAppdata">{t('SettingsPage.backups.scopeConfigAppdata')}</option>
                    </select>
                  </label>

                  <div className="toggle-row__title" style={{ marginTop: 10 }}>
                    {t('SettingsPage.backups.destinationTitle')}
                  </div>
                  <div className="settings-field__row">
                    <select
                      className="history-input"
                      value={backupDestMode === 'array' ? `disk-${backupDestDiskSlot}` : backupDestMode}
                      onChange={(e) => {
                        if (e.target.value === 'boot' || e.target.value === 'custom') {
                          setBackupDestMode(e.target.value);
                          setBackupDestDiskSlot(null);
                        } else {
                          setBackupDestMode('array');
                          setBackupDestDiskSlot(Number(e.target.value.replace('disk-', '')));
                        }
                      }}
                      disabled={!settings}
                    >
                      <option value="boot">{t('SettingsPage.backups.bootDiskOption')}</option>
                      {dataDisks.map((d) => (
                        <option key={d.slot} value={`disk-${d.slot}`}>
                          {d.label}
                        </option>
                      ))}
                      <option value="custom">{t('SettingsPage.backups.customOption')}</option>
                    </select>
                  </div>
                  {backupDestMode === 'custom' && (
                    <>
                      <div className="toggle-row__title" style={{ marginTop: 10 }}>
                        {t('SettingsPage.backups.pathTitle')}
                      </div>
                      <div className="settings-field__row">
                        <PathAutocomplete value={backupDestCustomPath} onChange={setBackupDestCustomPath} placeholder={t('SettingsPage.backups.pathPlaceholder')} disabled={!settings} />
                      </div>
                    </>
                  )}

                  <label className="field" style={{ maxWidth: 280, marginTop: 10 }}>
                    <span className="settings-field__label">{t('SettingsPage.backups.retentionDaysLabel')}</span>
                    <input className="history-input" type="number" min={1} step={1} value={backupRetentionDraft} onChange={(e) => setBackupRetentionDraft(e.target.value)} disabled={!settings} />
                  </label>

                  <div className="schedule-row" style={{ marginTop: 10 }}>
                    <div className="schedule-row__label">{t('SettingsPage.backups.scheduleLabel')}</div>
                    <ScheduleFields frequency="daily" onFrequencyChange={() => {}} dayOfWeek={0} onDayOfWeekChange={() => {}} dayOfMonth={1} onDayOfMonthChange={() => {}} hour={backupSchedHour} onHourChange={setBackupSchedHour} hour12={settings?.timeFormat !== '24h'} disabled={!settings} fixedFrequency />
                  </div>

                  <div className="settings-field__row" style={{ marginTop: 10 }}>
                    <button type="button" className="btn" disabled={backupSchedSaving || !settings} onClick={saveBackupSchedule}>
                      {backupSchedSaving ? t('SettingsPage.saving') : t('SettingsPage.save')}
                    </button>
                  </div>
                  {backupSchedError && <div className="status-note status-note--error">{backupSchedError}</div>}
                </div>
              </>
            )}
          </div>

          <div className={`settings-card${activeSection === 'recovery' ? '' : ' settings-hidden'}`} data-section-id="recovery">
            <div className="settings-card__title">{t('SettingsPage.recovery.title')}</div>

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.recovery.restoreConfigTitle')}</div>
              <div className="toggle-row__desc">
                {t('SettingsPage.recovery.restoreConfigDesc')}
              </div>
              <div className="settings-field__row">
                <button type="button" className="btn" onClick={() => setRestoreDialog({ source: 'upload' })}>
                  {t('SettingsPage.recovery.fromUpload')}
                </button>
                <button type="button" className="btn" onClick={() => setRestoreDialog({ source: 'local' })}>
                  {t('SettingsPage.recovery.fromLocal')}
                </button>
              </div>
            </div>

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.recovery.recoverArrayTitle')}</div>
              <div className="toggle-row__desc">
                {t('SettingsPage.recovery.recoverArrayDesc')}
              </div>
              <div className="settings-field__row">
                <button type="button" className="btn" onClick={() => setRestoreDialog({ source: 'upload', focusCategory: 'array' })}>
                  {t('SettingsPage.recovery.fromUpload')}
                </button>
                <button type="button" className="btn" onClick={() => setRestoreDialog({ source: 'local', focusCategory: 'array' })}>
                  {t('SettingsPage.recovery.fromLocal')}
                </button>
              </div>
            </div>

            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.recovery.importArrayTitle')}</div>
              <div className="toggle-row__desc">
                {t('SettingsPage.recovery.importDescPrefix')} <code>.dat</code> {t('SettingsPage.recovery.importDescSuffix')}
              </div>
              <div className="settings-field__row">
                <button type="button" className="btn" onClick={() => setShowImportWizard(true)}>
                  {t('SettingsPage.recovery.importArrayButton')}
                </button>
              </div>
            </div>
          </div>

          {restoreDialog?.source === 'upload' && (
            <ConfigRestoreWizard
              onClose={() => setRestoreDialog(null)}
              focusCategory={restoreDialog.focusCategory}
              title={restoreDialog.focusCategory === 'array' ? t('SettingsPage.recovery.recoverArrayWizardTitle') : t('SettingsPage.recovery.restoreWizardTitle')}
            />
          )}
          {restoreDialog?.source === 'local' && <RestoreFromLocalWizard onClose={() => setRestoreDialog(null)} focusCategory={restoreDialog.focusCategory} />}
          {showImportWizard && <ImportArrayWizard onClose={() => setShowImportWizard(false)} />}

          <div className={`settings-card${activeSection === 'notifications' ? '' : ' settings-hidden'}`} data-section-id="notifications">
            <div className="settings-card__title">{t('SettingsPage.notifications.title')}</div>
            <div className="settings-field toggle-row--bordered">
              <div className="toggle-row__title">{t('SettingsPage.notifications.whichEventsTitle')}</div>
              <NotificationEventToggles
                eventTypes={eventTypesDraft}
                onChange={toggleEventChannel}
                disabled={!settings}
                renderExtra={(eventId) => {
                  if (eventId === 'tempAlertCpu') {
                    return (
                      <div style={{ paddingLeft: 12, paddingBottom: 8 }}>
                        <div className="settings-field__row">
                          <input className="history-input" type="number" min={0} max={100} step={1} value={cpuTempThresholdDraft} onChange={(e) => setCpuTempThresholdDraft(e.target.value)} disabled={!settings} style={{ width: 70 }} />
                          <span className="toggle-row__desc">{t('SettingsPage.notifications.tempUnitCelsius')}</span>
                          <button type="button" className="btn" disabled={cpuTempThresholdSaving || !settings} onClick={saveCpuTempThreshold}>
                            {cpuTempThresholdSaving ? t('SettingsPage.saving') : t('SettingsPage.save')}
                          </button>
                        </div>
                        {cpuTempThresholdError && <div className="status-note status-note--error">{cpuTempThresholdError}</div>}
                      </div>
                    );
                  }
                  if (eventId === 'tempAlertDisk') {
                    return (
                      <div style={{ paddingLeft: 12, paddingBottom: 8 }}>
                        <div className="settings-field__row">
                          <input className="history-input" type="number" min={0} max={100} step={1} value={diskTempThresholdDraft} onChange={(e) => setDiskTempThresholdDraft(e.target.value)} disabled={!settings} style={{ width: 70 }} />
                          <span className="toggle-row__desc">{t('SettingsPage.notifications.tempUnitCelsius')}</span>
                          <button type="button" className="btn" disabled={diskTempThresholdSaving || !settings} onClick={saveDiskTempThreshold}>
                            {diskTempThresholdSaving ? t('SettingsPage.saving') : t('SettingsPage.save')}
                          </button>
                        </div>
                        {diskTempThresholdError && <div className="status-note status-note--error">{diskTempThresholdError}</div>}
                      </div>
                    );
                  }
                  return null;
                }}
              />
            </div>
          </div>

          <div className={`settings-card${activeSection === 'security' ? '' : ' settings-hidden'}`} data-section-id="security">
            <div className="settings-card__title">{t('SettingsPage.security.title')}</div>
            <div className="toggle-row">
              <div>
                <div className="toggle-row__title">{t('SettingsPage.security.trustProxyTitle')}</div>
                <div className="toggle-row__desc">{t('SettingsPage.security.trustProxyDesc')}</div>
              </div>
              <ToggleSwitch on={settings?.trustProxy ?? false} onToggle={() => settings && update({ trustProxy: !settings.trustProxy })} label={t('SettingsPage.security.trustProxyTitle')} disabled={!settings || saving} />
            </div>
            <div className="settings-field">
              <div className="toggle-row__title">{t('SettingsPage.security.trustProxyAddressTitle')}</div>
              <div className="toggle-row__desc">
                {t('SettingsPage.security.trustProxyAddressDesc')}
              </div>
              <div className="settings-field__row">
                <input
                  className="history-input"
                  style={{ flex: 1, minWidth: 200 }}
                  value={trustProxyAddressDraft}
                  onChange={(e) => setTrustProxyAddressDraft(e.target.value)}
                  placeholder={t('SettingsPage.security.trustProxyAddressPlaceholder')}
                  disabled={!settings}
                />
                <button type="button" className="btn" disabled={!settings || saving} onClick={saveTrustProxyAddress}>
                  {saving ? t('SettingsPage.saving') : t('SettingsPage.save')}
                </button>
              </div>
              {saveError && <div className="status-note status-note--error">{saveError}</div>}
            </div>
            <div className="settings-field">
              <div className="toggle-row__title">{t('SettingsPage.security.changePasswordTitle')}</div>
              <div className="toggle-row__desc">{t('SettingsPage.security.changePasswordDesc')}</div>
              <input type="password" className="history-input" style={{ width: '100%' }} value={newPasswordDraft} onChange={(e) => setNewPasswordDraft(e.target.value)} placeholder={t('SettingsPage.security.newPasswordPlaceholder')} autoComplete="new-password" />
              <input type="password" className="history-input" style={{ width: '100%' }} value={confirmPasswordDraft} onChange={(e) => setConfirmPasswordDraft(e.target.value)} placeholder={t('SettingsPage.security.confirmPasswordPlaceholder')} autoComplete="new-password" />
              <div className="settings-field__row">
                <button type="button" className="btn" onClick={startPasswordChange}>
                  {t('SettingsPage.security.changePasswordButton')}
                </button>
              </div>
              {passwordError && <div className="status-note status-note--error">{passwordError}</div>}
              {confirmingPasswordChange && (
                <StepUpModal
                  title={t('SettingsPage.security.stepUpTitle')}
                  description={t('SettingsPage.security.stepUpDesc')}
                  confirmLabel={t('SettingsPage.security.changePasswordButton')}
                  onClose={() => setConfirmingPasswordChange(false)}
                  onConfirm={async (password) => {
                    await authApi.changePassword(password, newPasswordDraft);
                    setNewPasswordDraft('');
                    setConfirmPasswordDraft('');
                    // The response already cleared this session's own cookie too (see
                    // auth/service.ts's changePassword) - resync context state so AuthGate swaps
                    // straight to the login screen instead of leaving this page showing stale
                    // "authenticated" UI against a cookie that no longer verifies.
                    await refreshAuthStatus();
                  }}
                />
              )}
            </div>

            <ApiTokensSection />
          </div>

          <div className={`settings-card${activeSection === 'update' ? '' : ' settings-hidden'}`} data-section-id="update">
            <div className="settings-card__title">{t('SettingsPage.update.title')}</div>
            <UpdateSection />
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="settings-info-row">
      <span className="settings-info-row__label">{label}</span>
      <span className={`settings-info-row__value${mono ? ' settings-info-row__value--mono' : ''}`}>{value}</span>
    </div>
  );
}
