/**
 * Buyer <-> farmer communication: the chat socket, unread count and in-app audio calls.
 *
 * - One websocket per signed-in farmer or buyer (/api/chat/socket). New chat messages
 *   arrive on it instantly; pages subscribe with `subscribe`.
 * - Audio calls are WebRTC (phone to phone). The server only passes the call invite and
 *   the connection details (SDP / ICE) between the two people; the voice itself goes
 *   directly between the phones (or through a TURN relay when one is set up).
 * - The incoming-call and in-call screens are drawn here, so a call works on any page.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Mic, MicOff, Phone, PhoneOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { App as NativeApp } from '@capacitor/app';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';
import { apiSocketUrl } from '../offline/apiBridge';
import { isNativeApp } from '../native/platform';
import { clearIncomingCall, notifyIncomingCall, notifyNewMessage, startChatNotifications } from '../native/chatNotifications';
import { messagePreview } from '../utils/chatText';
import type { DirectMessage, LanguageCode } from '../types';

export type ChatSocketEvent =
  | { type: 'message:new'; conversationId: string; message: DirectMessage }
  | { type: string; [key: string]: unknown };

type CallPhase = 'calling' | 'ringing' | 'incoming' | 'connecting' | 'active' | 'ended';
type EndReason = 'completed' | 'missed' | 'declined' | 'failed' | 'busy' | 'offline' | 'mic';

export interface CallState {
  callId: string;
  conversationId: string;
  peerName: string;
  direction: 'outgoing' | 'incoming';
  phase: CallPhase;
  startedAt?: number;
  muted: boolean;
  endReason?: EndReason;
}

interface CommsValue {
  available: boolean;
  connected: boolean;
  unreadCount: number;
  setUnreadCount: (count: number) => void;
  refreshUnread: () => void;
  /** The chat open on screen: its new messages do not raise the unread count. */
  setViewingConversation: (conversationId: string | null) => void;
  subscribe: (listener: (event: ChatSocketEvent) => void) => () => void;
  call: CallState | null;
  startCall: (conversationId: string, peerName: string) => Promise<void>;
}

const CommsContext = createContext<CommsValue | null>(null);

const CALL_TEXT: Record<
  LanguageCode,
  {
    calling: string;
    ringing: string;
    incoming: string;
    connecting: string;
    accept: string;
    decline: string;
    hangUp: string;
    mute: string;
    unmute: string;
    ended: Record<EndReason, string>;
    audioCall: string;
  }
> = {
  te: {
    calling: 'కాల్ చేస్తోంది…',
    ringing: 'రింగ్ అవుతోంది…',
    incoming: 'ఇన్‌కమింగ్ ఆడియో కాల్',
    connecting: 'కనెక్ట్ అవుతోంది…',
    accept: 'ఎత్తు',
    decline: 'తిరస్కరించు',
    hangUp: 'కాల్ ముగించు',
    mute: 'మ్యూట్',
    unmute: 'అన్‌మ్యూట్',
    audioCall: 'UrbanKisan ఆడియో కాల్',
    ended: {
      completed: 'కాల్ ముగిసింది',
      missed: 'ఎవరూ ఎత్తలేదు',
      declined: 'కాల్ తిరస్కరించారు',
      failed: 'కాల్ కనెక్ట్ కాలేదు. ఇంటర్నెట్ చూసి మళ్ళీ ప్రయత్నించండి.',
      busy: 'వారు వేరే కాల్‌లో ఉన్నారు',
      offline: 'వారు ఇప్పుడు యాప్‌లో లేరు. సందేశం పంపండి — మిస్డ్ కాల్ చూపిస్తుంది.',
      mic: 'మైక్రోఫోన్ అనుమతి లేదు. సెట్టింగ్స్‌లో మైక్ అనుమతి ఇవ్వండి.',
    },
  },
  hi: {
    calling: 'कॉल हो रही है…',
    ringing: 'घंटी बज रही है…',
    incoming: 'आने वाली ऑडियो कॉल',
    connecting: 'जुड़ रहा है…',
    accept: 'उठाएं',
    decline: 'मना करें',
    hangUp: 'कॉल काटें',
    mute: 'म्यूट',
    unmute: 'अनम्यूट',
    audioCall: 'UrbanKisan ऑडियो कॉल',
    ended: {
      completed: 'कॉल खत्म हुई',
      missed: 'किसी ने नहीं उठाया',
      declined: 'कॉल मना कर दी गई',
      failed: 'कॉल नहीं जुड़ी। इंटरनेट देखकर फिर कोशिश करें।',
      busy: 'वे दूसरी कॉल पर हैं',
      offline: 'वे अभी ऐप में नहीं हैं। संदेश भेजें — मिस्ड कॉल दिखेगी।',
      mic: 'माइक्रोफ़ोन की अनुमति नहीं है। सेटिंग्स में माइक की अनुमति दें।',
    },
  },
  en: {
    calling: 'Calling…',
    ringing: 'Ringing…',
    incoming: 'Incoming audio call',
    connecting: 'Connecting…',
    accept: 'Answer',
    decline: 'Decline',
    hangUp: 'End call',
    mute: 'Mute',
    unmute: 'Unmute',
    audioCall: 'UrbanKisan audio call',
    ended: {
      completed: 'Call ended',
      missed: 'No answer',
      declined: 'Call declined',
      failed: 'The call could not connect. Check the internet and try again.',
      busy: 'They are on another call',
      offline: 'They are not in the app right now. Send a message — they will see a missed call.',
      mic: 'No microphone permission. Allow the microphone in settings.',
    },
  },
};

