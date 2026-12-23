import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Bell,
  Camera,
  Cpu,
  Home,
  IndianRupee,
  LogOut,
  Mic,
  Sprout,
  X,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { isNativeApp } from '../native/platform';
import type { AppRoute, LanguageCode } from '../types';
import { AskAiPage } from '../pages/AskAiPage';
import { WeatherAlertCenter } from './WeatherAlertCenter';

interface AppShellProps {
  children: ReactNode;
}

const LANG_OPTIONS: Array<{ code: LanguageCode; shortLabel: string; ariaLabel: string }> = [
  { code: 'te', shortLabel: 'తె', ariaLabel: 'Telugu' },
  { code: 'en', shortLabel: 'EN', ariaLabel: 'English' },
  { code: 'hi', shortLabel: 'हि', ariaLabel: 'Hindi' },
];

export function AppShell({ children }: AppShellProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const currentRoute = location.pathname as AppRoute;
  const { language, t } = useLanguage();
  const { user, isAuthenticated, logout, syncLanguagePreference, authFetch } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [copilotOpen, setCopilotOpen] = useState(false);

  const loadUnreadCount = useCallback(async () => {
    if (!isAuthenticated || user?.role !== 'farmer') {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await authFetch('/api/farmer/notifications/unread-count');
      if (!res.ok) return;
      const json = (await res.json()) as { unreadCount?: number };
      if (typeof json.unreadCount === 'number') {
        setUnreadCount(json.unreadCount);
      }
    } catch {
      // Non-blocking background count refresh
    }
  }, [authFetch, isAuthenticated, user?.role]);

  useEffect(() => {
    void loadUnreadCount();
  }, [loadUnreadCount, currentRoute]);

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'farmer') return;
    const onUpdated = () => {
      void loadUnreadCount();
    };
    window.addEventListener('urbankisan:notifications-updated', onUpdated);
    const intervalId = window.setInterval(onUpdated, 60_000);
    return () => {
      window.removeEventListener('urbankisan:notifications-updated', onUpdated);
      window.clearInterval(intervalId);
    };
  }, [isAuthenticated, user?.role, loadUnreadCount]);

  // Top bar and bottom navigation only show after login
  if (!isAuthenticated || !user) {
    return <>{children}</>;
  }

  const isFarmer = user.role === 'farmer';

  const handleHomeClick = () => {
    navigate(isFarmer ? '/dashboard' : '/admin');
  };

  const handleLogout = () => {
    const wasAdmin = user.role === 'admin';
    logout();
    navigate(wasAdmin ? '/admin/login' : '/login', {
      replace: true,
      state: { statusMessage: t('logoutSuccessMsg') },
    });
  };

  const bottomItems: Array<{
    route: AppRoute;
    label: string;
    icon: typeof Home;
    matchRoutes: AppRoute[];
  }> = [
    {
      route: '/dashboard',
      label: t('navHome'),
      icon: Home,
      matchRoutes: ['/dashboard', '/weather', '/notifications'],
    },
    {
      route: '/scan',
      label: t('navScan'),
      icon: Camera,
      matchRoutes: ['/scan'],
    },
    {
      route: '/ask-ai',
      label: t('navAskAi'),
      icon: Mic,
      matchRoutes: ['/ask-ai'],
    },
    {
      route: '/prices',
      label: t('navPrices'),
      icon: IndianRupee,
      matchRoutes: ['/prices', '/sell-profit'],
    },
    {
      route: '/crops',
      label: t('navCrops'),
      icon: Sprout,
      matchRoutes: ['/crops', '/sow'],
    },
  ];

  const isRouteActive = (routes: AppRoute[]) =>
    routes.some(
      (r) =>
        currentRoute === r ||
        (r === '/crops' && currentRoute.startsWith('/crops/'))
    );

  const adminNavItems: Array<{ route: AppRoute; label: string }> = [
    { route: '/admin', label: t('navAdminOverview') },
    { route: '/admin/farmers', label: t('navAdminFarmers') },
    { route: '/admin/crops', label: t('navAdminCrops') },
    { route: '/admin/fertilizers', label: 'Fertilizers & AI' },
    { route: '/admin/prices', label: t('navManagePrices') },
    { route: '/admin/announcements', label: t('navAdminAnnouncements') },
    { route: '/admin/analytics', label: t('navAdminAnalytics') },
  ];

  const showFloatingAskAi = isFarmer && currentRoute !== '/ask-ai';

  return (
    <div className="min-h-screen bg-[#faf6f0] text-[#2b1d14] flex flex-col">
      {/* Consistent Top Bar (shown only after login) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-emerald-950/10">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={handleHomeClick}
            className="flex items-center gap-2 text-lg font-bold tracking-tight text-[#2b1d14] whitespace-nowrap shrink-0 min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
          >
            <Sprout className="w-6 h-6 text-leaf-700 shrink-0" aria-hidden="true" />
            <span>{t('brandName')}</span>
          </button>

          {/* Zone 2: Desktop Single-Line Navigation */}
          <nav className="hidden md:flex items-center gap-5 text-sm font-semibold text-[#6b5444]">
            {!isFarmer ? (
              adminNavItems.map((item) => {
                const isActive = currentRoute === item.route;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => navigate(item.route)}
                    className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-green-800 ${
                      isActive ? 'text-green-700 underline underline-offset-4' : ''
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })
            ) : (
              bottomItems.map((item) => {
                const isActive = isRouteActive(item.matchRoutes);
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => navigate(item.route)}
                    className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-green-800 ${
                      isActive ? 'text-green-700 underline underline-offset-4' : ''
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })
            )}
          </nav>

          {/* Zone 3: Language Switcher, Notification Bell & Logout */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div
              role="group"
              aria-label={t('chooseLanguage')}
              className="flex items-center p-1 bg-[#f3ece3] rounded-xl border border-emerald-950/10"
            >
              {LANG_OPTIONS.map((opt) => {
                const active = language === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    aria-label={opt.ariaLabel}
                    aria-pressed={active}
                    onClick={() => void syncLanguagePreference(opt.code)}
                    className={`min-h-[36px] min-w-[36px] px-2.5 text-sm font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-green-700 ${
                      active
                        ? 'bg-green-700 text-white'
                        : 'text-[#4a3426] hover:bg-white/70'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>

            {isNativeApp && (
              <button
                type="button"
                onClick={() => navigate('/offline-ai')}
                aria-label="Offline AI"
                title="Offline AI"
                className={`relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-green-700 ${
                  currentRoute === '/offline-ai'
                    ? 'bg-green-700 text-white'
                    : 'bg-[#f3ece3] hover:bg-[#eadfce] text-[#2b1d14]'
                }`}
              >
                <Cpu className="w-5 h-5" aria-hidden="true" />
              </button>
            )}

            {isFarmer && (
              <button
                type="button"
                onClick={() => navigate('/notifications')}
                aria-label={t('notificationsPageTitle')}
                className={`relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-green-700 ${
                  currentRoute === '/notifications'
                    ? 'bg-green-700 text-white'
                    : 'bg-[#f3ece3] hover:bg-[#eadfce] text-[#2b1d14]'
                }`}
              >
                <Bell className="w-5 h-5" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[20px] h-[20px] px-1 rounded-full bg-amber-600 text-white text-[11px] font-bold tabular-nums flex items-center justify-center border-2 border-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              aria-label={t('logout')}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#f3ece3] hover:bg-[#eadfce] text-[#2b1d14] text-sm font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-green-700"
            >
              <LogOut className="w-4 h-4 text-green-800 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t('logout')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Admin Sub-Nav Strip */}
      {!isFarmer && (
        <nav
          aria-label="Admin Navigation"
          className="md:hidden bg-white border-b border-emerald-950/10 px-4 py-2 overflow-x-auto"
        >
          <div className="flex items-center gap-2">
            {adminNavItems.map((item) => {
              const isActive = currentRoute === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => navigate(item.route)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-sm font-bold whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'bg-green-700 text-white'
                      : 'bg-[#f3ece3] text-[#2b1d14]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Main Content */}
      <main className={`flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 ${isFarmer ? 'pb-28' : 'pb-12'}`}>
        {isFarmer && <WeatherAlertCenter />}
        {children}
      </main>

      {/* Big Floating Microphone "Ask AI" Button (Farmer Dashboard & Pages) */}
      {showFloatingAskAi && (
        <button
          type="button"
          onClick={() => setCopilotOpen(true)}
          aria-label="Open AI Copilot" 
          className="fixed bottom-20 right-4 sm:right-6 z-30 min-h-[56px] px-5 py-3 rounded-full bg-green-700 hover:bg-green-800 active:scale-[0.98] text-white font-bold text-base flex items-center gap-2.5 shadow-lg shadow-green-950/25 transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-800"
        >
          <Mic className="w-6 h-6 shrink-0" aria-hidden="true" />
          <span>AI Copilot</span>
        </button>
      )}

      {copilotOpen && isFarmer && (
        <div className="fixed inset-0 z-[60] bg-black/45 p-2 sm:p-5 flex items-end sm:items-center justify-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="UrbanKisan AI Copilot"
            className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl bg-[#faf6f0] p-3 sm:p-5 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setCopilotOpen(false)}
              aria-label="Close AI Copilot"
              className="sticky top-0 ml-auto z-10 w-11 h-11 rounded-full bg-white border border-emerald-950/15 text-[#2b1d14] flex items-center justify-center shadow"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
            <AskAiPage embedded />
          </section>
        </div>
      )}

      {/* Consistent Bottom Navigation (Farmer only, after login) */}
      {isFarmer && (
        <nav
          aria-label="Primary Bottom Navigation"
          className="fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-emerald-950/10"
        >
          <div className="max-w-3xl mx-auto h-full grid grid-cols-5 items-center px-1">
            {bottomItems.map((item) => {
              const Icon = item.icon;
              const isActive = isRouteActive(item.matchRoutes);
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => navigate(item.route)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative h-full min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-1 transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                    isActive ? 'text-green-700' : 'text-[#6b5444] hover:text-green-800'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 w-8 h-0.5 bg-green-700 rounded-full"
                    />
                  )}
                  <Icon
                    className="w-6 h-6 shrink-0"
                    strokeWidth={isActive ? 2.4 : 1.9}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] sm:text-xs font-bold leading-tight whitespace-nowrap truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
