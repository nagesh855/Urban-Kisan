import { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import type { LanguageCode } from '../types';

const TEXT: Record<LanguageCode, string> = {
  te: 'ఇంటర్నెట్ లేదు. మీ పని ఫోన్‌లో సేవ్ అవుతుంది; ఇంటర్నెట్ వచ్చాక ఆటోమేటిక్‌గా పంపబడుతుంది. వేగమైన సమాధానాల కోసం మొబైల్ డేటా ఆన్ చేయండి.',
  hi: 'इंटरनेट नहीं है। आपका काम फ़ोन में सेव हो रहा है; इंटरनेट आते ही अपने आप भेज दिया जाएगा। जल्दी जवाब के लिए मोबाइल डेटा चालू करें।',
  en: 'No internet. Your work is saved on the phone and sent automatically when you are back online. Turn on mobile data for fast answers.',
};

/** Shown on every page while the phone is offline, so the farmer knows nothing is lost. */
export function OfflineBanner() {
  const { language } = useLanguage();
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  if (online) return null;
  return (
    <div role="status" className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold leading-6 text-amber-900">
      📶 {TEXT[language] ?? TEXT.en}
    </div>
  );
}
