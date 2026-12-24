/**
 * Phone notifications for buyer <-> farmer chat in the Android app.
 *
 * While the app is in the background (still running), a new message or an incoming
 * audio call shows a normal Android notification; tapping it opens that chat. In a
 * browser nothing happens here (the website uses web push instead).
 *
 * When the app is fully closed Android stops it, so nothing can arrive until it is
 * opened again (that needs Firebase Cloud Messaging).
 */
import { isNativeApp } from './platform';

type Plugin = typeof import('@capacitor/local-notifications').LocalNotifications;

let pluginPromise: Promise<Plugin | null> | null = null;

const CALL_NOTIFICATION_ID = 900_001;

/** Loads the plugin, asks for permission once (Android 13+) and creates the channels. */
function plugin(): Promise<Plugin | null> {
  if (!isNativeApp) return Promise.resolve(null);
  pluginPromise ??= (async () => {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      let permission = await LocalNotifications.checkPermissions();
      if (permission.display === 'prompt' || permission.display === 'prompt-with-rationale') {
        permission = await LocalNotifications.requestPermissions();
      }
      if (permission.display !== 'granted') return null;
      await LocalNotifications.createChannel({
        id: 'chat-messages',
        name: 'Messages',
        description: 'Messages from buyers and farmers',
        importance: 4,
        visibility: 1,
        vibration: true,
      });
      await LocalNotifications.createChannel({
        id: 'chat-calls',
        name: 'Audio calls',
        description: 'Incoming UrbanKisan audio calls',
        importance: 5,
        visibility: 1,
        vibration: true,
      });
      return LocalNotifications;
    } catch {
      return null;
    }
  })();
  return pluginPromise;
}

/** A stable notification number per chat, so a new message replaces the old one. */
const idFor = (key: string) => {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  return (Math.abs(hash) % 800_000) + 1;
};

/**
 * Starts notifications: asks for permission and calls `onOpen(url)` when a notification
 * is tapped. Returns a function that stops listening.
 */
export async function startChatNotifications(onOpen: (url: string) => void): Promise<() => void> {
  const notifications = await plugin();
  if (!notifications) return () => {};
  const handle = await notifications.addListener('localNotificationActionPerformed', (action) => {
    const url = (action.notification.extra as { url?: string } | undefined)?.url;
    if (url) onOpen(url);
  });
  return () => void handle.remove();
}

export async function notifyNewMessage(conversationId: string, title: string, body: string): Promise<void> {
  const notifications = await plugin();
  if (!notifications) return;
  await notifications
    .schedule({
      notifications: [
        {
          id: idFor(conversationId),
          title: title || 'UrbanKisan',
          body: body.slice(0, 200),
          channelId: 'chat-messages',
          autoCancel: true,
          extra: { url: `/messages/${conversationId}` },
        },
      ],
    })
    .catch(() => {});
}

export async function notifyIncomingCall(conversationId: string, title: string, body: string): Promise<void> {
  const notifications = await plugin();
  if (!notifications) return;
  await notifications
    .schedule({
      notifications: [
        {
          id: CALL_NOTIFICATION_ID,
          title,
          body,
          channelId: 'chat-calls',
          ongoing: true,
          autoCancel: true,
          extra: { url: `/messages/${conversationId}` },
        },
      ],
    })
    .catch(() => {});
}

export async function clearIncomingCall(): Promise<void> {
  const notifications = await plugin();
  if (!notifications) return;
  await notifications.cancel({ notifications: [{ id: CALL_NOTIFICATION_ID }] }).catch(() => {});
}

export async function clearChatNotification(conversationId: string): Promise<void> {
  const notifications = await plugin();
  if (!notifications) return;
  await notifications.cancel({ notifications: [{ id: idFor(conversationId) }] }).catch(() => {});
}
