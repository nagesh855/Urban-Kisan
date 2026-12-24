/**
 * Real-time channel for buyer <-> farmer chat and audio calls: /api/chat/socket?token=...
 *
 * - Pushes 'message:new' to the other person the moment a chat message is sent.
 * - Relays WebRTC call signalling (invite / accept / decline / end / offer, answer and
 *   ICE candidates) between the two people of a conversation. The audio itself goes
 *   phone to phone (WebRTC), not through this server.
 * - Writes a call entry in the chat (completed with duration, missed, declined) and tells
 *   an offline farmer about a missed call with a notification.
 */
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from './auth.ts';
import { addDirectMessage, addNotificationIfNotDuplicate, findConversationById, findUserById } from './db.ts';
import { sendPushToFarmer } from './notifications.ts';
import type { ConversationRecord, DirectMessageRecord, UserRecord } from './types.ts';

export const CHAT_SOCKET_PATH = '/api/chat/socket';
const RING_TIMEOUT_MS = 45_000;
const PING_INTERVAL_MS = 25_000;

const socketsByUser = new Map<string, Set<WebSocket>>();

interface ActiveCall {
  callId: string;
  conversationId: string;
  callerId: string;
  calleeId: string;
  acceptedAt?: number;
  ringTimer?: NodeJS.Timeout;
}
const callsById = new Map<string, ActiveCall>();

export function isUserOnline(userId: string): boolean {
  return (socketsByUser.get(userId)?.size ?? 0) > 0;
}

/** Sends an event to every open app (phone, browser tab) of this user. */
export function sendToUser(userId: string, event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const ws of socketsByUser.get(userId) ?? []) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

/** Tells both people about a new chat message (the sender's other devices too). */
const displayName = (user: UserRecord | undefined) => (user ? (user.role === 'buyer' && user.businessName ? user.businessName : user.name) : '');

export function broadcastMessage(conversation: ConversationRecord, message: DirectMessageRecord): void {
  // fromName lets the phone app show who wrote in its notification.
  const event = { type: 'message:new', conversationId: conversation.id, message, fromName: displayName(findUserById(message.senderId)) };
  sendToUser(conversation.buyerId, event);
  sendToUser(conversation.farmerId, event);
}

/** In-app + push notification for a farmer who is not in the app right now. */
export async function notifyFarmerIfAway(farmerId: string, fromUser: UserRecord | undefined, kind: 'message' | 'missed_call', preview: string, conversationId: string): Promise<void> {
  if (isUserOnline(farmerId)) return;
  const farmer = findUserById(farmerId);
  if (!farmer || farmer.role !== 'farmer') return;
  const lang = farmer.preferredLanguage;
  const from = displayName(fromUser);
  const title =
    kind === 'missed_call'
      ? lang === 'te' ? `${from} నుండి మిస్డ్ కాల్` : lang === 'hi' ? `${from} की मिस्ड कॉल` : `Missed call from ${from}`
      : lang === 'te' ? `${from} నుండి సందేశం` : lang === 'hi' ? `${from} का संदेश` : `Message from ${from}`;
  const created = await addNotificationIfNotDuplicate({
    farmerId,
    type: 'chat',
    title,
    message: preview.slice(0, 160),
    dedupeKey: `chat:${conversationId}:${Date.now()}`,
  });
  if (created) await sendPushToFarmer(farmerId, { title, body: preview.slice(0, 160), url: `/messages/${conversationId}` });
}

/** Ends a call once: writes the call entry in the chat and tells both sides. */
async function finishCall(call: ActiveCall, status: 'completed' | 'missed' | 'declined' | 'failed', endedBy?: string): Promise<void> {
  if (!callsById.has(call.callId)) return;
  callsById.delete(call.callId);
  if (call.ringTimer) clearTimeout(call.ringTimer);
  const finalStatus = status === 'completed' && !call.acceptedAt ? 'missed' : status;
  const durationSec = call.acceptedAt ? Math.round((Date.now() - call.acceptedAt) / 1000) : undefined;
  for (const userId of [call.callerId, call.calleeId]) {
    sendToUser(userId, { type: 'call:ended', callId: call.callId, status: finalStatus, endedBy });
  }
  const conversation = findConversationById(call.conversationId);
  if (!conversation) return;
  const message = await addDirectMessage({
    conversationId: call.conversationId,
    senderId: call.callerId,
    kind: 'call',
    callStatus: finalStatus,
    ...(durationSec !== undefined ? { callDurationSec: durationSec } : {}),
  });
  broadcastMessage(conversation, message);
  if (finalStatus === 'missed' && call.calleeId === conversation.farmerId) {
    await notifyFarmerIfAway(call.calleeId, findUserById(call.callerId), 'missed_call', '📞', conversation.id);
  }
}

