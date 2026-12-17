import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  MapPin,
  Phone,
  ShieldCheck,
  Sprout,
  User,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { LanguageCode } from '../types';
import { detectPlace } from '../utils/geoLocation';

const LANG_OPTIONS: Array<{ code: LanguageCode; shortLabel: string; ariaLabel: string }> = [
  { code: 'te', shortLabel: 'తె', ariaLabel: 'Telugu' },
  { code: 'en', shortLabel: 'EN', ariaLabel: 'English' },
  { code: 'hi', shortLabel: 'हि', ariaLabel: 'Hindi' },
];

function PublicAuthLayout({ children }: { children: ReactNode }) {
  const { language, setLanguage, t } = useLanguage();
  const { pathname } = useLocation();

  return (
    <div className="min-h-screen bg-[#f6f9f6] text-[#132a1e] flex flex-col">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <Link
            to="/"
            className="flex items-center gap-2 text-lg sm:text-xl font-bold tracking-tight text-[#132a1e] whitespace-nowrap shrink-0 min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
          >
            <Sprout className="w-6 h-6 text-green-700 shrink-0" aria-hidden="true" />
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
                      : 'text-[#284736] hover:bg-[#edf3ed]'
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
                      : 'border border-emerald-950/15 bg-white hover:bg-[#edf3ed] text-green-800'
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
  'w-full min-h-[52px] pl-12 pr-4 py-3 text-base bg-[#f6f9f6] border border-emerald-950/15 rounded-2xl text-[#132a1e] placeholder:text-[#6b8577] focus:outline-2 focus:outline-green-700 disabled:opacity-70';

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
        <label htmlFor={`${idPrefix}-phone`} className="block text-base font-semibold text-[#132a1e] mb-2">
          {t('labelPhone')}
        </label>
        <div className="relative">
          <Phone
            className="w-5 h-5 text-[#436050] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <span className="absolute left-11 top-1/2 -translate-y-1/2 text-base font-semibold text-[#436050] pointer-events-none">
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
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-[#436050]">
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
          <label htmlFor={`${idPrefix}-otp`} className="block text-base font-semibold text-[#132a1e] mb-2">
            {t('labelOtp')}
          </label>
          <div className="relative">
            <KeyRound
              className="w-5 h-5 text-[#436050] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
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
              className="min-h-[36px] text-sm font-bold text-green-800 hover:underline disabled:text-[#6b8577] disabled:no-underline"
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
      await loginFarmer(flow.phone, flow.otp);
      navigate('/dashboard', {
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
        <section className="lg:col-span-6 rounded-3xl overflow-hidden bg-[#1e462e] text-white relative min-h-[220px] lg:min-h-[500px] flex flex-col justify-end">
          <img
            src="/src/assets/images/hero_terrace_garden_1796722817948.jpg"
            alt="Sunlit Indian urban terrace vegetable garden"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#0d2417]/90 via-[#0d2417]/50 to-transparent"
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
            <h2 className="text-2xl sm:text-3xl font-bold text-[#132a1e]">
              {t('farmerLoginTitle')}
            </h2>
            <p className="text-base text-[#436050]">{t('farmerLoginSubtitle')}</p>
          </div>

          {statusMessage && (
            <div
              role="status"
              className="mb-5 p-4 rounded-2xl bg-[#edf3ed] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2.5"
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

const REGISTER_GEO_TEXT: Record<LanguageCode, { detecting: string; detected: string; failed: string; button: string }> = {
  te: {
    detecting: 'మీ స్థానం గుర్తిస్తోంది…',
    detected: 'మీ స్థానం ఆటోమేటిక్‌గా ఎంచుకోబడింది. వాతావరణ హెచ్చరికలు ఈ స్థానానికి వస్తాయి.',
    failed: 'స్థానం గుర్తించలేకపోయాం. లొకేషన్ అనుమతి ఇవ్వండి లేదా మీ ఊరి పేరు టైప్ చేయండి.',
    button: 'నా స్థానం గుర్తించు',
  },
  hi: {
    detecting: 'आपका स्थान पता किया जा रहा है…',
    detected: 'आपका स्थान अपने आप चुना गया। मौसम चेतावनियां इसी स्थान के लिए आएंगी।',
    failed: 'स्थान नहीं मिला। लोकेशन की अनुमति दें या अपने गांव का नाम लिखें।',
    button: 'मेरा स्थान पता करें',
  },
  en: {
    detecting: 'Detecting your location…',
    detected: 'Your location was selected automatically. Weather alerts will be for this place.',
    failed: 'Could not detect your location. Allow location access or type your village/town.',
    button: 'Detect my location',
  },
};

export function FarmerRegisterPage() {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const { registerFarmer, syncLanguagePreference } = useAuth();
  const flow = useOtpFlow('register');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>(language);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Location is detected automatically from GPS; the farmer can still edit it.
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [geoState, setGeoState] = useState<'detecting' | 'detected' | 'failed' | 'idle'>('idle');
  const geoText = REGISTER_GEO_TEXT[language] || REGISTER_GEO_TEXT.en;

  const detectLocation = async () => {
    setGeoState('detecting');
    try {
      const place = await detectPlace();
      setCoords({ latitude: place.latitude, longitude: place.longitude });
      setLocation(place.label);
      setGeoState('detected');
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
      await registerFarmer({
        name: name.trim(),
        phone: flow.phone,
        otp: flow.otp,
        location: location.trim(),
        preferredLanguage,
        ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
      });
      navigate('/dashboard', {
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
          <div className="w-11 h-11 rounded-2xl bg-[#edf3ed] flex items-center justify-center text-green-700 shrink-0">
            <Sprout className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#132a1e]">
              {t('farmerRegisterTitle')}
            </h1>
            <p className="text-base text-[#436050]">{t('farmerRegisterSubtitle')}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <label htmlFor="reg-name" className="block text-base font-semibold text-[#132a1e] mb-2">
              {t('labelName')}
            </label>
            <div className="relative">
              <User
                className="w-5 h-5 text-[#436050] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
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
            <label htmlFor="reg-location" className="block text-base font-semibold text-[#132a1e] mb-2">
              {t('labelLocation')}
            </label>
            <div className="relative">
              <MapPin
                className="w-5 h-5 text-[#436050] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="reg-location"
                type="text"
                required
                value={location}
                disabled={busy}
                onChange={(e) => {
                  setLocation(e.target.value);
                  // A typed place replaces the GPS position; the server geocodes the name.
                  setCoords(null);
                  if (geoState === 'detected') setGeoState('idle');
                }}
                placeholder={geoState === 'detecting' ? geoText.detecting : t('placeholderLocation')}
                className={INPUT_CLASS}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span
                role="status"
                className={
                  geoState === 'failed' ? 'text-amber-800' : geoState === 'detected' ? 'text-green-800' : 'text-[#436050]'
                }
              >
                {geoState === 'detecting'
                  ? `📍 ${geoText.detecting}`
                  : geoState === 'detected'
                    ? `✅ ${geoText.detected}`
                    : geoState === 'failed'
                      ? `⚠️ ${geoText.failed}`
                      : ''}
              </span>
              <button
                type="button"
                onClick={() => void detectLocation()}
                disabled={busy || geoState === 'detecting'}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#edf3ed] px-3 py-1.5 font-semibold text-[#132a1e] hover:bg-[#dce9dc] disabled:opacity-60"
              >
                <MapPin className="w-4 h-4 text-green-700" aria-hidden="true" />
                {geoText.button}
              </button>
            </div>
          </div>

          <div>
            <span className="block text-base font-semibold text-[#132a1e] mb-2">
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
                        : 'bg-[#f6f9f6] text-[#132a1e] border-emerald-950/15 hover:bg-[#edf3ed]'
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
          <span className="text-[#436050]">{t('haveAccountPrompt')}</span>
          <Link
            to="/login"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#edf3ed] hover:bg-[#dce9dc] text-green-800 font-bold transition-colors whitespace-nowrap inline-flex items-center"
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
          <div className="w-12 h-12 rounded-2xl bg-[#edf3ed] flex items-center justify-center text-green-700 shrink-0">
            <ShieldCheck className="w-7 h-7" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#132a1e]">
              {needsInitialSetup ? t('adminSetupTitle') : t('adminLoginTitle')}
            </h1>
            <p className="text-base text-[#436050]">
              {needsInitialSetup ? t('adminSetupSubtitle') : t('adminLoginSubtitle')}
            </p>
          </div>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="mb-5 p-4 rounded-2xl bg-[#edf3ed] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {loadingStatus ? (
          <div className="py-10 text-center text-base text-[#436050]">{t('loadingData')}</div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="admin-email"
                className="block text-base font-semibold text-[#132a1e] mb-2"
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
                className="w-full min-h-[52px] px-4 py-3 text-base bg-[#f6f9f6] border border-emerald-950/15 rounded-2xl text-[#132a1e] placeholder:text-[#6b8577] focus:outline-2 focus:outline-green-700"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-base font-semibold text-[#132a1e] mb-2"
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
                className="w-full min-h-[52px] px-4 py-3 text-base bg-[#f6f9f6] border border-emerald-950/15 rounded-2xl text-[#132a1e] placeholder:text-[#6b8577] focus:outline-2 focus:outline-green-700"
              />
            </div>

            {needsInitialSetup && (
              <p className="text-sm text-[#436050] bg-[#f6f9f6] p-3.5 rounded-2xl border border-emerald-950/10">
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
