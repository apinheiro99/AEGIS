import { useTranslation } from 'react-i18next';
import { COLORS } from '../../styles/colors';
import type { ParityViewModel } from '../../types/parity';
import type { DiskViewModel } from '../../types';
import type { NmdDiskIoSample } from '../../types/nmdApi';
import { deriveIoActivity } from '../../selectors/ioActivity';

/** Arrow indicator for spun-up vs standby - HDD only (SSDs don't spin, showing this would be
 *  misleading) and only once the bulk /smart/spin-states poll has resolved a real value. */
function SpinIndicator({ disk }: { disk: DiskViewModel }) {
  const { t } = useTranslation('dashboard');
  if (disk.typeLabel !== 'HDD' || !disk.spinState || disk.spinState === 'unknown') return null;
  const active = disk.spinState === 'active';
  return (
    <span className="disk-card__spin" style={{ color: active ? COLORS.textSecondary : COLORS.textDim }}>
      {active ? '▲' : '▼'} {active ? t('DiskCard.spinActive') : t('DiskCard.spinStandby')}
    </span>
  );
}

function DeviceLine({ disk }: { disk: DiskViewModel }) {
  const base = disk.customLabel ? `${disk.customLabel} · ${disk.device}` : disk.device;
  return <div className="disk-card__device">{disk.isUsb ? `${base} · USB` : base}</div>;
}


function formatIoRate(bytesPerSec: number): string {
  const mb = bytesPerSec / 1024 / 1024;
  if (mb >= 10) return `${mb.toFixed(0)} MB/s`;
  if (mb >= 0.1) return `${mb.toFixed(1)} MB/s`;
  return `${Math.round(bytesPerSec / 1024)} KB/s`;
}

function IoBadge({ label, active, color, pulse = false }: { label: string; active: boolean; color: string; pulse?: boolean }) {
  return (
    <span
      className={`disk-card__io-state${active ? ' disk-card__io-state--active' : ''}${pulse && active ? ' disk-card__io-state--pulse' : ''}`}
      style={active ? { color } : undefined}
    >
      <span className="disk-card__activity-dot" style={{ background: active ? color : COLORS.textDim }} />
      {label}
    </span>
  );
}

function IoMetrics({ io }: { io?: NmdDiskIoSample }) {
  const { t } = useTranslation('dashboard');
  const ready = Boolean(io?.ready);
  const readBytes = ready ? io?.readBytesPerSec ?? 0 : 0;
  const writeBytes = ready ? io?.writeBytesPerSec ?? 0 : 0;
  const { reading, writing, busy } = deriveIoActivity(io);
  const iops = ready ? Math.round((io?.readIops ?? 0) + (io?.writeIops ?? 0)) : 0;
  const util = ready ? io?.utilPct ?? 0 : 0;
  const latency = ready ? io?.latencyMs ?? 0 : 0;

  return (
    <div className="disk-card__io">
      <div className="disk-card__io-badges">
        <IoBadge label={t('DiskCard.ioRead')} active={reading} color={COLORS.blue} />
        <IoBadge label={t('DiskCard.ioWrite')} active={writing} color={COLORS.green} />
        <IoBadge label={t('DiskCard.ioBusy')} active={busy} color={COLORS.amber} pulse />
      </div>
      <div className="disk-card__io-row">
        <span>R {formatIoRate(readBytes)}</span>
        <span>W {formatIoRate(writeBytes)}</span>
      </div>
      <div className="disk-card__io-row">
        <span>{t('DiskCard.ioIops', { value: iops })}</span>
        <span>{t('DiskCard.ioUtil', { value: util.toFixed(1) })}</span>
      </div>
      <div className="disk-card__io-row">
        <span>{t('DiskCard.ioLatency', { value: latency.toFixed(latency >= 10 ? 0 : 1) })}</span>
      </div>
    </div>
  );
}

interface DiskCardProps {
  disk: DiskViewModel;
  onClick: () => void;
  io?: NmdDiskIoSample;
  rebuilding?: ParityViewModel;
}

interface DataDiskCardProps extends DiskCardProps {
  /** Set on every new disk participating in the current parallel clear. */
  clearing?: ParityViewModel;
}



