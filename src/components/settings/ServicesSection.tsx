import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { servicesApi } from '../../api/servicesApi';
import { deriveServiceStatusView } from '../../selectors/services';
import type { ServiceStatus } from '../../types/servicesApi';

type Action = 'start' | 'stop' | 'restart';

const WARNING_KEYS: Record<string, string> = {
  smb: 'ServicesSection.warningSmb',
  nfs: 'ServicesSection.warningNfs',
};

export function ServicesSection() {
  const { t } = useTranslation('settings');
  const [services, setServices] = useState<ServiceStatus[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    servicesApi.list().then(setServices).catch((err) => setLoadError((err as Error).message));
  }, []);

  const runAction = async (id: string, action: Action) => {
    setBusyId(id);
    setActionError(null);
    try {
      await servicesApi[action](id);
      setServices(await servicesApi.list());
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  if (loadError) return <div className="status-note status-note--error">{loadError}</div>;
  if (!services) return <div className="status-note">{t('ServicesSection.loadingServices')}</div>;

  return (
    <div>
      {actionError && <div className="status-note status-note--error">{actionError}</div>}
      {services.map((service) => {
        const view = deriveServiceStatusView(service.state);
        const busy = busyId === service.id;
        return (
          <div key={service.id}>
            <div className="toggle-row toggle-row--bordered">
              <div>
                <div className="toggle-row__title">{service.label}</div>
                <div className="toggle-row__desc" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="service-status-dot" style={{ background: view.color }} />
                  {view.label}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn" disabled={busy || service.state === 'active'} onClick={() => runAction(service.id, 'start')}>
                  {t('ServicesSection.start')}
                </button>
                <button type="button" className="btn" disabled={busy || service.state === 'inactive'} onClick={() => runAction(service.id, 'stop')}>
                  {t('ServicesSection.stop')}
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => runAction(service.id, 'restart')}>
                  {busy ? t('ServicesSection.working') : t('ServicesSection.restart')}
                </button>
              </div>
            </div>
            {WARNING_KEYS[service.id] && <div className="status-note">{t(WARNING_KEYS[service.id])}</div>}
          </div>
        );
      })}
    </div>
  );
}
