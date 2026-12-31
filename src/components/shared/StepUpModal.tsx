import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StepUpFields } from './StepUpFields';

interface StepUpModalProps {
  title: string;
  description?: string;
  confirmLabel?: string;
  /** Throw (or reject) to keep the modal open and show the error inline - same contract as any
   *  other form submit handler in this app. Resolving closes the modal via onClose. */
  onConfirm: (password: string) => Promise<void>;
  onClose: () => void;
}

/**
 * Popup re-confirmation of the current admin's password before a sensitive action proceeds.
 * Used for sensitive account changes such as changing the account password
 * (SettingsPage.tsx's Security section); any future sensitive action can reuse this the same way
 * rather than building its own confirm dialog.
 */
export function StepUpModal({ title, description, confirmLabel, onConfirm, onClose }: StepUpModalProps) {
  const { t } = useTranslation('shared');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!password) return;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(password);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="detail-overlay" onClick={() => !submitting && onClose()} />
      <div className="dialog">
        <div className="dialog__head">
          <div className="dialog__title">{title}</div>
          <button type="button" className="detail-panel__close" onClick={onClose} disabled={submitting} aria-label={t('StepUpModal.close')}>
            &#10005;
          </button>
        </div>
        <div className="dialog__body">
          <StepUpFields password={password} onPasswordChange={setPassword} description={description} />
          {error && <div className="status-note status-note--error">{error}</div>}
          <div className="dialog__actions">
            <button type="button" className="btn" onClick={onClose} disabled={submitting}>
              {t('StepUpModal.cancel')}
            </button>
            <button type="button" className="btn btn--primary" disabled={submitting || !password} onClick={submit}>
              {submitting ? t('StepUpModal.confirming') : (confirmLabel ?? t('StepUpModal.confirm'))}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
