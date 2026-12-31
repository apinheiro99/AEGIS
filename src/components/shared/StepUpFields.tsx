import { useTranslation } from 'react-i18next';

interface StepUpFieldsProps {
  password: string;
  onPasswordChange: (value: string) => void;
  /** What's being confirmed - defaults to a generic prompt, override per call site
   *  (e.g. "this grants full root shell access") when the stakes are worth spelling out. */
  description?: string;
}

/** Current-password field for a step-up confirmation - pair with StepUpModal, which owns the state.
 *  Purely presentational so any sensitive-action form can drop it in without re-building the input. */
export function StepUpFields({ password, onPasswordChange, description }: StepUpFieldsProps) {
  const { t } = useTranslation('shared');
  return (
    <>
      <div className="toggle-row__desc">{description ?? t('StepUpFields.defaultDescription')}</div>
      <input
        type="password"
        className="history-input"
        value={password}
        onChange={(e) => onPasswordChange(e.target.value)}
        placeholder={t('StepUpFields.passwordPlaceholder')}
        autoComplete="current-password"
      />
    </>
  );
}