export function ParityDiskCard({ disk, onClick, io, rebuilding }: DiskCardProps) {
  return (
    <div className="disk-card disk-card--parity" style={{ borderColor: disk.borderColor }} onClick={onClick}>
      <div className="disk-card__head">
        <span className="disk-card__label">{disk.label}</span>
        <span className="disk-card__status" style={{ color: rebuilding ? COLORS.amber : disk.statusColor }}>
          <span className="disk-card__status-dot" style={{ background: rebuilding ? COLORS.amber : disk.statusColor }} />
          {rebuilding ? `Building ${rebuilding.progressPct}%` : disk.statusLabel}
        </span>
      </div>
      <DeviceLine disk={disk} />
      <div className="disk-card__row">
        <span>{disk.sizeLabel}</span>
        <span>{disk.tempLabel}</span>
      </div>
      {rebuilding ? (
        <>
          <div className="progress-track">
            <div className="progress-track__fill" style={{ width: `${rebuilding.progressPct}%`, background: COLORS.amber }} />
          </div>
          <div className="disk-card__row--sub">
            <span>Parity build</span>
            <span>{rebuilding.speedText}</span>
          </div>
          <div className="disk-card__row--sub">
            <span>{rebuilding.etaCompact}</span>
          </div>
        </>
      ) : <div className="disk-card__parity-spacer" />}
      <div className="disk-card__row--sub">
        <span className="disk-card__health" style={{ color: disk.healthColor }}>
          <span className="disk-card__health-dot" style={{ background: disk.healthColor }} />
          {disk.healthLabel}
        </span>
        <SpinIndicator disk={disk} />
      </div>
      <IoMetrics io={io} />
    </div>
  );
}

export function DataDiskCard({ disk, onClick, clearing, io }: DataDiskCardProps) {
  const { t } = useTranslation('dashboard');
  if (clearing) {
    return (
      <div className="disk-card disk-card--data" style={{ borderColor: disk.borderColor }} onClick={onClick}>
        <div className="disk-card__head">
          <span className="disk-card__label">{disk.label}</span>
        </div>
        <div className="disk-card__device">{disk.device}</div>
        <div className="progress-track">
          <div className="progress-track__fill" style={{ width: `${clearing.progressPct}%`, background: clearing.barColor }} />
        </div>
        <div className="disk-card__row--sub">
          <span>{t('DiskCard.clearing', { pct: clearing.progressPct })}</span>
          <span>{clearing.speedText}</span>
        </div>
        <div className="disk-card__row--sub">
          <span>{clearing.etaCompact}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="disk-card disk-card--data" style={{ borderColor: disk.borderColor }} onClick={onClick}>
      <div className="disk-card__head">
        <span className="disk-card__label">{disk.label}</span>
        <span className="disk-card__status" style={{ color: disk.statusColor }}>
          <span className="disk-card__status-dot" style={{ background: disk.statusColor }} />
          {disk.statusLabel}
        </span>
      </div>
      <DeviceLine disk={disk} />
      {disk.needsFormat && (
        <div className="disk-card__row--sub" style={{ color: COLORS.amber }}>
          {t('DiskCard.needsFormatting')}
        </div>
      )}
      <div className="progress-track">
        <div className="progress-track__fill" style={{ width: disk.barWidth, background: disk.barColor }} />
      </div>
      <div className="disk-card__row">
        <span>{disk.sizeLabel}</span>
        <span>{disk.usedLabel}</span>
      </div>
      <div className="disk-card__row--sub">
        <span>{t('DiskCard.free', { free: disk.freeLabel })}</span>
        <span style={{ color: disk.tempColor }}>{disk.tempLabel}</span>
      </div>
      <div className="disk-card__row--sub">
        <span className="disk-card__meta-health">
          <span>{disk.typeLabel}</span>
          <span className="disk-card__health" style={{ color: disk.healthColor }}>
            <span className="disk-card__health-dot" style={{ background: disk.healthColor }} />
            {disk.healthLabel}
          </span>
        </span>
        <SpinIndicator disk={disk} />
      </div>
      <IoMetrics io={io} />
    </div>
  );
}