const FALLBACK_ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302'] }];
const CONNECT_TIMEOUT_MS = 30_000;
const ENDED_SCREEN_MS = 2_500;

const newCallId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `call-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const formatCallDuration = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** A soft repeating tone: ring for incoming calls, ring-back while calling out. */
function startTone(kind: 'incoming' | 'ringback'): () => void {
  let stopped = false;
  let ctx: AudioContext | null = null;
  let timer: number | undefined;
  try {
    ctx = new AudioContext();
    const beep = () => {
      if (stopped || !ctx) return;
      const now = ctx.currentTime;
      const pulses = kind === 'incoming' ? [0, 0.35] : [0];
      for (const offset of pulses) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = kind === 'incoming' ? 880 : 440;
        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(kind === 'incoming' ? 0.25 : 0.08, now + offset + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.3);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.32);
      }
      if (kind === 'incoming') navigator.vibrate?.([300, 150, 300]);
    };
    beep();
    timer = window.setInterval(beep, kind === 'incoming' ? 2000 : 3000);
  } catch {
    // No audio: the screen still shows the call.
  }
  return () => {
    stopped = true;
    if (timer) window.clearInterval(timer);
    navigator.vibrate?.(0);
    void ctx?.close().catch(() => {});
  };
}

export function CommsProvider({ children }: { children: ReactNode }) {
  const { token, user, authFetch } = useAuth();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const languageRef = useRef(language);
  languageRef.current = language;
  /** False while the Android app is in the background. */
  const appActiveRef = useRef(true);
  const available = Boolean(token && user && (user.role === 'farmer' || user.role === 'buyer'));
  const myId = user?.id ?? null;

  const [connected, setConnected] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [call, setCall] = useState<CallState | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef(new Set<(event: ChatSocketEvent) => void>());
  const viewingRef = useRef<string | null>(null);
  const callRef = useRef<CallState | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingSignalsRef = useRef<unknown[]>([]);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const iceServersRef = useRef<RTCIceServer[] | null>(null);
  const stopToneRef = useRef<(() => void) | null>(null);
  const connectTimerRef = useRef<number | undefined>(undefined);
  const clearTimerRef = useRef<number | undefined>(undefined);
  const acceptedHereRef = useRef(false);

  const updateCall = useCallback((next: CallState | null | ((prev: CallState | null) => CallState | null)) => {
    const value = typeof next === 'function' ? next(callRef.current) : next;
    callRef.current = value;
    setCall(value);
  }, []);

  const send = useCallback((event: Record<string, unknown>) => {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
  }, []);

  const refreshUnread = useCallback(() => {
    if (!available) return;
    void authFetch('/api/chat/unread-count')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { unreadCount?: number } | null) => {
        if (typeof json?.unreadCount === 'number') setUnreadCount(json.unreadCount);
      })
      .catch(() => {});
  }, [authFetch, available]);

  // ---------------------------------------------------------------- calls

  const stopTone = () => {
    stopToneRef.current?.();
    stopToneRef.current = null;
  };

  /** Closes the audio connection and the microphone. */
  const teardownMedia = useCallback(() => {
    stopTone();
    window.clearTimeout(connectTimerRef.current);
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    pendingSignalsRef.current = [];
    acceptedHereRef.current = false;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    void clearIncomingCall();
  }, []);

  /** Shows the "call ended" screen for a moment, then closes it. */
  const showEnded = useCallback(
    (reason: EndReason) => {
      teardownMedia();
      if (!callRef.current) return;
      updateCall((prev) => (prev ? { ...prev, phase: 'ended', endReason: reason } : prev));
      window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => updateCall(null), reason === 'offline' || reason === 'mic' || reason === 'failed' ? 5000 : ENDED_SCREEN_MS);
    },
    [teardownMedia, updateCall]
  );

  const loadIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    if (iceServersRef.current) return iceServersRef.current;
    try {
      const res = await authFetch('/api/chat/ice-servers');
      const json = (await res.json()) as { iceServers?: RTCIceServer[] };
      if (Array.isArray(json.iceServers) && json.iceServers.length) {
        iceServersRef.current = json.iceServers;
        return json.iceServers;
      }
    } catch {
      // Use the public STUN server below.
    }
    return FALLBACK_ICE;
  }, [authFetch]);

  const getMicrophone = async (): Promise<MediaStream | null> => {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch {
      return null;
    }
  };

  /** Applies an SDP offer/answer or ICE candidate from the other phone. */
  const applySignal = useCallback(
    async (signal: unknown) => {
      const pc = pcRef.current;
      const current = callRef.current;
      if (!pc || !current || !signal || typeof signal !== 'object') {
        pendingSignalsRef.current.push(signal);
        return;
      }
      const data = signal as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
      try {
        if (data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          if (data.sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            send({ type: 'call:signal', callId: current.callId, signal: { sdp: pc.localDescription?.toJSON() ?? answer } });
          }
          // Candidates that came before the description.
          const queued = pendingSignalsRef.current.splice(0);
          for (const item of queued) await applySignal(item);
        } else if (data.candidate) {
          if (!pc.remoteDescription) {
            pendingSignalsRef.current.push(signal);
            return;
          }
          await pc.addIceCandidate(data.candidate);
        }
      } catch {
        // A bad candidate is skipped; a broken connection ends via connectionstatechange.
      }
    },
    [send]
  );

  /** Builds the peer connection with the microphone attached. */
  const createPeer = useCallback(
    async (stream: MediaStream, callId: string): Promise<RTCPeerConnection> => {
      const pc = new RTCPeerConnection({ iceServers: await loadIceServers() });
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      pc.onicecandidate = (event) => {
        if (event.candidate) send({ type: 'call:signal', callId, signal: { candidate: event.candidate.toJSON() } });
      };
      pc.ontrack = (event) => {
        const audio = remoteAudioRef.current;
        if (!audio) return;
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void audio.play().catch(() => {});
      };
      pc.onconnectionstatechange = () => {
        if (pcRef.current !== pc) return;
        if (pc.connectionState === 'connected') {
          window.clearTimeout(connectTimerRef.current);
          updateCall((prev) => (prev && prev.phase !== 'active' ? { ...prev, phase: 'active', startedAt: Date.now() } : prev));
        } else if (pc.connectionState === 'failed') {
          send({ type: 'call:failed', callId });
          showEnded('failed');
        }
      };
      window.clearTimeout(connectTimerRef.current);
      connectTimerRef.current = window.setTimeout(() => {
        if (pcRef.current === pc && pc.connectionState !== 'connected') {
          send({ type: 'call:failed', callId });
          showEnded('failed');
        }
      }, CONNECT_TIMEOUT_MS);
      return pc;
    },
    [loadIceServers, send, showEnded, updateCall]
  );

  const startCall = useCallback(
    async (conversationId: string, peerName: string) => {
      if (callRef.current && callRef.current.phase !== 'ended') return;
      window.clearTimeout(clearTimerRef.current);
      const callId = newCallId();
      updateCall({ callId, conversationId, peerName, direction: 'outgoing', phase: 'calling', muted: false });
      // Prime the audio element inside the tap, so the other voice can play later.
      void remoteAudioRef.current?.play().catch(() => {});
      const stream = await getMicrophone();
      if (callRef.current?.callId !== callId) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      if (!stream) {
        showEnded('mic');
        return;
      }
      localStreamRef.current = stream;
      if (socketRef.current?.readyState !== WebSocket.OPEN) {
        showEnded('failed');
        return;
      }
      send({ type: 'call:invite', conversationId, callId });
    },
    [send, showEnded, updateCall]
  );

  const acceptCall = useCallback(async () => {
    const current = callRef.current;
    if (!current || current.phase !== 'incoming') return;
    stopTone();
    void clearIncomingCall();
    acceptedHereRef.current = true;
    updateCall({ ...current, phase: 'connecting' });
    void remoteAudioRef.current?.play().catch(() => {});
    const stream = await getMicrophone();
    if (callRef.current?.callId !== current.callId) {
      stream?.getTracks().forEach((t) => t.stop());
      return;
    }
    if (!stream) {
      send({ type: 'call:failed', callId: current.callId });
      showEnded('mic');
      return;
    }
    localStreamRef.current = stream;
    await createPeer(stream, current.callId);
    send({ type: 'call:accept', callId: current.callId });
    // An offer may already be waiting.
    const queued = pendingSignalsRef.current.splice(0);
    for (const item of queued) await applySignal(item);
  }, [applySignal, createPeer, send, showEnded, updateCall]);

  const declineCall = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    send({ type: 'call:decline', callId: current.callId });
    teardownMedia();
    updateCall(null);
  }, [send, teardownMedia, updateCall]);

  const hangUp = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    if (current.phase === 'ended') {
      updateCall(null);
      return;
    }
    const ringingOut = current.direction === 'outgoing' && (current.phase === 'calling' || current.phase === 'ringing');
    send({ type: ringingOut ? 'call:decline' : 'call:end', callId: current.callId });
    showEnded('completed');
  }, [send, showEnded, updateCall]);

  const toggleMute = useCallback(() => {
    const current = callRef.current;
    if (!current) return;
    const muted = !current.muted;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
    updateCall({ ...current, muted });
  }, [updateCall]);

  /** Server events about calls. */
  const handleCallEvent = useCallback(
    async (event: Record<string, unknown>) => {
      const current = callRef.current;
      const callId = typeof event.callId === 'string' ? event.callId : '';
      switch (event.type) {
        case 'call:incoming': {
          const from = (event.from || {}) as { name?: string };
          if (current && current.phase !== 'ended') {
            // Already on a call here.
            send({ type: 'call:decline', callId });
            return;
          }
          window.clearTimeout(clearTimerRef.current);
          teardownMedia();
          updateCall({
            callId,
            conversationId: String(event.conversationId || ''),
            peerName: from.name || '',
            direction: 'incoming',
            phase: 'incoming',
            muted: false,
          });
          stopToneRef.current = startTone('incoming');
          // App in the background: ring through an Android notification too.
          if (!appActiveRef.current || document.hidden) {
            const lang = languageRef.current;
            void notifyIncomingCall(
              String(event.conversationId || ''),
              from.name || 'UrbanKisan',
              CALL_TEXT[lang]?.incoming || CALL_TEXT.en.incoming
            );
          }
          return;
        }
        case 'call:ringing':
          if (current?.callId === callId && current.phase === 'calling') {
            updateCall({ ...current, phase: 'ringing' });
            stopTone();
            stopToneRef.current = startTone('ringback');
          }
          return;
        case 'call:unavailable':
          if (current?.callId === callId) showEnded(event.reason === 'busy' ? 'busy' : 'offline');
          return;
        case 'call:accepted': {
          if (current?.callId !== callId || !localStreamRef.current) return;
          stopTone();
          updateCall({ ...current, phase: 'connecting' });
          const pc = await createPeer(localStreamRef.current, callId);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          send({ type: 'call:signal', callId, signal: { sdp: pc.localDescription?.toJSON() ?? offer } });
          return;
        }
        case 'call:answered-elsewhere':
          // Answered on this person's other phone or browser tab.
          if (current?.callId === callId && !acceptedHereRef.current) {
            teardownMedia();
            updateCall(null);
          }
          return;
        case 'call:signal':
          if (current?.callId === callId) await applySignal(event.signal);
          return;
        case 'call:ended': {
          if (current?.callId !== callId || current.phase === 'ended') return;
          const status = String(event.status || 'completed') as EndReason;
          if (current.direction === 'incoming' && current.phase === 'incoming') {
            // Caller gave up before it was answered.
            teardownMedia();
            updateCall(null);
            return;
          }
          showEnded(['completed', 'missed', 'declined', 'failed'].includes(status) ? status : 'completed');
          return;
        }
      }
    },
    [applySignal, createPeer, send, showEnded, teardownMedia, updateCall]
  );
  const handleCallEventRef = useRef(handleCallEvent);
  handleCallEventRef.current = handleCallEvent;

  // ---------------------------------------------------------------- socket

  useEffect(() => {
    if (!available || !token) {
      setConnected(false);
      setUnreadCount(0);
      return;
    }
    let closedByUs = false;
    let retry = 0;
    let retryTimer: number | undefined;
    let pingTimer: number | undefined;

    const connect = () => {
      const socket = new WebSocket(apiSocketUrl(`/api/chat/socket?token=${encodeURIComponent(token)}`));
      socketRef.current = socket;
      socket.onopen = () => {
        retry = 0;
        setConnected(true);
        refreshUnread();
        window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => send({ type: 'ping' }), 25_000);
      };
      socket.onmessage = (raw) => {
        let event: ChatSocketEvent;
        try {
          event = JSON.parse(String(raw.data)) as ChatSocketEvent;
        } catch {
          return;
        }
        if (event.type === 'message:new') {
          const { message, conversationId } = event as { message: DirectMessage; conversationId: string };
          const away = !appActiveRef.current || document.hidden;
          if (message && message.senderId !== myId && (viewingRef.current !== conversationId || away)) {
            if (viewingRef.current !== conversationId) setUnreadCount((n) => n + 1);
            if (away) {
              const fromName = typeof (event as { fromName?: unknown }).fromName === 'string' ? String((event as { fromName?: string }).fromName) : '';
              void notifyNewMessage(conversationId, fromName, messagePreview(message, languageRef.current));
            }
          }
        } else if (typeof event.type === 'string' && event.type.startsWith('call:')) {
          void handleCallEventRef.current(event as Record<string, unknown>);
        }
        listenersRef.current.forEach((listener) => listener(event));
      };
      socket.onclose = () => {
        window.clearInterval(pingTimer);
        if (socketRef.current === socket) socketRef.current = null;
        setConnected(false);
        if (closedByUs) return;
        // Server restarts and phone network changes: reconnect with a growing pause.
        retry += 1;
        retryTimer = window.setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(retry, 5)));
      };
    };
    connect();

    // Come back quickly when the phone returns to the app.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !socketRef.current) {
        window.clearTimeout(retryTimer);
        connect();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    // Android app: reconnect and refresh the moment it comes back to the front.
    const nativeHandles: Array<Promise<{ remove: () => Promise<void> }>> = [];
    if (isNativeApp) {
      nativeHandles.push(
        NativeApp.addListener('appStateChange', ({ isActive }) => {
          appActiveRef.current = isActive;
          if (!isActive) return;
          if (!socketRef.current) {
            window.clearTimeout(retryTimer);
            connect();
          } else {
            refreshUnread();
          }
        })
      );
    }

    return () => {
      closedByUs = true;
      nativeHandles.forEach((handle) => void handle.then((h) => h.remove()));
      document.removeEventListener('visibilitychange', onVisible);
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
      socketRef.current?.close();
      socketRef.current = null;
      setConnected(false);
    };
  }, [available, token, myId, refreshUnread, send]);

  // Android: ask for notification permission once and open the chat when one is tapped.
  useEffect(() => {
    if (!available || !isNativeApp) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void startChatNotifications((url) => navigate(url)).then((fn) => {
      if (cancelled) fn();
      else stop = fn;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [available, navigate]);

  // Signing out ends any call.
  useEffect(() => {
    if (!available && callRef.current) {
      teardownMedia();
      updateCall(null);
    }
  }, [available, teardownMedia, updateCall]);

  // Kisan's wake word stays off while a call is ringing or live.
  const inCall = Boolean(call && call.phase !== 'ended');
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('urbankisan:phone-call', { detail: { active: inCall } }));
  }, [inCall]);

  const subscribe = useCallback((listener: (event: ChatSocketEvent) => void) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const setViewingConversation = useCallback((conversationId: string | null) => {
    viewingRef.current = conversationId;
  }, []);

  const value = useMemo<CommsValue>(
    () => ({
      available,
      connected,
      unreadCount,
      setUnreadCount,
      refreshUnread,
      setViewingConversation,
      subscribe,
      call,
      startCall,
    }),
    [available, connected, unreadCount, refreshUnread, setViewingConversation, subscribe, call, startCall]
  );

  return (
    <CommsContext.Provider value={value}>
      {children}
      {/* The other person's voice. */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      {call && (
        <CallScreen
          call={call}
          language={language}
          onAccept={() => void acceptCall()}
          onDecline={declineCall}
          onHangUp={hangUp}
          onToggleMute={toggleMute}
        />
      )}
    </CommsContext.Provider>
  );
}

function CallScreen(props: {
  call: CallState;
  language: LanguageCode;
  onAccept: () => void;
  onDecline: () => void;
  onHangUp: () => void;
  onToggleMute: () => void;
}) {
  const { call } = props;
  const text = CALL_TEXT[props.language] || CALL_TEXT.en;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (call.phase !== 'active') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [call.phase]);

  const status =
    call.phase === 'active' && call.startedAt
      ? formatCallDuration(Math.max(0, Math.floor((now - call.startedAt) / 1000)))
      : call.phase === 'ended'
        ? text.ended[call.endReason || 'completed']
        : call.phase === 'incoming'
          ? text.incoming
          : call.phase === 'ringing'
            ? text.ringing
            : call.phase === 'connecting'
              ? text.connecting
              : text.calling;

  const initial = (call.peerName || '?').trim().charAt(0).toUpperCase();
  const pulsing = call.phase === 'incoming' || call.phase === 'ringing' || call.phase === 'calling';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${text.audioCall}: ${call.peerName}`}
      className="fixed inset-0 z-[90] flex flex-col items-center justify-between bg-[#2b1d14]/95 text-white px-6 py-12 backdrop-blur-sm"
    >
      <div className="text-xs font-bold uppercase tracking-wider text-[#e8dccb]/80">{text.audioCall}</div>
      <div className="flex flex-col items-center gap-5 text-center">
        <div className="relative">
          {pulsing && <span className="absolute inset-0 rounded-full bg-green-500/30 animate-ping" aria-hidden="true" />}
          <div className="relative w-28 h-28 rounded-full bg-green-700 flex items-center justify-center text-5xl font-bold shadow-xl">
            {initial}
          </div>
        </div>
        <div>
          <div className="text-2xl font-bold break-words max-w-[18rem]">{call.peerName}</div>
          <div className="mt-2 text-base text-[#e8dccb] tabular-nums" aria-live="polite">
            {status}
          </div>
        </div>
      </div>

      {call.phase === 'incoming' ? (
        <div className="flex items-start gap-14">
          <button
            type="button"
            onClick={props.onDecline}
            className="flex flex-col items-center gap-2 text-sm font-bold"
          >
            <span className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center shadow-lg">
              <PhoneOff className="w-7 h-7" aria-hidden="true" />
            </span>
            {text.decline}
          </button>
          <button
            type="button"
            onClick={props.onAccept}
            className="flex flex-col items-center gap-2 text-sm font-bold"
          >
            <span className="w-16 h-16 rounded-full bg-green-600 hover:bg-green-700 flex items-center justify-center shadow-lg ring-4 ring-white/30 animate-pulse">
              <Phone className="w-7 h-7" aria-hidden="true" />
            </span>
            {text.accept}
          </button>
        </div>
      ) : call.phase === 'ended' ? (
        <button
          type="button"
          onClick={props.onHangUp}
          className="min-h-[48px] px-6 rounded-2xl bg-white/15 hover:bg-white/25 text-base font-bold"
        >
          OK
        </button>
      ) : (
        <div className="flex items-center gap-12">
          <button
            type="button"
            onClick={props.onToggleMute}
            aria-pressed={call.muted}
            disabled={call.phase !== 'active' && call.phase !== 'connecting'}
            className="flex flex-col items-center gap-2 text-sm font-bold disabled:opacity-40"
          >
            <span className={`w-16 h-16 rounded-full flex items-center justify-center ${call.muted ? 'bg-white text-[#2b1d14]' : 'bg-white/15 hover:bg-white/25'}`}>
              {call.muted ? <MicOff className="w-7 h-7" aria-hidden="true" /> : <Mic className="w-7 h-7" aria-hidden="true" />}
            </span>
            {call.muted ? text.unmute : text.mute}
          </button>
          <button
            type="button"
            onClick={props.onHangUp}
            className="flex flex-col items-center gap-2 text-sm font-bold"
          >
            <span className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center shadow-lg">
              <PhoneOff className="w-7 h-7" aria-hidden="true" />
            </span>
            {text.hangUp}
          </button>
        </div>
      )}
    </div>
  );
}

export function useComms(): CommsValue {
  const value = useContext(CommsContext);
  if (!value) throw new Error('useComms must be used inside CommsProvider');
  return value;
}
