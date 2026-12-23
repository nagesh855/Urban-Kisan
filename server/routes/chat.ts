/**
 * Buyer <-> farmer chat (farmers and buyers only).
 *
 * GET  /api/chat/conversations              my chats (other person, last message, unread)
 * POST /api/chat/conversations {farmerId}   buyer opens (or reuses) a chat with a farmer
 * GET  /api/chat/conversations/:id          the chat, the other person and its messages
 * POST /api/chat/conversations/:id/messages {kind:'text', text} | {kind:'location', latitude, longitude, text?}
 * POST /api/chat/conversations/:id/read
 * GET  /api/chat/unread-count
 * GET  /api/chat/ice-servers                STUN / TURN servers for audio calls
 *
 * New messages reach the other person instantly over the chat socket (chatSocket.ts).
 */
import express from 'express';
import type { NextFunction, Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../auth.ts';
import {
  addDirectMessage,
  findConversationById,
  findUserById,
  getOrCreateConversation,
  getUnreadDirectMessageCount,
  listConversationsForUser,
  listDirectMessages,
  markConversationRead,
  toPublicUser,
} from '../db.ts';
import { broadcastMessage, isUserOnline, notifyFarmerIfAway } from '../chatSocket.ts';
import type { ConversationRecord, PublicUser } from '../types.ts';

/** What one side of a chat sees of the other: no phone number or account details. */
function chatPerson(user: PublicUser) {
  return {
    id: user.id,
    role: user.role,
    name: user.name,
    location: user.location,
    latitude: user.latitude,
    longitude: user.longitude,
    preferredLanguage: user.preferredLanguage,
    createdAt: user.createdAt,
    identifier: '',
    ...(user.role === 'buyer' ? { businessName: user.businessName, buyerType: user.buyerType } : {}),
    online: isUserOnline(user.id),
  };
}

/**
 * Audio calls need STUN (free public servers) and, on strict mobile networks, a TURN relay:
 * set TURN_URL (comma-separated), TURN_USERNAME and TURN_CREDENTIAL to add one.
 */
function iceServers(): RTCIceServerLike[] {
  const servers: RTCIceServerLike[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const turnUrls = process.env.TURN_URL?.split(',').map((u) => u.trim()).filter(Boolean);
  if (turnUrls?.length) {
    servers.push({ urls: turnUrls, username: process.env.TURN_USERNAME?.trim(), credential: process.env.TURN_CREDENTIAL?.trim() });
  }
  return servers;
}
interface RTCIceServerLike {
  urls: string[];
  username?: string;
  credential?: string;
}

function requireChatRole(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (req.authUser?.role !== 'farmer' && req.authUser?.role !== 'buyer') {
    res.status(403).json({ error: 'Access denied for this role' });
    return;
  }
  next();
}

export function createChatRouter(): express.Router {
  const router = express.Router();
  router.use(requireAuth, requireChatRole);

  /** The conversation, when the current user is one of its two people. */
  const ownConversation = (req: AuthenticatedRequest): ConversationRecord | undefined => {
    const conversation = findConversationById(String(req.params.id || ''));
    const me = req.authUser!.id;
    return conversation && (conversation.buyerId === me || conversation.farmerId === me) ? conversation : undefined;
  };
  const otherPerson = (conversation: ConversationRecord, me: string) => {
    const other = findUserById(conversation.buyerId === me ? conversation.farmerId : conversation.buyerId);
    return other ? chatPerson(toPublicUser(other)) : undefined;
  };

  router.get('/ice-servers', (_req, res) => {
    res.json({ iceServers: iceServers() });
  });

  router.get('/unread-count', (req: AuthenticatedRequest, res: Response) => {
    res.json({ unreadCount: getUnreadDirectMessageCount(req.authUser!.id) });
  });

  router.get('/conversations', (req: AuthenticatedRequest, res: Response) => {
    const me = req.authUser!.id;
    res.json({
      conversations: listConversationsForUser(me).map((row) => ({
        id: row.conversation.id,
        other: row.other ? chatPerson(row.other) : undefined,
        lastMessage: row.lastMessage,
        unread: row.unread,
        lastMessageAt: row.conversation.lastMessageAt,
      })),
    });
  });

  router.post('/conversations', async (req: AuthenticatedRequest, res: Response) => {
    if (req.authUser!.role !== 'buyer') {
      res.status(403).json({ error: 'Only buyers can start a chat.' });
      return;
    }
    const farmerId = typeof req.body?.farmerId === 'string' ? req.body.farmerId : '';
    const farmer = findUserById(farmerId);
    if (!farmer || farmer.role !== 'farmer' || farmer.isBlocked) {
      res.status(404).json({ error: 'Farmer not found.' });
      return;
    }
    const conversation = await getOrCreateConversation(req.authUser!.id, farmer.id);
    res.status(201).json({ conversation: { id: conversation.id } });
  });

  router.get('/conversations/:id', (req: AuthenticatedRequest, res: Response) => {
    const conversation = ownConversation(req);
    if (!conversation) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    res.json({
      conversation: { id: conversation.id },
      other: otherPerson(conversation, req.authUser!.id),
      messages: listDirectMessages(conversation.id),
    });
  });

  router.post('/conversations/:id/messages', async (req: AuthenticatedRequest, res: Response) => {
    const conversation = ownConversation(req);
    if (!conversation) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    const me = req.authUser!.id;
    const body = (req.body || {}) as Record<string, unknown>;
    let preview = '';
    let message;
    if (body.kind === 'location') {
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        res.status(400).json({ error: 'Invalid location.' });
        return;
      }
      const label = typeof body.text === 'string' ? body.text.trim().slice(0, 120) : '';
      message = await addDirectMessage({ conversationId: conversation.id, senderId: me, kind: 'location', latitude, longitude, ...(label ? { text: label } : {}) });
      preview = `📍 ${label}`;
    } else {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > 2000) {
        res.status(400).json({ error: 'Type a message (up to 2000 characters).' });
        return;
      }
      message = await addDirectMessage({ conversationId: conversation.id, senderId: me, kind: 'text', text });
      preview = text;
    }
    broadcastMessage(conversation, message);
    res.status(201).json({ message });
    if (me === conversation.buyerId) {
      void notifyFarmerIfAway(conversation.farmerId, findUserById(me), 'message', preview, conversation.id).catch(() => {});
    }
  });

  router.post('/conversations/:id/read', async (req: AuthenticatedRequest, res: Response) => {
    const conversation = ownConversation(req);
    if (!conversation) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    await markConversationRead(conversation.id, req.authUser!.id);
    res.json({ unreadCount: getUnreadDirectMessageCount(req.authUser!.id) });
  });

  return router;
}
