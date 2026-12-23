
import {
  ArrowRight,
  Bell,
  BookOpen,
  Camera,
  CloudSun,
  House,
  IndianRupee,
  Mic,
  Sparkles,
  Sprout,
  Store,
  TrendingUp,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AskAiPage } from './AskAiPage';
import { useLanguage } from '../context/LanguageContext';
import type { LanguageCode } from '../types';

const LANG_OPTIONS: Array<{ code: LanguageCode; shortLabel: string; ariaLabel: string }> = [
  { code: 'te', shortLabel: 'తెలుగు', ariaLabel: 'Telugu' },
  { code: 'en', shortLabel: 'English', ariaLabel: 'English' },
  { code: 'hi', shortLabel: 'हिन्दी', ariaLabel: 'Hindi' },
];

const BUYER_CTA: Record<LanguageCode, { title: string; desc: string; button: string }> = {
  te: {
    title: 'పంట కొనుగోలుదారులు, వ్యాపారులు, మధ్యవర్తుల కోసం',
    desc: 'రైతులు ఏ పంటలు పండిస్తున్నారో, ఎంత అందుబాటులో ఉందో చూడండి. మీకు కావలసిన పంటను తెలపండి — రైతులందరికీ కనిపిస్తుంది.',
    button: 'కొనుగోలుదారుగా నమోదు',
  },
  hi: {
    title: 'फसल खरीदारों, व्यापारियों और बिचौलियों के लिए',
    desc: 'देखें किसान कौन सी फसलें उगा रहे हैं और कितनी उपलब्ध है। अपनी ज़रूरत की फसल बताएं — सभी किसानों को दिखेगी।',
    button: 'खरीदार के रूप में पंजीकरण',
  },
  en: {
    title: 'For crop buyers, traders and middlemen',
    desc: 'See what farmers are growing and how much is available. Post the crop you need — every farmer sees it.',
    button: 'Register as buyer',
  },
};

