import cron from 'node-cron';
import * as webpush from 'web-push';
import {
  addNotificationIfNotDuplicate,
  getPushSubscriptionsForFarmer,
  getStoredVapidKeys,
  listAllFarmerUsers,
  removePushSubscriptionByEndpoint,
  saveVapidKeys,
} from './db.ts';
import { getRealWeatherForFarmer } from './weather.ts';
import { buildDailyBriefing } from './farmRisks.ts';
import { prewarmAlertSpeech } from './liveSpeech.ts';
import type { UserRecord } from './types.ts';

let vapidConfigured = false;
let publicVapidKeyCache = '';
let cronStarted = false;

export async function ensureVapidConfigured(): Promise<string> {
  if (vapidConfigured && publicVapidKeyCache) {
    return publicVapidKeyCache;
  }

  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();

  let publicKey = envPub || '';
  let privateKey = envPriv || '';

  if (!publicKey || !privateKey) {
    const stored = getStoredVapidKeys();
    if (stored?.publicKey && stored?.privateKey) {
      publicKey = stored.publicKey;
      privateKey = stored.privateKey;
    } else {
      const generated = webpush.generateVAPIDKeys();
      publicKey = generated.publicKey;
      privateKey = generated.privateKey;
      await saveVapidKeys({ publicKey, privateKey });
    }
  }

  webpush.setVapidDetails('mailto:alerts@urbankisan.in', publicKey, privateKey);
  publicVapidKeyCache = publicKey;
  vapidConfigured = true;
  return publicKey;
}

export async function sendPushToFarmer(
  farmerId: string,
  payload: { title: string; body: string; url?: string }
): Promise<void> {
  try {
    await ensureVapidConfigured();
  } catch {
    return;
  }

  const subs = getPushSubscriptionsForFarmer(farmerId);
  if (subs.length === 0) return;

  const message = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || '/notifications',
  });

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          message
        );
      } catch (err) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          await removePushSubscriptionByEndpoint(sub.endpoint);
        }
      }
    })
  );
}

/** Local hour (0-23) and date in India, where the farmers are. */
function indiaNow(): { hour: number; date: string } {
  const local = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString();
  return { hour: Number(local.slice(11, 13)), date: local.slice(0, 10) };
}

const DAILY_BRIEFING_HOUR = 6;

/**
 * Creates (once per day / per risk) the farmer's weather notifications and sends them as
 * push notifications:
 *  - advance alerts for heavy rain, heat, strong wind and lightning in the next 48 hours;
 *  - the daily weather briefing (from 6 AM), with today's conditions and advice.
 * Each notification is deduplicated, so this is safe to run every hour.
 */
export async function checkForecastAlertsForFarmer(
  user: UserRecord,
  options: { includeDailyBriefing?: boolean } = {}
): Promise<void> {
  const weather = await getRealWeatherForFarmer(user, user.preferredLanguage);
  const today = weather.dailyForecast[0];
  if (!today) return;

  const created: Array<{ title: string; message: string }> = [];

  for (const risk of weather.risks) {
    // A risk that turns severe later gets its own new alert.
    const item = await addNotificationIfNotDuplicate({
      farmerId: user.id,
      type: risk.type,
      title: risk.title,
      message: risk.message,
      dedupeKey: `${user.id}:${risk.type}:${risk.date}:${risk.level}`,
    });
    if (item) created.push(item);
  }

  // Official government warnings (via WeatherAPI.com, when its key is set).
  for (const alert of weather.officialAlerts) {
    const text = `${alert.event} ${alert.headline}`.toLowerCase();
    const type = /thunder|lightning/.test(text)
      ? 'lightning'
      : /wind|cyclone|storm|gale/.test(text)
        ? 'wind'
        : /heat/.test(text)
          ? 'heat'
          : /rain|flood/.test(text)
            ? 'rain'
            : 'announcement';
    const label =
      user.preferredLanguage === 'te' ? 'అధికారిక హెచ్చరిక' : user.preferredLanguage === 'hi' ? 'आधिकारिक चेतावनी' : 'Official warning';
    const item = await addNotificationIfNotDuplicate({
      farmerId: user.id,
      type,
      title: `🏛️ ${label}: ${alert.event || alert.headline}`.slice(0, 160),
      message: [alert.headline, alert.description].filter(Boolean).join(' — ').slice(0, 700),
      dedupeKey: `${user.id}:official:${alert.headline}:${alert.effective}`,
    });
    if (item) created.push(item);
  }

  const india = indiaNow();
  const wantBriefing = options.includeDailyBriefing ?? india.hour >= DAILY_BRIEFING_HOUR;
  if (wantBriefing) {
    const briefing = buildDailyBriefing({
      lang: user.preferredLanguage,
      location: weather.location,
      maxTempC: today.maxTempC,
      minTempC: today.minTempC,
      rainChancePercent: today.rainChancePercent,
      windKmh: weather.windKmh,
      humidityPercent: weather.humidityPercent,
      environment: weather.environment,
      todayAdvice: weather.todayAdvice,
      risks: weather.risks,
    });
    const item = await addNotificationIfNotDuplicate({
      farmerId: user.id,
      type: 'daily',
      title: briefing.title,
      message: briefing.message,
      dedupeKey: `${user.id}:daily:${today.date || india.date}`,
    });
    if (item) created.push(item);
  }

  for (const item of created) {
    await sendPushToFarmer(user.id, { title: item.title, body: item.message, url: '/notifications' });
    prewarmAlertSpeech(item.title, item.message, user.preferredLanguage);
  }
}

export async function runScheduledWeatherAlertsJob(): Promise<void> {
  const farmers = listAllFarmerUsers();
  for (const farmer of farmers) {
    try {
      await checkForecastAlertsForFarmer(farmer);
    } catch {
      // Skip individual weather fetch failures so remaining farmers still receive alerts
    }
  }
}

export async function broadcastAdminAnnouncement(params: {
  title: string;
  message: string;
}): Promise<number> {
  const farmers = listAllFarmerUsers();
  let count = 0;
  for (const farmer of farmers) {
    const created = await addNotificationIfNotDuplicate({
      farmerId: farmer.id,
      type: 'announcement',
      title: params.title,
      message: params.message,
    });
    if (created) {
      count += 1;
      await sendPushToFarmer(farmer.id, {
        title: created.title,
        body: created.message,
        url: '/notifications',
      });
    }
  }
  return count;
}

export function startNotificationScheduler(): void {
  if (cronStarted) return;
  cronStarted = true;

  // Every hour: advance rain / heat / wind / lightning alerts (deduplicated), and the
  // daily briefing, which goes out with the first run from 6 AM India time.
  cron.schedule(
    '5 * * * *',
    () => {
      void runScheduledWeatherAlertsJob();
    },
    { timezone: 'Asia/Kolkata' }
  );
  cron.schedule(
    '0 6 * * *',
    () => {
      void runScheduledWeatherAlertsJob();
    },
    { timezone: 'Asia/Kolkata' }
  );

  // Warm VAPID keys and run initial non-blocking forecast check 4s after startup
  setTimeout(() => {
    void ensureVapidConfigured();
    void runScheduledWeatherAlertsJob();
  }, 4000);
}
