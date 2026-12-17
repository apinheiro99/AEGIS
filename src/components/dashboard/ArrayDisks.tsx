import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../../hooks/useSettings';
import { deriveDisks } from '../../selectors/disks';
import { deriveParityViewModel } from '../../selectors/parity';
import { useArrayStatus } from '../../state/useArrayStatus';
import { DataDiskCard, ParityDiskCard } from './DiskCard';


interface ArrayDisksProps {
  showManageLink?: boolean;
}

export function ArrayDisks({ showManageLink }: ArrayDisksProps = {}) {
  const { t } = useTranslation('dashboard');
  const { status, temps, diskHealths, diskTypes, diskTransports, spinStates, selectDisk, parityPending, parityAction } = useArrayStatus();
  const { settings } = useSettings();
  if (!status) return null;

  const { parity, data } = deriveDisks(status, temps, diskHealths, diskTypes, diskTransports, spinStates, settings?.diskLabels ?? {});
  // A new-disk clear reuses the same resync status a parity check would - reuse the same view
  // model, just route it to the clearing disk's own card instead of the Parity Check card. Only
  // once the clear is actually running, though (see ParityCheckCard's own comment) - while it's
  // merely queued, this card has no Start control of its own (Pause/Cancel assume something's
  // already going), so the disk stays on its normal card (showing its plain "New" status) and the
  // Parity Check card is where Start actually lives.
  const clearingView = deriveParityViewModel(status, parityPending, parityAction);
  const clearingDiskIds =
    clearingView.isClearing && clearingView.isRunning
      ? data.filter((d) => d.rawStatus === 'DISK_NEW' || d.rawStatus === 'DISK_DSBL_NEW').map((d) => d.id)
      : [];

  return (
    <div>
      <div className="disk-section-head">
        <div className="eyebrow disk-section-label">{t('ArrayDisks.arrayDisks')}</div>
        {showManageLink && (
          <Link to="/disks" className="disk-section-link">
            {t('ArrayDisks.manageDisks')} &rarr;
          </Link>
        )}
      </div>

      {parity.length > 0 && (
        <div className="disk-grid parity-disk-grid">
          {parity.map((disk) => {
            const action = status.resync.action.trim().toUpperCase();
            const rebuildingThisParity = clearingView.isRunning && !clearingView.isClearing &&
              ((disk.slot === 0 && action === 'RECON P') || (disk.slot === 29 && action === 'RECON Q'));
            return (
              <ParityDiskCard
                key={disk.id}
                disk={disk}
                rebuilding={rebuildingThisParity ? clearingView : undefined}
                io={status.io?.find((sample) => sample.slot === disk.slot)}
                onClick={() => selectDisk(disk.id)}
              />
            );
          })}
        </div>
      )}

      <div className="disk-grid">
        {data.map((disk) => (
          <DataDiskCard
            key={disk.id}
            disk={disk}
            onClick={() => selectDisk(disk.id)}
            clearing={clearingDiskIds.includes(disk.id) ? clearingView : undefined}
            io={status.io?.find((sample) => sample.slot === disk.slot)}
          />
        ))}
      </div>
    </div>
  );
}
