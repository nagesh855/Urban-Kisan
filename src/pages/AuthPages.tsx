import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  Sprout,
  Store,
  User,
} from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { BuyerType, LanguageCode } from '../types';
import { homeRouteFor } from '../utils/roles';
import { APPROXIMATE_ACCURACY_M, detectPlace, searchPlaces, type PlaceSuggestion } from '../utils/geoLocation';
import type { MapTarget, PickedLocation } from '../components/LiveLocationMap';

// Leaflet loads only when the farmer opens the map.
const LiveLocationMap = lazy(() => import('../components/LiveLocationMap').then((m) => ({ default: m.LiveLocationMap })));

const MAP_LOAD_FAILED: Record<LanguageCode, { message: string; retry: string }> = {
  te: { message: 'మ్యాప్ లోడ్ కాలేదు. ఇంటర్నెట్ చూసి మళ్ళీ ప్రయత్నించండి.', retry: 'మళ్ళీ ప్రయత్నించు' },
  hi: { message: 'मैप लोड नहीं हुआ। इंटरनेट जांचें और फिर कोशिश करें।', retry: 'फिर कोशिश करें' },
  en: { message: 'The map could not load. Check the internet and try again.', retry: 'Try again' },
};

/** Shows a retry message instead of a silent failure when the map code cannot load. */
class MapLoadBoundary extends Component<{ language: LanguageCode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('[location map] could not load:', error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const text = MAP_LOAD_FAILED[this.props.language] || MAP_LOAD_FAILED.en;
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <span>⚠️ {text.message}</span>
        {/* A failed lazy import is cached, so only a reload fetches it again. */}
        <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-white px-3 py-1.5 font-semibold shadow">
          {text.retry}
        </button>
      </div>
    );
  }
}

const LANG_OPTIONS: Array<{ code: LanguageCode; shortLabel: string; ariaLabel: string }> = [
  { code: 'te', shortLabel: 'తె', ariaLabel: 'Telugu' },
  { code: 'en', shortLabel: 'EN', ariaLabel: 'English' },
  { code: 'hi', shortLabel: 'हि', ariaLabel: 'Hindi' },
];

