import { useState } from 'react';
import { diskQueueApi } from '../../api/diskQueueApi';
import { nmdApi } from '../../api/nmdApi';
import { useAvailableDevices } from '../../hooks/useAvailableDevices';
import { useArrayStatus } from '../../state/useArrayStatus';
import { formatBytesHuman } from '../../utils/format';
import { Card } from '../shared/Card';

export function ArrayBatchManager() {
  const { status } = useArrayStatus();
  const { devices, refresh } = useAvailableDevices();
  const [removeSlots, setRemoveSlots] = useState<number[]>([]);
  const [replaceSlots, setReplaceSlots] = useState<number[]>([]);
  const [replacementDevices, setReplacementDevices] = useState<Record<number, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const persistent = !!status?.array.superblock?.startsWith('/');
  const data = status?.disks.filter((d) => d.type === 'data' && d.status === 'DISK_OK') ?? [];
  const parityDisks = status?.disks.filter((d) => (d.type === 'P' || d.type === 'Q') && d.disk_id && d.disk_id !== 'none') ?? [];
  const parityCount = parityDisks.filter((d) => d.status === 'DISK_OK').length;
  const removableDisks = status?.disks.filter((d) => (d.type === 'data' || d.type === 'P' || d.type === 'Q') && d.disk_id && d.disk_id !== 'none') ?? [];

  const toggle = (slot: number, current: number[], set: (v: number[]) => void) =>
    set(current.includes(slot) ? current.filter((s) => s !== slot) : [...current, slot].sort((a, b) => a - b));

  const forceRemoveSelected = async () => {
    if (!removeSlots.length) return;
    const labels = removeSlots.map((slot) => slot === 0 ? 'Parity 1' : slot === 29 ? 'Parity 2' : 'Disk ' + slot).join(', ');
    if (!window.confirm('Force-remove these members now: ' + labels + '? Data on the physical disks is not erased; only the NonRAID slots are removed.')) return;
    setBusy(true);
    setError('');
    try {
      await nmdApi.forceRemoveSlots(removeSlots);
      setRemoveSlots([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const startReplacement = async () => {
    setBusy(true);
    setError('');
    try {
      const replacements = replaceSlots.map((slot) => {
        const dev = devices.find((d) => d.device === replacementDevices[slot]);
        if (!dev?.diskId) throw new Error('Choose a replacement for disk ' + slot + '.');
        return { slot, device: dev.device, diskId: dev.diskId };
      });
      await diskQueueApi.enqueueReplacementBatch(replacements);
      setReplaceSlots([]);
      setReplacementDevices({});
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div>
        <div className="disk-section-head">
          <div className="eyebrow disk-section-label">Remove disks</div>
        </div>
        <Card>
          {!persistent && (
            <div className="status-note status-note--error" style={{ marginBottom: 10 }}>
              This array has no persistent superblock.
              <button
                type="button"
                className="btn btn--primary-sm"
                style={{ marginLeft: 10 }}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    await nmdApi.persistLayout();
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Persist layout
              </button>
            </div>
          )}

          <div className="unassigned-devices">
            {removableDisks.map((d) => (
              <label key={d.slot} className="unassigned-device-row" style={{ cursor: 'pointer' }}>
                <div className="unassigned-device-row__info">
                  <div className="unassigned-device-row__name">
                    {d.type === 'P' ? 'Parity 1' : d.type === 'Q' ? 'Parity 2' : 'Disk ' + d.slot}
                  </div>
                  <div className="unassigned-device-row__meta">{d.size_gb} GB · Slot {d.slot} · {d.status}</div>
                </div>
                <input
                  type="checkbox"
                  checked={removeSlots.includes(d.slot)}
                  disabled={busy}
                  onChange={() => toggle(d.slot, removeSlots, setRemoveSlots)}
                />
              </label>
            ))}
          </div>

          <div className="settings-field__row" style={{ marginTop: 10 }}>
            <button
              className="btn btn--danger"
              type="button"
              disabled={busy || removeSlots.length === 0}
              onClick={forceRemoveSelected}
            >
              {busy ? 'Removing…' : 'Force remove selected'}
            </button>
          </div>
        </Card>
      </div>

      <div>
        <div className="disk-section-head">
          <div className="eyebrow disk-section-label">Replace disks</div>
        </div>
        <Card>
          <div className="status-note" style={{ marginBottom: 10 }}>
            Current parity protects {parityCount} simultaneous data-disk replacement{parityCount === 1 ? '' : 's'}.
          </div>

          <div className="unassigned-devices">
            {data.map((d) => (
              <div key={d.slot} className="unassigned-device-row">
                <label className="unassigned-device-row__info" style={{ cursor: 'pointer' }}>
                  <div className="unassigned-device-row__name">
                    <input
                      type="checkbox"
                      checked={replaceSlots.includes(d.slot)}
                      disabled={busy || (!replaceSlots.includes(d.slot) && replaceSlots.length >= parityCount)}
                      onChange={() => toggle(d.slot, replaceSlots, setReplaceSlots)}
                      style={{ marginRight: 8 }}
                    />
                    Disk {d.slot}
                  </div>
                  <div className="unassigned-device-row__meta">{d.size_gb} GB · Slot {d.slot}</div>
                </label>

                {replaceSlots.includes(d.slot) && (
                  <select
                    className="history-input"
                    value={replacementDevices[d.slot] ?? ''}
                    onChange={(e) => setReplacementDevices((prev) => ({ ...prev, [d.slot]: e.target.value }))}
                  >
                    <option value="">Choose replacement</option>
                    {devices
                      .filter((dev) => !Object.entries(replacementDevices).some(([slot, path]) => Number(slot) !== d.slot && path === dev.device))
                      .map((dev) => (
                        <option key={dev.device} value={dev.device}>
                          {dev.model ?? dev.device} · {dev.sizeKb ? formatBytesHuman(dev.sizeKb * 1024) : '?'}
                        </option>
                      ))}
                  </select>
                )}
              </div>
            ))}
          </div>

          <div className="settings-field__row" style={{ marginTop: 10 }}>
            <button
              className="btn btn--danger"
              type="button"
              disabled={busy || replaceSlots.length === 0 || replaceSlots.length > parityCount}
              onClick={startReplacement}
            >
              Replace selected disks
            </button>
          </div>
        </Card>
      </div>

      {error && <div className="status-note status-note--error">{error}</div>}
    </>
  );
}