export function LandingPage() {
  const navigate = useNavigate();
  const { language, setLanguage, t } = useLanguage();

  const features = [
    {
      key: 'scan',
      icon: Camera,
      title: t('featPlantScanTitle'),
      desc: t('featPlantScanDesc'),
    },
    {
      key: 'voice',
      icon: Mic,
      title: t('featVoiceAiTitle'),
      desc: t('featVoiceAiDesc'),
    },
    {
      key: 'weather-sow',
      icon: CloudSun,
      title: t('featWeatherSowTitle'),
      desc: t('featWeatherSowDesc'),
    },
    {
      key: 'prices',
      icon: IndianRupee,
      title: t('featPricesTitle'),
      desc: t('featPricesDesc'),
    },
    {
      key: 'profit-sell',
      icon: TrendingUp,
      title: t('featSellProfitTitle'),
      desc: t('featSellProfitDesc'),
    },
    {
      key: 'crop-guide',
      icon: BookOpen,
      title: t('featCropGuideTitle'),
      desc: t('featCropGuideDesc'),
    },
  ];

  const steps = [
    {
      num: '1',
      icon: UserPlus,
      title: t('howStep1Title'),
      desc: t('howStep1Desc'),
    },
    {
      num: '2',
      icon: Sprout,
      title: t('howStep2Title'),
      desc: t('howStep2Desc'),
    },
    {
      num: '3',
      icon: Sparkles,
      title: t('howStep3Title'),
      desc: t('howStep3Desc'),
    },
  ];

  return (
    <div className="min-h-screen bg-[#faf6f0] text-[#2b1d14] flex flex-col">
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-10 flex-1 flex flex-col gap-10 sm:gap-12">

        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-2.5 text-xl sm:text-2xl font-bold tracking-tight text-[#2b1d14] whitespace-nowrap">
              <Sprout className="w-7 h-7 text-leaf-700 shrink-0" aria-hidden="true" />
              <span>{t('brandName')}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/')}
              aria-label="Home"
              className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm sm:text-base font-bold text-green-800 hover:bg-white border border-transparent hover:border-emerald-950/10 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <House className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{language === 'te' ? 'హోమ్' : language === 'hi' ? 'होम' : 'Home'}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/login')}
              aria-label={language === 'te' ? 'నోటిఫికేషన్లు' : language === 'hi' ? 'सूचनाएं' : 'Notifications'}
              className="relative min-h-[44px] px-3 rounded-xl text-green-800 hover:bg-white border border-transparent hover:border-emerald-950/10 inline-flex items-center gap-1.5 transition-colors"
            >
              <Bell className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline text-sm sm:text-base font-bold whitespace-nowrap">
                {language === 'te' ? 'నోటిఫికేషన్లు' : language === 'hi' ? 'सूचनाएं' : 'Notifications'}
              </span>
            </button>
          </div>

          <div
            role="group"
            aria-label={t('chooseLanguage')}
            className="flex items-center p-1 bg-white rounded-2xl border border-emerald-950/10"
          >
            {LANG_OPTIONS.map((opt) => {
              const active = language === opt.code;

              return (
                <button
                  key={opt.code}
                  type="button"
                  aria-label={opt.ariaLabel}
                  aria-pressed={active}
                  onClick={() => setLanguage(opt.code)}
                  className={`min-h-[44px] px-3.5 py-2 text-sm sm:text-base font-bold rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-green-700 ${
                    active
                      ? 'bg-green-700 text-white'
                      : 'text-[#4a3426] hover:bg-[#f3ece3]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>

          <nav aria-label={t('brandName')} className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-emerald-950/15 bg-white hover:bg-[#f3ece3] text-green-800 text-sm sm:text-base font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
            >
              <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('landingBtnLogin')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/register')}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-green-700 hover:bg-green-800 text-white text-sm sm:text-base font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
            >
              <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('landingBtnRegister')}</span>
            </button>
          </nav>
        </header>

        {/* Hero Section */}
        <section className="grid grid-cols-1 gap-6 lg:gap-8 items-stretch">
          <div
            id="homepage-live-assistant"
            className="w-full rounded-3xl overflow-hidden border border-emerald-950/10 bg-white min-h-[240px]"
          >
            {/* Kisan's floating avatar is rendered app-wide by VoiceAssistantProvider */}
            <AskAiPage embedded />
          </div>
        </section>

        {/* Features */}
        <section aria-labelledby="landing-features-heading" className="space-y-5">
          <div className="space-y-1.5">
            <h2
              id="landing-features-heading"
              className="text-2xl sm:text-3xl font-bold text-[#2b1d14]"
            >
              {t('landingFeaturesHeading')}
            </h2>

            <p className="text-base sm:text-lg text-[#6b5444]">
              {t('landingFeaturesSubheading')}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {features.map((feat) => {
              const Icon = feat.icon;

              return (
                <button
                  key={feat.key}
                  type="button"
                  onClick={() => {
                    if (feat.key === 'voice') {
                      document.getElementById('homepage-live-assistant')?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'center',
                      });
                    } else {
                      navigate('/login');
                    }
                  }}
                  aria-label={
                    feat.key === 'voice'
                      ? 'Open public AI Voice Assistant'
                      : undefined
                  }
                  className="bg-white hover:bg-[#f3ece3] active:scale-[0.99] rounded-3xl border border-emerald-950/10 p-5 sm:p-6 text-left flex items-start gap-4 transition-all group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
                >
                  <div className="w-14 h-14 rounded-2xl bg-[#f3ece3] group-hover:bg-white text-green-700 flex items-center justify-center shrink-0 transition-colors">
                    <Icon className="w-7 h-7" aria-hidden="true" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg sm:text-xl font-bold text-[#2b1d14] leading-snug">
                        {feat.title}
                      </h3>

                      <ArrowRight
                        className="w-5 h-5 text-green-700 shrink-0 transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </div>

                    <p className="text-base text-[#4a3426] leading-relaxed">
                      {feat.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* How It Works */}
        <section
          aria-labelledby="landing-how-heading"
          className="bg-white rounded-3xl border border-emerald-950/10 p-6 sm:p-8 space-y-6"
        >
          <h2
            id="landing-how-heading"
            className="text-2xl sm:text-3xl font-bold text-[#2b1d14]"
          >
            {t('landingHowItWorksTitle')}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {steps.map((step) => {
              const Icon = step.icon;

              return (
                <div
                  key={step.num}
                  className="p-5 rounded-2xl bg-[#faf6f0] border border-emerald-950/10 flex flex-col gap-3.5"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-xl bg-green-700 text-white text-lg font-bold tabular-nums flex items-center justify-center shrink-0">
                      {step.num}
                    </span>

                    <div className="w-12 h-12 rounded-2xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
                      <Icon className="w-6 h-6" aria-hidden="true" />
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xl font-bold text-[#2b1d14]">
                      {step.title}
                    </h3>

                    <p className="text-base text-[#4a3426] mt-1 leading-relaxed">
                      {step.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* For crop buyers, agriculture traders and middlemen */}
        <section
          aria-labelledby="landing-buyer-heading"
          className="bg-white rounded-3xl border border-emerald-950/10 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
              <Store className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h2 id="landing-buyer-heading" className="text-xl sm:text-2xl font-bold text-[#2b1d14]">
                {BUYER_CTA[language].title}
              </h2>
              <p className="text-base text-[#4a3426] mt-1">{BUYER_CTA[language].desc}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/register?type=buyer')}
            className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-[#66432a] hover:bg-[#7f5636] text-white text-base font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            {BUYER_CTA[language].button}
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </section>
      </div>

      {/* Footer */}
      <footer className="bg-white border-t border-emerald-950/10 py-6 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
          <div className="flex items-center gap-2 text-lg font-bold text-[#2b1d14]">
            <Sprout className="w-6 h-6 text-leaf-700 shrink-0" aria-hidden="true" />
            <span>{t('brandName')}</span>
          </div>

          <p className="text-sm sm:text-base text-[#6b5444]">
            {t('landingFooterNote')}
          </p>
        </div>
      </footer>
    </div>
  );
}
