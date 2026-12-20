import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { smartApi } from '../../api/smartApi';
import { useAvailableDevices } from '../../hooks/useAvailableDevices';
import { useArrayStatus } from '../../state/useArrayStatus';
import { diskQueueApi } from '../../api/diskQueueApi';
import { COLORS } from '../../styles/colors';
import type { AvailableDevice } from '../../types/nmdApi';
import { formatBytesHuman } from '../../utils/format';
import { Card } from '../shared/Card';
import { AddDiskDialog } from './AddDiskDialog';
import { UnassignedDeviceDetailPanel } from './UnassignedDeviceDetailPanel';

/** Fetched per row on mount - unassigned devices have no array-wide poll to piggyback on, and
 *  there are normally only a handful of them, so one on-demand call each is cheap enough. Shown as
 *  its own dot+label row, same treatment as DiskCard's .disk-card__health - a colored top border
 *  read as one ambiguous signal instead of an explicit one. */
function useDeviceHealth(device: string): 'passed' | 'failed' | null {
  const [health, setHealth] = useState<'passed' | 'failed' | null>(null);

  useEffect(() => {
    let alive = true;
    smartApi
      .getAttributesByDevice(device)
      .then((attrs) => {
        if (alive) setHealth(attrs?.health ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [device]);

  return health;
}

function DeviceRow({
  device: d,
  onOpen,
  onAdd,
  batch,
  role,
  onRoleChange,
  parityPAvailable,
  parityQAvailable,
}: {
  device: AvailableDevice;
  onOpen: () => void;
  onAdd: () => void;
  batch: boolean;
  role: string;
  onRoleChange: (role: string) => void;
  parityPAvailable: boolean;
  parityQAvailable: boolean;
}) {
  const { t } = useTranslation('diskDetail');
  const health = useDeviceHealth(d.device);
  const healthColor = health === 'failed' ? COLORS.red : health === 'passed' ? COLORS.green : COLORS.textDim;
  const healthLabel = health === 'failed' ? t('UnassignedDevicesCard.smartFailing') : health === 'passed' ? t('UnassignedDevicesCard.smartOk') : t('UnassignedDevicesCard.smartUnknown');

  return (
    <div className="unassigned-device-row" onClick={onOpen}>
      <div className="unassigned-device-row__info">
        <div className="unassigned-device-row__name">{d.model ?? t('UnassignedDevicesCard.unknownDrive')}</div>
        <div className="unassigned-device-row__meta">
          {d.sizeKb != null ? formatBytesHuman(d.sizeKb * 1024) : t('UnassignedDevicesCard.unknownSize')}
          {d.isSSD !== null ? ` · ${d.isSSD ? 'SSD' : 'HDD'}` : ''}
          {d.diskId ? ` · ${d.diskId}` : ''}
          {d.uuid ? ` · ${d.uuid}` : ` · ${t('UnassignedDevicesCard.noFilesystem')}`}
          {d.locked ? ` · ${t('UnassignedDevicesCard.locked')}` : ''}
        </div>
        <span className="disk-card__health" style={{ color: healthColor }}>
          <span className="disk-card__health-dot" style={{ background: healthColor }} />
          {healthLabel}
        </span>
      </div>
      {batch ? (
        <select
          className="history-input"
          style={{ minWidth: 170 }}
          disabled={d.locked || !d.diskId || !d.sizeKb}
          value={role}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onRoleChange(e.target.value)}
        >
          <option value="none">Not selected</option>
          <option value="data">Data</option>
          {parityPAvailable && <option value="P">Parity P</option>}
          {parityQAvailable && <option value="Q">Parity Q</option>}
        </select>
      ) : (
        <button
          type="button"
          className="btn btn--primary-sm"
          onClick={(e) => {
            e.stopPropagation();
            onAdd();
          }}
          title={t('UnassignedDevicesCard.addToArrayTitle')}
        >
          {t('UnassignedDevicesCard.addToArray')}
        </button>
      )}
    </div>
  );
}

export function UnassignedDevicesCard() {
  const { t } = useTranslation('diskDetail');
  const { devices, status, error, refresh } = useAvailableDevices();
  const { status: arrayStatus } = useArrayStatus();
  const [batch, setBatch] = useState(false);
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [selected, setSelected] = useState<AvailableDevice | null>(null);
  const [inspecting, setInspecting] = useState<AvailableDevice | null>(null);

  const existing = arrayStatus?.disks.filter((d) => d.disk_id && d.disk_id !== 'none') ?? [];
  const usedSlots = new Set(existing.map((d) => d.slot));
  const freeDataSlots = Array.from({ length: 28 }, (_, i) => i + 1).filter((slot) => !usedSlots.has(slot));
  const batchSelected = devices.filter((d) => roles[d.device] && roles[d.device] !== 'none');
  let nextData = 0;
  const batchLayout = batchSelected.map((d) => ({
    slot: roles[d.device] === 'P' ? 0 : roles[d.device] === 'Q' ? 29 : freeDataSlots[nextData++] ?? -1,
    device: d.device,
    diskId: d.diskId ?? '',
    size: d.sizeKb ?? 0,
  }));
  const paritySizes = [
    ...existing.filter((d) => d.type === 'P' || d.type === 'Q').map((d) => d.size_kb),
    ...batchLayout.filter((d) => d.slot === 0 || d.slot === 29).map((d) => d.size),
  ];
  const dataSizes = [
    ...existing.filter((d) => d.type === 'data').map((d) => d.size_kb),
    ...batchLayout.filter((d) => d.slot > 0 && d.slot < 29).map((d) => d.size),
  ];
  const create = existing.length === 0;
  const mixedExpansion = !create && batchLayout.some((d) => d.slot === 0 || d.slot === 29) && batchLayout.some((d) => d.slot > 0 && d.slot < 29);
  const batchValid = batchLayout.length > 0 && !mixedExpansion && batchLayout.every((d) => d.slot >= 0 && d.diskId && d.size > 0) &&
    new Set(batchLayout.map((d) => d.slot)).size === batchLayout.length && dataSizes.length > 0 &&
    (paritySizes.length === 0 || paritySizes.every((size) => size >= Math.max(...dataSizes))) &&
    !arrayStatus?.resync.active && !arrayStatus?.resync.pending && !arrayStatus?.resync.paused;

  const closeBatch = () => {
    setBatch(false);
    setRoles({});
    setBatchError('');
  };

  const submitBatch = async () => {
    if (!batchValid || batchBusy) return;
    setBatchBusy(true);
    setBatchError('');
    try {
      await diskQueueApi.enqueueBatch(batchLayout.map(({ slot, device, diskId }) => ({ slot, device, diskId })), create);
      closeBatch();
      refresh();
    } catch (err) {
      setBatchError((err as Error).message);
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <Card>
      <div className="disk-section-head">
        <div className="eyebrow disk-section-label">{t('UnassignedDevicesCard.title')}</div>
        <div className="settings-field__row">
          {devices.length > 0 && !batch && (
            <button type="button" className="btn btn--primary-sm" onClick={() => setBatch(true)}>Add disks in batch</button>
          )}
          {batch && (
            <>
              <button type="button" className="btn btn--primary-sm" disabled={!batchValid || batchBusy} onClick={submitBatch}>
                {batchBusy ? 'Adding…' : `Add ${batchLayout.length} disk${batchLayout.length === 1 ? '' : 's'}`}
              </button>
              <button type="button" className="btn" disabled={batchBusy} onClick={closeBatch}>Close batch</button>
            </>
          )}
          <button type="button" className="disk-section-link disk-section-link--btn" onClick={refresh}>
            {t('UnassignedDevicesCard.refresh')} &#8635;
          </button>
        </div>
      </div>

      {status === 'loading' && <div className="status-note">{t('UnassignedDevicesCard.scanning')}</div>}
      {error && <div className="status-note status-note--error">{error}</div>}
      {status === 'ready' && devices.length === 0 && <div className="status-note">{t('UnassignedDevicesCard.noDevices')}</div>}

      {devices.length > 0 && (
        <div className="unassigned-devices">
          {devices.map((d) => (
            <DeviceRow
              key={d.device}
              device={d}
              onOpen={() => setInspecting(d)}
              onAdd={() => setSelected(d)}
              batch={batch}
              role={roles[d.device] ?? 'none'}
              onRoleChange={(role) => setRoles((prev) => ({ ...prev, [d.device]: role }))}
              parityPAvailable={!usedSlots.has(0)}
              parityQAvailable={!usedSlots.has(29)}
            />
          ))}
        </div>
      )}

      {batch && mixedExpansion && <div className="status-note status-note--error" style={{ marginTop: 10 }}>Add parity separately from data disks when expanding an existing array.</div>}
      {batchError && <div className="status-note status-note--error" style={{ marginTop: 10 }}>{batchError}</div>}
      {selected && <AddDiskDialog device={selected} onClose={() => setSelected(null)} onDone={refresh} />}
      {inspecting && (
        <UnassignedDeviceDetailPanel
          device={inspecting}
          onClose={() => setInspecting(null)}
          onAddToArray={() => {
            setSelected(inspecting);
            setInspecting(null);
          }}
        />
      )}
    </Card>
  );
}
