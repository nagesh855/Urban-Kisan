import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import type { AppRoute } from '../types';

interface BackButtonProps {
  fallback?: AppRoute;
}

export function BackButton({ fallback = '/dashboard' }: BackButtonProps) {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const handleBack = () => {
    const historyState = window.history.state as { idx?: number } | null;
    const hasRouterHistory =
      typeof historyState?.idx === 'number' && historyState.idx > 0;
    const hasSameOriginReferrer =
      typeof document !== 'undefined' &&
      Boolean(document.referrer) &&
      document.referrer.startsWith(window.location.origin);

    if (hasRouterHistory || hasSameOriginReferrer) {
      navigate(-1);
    } else {
      navigate(fallback);
    }
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      aria-label={t('backBtn')}
      className="min-h-[48px] px-4 py-2.5 -ml-1 rounded-2xl bg-[#edf3ed] hover:bg-[#dce9dc] active:scale-[0.99] text-[#132a1e] text-base font-bold inline-flex items-center gap-2 transition-all mb-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
    >
      <ArrowLeft className="w-5 h-5 text-green-800 shrink-0" aria-hidden="true" />
      <span>{t('backBtn')}</span>
    </button>
  );
}