function PublicAuthLayout({ children }: { children: ReactNode }) {
  const { language, setLanguage, t } = useLanguage();
  const { pathname } = useLocation();

  return (
    <div className="min-h-screen bg-[#faf6f0] text-[#2b1d14] flex flex-col">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <Link
            to="/"
            className="flex items-center gap-2 text-lg sm:text-xl font-bold tracking-tight text-[#2b1d14] whitespace-nowrap shrink-0 min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
          >
            <Sprout className="w-6 h-6 text-leaf-700 shrink-0" aria-hidden="true" />
            <span>{t('brandName')}</span>
          </Link>

          <div
            role="group"
            aria-label={t('chooseLanguage')}
            className="flex items-center p-1 bg-white rounded-xl border border-emerald-950/10 shrink-0"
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
                  className={`min-h-[36px] min-w-[36px] px-2.5 text-sm font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-green-700 ${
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
            {(
              [
                { to: '/login', label: t('landingBtnLogin'), primary: false },
                { to: '/register', label: t('landingBtnRegister'), primary: true },
              ] as const
            ).map((item) => {
              const current = pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={current ? 'page' : undefined}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-sm font-bold inline-flex items-center whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700 ${
                    item.primary
                      ? 'bg-green-700 hover:bg-green-800 text-white'
                      : 'border border-emerald-950/15 bg-white hover:bg-[#f3ece3] text-green-800'
                  } ${current ? 'ring-2 ring-green-700/40' : ''}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </header>

        <main>{children}</main>
      </div>
    </div>
  );
}

const INPUT_CLASS =
  'w-full min-h-[52px] pl-12 pr-4 py-3 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] placeholder:text-[#8a7564] focus:outline-2 focus:outline-green-700 disabled:opacity-70';

function cleanPhone(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
  return digits.slice(0, 10);
}

function isValidPhone(phone: string): boolean {
  return /^[6-9]\d{9}$/.test(phone);
}

/** Phone number + OTP state shared by the login and register pages. */
function useOtpFlow(purpose: 'login' | 'register') {
  const { sendFarmerOtp } = useAuth();
  const { t } = useLanguage();
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [demoOtp, setDemoOtp] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const send = async (): Promise<void> => {
    if (!isValidPhone(phone)) throw new Error(t('validationPhone'));
    setSending(true);
    try {
      setDemoOtp(await sendFarmerOtp(phone, purpose));
      setOtpSent(true);
      setOtp('');
      setCooldown(30);
    } finally {
      setSending(false);
    }
  };

  const reset = () => {
    setOtpSent(false);
    setOtp('');
    setDemoOtp(undefined);
    setCooldown(0);
  };

  return { phone, setPhone, otp, setOtp, otpSent, demoOtp, sending, cooldown, send, reset };
}

function OtpFields({
  flow,
  idPrefix,
  disabled,
  onError,
}: {
  flow: ReturnType<typeof useOtpFlow>;
  idPrefix: string;
  disabled: boolean;
  onError: (message: string) => void;
}) {
  const { t } = useLanguage();

  const resend = async () => {
    onError('');
    try {
      await flow.send();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('errorGeneric'));
    }
  };

  return (
    <>
      {flow.otpSent && flow.demoOtp && (
        <div
          role="status"
          data-voice-ignore
          className="rounded-2xl border-2 border-dashed border-amber-500 bg-amber-50 px-4 py-3 text-center"
        >
          <p className="text-lg font-extrabold tracking-wider text-amber-900">
            DEMO OTP: <span className="tracking-[0.3em]">{flow.demoOtp}</span>
          </p>
          <p className="mt-1 text-xs text-amber-800">Development demo mode. No SMS was sent.</p>
        </div>
      )}
      <div>
        <label htmlFor={`${idPrefix}-phone`} className="block text-base font-semibold text-[#2b1d14] mb-2">
          {t('labelPhone')}
        </label>
        <div className="relative">
          <Phone
            className="w-5 h-5 text-[#6b5444] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <span className="absolute left-11 top-1/2 -translate-y-1/2 text-base font-semibold text-[#6b5444] pointer-events-none">
            +91
          </span>
          <input
            id={`${idPrefix}-phone`}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            required
            maxLength={14}
            value={flow.phone}
            disabled={flow.otpSent || disabled}
            onChange={(e) => flow.setPhone(cleanPhone(e.target.value))}
            placeholder={t('placeholderPhone')}
            className={`${INPUT_CLASS} !pl-[4.5rem]`}
          />
        </div>
        {flow.otpSent && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-[#6b5444]">
            <span>
              {t('otpSentTo')} +91 {flow.phone}
            </span>
            <button
              type="button"
              onClick={flow.reset}
              disabled={disabled}
              className="min-h-[36px] font-bold text-green-800 hover:underline"
            >
              {t('changeNumber')}
            </button>
          </div>
        )}
      </div>

      {flow.otpSent && (
        <div>
          <label htmlFor={`${idPrefix}-otp`} className="block text-base font-semibold text-[#2b1d14] mb-2">
            {t('labelOtp')}
          </label>
          <div className="relative">
            <KeyRound
              className="w-5 h-5 text-[#6b5444] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id={`${idPrefix}-otp`}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              autoFocus
              maxLength={6}
              value={flow.otp}
              disabled={disabled}
              onChange={(e) => flow.setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={t('placeholderOtp')}
              className={`${INPUT_CLASS} tracking-[0.4em] font-bold`}
            />
          </div>
          <div className="mt-2 text-right">
            <button
              type="button"
              onClick={() => void resend()}
              disabled={flow.cooldown > 0 || flow.sending || disabled}
              className="min-h-[36px] text-sm font-bold text-green-800 hover:underline disabled:text-[#8a7564] disabled:no-underline"
            >
              {flow.cooldown > 0 ? `${t('resendIn')} ${flow.cooldown}s` : t('btnResendOtp')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function FarmerLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const { loginFarmer } = useAuth();
  const statusMessage = (location.state as { statusMessage?: string } | null)?.statusMessage || '';

  const flow = useOtpFlow('login');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!flow.otpSent) {
      try {
        await flow.send();
      } catch (err) {
        setError(err instanceof Error ? err.message : t('errorGeneric'));
      }
      return;
    }

    if (flow.otp.length !== 6) {
      setError(t('validationOtp'));
      return;
    }

    setSubmitting(true);
    try {
      const loggedIn = await loginFarmer(flow.phone, flow.otp);
      navigate(homeRouteFor(loggedIn.role), {
        replace: true,
        state: { statusMessage: t('loginSuccessMsg') },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const busy = submitting || flow.sending;
  const buttonLabel = !flow.otpSent
    ? flow.sending
      ? t('btnSendingOtp')
      : t('btnSendOtp')
    : submitting
      ? t('btnVerifying')
      : t('btnVerifyLogin');

  return (
    <PublicAuthLayout>
      <BackButton fallback="/" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Left Hero Visual */}
        <section className="lg:col-span-6 rounded-3xl overflow-hidden bg-[#4a3020] text-white relative min-h-[220px] lg:min-h-[500px] flex flex-col justify-end">
          <img
            src="/src/assets/images/hero_terrace_garden_1796722817948.jpg"
            alt="Sunlit Indian urban terrace vegetable garden"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#1f140d]/90 via-[#1f140d]/50 to-transparent"
          />
          <div className="relative z-10 p-6 sm:p-8 space-y-3">
            <h1 className="text-2xl sm:text-4xl font-bold leading-tight text-white">
              {t('welcomeTitle')}
            </h1>
            <p className="text-base sm:text-lg text-emerald-50/90 max-w-xl">
              {t('welcomeSubtitle')}
            </p>
          </div>
        </section>

        {/* Right Sign-In Form */}
        <section className="lg:col-span-6 bg-white rounded-3xl border border-emerald-950/10 p-6 sm:p-8 flex flex-col justify-center">
          <div className="space-y-2 mb-6">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
              {t('farmerLoginTitle')}
            </h2>
            <p className="text-base text-[#6b5444]">{t('farmerLoginSubtitle')}</p>
          </div>

          {statusMessage && (
            <div
              role="status"
              className="mb-5 p-4 rounded-2xl bg-[#f3ece3] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2.5"
            >
              <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <OtpFields flow={flow} idPrefix="farmer" disabled={busy} onError={setError} />

            {error && (
              <div
                role="alert"
                className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[56px] px-6 py-3.5 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-lg font-bold flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
            >
              <span>{buttonLabel}</span>
              <ArrowRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </form>

        </section>
      </div>
    </PublicAuthLayout>
  );
}

const REGISTER_GEO_TEXT: Record<
  LanguageCode,
  {
    detecting: string;
    detected: string;
    failed: string;
    button: string;
    approx: (near: string, accuracy: string) => string;
    picked: string;
    search: string;
    searching: string;
    noResults: string;
  }
> = {
  te: {
    detecting: 'మీ స్థానం గుర్తిస్తోంది…',
    detected: 'మీ స్థానం ఆటోమేటిక్‌గా ఎంచుకోబడింది. వాతావరణ హెచ్చరికలు ఈ స్థానానికి వస్తాయి.',
    failed: 'స్థానం గుర్తించలేకపోయాం. లొకేషన్ అనుమతి ఇవ్వండి లేదా మీ ఊరి పేరు టైప్ చేయండి.',
    button: 'నా స్థానం గుర్తించు',
    approx: (near, accuracy) => `స్థానం సుమారుగా మాత్రమే తెలిసింది (±${accuracy}${near ? `, ${near} దగ్గర` : ''}). మీ ఊరి పేరు టైప్ చేసి జాబితా నుండి ఎంచుకోండి.`,
    picked: 'మ్యాప్‌లో మీరు వెతికిన స్థానం చూపిస్తోంది. అవసరమైతే పిన్‌ను మీ పొలానికి లాగండి.',
    search: 'వెతుకు',
    searching: 'వెతుకుతోంది…',
    noResults: 'ఈ పేరుతో స్థానం దొరకలేదు. దగ్గర్లోని పట్టణం లేదా మండలం పేరు ప్రయత్నించండి.',
  },
  hi: {
    detecting: 'आपका स्थान पता किया जा रहा है…',
    detected: 'आपका स्थान अपने आप चुना गया। मौसम चेतावनियां इसी स्थान के लिए आएंगी।',
    failed: 'स्थान नहीं मिला। लोकेशन की अनुमति दें या अपने गांव का नाम लिखें।',
    button: 'मेरा स्थान पता करें',
    approx: (near, accuracy) => `स्थान केवल अनुमानित है (±${accuracy}${near ? `, ${near} के पास` : ''})। अपने गांव का नाम लिखें और सूची से चुनें।`,
    picked: 'मैप पर आपकी खोजी गई जगह दिख रही है। ज़रूरत हो तो पिन को अपने खेत पर खींचें।',
    search: 'खोजें',
    searching: 'खोज रहे हैं…',
    noResults: 'इस नाम से जगह नहीं मिली। पास के शहर या तहसील का नाम आज़माएं।',
  },
  en: {
    detecting: 'Detecting your location…',
    detected: 'Your location was selected automatically. Weather alerts will be for this place.',
    failed: 'Could not detect your location. Allow location access or type your village/town.',
    button: 'Detect my location',
    approx: (near, accuracy) => `Your location is only approximate (±${accuracy}${near ? `, near ${near}` : ''}). Type your village or town and pick it from the list.`,
    picked: 'The map shows the place you searched. Drag the pin to your exact farm if needed.',
    search: 'Search',
    searching: 'Searching…',
    noResults: 'No place found with this name. Try the nearest town or mandal.',
  },
};

/** "I am a…" choice on the registration page, and the buyer-only fields. */
const ACCOUNT_TEXT: Record<
  LanguageCode,
  {
    iAm: string;
    farmer: string;
    buyer: string;
    buyerTitle: string;
    buyerSubtitle: string;
    /** Shown when the server made a farmer account for a buyer sign-up (server not updated). */
    notBuyer: string;
    businessName: string;
    businessPlaceholder: string;
    buyerType: string;
    types: Record<BuyerType, string>;
  }
> = {
  te: {
    iAm: 'నేను…',
    farmer: 'రైతు',
    buyer: 'కొనుగోలుదారు / వ్యాపారి',
    buyerTitle: 'కొనుగోలుదారు ఖాతా సృష్టించండి',
    buyerSubtitle: 'ఎంతమంది రైతులు ఉన్నారు, వారు ఏ పంటలు పండిస్తున్నారు, ఎంత పరిమాణం ఉందో చూడండి.',
    notBuyer: 'సర్వర్ ఈ ఖాతాను రైతు ఖాతాగా తయారు చేసింది — సర్వర్ పాతది. సర్వర్‌ను రీస్టార్ట్ (లేదా కొత్త కోడ్ deploy) చేసి, వేరే ఫోన్ నంబర్‌తో మళ్ళీ buyer గా నమోదు చేయండి.',
    businessName: 'వ్యాపారం / దుకాణం పేరు (ఐచ్ఛికం)',
    businessPlaceholder: 'ఉదా. శ్రీ లక్ష్మి ట్రేడర్స్',
    buyerType: 'మీరు ఎవరు?',
    types: { buyer: 'పంట కొనుగోలుదారు', trader: 'వ్యవసాయ వ్యాపారి', middleman: 'మధ్యవర్తి' },
  },
  hi: {
    iAm: 'मैं हूँ…',
    farmer: 'किसान',
    buyer: 'खरीदार / व्यापारी',
    buyerTitle: 'खरीदार खाता बनाएं',
    buyerSubtitle: 'कितने किसान हैं, वे कौन सी फसलें उगा रहे हैं और कितनी मात्रा है, देखें।',
    notBuyer: 'सर्वर ने यह खाता किसान खाते के रूप में बनाया — सर्वर पुराना है। सर्वर रीस्टार्ट (या नया कोड deploy) करें और दूसरे फ़ोन नंबर से फिर खरीदार के रूप में पंजीकरण करें।',
    businessName: 'व्यवसाय / दुकान का नाम (वैकल्पिक)',
    businessPlaceholder: 'जैसे श्री लक्ष्मी ट्रेडर्स',
    buyerType: 'आप कौन हैं?',
    types: { buyer: 'फसल खरीदार', trader: 'कृषि व्यापारी', middleman: 'बिचौलिया' },
  },
  en: {
    iAm: 'I am a…',
    farmer: 'Farmer',
    buyer: 'Buyer / Trader',
    buyerTitle: 'Create Buyer Account',
    buyerSubtitle: 'See how many farmers are available, which crops they grow and how much they have.',
    notBuyer: 'The server created a farmer account instead of a buyer account, so the server is out of date. Restart the server (or deploy the new code), then register as a buyer again with another phone number.',
    businessName: 'Business / shop name (optional)',
    businessPlaceholder: 'e.g. Sri Lakshmi Traders',
    buyerType: 'You are a',
    types: { buyer: 'Crop buyer', trader: 'Agriculture trader', middleman: 'Middleman' },
  },
};

const formatAccuracyText = (m: number) => (m >= 1000 ? `${Math.round(m / 1000)} km` : `${m} m`);

export function FarmerRegisterPage() {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const { registerFarmer, syncLanguagePreference, logout } = useAuth();
  const flow = useOtpFlow('register');
  // /register?type=buyer opens the buyer / trader form directly.
  const [searchParams, setSearchParams] = useSearchParams();
  const accountType: 'farmer' | 'buyer' = searchParams.get('type') === 'buyer' ? 'buyer' : 'farmer';
  const setAccountType = (type: 'farmer' | 'buyer') => setSearchParams(type === 'buyer' ? { type: 'buyer' } : {}, { replace: true });
  const accountText = ACCOUNT_TEXT[language] || ACCOUNT_TEXT.en;
  const [businessName, setBusinessName] = useState('');
  const [buyerType, setBuyerType] = useState<BuyerType>('buyer');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>(language);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Location is detected automatically from GPS; the farmer can still edit it.
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [geoState, setGeoState] = useState<'detecting' | 'detected' | 'failed' | 'idle' | 'approx' | 'picked'>('idle');
  const [approxInfo, setApproxInfo] = useState({ near: '', accuracy: '' });
  const geoText = REGISTER_GEO_TEXT[language] || REGISTER_GEO_TEXT.en;
  // The live map: "Detect my location" opens it following GPS; a searched place moves it.
  const [showMap, setShowMap] = useState(false);
  const [followGps, setFollowGps] = useState(true);
  const [mapTarget, setMapTarget] = useState<MapTarget | null>(null);
  const [mapKey, setMapKey] = useState(0);
  // Place search in the City / Locality box.
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [highlighted, setHighlighted] = useState(-1);
  const [searchState, setSearchState] = useState<'idle' | 'searching' | 'none'>('idle');
  const searchSeq = useRef(0);
  const searchTimer = useRef<number | undefined>(undefined);

  /**
   * A GPS position: precise ones fill the field; a rough one (laptop, ±km) does not
   * overwrite it, it only says roughly where and asks the farmer to search.
   */
  const applyGpsPlace = (place: { latitude: number; longitude: number; label: string; accuracyM?: number }) => {
    if ((place.accuracyM ?? 0) > APPROXIMATE_ACCURACY_M) {
      setApproxInfo({ near: place.label, accuracy: formatAccuracyText(place.accuracyM ?? 0) });
      setGeoState('approx');
      return;
    }
    setCoords({ latitude: place.latitude, longitude: place.longitude });
    setLocation(place.label);
    setGeoState('detected');
  };

  const handleMapChange = (place: PickedLocation) => {
    if (place.source === 'gps') {
      applyGpsPlace(place);
      return;
    }
    // A dragged pin or a tap on the map is the farmer's own choice.
    setCoords({ latitude: place.latitude, longitude: place.longitude });
    setLocation(place.label);
    setGeoState('picked');
  };

  const openLiveMap = () => {
    // Pressing it again while already following restarts the map on the live position.
    if (showMap && followGps) setMapKey((key) => key + 1);
    setShowMap(true);
    setFollowGps(true);
    setMapTarget(null);
    setSuggestions([]);
  };

  const pickSuggestion = (place: PlaceSuggestion) => {
    window.clearTimeout(searchTimer.current);
    searchSeq.current++;
    setLocation(place.label);
    setCoords({ latitude: place.latitude, longitude: place.longitude });
    setSuggestions([]);
    setHighlighted(-1);
    setSearchState('idle');
    setGeoState('picked');
    setFollowGps(false);
    setMapTarget({ latitude: place.latitude, longitude: place.longitude, nonce: Date.now() });
    setShowMap(true);
  };

  const runSearch = async (text: string, thorough: boolean) => {
    const seq = ++searchSeq.current;
    if (text.trim().length < 3) {
      setSuggestions([]);
      setSearchState('idle');
      return;
    }
    setSearchState('searching');
    const results = await searchPlaces(text, thorough);
    if (seq !== searchSeq.current) return;
    setSuggestions(results);
    setHighlighted(results.length ? 0 : -1);
    setSearchState(results.length ? 'idle' : thorough ? 'none' : 'idle');
    // An explicit search with a single answer goes straight to the map.
    if (thorough && results.length === 1) pickSuggestion(results[0]);
  };

  const handleLocationTyping = (text: string) => {
    setLocation(text);
    // A typed place replaces the GPS position (the server geocodes a name left as text),
    // and the map stops following GPS so it cannot overwrite what is being typed.
    setCoords(null);
    setFollowGps(false);
    if (geoState === 'detected' || geoState === 'picked') setGeoState('idle');
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => void runSearch(text, false), 500);
  };

  const handleLocationKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault();
      setHighlighted((index) => (index + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault();
      setHighlighted((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === 'Enter') {
      // Enter searches (or picks) instead of submitting the form.
      event.preventDefault();
      if (suggestions.length && highlighted >= 0) pickSuggestion(suggestions[highlighted]);
      else {
        window.clearTimeout(searchTimer.current);
        void runSearch(location, true);
      }
    } else if (event.key === 'Escape') {
      setSuggestions([]);
    }
  };

  const detectLocation = async () => {
    setGeoState('detecting');
    try {
      applyGpsPlace(await detectPlace());
    } catch {
      setGeoState('failed');
    }
  };

  useEffect(() => {
    void detectLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectLanguage = (lang: LanguageCode) => {
    setPreferredLanguage(lang);
    void syncLanguagePreference(lang);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!name.trim() || !location.trim() || !flow.phone) {
      setError(t('validationMissingFields'));
      return;
    }

    if (!flow.otpSent) {
      try {
        await flow.send();
      } catch (err) {
        setError(err instanceof Error ? err.message : t('errorGeneric'));
      }
      return;
    }

    if (flow.otp.length !== 6) {
      setError(t('validationOtp'));
      return;
    }

    setSubmitting(true);
    try {
      const registered = await registerFarmer({
        name: name.trim(),
        phone: flow.phone,
        otp: flow.otp,
        location: location.trim(),
        preferredLanguage,
        ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
        ...(accountType === 'buyer' ? { role: 'buyer' as const, businessName: businessName.trim(), buyerType } : {}),
      });
      if (accountType === 'buyer' && registered.role !== 'buyer') {
        // Never open the farmer dashboard for someone who signed up as a buyer.
        logout();
        setError(accountText.notBuyer);
        return;
      }
      navigate(homeRouteFor(registered.role), {
        replace: true,
        state: { statusMessage: t('registerSuccessMsg') },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const busy = submitting || flow.sending;
  const buttonLabel = !flow.otpSent
    ? flow.sending
      ? t('btnSendingOtp')
      : t('btnSendOtp')
    : submitting
      ? t('btnCreatingAccount')
      : t('btnVerifyRegister');

  return (
    <PublicAuthLayout>
      <div className="max-w-2xl mx-auto">
        <BackButton fallback="/" />
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] flex items-center justify-center text-green-700 shrink-0">
            {accountType === 'buyer' ? <Store className="w-6 h-6" aria-hidden="true" /> : <Sprout className="w-6 h-6" aria-hidden="true" />}
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
              {accountType === 'buyer' ? accountText.buyerTitle : t('farmerRegisterTitle')}
            </h1>
            <p className="text-base text-[#6b5444]">
              {accountType === 'buyer' ? accountText.buyerSubtitle : t('farmerRegisterSubtitle')}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <span className="block text-base font-semibold text-[#2b1d14] mb-2">{accountText.iAm}</span>
            <div role="radiogroup" aria-label={accountText.iAm} className="grid grid-cols-2 gap-3">
              {(['farmer', 'buyer'] as const).map((type) => {
                const active = accountType === type;
                const Icon = type === 'farmer' ? Sprout : Store;
                return (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={busy || flow.otpSent}
                    onClick={() => setAccountType(type)}
                    className={`min-h-[52px] px-3 rounded-2xl border text-base font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-70 ${
                      active ? 'bg-green-700 border-green-700 text-white' : 'bg-[#faf6f0] border-emerald-950/15 text-[#2b1d14] hover:bg-[#f3ece3]'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                    {type === 'farmer' ? accountText.farmer : accountText.buyer}
                  </button>
                );
              })}
            </div>
          </div>

          {accountType === 'buyer' && (
            <>
              <div>
                <span className="block text-base font-semibold text-[#2b1d14] mb-2">{accountText.buyerType}</span>
                <div role="radiogroup" aria-label={accountText.buyerType} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(['buyer', 'trader', 'middleman'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      role="radio"
                      aria-checked={buyerType === type}
                      disabled={busy}
                      onClick={() => setBuyerType(type)}
                      className={`min-h-[44px] px-3 rounded-xl border text-sm font-bold transition-colors ${
                        buyerType === type ? 'bg-[#66432a] border-[#66432a] text-white' : 'bg-[#faf6f0] border-emerald-950/15 text-[#2b1d14] hover:bg-[#f3ece3]'
                      }`}
                    >
                      {accountText.types[type]}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="reg-business" className="block text-base font-semibold text-[#2b1d14] mb-2">
                  {accountText.businessName}
                </label>
                <div className="relative">
                  <Store
                    className="w-5 h-5 text-[#6b5444] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="reg-business"
                    type="text"
                    maxLength={100}
                    value={businessName}
                    disabled={busy}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder={accountText.businessPlaceholder}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </>
          )}
          <div>
            <label htmlFor="reg-name" className="block text-base font-semibold text-[#2b1d14] mb-2">
              {t('labelName')}
            </label>
            <div className="relative">
              <User
                className="w-5 h-5 text-[#6b5444] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="reg-name"
                type="text"
                required
                value={name}
                disabled={busy}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('placeholderName')}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-location" className="block text-base font-semibold text-[#2b1d14] mb-2">
              {t('labelLocation')}
            </label>
            <div className="relative">
              <MapPin
                className="w-5 h-5 text-[#6b5444] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="reg-location"
                type="text"
                required
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={suggestions.length > 0}
                aria-controls="reg-location-suggestions"
                aria-activedescendant={highlighted >= 0 ? `reg-location-option-${highlighted}` : undefined}
                autoComplete="off"
                value={location}
                disabled={busy}
                onChange={(e) => handleLocationTyping(e.target.value)}
                onKeyDown={handleLocationKeyDown}
                onBlur={() => window.setTimeout(() => setSuggestions([]), 150)}
                placeholder={geoState === 'detecting' ? geoText.detecting : t('placeholderLocation')}
                className={`${INPUT_CLASS} pr-14`}
              />
              <button
                type="button"
                onClick={() => {
                  window.clearTimeout(searchTimer.current);
                  void runSearch(location, true);
                }}
                disabled={busy || location.trim().length < 3}
                aria-label={geoText.search}
                title={geoText.search}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#66432a] text-white hover:bg-[#7f5636] disabled:opacity-40"
              >
                <Search className={`h-5 w-5 ${searchState === 'searching' ? 'animate-pulse' : ''}`} aria-hidden="true" />
              </button>
              {suggestions.length > 0 && (
                <ul
                  id="reg-location-suggestions"
                  role="listbox"
                  className="absolute left-0 right-0 top-full z-[1100] mt-1 overflow-hidden rounded-2xl border border-emerald-950/10 bg-white shadow-lg"
                >
                  {suggestions.map((place, index) => (
                    <li
                      key={`${place.latitude},${place.longitude},${index}`}
                      id={`reg-location-option-${index}`}
                      role="option"
                      aria-selected={index === highlighted}
                      // mousedown, not click: the input's blur would close the list first.
                      onMouseDown={(event) => {
                        event.preventDefault();
                        pickSuggestion(place);
                      }}
                      onMouseEnter={() => setHighlighted(index)}
                      className={`flex cursor-pointer items-center gap-2 px-4 py-3 text-base text-[#2b1d14] ${
                        index === highlighted ? 'bg-[#f3ece3]' : ''
                      }`}
                    >
                      <MapPin className="h-4 w-4 shrink-0 text-[#6b5444]" aria-hidden="true" />
                      {place.label}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span
                role="status"
                className={
                  geoState === 'failed' || geoState === 'approx' || searchState === 'none'
                    ? 'text-amber-800'
                    : geoState === 'detected' || geoState === 'picked'
                      ? 'text-green-800'
                      : 'text-[#6b5444]'
                }
              >
                {searchState === 'searching'
                  ? `🔎 ${geoText.searching}`
                  : searchState === 'none'
                    ? `⚠️ ${geoText.noResults}`
                    : geoState === 'detecting'
                      ? `📍 ${geoText.detecting}`
                      : geoState === 'detected'
                        ? `✅ ${geoText.detected}`
                        : geoState === 'picked'
                          ? `✅ ${geoText.picked}`
                          : geoState === 'approx'
                            ? `⚠️ ${geoText.approx(approxInfo.near, approxInfo.accuracy)}`
                            : geoState === 'failed'
                              ? `⚠️ ${geoText.failed}`
                              : ''}
              </span>
              <button
                type="button"
                onClick={openLiveMap}
                disabled={busy}
                aria-expanded={showMap}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#f3ece3] px-3 py-1.5 font-semibold text-[#2b1d14] hover:bg-[#e8dccb] disabled:opacity-60"
              >
                <MapPin className="w-4 h-4 text-green-700" aria-hidden="true" />
                {geoText.button}
              </button>
            </div>
            {showMap && (
              <MapLoadBoundary language={language}>
                <Suspense fallback={<div className="mt-3 h-64 w-full animate-pulse rounded-2xl bg-[#f3ece3]" />}>
                  <LiveLocationMap
                    key={mapKey}
                    language={language}
                    initial={coords}
                    follow={followGps}
                    onFollowChange={setFollowGps}
                    target={mapTarget}
                    onChange={handleMapChange}
                  />
                </Suspense>
              </MapLoadBoundary>
            )}
          </div>

          <div>
            <span className="block text-base font-semibold text-[#2b1d14] mb-2">
              {t('labelPreferredLang')}
            </span>
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  { code: 'te', label: t('langTelugu') },
                  { code: 'en', label: t('langEnglish') },
                  { code: 'hi', label: t('langHindi') },
                ] as const
              ).map((opt) => {
                const selected = preferredLanguage === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleSelectLanguage(opt.code)}
                    className={`min-h-[52px] px-3 py-3 rounded-2xl text-base font-bold border transition-colors ${
                      selected
                        ? 'bg-green-700 text-white border-green-700'
                        : 'bg-[#faf6f0] text-[#2b1d14] border-emerald-950/15 hover:bg-[#f3ece3]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <OtpFields flow={flow} idPrefix="reg" disabled={busy} onError={setError} />

          {error && (
            <div
              role="alert"
              className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[56px] px-6 py-3.5 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-lg font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <span>{buttonLabel}</span>
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </form>

        <div className="mt-6 pt-6 border-t border-emerald-950/10 flex flex-wrap items-center justify-between gap-2 text-base">
          <span className="text-[#6b5444]">{t('haveAccountPrompt')}</span>
          <Link
            to="/login"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-800 font-bold transition-colors whitespace-nowrap inline-flex items-center"
          >
            {t('goToLogin')}
          </Link>
        </div>
        </div>
      </div>
    </PublicAuthLayout>
  );
}

export function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const { checkAdminStatus, claimAdmin, loginAdmin } = useAuth();
  const statusMessage = (location.state as { statusMessage?: string } | null)?.statusMessage || '';

  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    checkAdminStatus()
      .then((status) => {
        if (active) {
          setNeedsInitialSetup(status.needsInitialSetup);
        }
      })
      .catch(() => {
        // Default to standard login view
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [checkAdminStatus]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError(t('validationMissingFields'));
      return;
    }

    setSubmitting(true);
    try {
      if (needsInitialSetup) {
        await claimAdmin(email.trim(), password);
      } else {
        await loginAdmin(email.trim(), password);
      }
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicAuthLayout>
      <div className="max-w-lg mx-auto bg-white rounded-3xl border border-emerald-950/10 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-[#f3ece3] flex items-center justify-center text-green-700 shrink-0">
            <ShieldCheck className="w-7 h-7" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
              {needsInitialSetup ? t('adminSetupTitle') : t('adminLoginTitle')}
            </h1>
            <p className="text-base text-[#6b5444]">
              {needsInitialSetup ? t('adminSetupSubtitle') : t('adminLoginSubtitle')}
            </p>
          </div>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="mb-5 p-4 rounded-2xl bg-[#f3ece3] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {loadingStatus ? (
          <div className="py-10 text-center text-base text-[#6b5444]">{t('loadingData')}</div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="admin-email"
                className="block text-base font-semibold text-[#2b1d14] mb-2"
              >
                {t('labelAdminEmail')}
              </label>
              <input
                id="admin-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('placeholderAdminEmail')}
                className="w-full min-h-[52px] px-4 py-3 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] placeholder:text-[#8a7564] focus:outline-2 focus:outline-green-700"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-base font-semibold text-[#2b1d14] mb-2"
              >
                {t('labelAdminPassword')}
              </label>
              <input
                id="admin-password"
                type="password"
                required
                minLength={needsInitialSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('placeholderAdminPassword')}
                className="w-full min-h-[52px] px-4 py-3 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] placeholder:text-[#8a7564] focus:outline-2 focus:outline-green-700"
              />
            </div>

            {needsInitialSetup && (
              <p className="text-sm text-[#6b5444] bg-[#faf6f0] p-3.5 rounded-2xl border border-emerald-950/10">
                {t('adminEnvHint')}
              </p>
            )}

            {error && (
              <div
                role="alert"
                className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[56px] px-6 py-3.5 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-lg font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <span>
                {submitting
                  ? t('btnSigningIn')
                  : needsInitialSetup
                    ? t('btnClaimAdmin')
                    : t('btnAdminSignIn')}
              </span>
              <ArrowRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </form>
        )}

        <div className="mt-6 pt-5 border-t border-emerald-950/10 flex justify-between items-center">
          <Link
            to="/login"
            className="min-h-[44px] px-3 py-2 text-sm font-semibold text-green-800 hover:underline underline-offset-4 inline-flex items-center"
          >
            {t('farmerPortalLink')}
          </Link>
        </div>
      </div>
    </PublicAuthLayout>
  );
}
