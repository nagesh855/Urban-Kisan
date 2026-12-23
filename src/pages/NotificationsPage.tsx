import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  CloudLightning,
  CloudRain,
  CloudSun,
  Droplets,
  Wind,
  Megaphone,
  MessageCircle,
  Sparkles,
  Sprout,
  ThermometerSun,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { NotificationItem, NotificationType } from '../types';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function NotificationTypeIcon({ type }: { type: NotificationType }) {
  switch (type) {
    case 'rain':
      return <CloudRain className="w-5 h-5 text-sky-700" aria-hidden="true" />;
    case 'heat':
      return <ThermometerSun className="w-5 h-5 text-amber-700" aria-hidden="true" />;
    case 'wind':
      return <Wind className="w-5 h-5 text-slate-700" aria-hidden="true" />;
    case 'lightning':
      return <CloudLightning className="w-5 h-5 text-red-700" aria-hidden="true" />;
    case 'daily':
      return <CloudSun className="w-5 h-5 text-green-700" aria-hidden="true" />;
    case 'sowing':
      return <Sprout className="w-5 h-5 text-leaf-700" aria-hidden="true" />;
    case 'watering':
      return <Droplets className="w-5 h-5 text-sky-700" aria-hidden="true" />;
    case 'fertilizer':
      return <Sparkles className="w-5 h-5 text-amber-700" aria-hidden="true" />;
    case 'announcement':
      return <Megaphone className="w-5 h-5 text-green-800" aria-hidden="true" />;
    case 'chat':
      return <MessageCircle className="w-5 h-5 text-[#66432a]" aria-hidden="true" />;
  }
}

export function NotificationsPage() {
  const { language, t } = useLanguage();
  const { authFetch } = useAuth();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pushSupported] = useState(
    () =>
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
  );
  const [pushState, setPushState] = useState<'idle' | 'enabling' | 'enabled' | 'fallback'>(() => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      return 'fallback';
    }
    if (Notification.permission === 'denied') return 'fallback';
    if (Notification.permission === 'granted') return 'enabled';
    return 'idle';
  });

  const emitUnreadRefresh = () => {
    window.dispatchEvent(new Event('urbankisan:notifications-updated'));
  };

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/farmer/notifications');
      if (res.ok) {
        const json = (await res.json()) as { notifications?: NotificationItem[] };
        if (Array.isArray(json.notifications)) {
          setNotifications(json.notifications);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const handleMarkRead = async (id: string) => {
    const res = await authFetch(`/api/farmer/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      emitUnreadRefresh();
    }
  };

  const handleMarkAllRead = async () => {
    const res = await authFetch('/api/farmer/notifications/read-all', {
      method: 'POST',
    });
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      emitUnreadRefresh();
    }
  };

  const handleEnablePush = async () => {
    if (!pushSupported) {
      setPushState('fallback');
      return;
    }
    setPushState('enabling');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushState('fallback');
        return;
      }

      const registration = await navigator.serviceWorker.register('/sw.js');
      const keyRes = await authFetch('/api/farmer/push/vapid-key');
      if (!keyRes.ok) {
        setPushState('fallback');
        return;
      }
      const { publicKey } = (await keyRes.json()) as { publicKey?: string };
      if (!publicKey) {
        setPushState('fallback');
        return;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const subRes = await authFetch('/api/farmer/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(subscription.toJSON()),
      });
      if (subRes.ok) {
        setPushState('enabled');
      } else {
        setPushState('fallback');
      }
    } catch {
      setPushState('fallback');
    }
  };

  const typeLabel = (type: NotificationType) => {
    switch (type) {
      case 'rain':
        return t('notifTypeRain');
      case 'heat':
        return t('notifTypeHeat');
      case 'wind':
        return language === 'te' ? 'గాలుల హెచ్చరిక' : language === 'hi' ? 'तेज़ हवा' : 'Wind alert';
      case 'lightning':
        return language === 'te' ? 'పిడుగుల హెచ్చరిక' : language === 'hi' ? 'बिजली गिरना' : 'Lightning alert';
      case 'daily':
        return language === 'te' ? 'రోజువారీ వాతావరణం' : language === 'hi' ? 'दैनिक मौसम' : 'Daily weather';
      case 'sowing':
        return t('notifTypeSowing');
      case 'watering':
        return t('notifTypeWatering');
      case 'fertilizer':
        return t('notifTypeFertilizer');
      case 'announcement':
        return t('notifTypeAnnouncement');
      case 'chat':
        return language === 'te' ? 'కొనుగోలుదారు సందేశం' : language === 'hi' ? 'खरीदार का संदेश' : 'Buyer message';
    }
  };

  const formatTime = (iso: string) => {
    try {
      const locale = language === 'te' ? 'te-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
      return new Date(iso).toLocaleString(locale, {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return iso.slice(0, 16);
    }
  };

  const hasUnread = notifications.some((n) => !n.read);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <BackButton />
          <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
            {t('notificationsPageTitle')}
          </h1>
          <p className="text-base text-[#6b5444] mt-1">{t('notificationsPageSubtitle')}</p>
        </div>

        {hasUnread && (
          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 text-sm font-bold inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
          >
            <CheckCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('notifMarkAllRead')}</span>
          </button>
        )}
      </div>

      {/* Browser Push Permission Card */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
            <BellRing className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#2b1d14]">{t('notifPushTitle')}</h2>
            <p className="text-sm text-[#6b5444] mt-0.5">
              {pushState === 'enabled'
                ? t('notifPushEnabled')
                : pushState === 'fallback'
                  ? t('notifPushFallbackNote')
                  : t('notifPushSubtitle')}
            </p>
          </div>
        </div>

        {pushState === 'idle' || pushState === 'enabling' ? (
          <button
            type="button"
            disabled={pushState === 'enabling'}
            onClick={() => void handleEnablePush()}
            className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-sm font-bold whitespace-nowrap shrink-0"
          >
            {pushState === 'enabling' ? t('notifEnablingPush') : t('notifEnablePushBtn')}
          </button>
        ) : null}
      </section>

      {/* Notifications List */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
        {loading ? (
          <p className="text-base text-[#6b5444]">{t('loadingData')}</p>
        ) : notifications.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <Bell className="w-10 h-10 text-[#6b5444] mx-auto" aria-hidden="true" />
            <p className="text-base text-[#6b5444]">{t('notifEmpty')}</p>
          </div>
        ) : (
          <div className="divide-y divide-emerald-950/10">
            {notifications.map((item) => (
              <div
                key={item.id}
                className={`py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 ${
                  item.read ? 'opacity-75' : ''
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] flex items-center justify-center shrink-0 mt-0.5">
                    <NotificationTypeIcon type={item.type} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#6b5444]">
                      <span className={item.read ? 'text-[#6b5444]' : 'text-green-800 font-bold'}>
                        {item.read ? t('notifReadLabel') : t('notifUnreadLabel')}
                      </span>
                      {' · '}
                      <span>{typeLabel(item.type)}</span>
                      {' · '}
                      <span className="tabular-nums">{formatTime(item.createdAt)}</span>
                    </div>
                    <h3 className="text-lg font-bold text-[#2b1d14] mt-0.5">{item.title}</h3>
                    <p className="text-base text-[#4a3426] mt-1 leading-relaxed">
                      {item.message}
                    </p>
                  </div>
                </div>

                {!item.read && (
                  <button
                    type="button"
                    onClick={() => void handleMarkRead(item.id)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 text-sm font-bold inline-flex items-center gap-1.5 self-start shrink-0 whitespace-nowrap"
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                    <span>{t('notifMarkRead')}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
