import { useState } from 'react';
import { diskQueueApi } from '../../api/diskQueueApi';
import { useArrayStatus } from '../../state/useArrayStatus';
import type { AvailableDevice } from '../../types/nmdApi';
import { formatBytesHuman } from '../../utils/format';

export function BatchDiskPicker({ devices, create, onDone }: { devices: AvailableDevice[]; create: boolean; onDone: () => void }) {
  const { status } = useArrayStatus();
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const existing = status?.disks.filter(d => d.disk_id && d.disk_id !== 'none') ?? [];
  const used = new Set(existing.map(d => d.slot));
  const free = Array.from({length: 28}, (_, i) => i + 1).filter(s => !used.has(s));
  const selected = devices.filter(d => roles[d.device] && roles[d.device] !== 'none');
  let next = 0;
  const layout = selected.map(d => ({ slot: roles[d.device] === 'P' ? 0 : roles[d.device] === 'Q' ? 29 : free[next++] ?? -1, device: d.device, diskId: d.diskId ?? '', size: d.sizeKb ?? 0 }));
  const parity = [...existing.filter(d => d.type === 'P' || d.type === 'Q').map(d => d.size_kb), ...layout.filter(d => d.slot === 0 || d.slot === 29).map(d => d.size)];
  const data = [...existing.filter(d => d.type === 'data').map(d => d.size_kb), ...layout.filter(d => d.slot > 0 && d.slot < 29).map(d => d.size)];
  const mixedExpansion = !create && layout.some(d => d.slot === 0 || d.slot === 29) && layout.some(d => d.slot > 0 && d.slot < 29);
  const valid = !mixedExpansion && layout.length > 0 && layout.every(d => d.slot >= 0 && d.diskId && d.size > 0 && !used.has(d.slot)) && new Set(layout.map(d => d.slot)).size === layout.length && data.length > 0 && (parity.length === 0 || parity.every(p => p >= Math.max(...data))) && (!create || !existing.length) && !status?.resync.active && !status?.resync.pending && !status?.resync.paused;
  const submit = async () => {
    if (!valid || busy || submitted) return;
    setBusy(true); setError('');
    try {
      await diskQueueApi.enqueueBatch(layout.map(({slot,device,diskId}) => ({slot,device,diskId})), create);
      setSubmitted(true); onDone();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  return <div style={{ marginTop: 10 }}>
    <div className="status-note" style={{ marginBottom: 10 }}>{create ? 'Choose data disks and optionally one or two parity disks. The layout is assigned now; synchronization starts only when you click Start Array.' : 'Select new data disks together, or add parity separately when expanding an existing array.'} Selected disks must be disposable; their contents may be destroyed.</div>
    {devices.map(d => <div className="unassigned-device-row" key={d.device}>
      <div className="unassigned-device-row__info">{d.model ?? d.device} · {formatBytesHuman((d.sizeKb ?? 0)*1024)}<div className="unassigned-device-row__meta">{d.diskId ?? d.device}</div></div>
      <select className="history-input" disabled={busy || submitted || d.locked || !d.diskId || !d.sizeKb} value={roles[d.device] ?? 'none'} onChange={e => setRoles(prev => ({...prev,[d.device]:e.target.value}))}>
        <option value="none">Not selected</option><option value="data">Data</option>
        {!used.has(0) && <option value="P">Parity P</option>}{!used.has(29) && <option value="Q">Parity Q</option>}
      </select>
    </div>)}
    {mixedExpansion && <div className="status-note status-note--error">Add new parity separately from new data disks.</div>}
    {error && <div className="status-note status-note--error">{error}</div>}
    {submitted && <div className="status-note">Batch queued. Follow progress in Disk Queue.</div>}
    <button type="button" className="btn btn--primary" disabled={!valid || busy || submitted} onClick={submit}>{busy ? 'Submitting…' : 'Add ' + layout.length + ' Disks'}</button>
  </div>;
}
