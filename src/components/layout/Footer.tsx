import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

export function Footer() {
  const { t } = useTranslation('layout');
  const [release, setRelease] = useState('');
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h: { release?: string }) => setRelease(h.release ?? ''))
      .catch(() => {});
  }, []);
  return (
    <div className="footer">
      {t('Footer.text')}
      {release && ` · ${release}`}
    </div>
  );
}