function participantsOf(conversationId: unknown, userId: string): { conversation: ConversationRecord; otherId: string } | null {
  if (typeof conversationId !== 'string') return null;
  const conversation = findConversationById(conversationId);
  if (!conversation) return null;
  if (conversation.buyerId === userId) return { conversation, otherId: conversation.farmerId };
  if (conversation.farmerId === userId) return { conversation, otherId: conversation.buyerId };
  return null;
}

function handleClientEvent(userId: string, ws: WebSocket, event: Record<string, unknown>): void {
  const type = event.type;
  if (type === 'ping') {
    ws.send(JSON.stringify({ type: 'pong' }));
    return;
  }

  if (type === 'call:invite') {
    const pair = participantsOf(event.conversationId, userId);
    if (!pair) return;
    const busy = [...callsById.values()].some((c) => [c.callerId, c.calleeId].includes(pair.otherId));
    const callId = typeof event.callId === 'string' && event.callId.length <= 64 ? event.callId : crypto.randomUUID();
    const call: ActiveCall = { callId, conversationId: pair.conversation.id, callerId: userId, calleeId: pair.otherId };
    callsById.set(callId, call);
    if (busy || !isUserOnline(pair.otherId)) {
      // Not in the app (or on another call): tell the caller now and log a missed call.
      sendToUser(userId, { type: 'call:unavailable', callId, reason: busy ? 'busy' : 'offline' });
      void finishCall(call, 'missed');
      return;
    }
    const caller = findUserById(userId);
    sendToUser(pair.otherId, {
      type: 'call:incoming',
      callId,
      conversationId: pair.conversation.id,
      from: { id: userId, name: displayName(caller), role: caller?.role },
    });
    sendToUser(userId, { type: 'call:ringing', callId });
    call.ringTimer = setTimeout(() => void finishCall(call, 'missed'), RING_TIMEOUT_MS);
    return;
  }

  const call = typeof event.callId === 'string' ? callsById.get(event.callId) : undefined;
  if (!call || (call.callerId !== userId && call.calleeId !== userId)) return;
  const otherId = call.callerId === userId ? call.calleeId : call.callerId;

  switch (type) {
    case 'call:accept':
      if (userId !== call.calleeId || call.acceptedAt) return;
      call.acceptedAt = Date.now();
      if (call.ringTimer) clearTimeout(call.ringTimer);
      sendToUser(otherId, { type: 'call:accepted', callId: call.callId });
      // The callee's other devices stop ringing.
      sendToUser(userId, { type: 'call:answered-elsewhere', callId: call.callId });
      return;
    case 'call:decline':
      void finishCall(call, userId === call.calleeId ? 'declined' : 'missed', userId);
      return;
    case 'call:end':
      void finishCall(call, 'completed', userId);
      return;
    case 'call:failed':
      void finishCall(call, 'failed', userId);
      return;
    case 'call:signal':
      // SDP offer / answer or ICE candidate, passed through unchanged.
      sendToUser(otherId, { type: 'call:signal', callId: call.callId, signal: event.signal });
      return;
  }
}

/** Accepts websocket upgrades on CHAT_SOCKET_PATH (call from the server's 'upgrade' handler). */
export function createChatSocketHandler(): (request: http.IncomingMessage, socket: Duplex, head: Buffer) => boolean {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  // Keeps connections alive through proxies and drops dead ones.
  const alive = new WeakMap<WebSocket, boolean>();
  setInterval(() => {
    for (const set of socketsByUser.values()) {
      for (const ws of set) {
        if (alive.get(ws) === false) {
          ws.terminate();
          continue;
        }
        alive.set(ws, false);
        ws.ping();
      }
    }
  }, PING_INTERVAL_MS).unref();

  return (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname !== CHAT_SOCKET_PATH) return false;
    const payload = verifyToken(url.searchParams.get('token') || '');
    const user = payload ? findUserById(payload.sub) : undefined;
    if (!payload || !user || user.isBlocked || (user.role !== 'farmer' && user.role !== 'buyer')) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return true;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      const set = socketsByUser.get(user.id) ?? new Set<WebSocket>();
      set.add(ws);
      socketsByUser.set(user.id, set);
      alive.set(ws, true);
      ws.on('pong', () => alive.set(ws, true));
      ws.on('message', (raw) => {
        try {
          const event = JSON.parse(String(raw)) as Record<string, unknown>;
          if (event && typeof event === 'object') handleClientEvent(user.id, ws, event);
        } catch {
          // Ignore malformed frames.
        }
      });
      ws.on('close', () => {
        set.delete(ws);
        if (set.size === 0) {
          socketsByUser.delete(user.id);
          // Closing the app ends that person's call.
          for (const call of [...callsById.values()]) {
            if (call.callerId === user.id || call.calleeId === user.id) void finishCall(call, 'completed', user.id);
          }
        }
      });
    });
    return true;
  };
}
