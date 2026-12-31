import { useTranslation } from 'react-i18next';
import { ArrayDisks } from '../components/dashboard/ArrayDisks';
import { ArrayErrorCard } from '../components/dashboard/ArrayErrorCard';
import { DiskQueueCard } from '../components/dashboard/DiskQueueCard';
import { ParityCheckCard } from '../components/dashboard/ParityCheckCard';
import { SharesCard } from '../components/dashboard/SharesCard';
import { StatCards } from '../components/dashboard/StatCards';
import { SystemCard } from '../components/dashboard/SystemCard';
import { ArrayActionErrorBanner } from '../components/shared/ArrayActionErrorBanner';
import { useArrayStatus } from '../state/useArrayStatus';

export function DashboardPage() {
  const { t } = useTranslation('pages');
  const { status, loadState, error, actionError } = useArrayStatus();

  return (
    <div className="dashboard">
      <div className="dashboard__main">
        {loadState === 'loading' && !status && <div className="status-note">{t('DashboardPage.loadingArrayStatus')}</div>}
        {/* 'not-configured' (no array ever created) is expected on a fresh install - OnboardingGate
            covers this with the setup wizard instead of a scary error banner. */}
        {loadState === 'error' && error && <div className="status-note status-note--error">{error}</div>}
        {actionError && <ArrayActionErrorBanner actionError={actionError} />}
        {status && (
          <>
            <StatCards />
            <ArrayErrorCard />
            <ParityCheckCard />
            <DiskQueueCard />
          </>
        )}
      </div>

      <div className="dashboard__sidebar">
        <SystemCard />
        <SharesCard />
      </div>

      {status && (
        <div className="dashboard__array">
          <ArrayDisks showManageLink />
        </div>
      )}
    </div>
  );
}
