import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import compression from 'compression';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  StartSensitivity,
  EndSensitivity,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { initDatabase } from './server/db.ts';
import { createAuthRouter, seedEnvAdminIfConfigured } from './server/auth.ts';
import { createFarmerRouter } from './server/routes/farmer.ts';
import { createBuyerRouter } from './server/routes/buyer.ts';
import { createChatRouter } from './server/routes/chat.ts';
import { createChatSocketHandler } from './server/chatSocket.ts';
import { createAdminRouter } from './server/routes/admin.ts';
import { startNotificationScheduler } from './server/notifications.ts';
import { createPublicAiRouter } from './server/routes/public-ai.ts';
import {
  getAgricultureRefusal,
  isClearlyUnrelatedQuestion,
  detectFarmerQuestionLanguage,
} from './server/gemini.ts';

// App-control tools for the Kisan voice assistant. Gemini calls them; the browser runs
// them (see runTool in src/context/VoiceAssistantContext.tsx) and returns the result.
const KISAN_TOOLS: FunctionDeclaration[] = [
  {
    name: 'set_language',
    description:
      'Change the entire UrbanKisan application language. Use for requests such as "మొత్తం అప్లికేషన్ తెలుగులో మార్చు", "Telugu lo marchu", "entire application Telugu", "switch to Telugu", "హిందీలో మార్చు", "switch to Hindi", "ఇంగ్లీష్లో మార్చు", "switch to English".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        language: {
          type: Type.STRING,
          enum: ['te','hi','en','ta','kn','ml','ur','bn','gu','mr','pa','or','as','ne','sa','ks','sd','mai','mni','sat','brx','doi'],
          description: 'Language code for the language to use.',
        },
      },
      required: ['language'],
    },
  },
  {
    name: 'open_page',
    description:
      'Open a screen of the UrbanKisan app. Use whenever the farmer asks to open, go to or show a screen (home, dashboard, weather, market prices, crop guide, my crops, sowing advice, sell/profit, notifications, messages from buyers, plant scan, phone AI, login, register).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        page: {
          type: Type.STRING,
          enum: ['home', 'dashboard', 'camera_scan', 'weather', 'market_prices', 'sell_profit', 'crops', 'my_crops', 'sowing_advice', 'notifications', 'messages', 'ask_ai', 'offline_ai', 'login', 'register'],
          description: 'The screen to open.',
        },
      },
      required: ['page'],
    },
  },
  {
    name: 'open_camera',
    description:
      'For exact requests such as "camera open cheyyi", "camera open", "కెమెరా తెరువు", or "open camera": open the live camera on the plant-scan screen immediately and keep it open. Do not capture a photo.',
  },
  {
    name: 'take_photo',
    description:
      'For exact requests such as "photo teeyi", "photo tiyy", "ఫోటో తీయి", "take photo", or "capture": open the live camera if needed, wait for it to become ready, capture exactly one photo, close the camera, and analyze the plant.',
  },
  {
    name: 'close_camera',
    description:
      'Close the live plant-scan camera without taking a photo. Use for "camera close cheyyi", "కెమెరా మూసివేయి", "close camera", or "stop camera".',
  },
  {
    name: 'go_back',
    description:
      'Go back to the previous screen inside the application. Use for "back", "వెనక్కి వెళ్లు", or "previous page".',
  },
  {
    name: 'logout',
    description: 'Log the farmer out of the app. Use for "logout", "log out", "లాగౌట్", "లాగౌట్ చేయి", "sign out", "लॉगआउट".',
  },
  {
    name: 'scroll_page',
    description: 'Scroll the current screen. Use for "scroll down", "కిందకి జరుపు", "పైకి", "नीचे", "go to the bottom/top".',
    parameters: {
      type: Type.OBJECT,
      properties: { direction: { type: Type.STRING, enum: ['down', 'up', 'top', 'bottom'], description: 'Where to scroll.' } },
      required: ['direction'],
    },
  },
  {
    name: 'fill_field',
    description:
      'Type text into a text box (or choose an option in a dropdown) on the current screen, e.g. "search lo tomato type cheyyi", "పేరు రాము అని రాయి", "quantity 30 pettu". Call list_screen_buttons first to see the text boxes if unsure.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        label: { type: Type.STRING, description: 'Label, placeholder or name of the text box; empty for the only/first box.' },
        value: { type: Type.STRING, description: 'The text to type or the option to choose.' },
      },
      required: ['value'],
    },
  },
  {
    name: 'press_button',
    description:
      'Press a button or link that is visible on the current screen, by its label text. Call list_screen_buttons first if unsure of the exact label.',
    parameters: {
      type: Type.OBJECT,
      properties: { label: { type: Type.STRING, description: 'The visible label of the button.' } },
      required: ['label'],
    },
  },
  {
    name: 'list_screen_buttons',
    description: 'List the current screen, the labels of the buttons the farmer can see and the text boxes on it.',
  },
  {
    name: 'get_weather',
    description:
      "Get today's weather: temperature, condition, humidity, wind, rain chance by hour (timing), the next days' forecast, environment (UV, air quality, wind gusts) and advance alerts for heavy rain, heat, strong wind and lightning in the next 48 hours with advice. Use it for any question about weather, rain, heat, wind, storms or lightning (పిడుగులు). " +
      'If the farmer names a village, town, city, mandal or district (for example "విజయవాడలో వర్షం వస్తుందా?", "Guntur lo repu vana", "पटना में मौसम"), pass that place so the weather is for THAT place; leave place empty for their own farm. Always say the place name from the result in the answer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        place: {
          type: Type.STRING,
          description: 'The village/town/city the farmer asked about, spelled in English letters as on maps (e.g. "Vijayawada", "Bhimavaram"), without suffixes like లో / में / lo. Empty for the farmer\'s own location.',
        },
        district: { type: Type.STRING, description: 'District of that place in English, only if the farmer said it.' },
        state: { type: Type.STRING, description: 'State of that place in English, only if the farmer said it or it is certain.' },
      },
    },
  },
  {
    name: 'get_current_time',
    description: 'Get the current local date and time.',
  },
];

async function startServer() {
  initDatabase();
  await seedEnvAdminIfConfigured();
  startNotificationScheduler();

  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  // gzip: pages and JSON reach phones on slow mobile data 3-5x smaller.
  app.use(compression());
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', createAuthRouter());
  app.use('/api/public-ai', createPublicAiRouter());
  app.use('/api/farmer', createFarmerRouter());
  app.use('/api/buyer', createBuyerRouter());
  app.use('/api/chat', createChatRouter());
  app.use('/api/admin', createAdminRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (res.headersSent) {
      next(err);
      return;
    }
    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    // Built files have a content hash in their name: cache them for a year. index.html is never cached,
    // so a new version reaches farmers at once.
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (/[\\/]assets[\\/]/.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          else if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
        },
      })
    );
    app.get('/{*splat}', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const httpServer = http.createServer(app);
  const liveSockets = new WebSocketServer({ noServer: true });

  // Public voice assistant: no login required, limited per IP to protect API quota.
  const liveConnectionsByIp = new Map<string, number>();
  // Mobile networks put many phones behind one address (carrier NAT, shared village Wi-Fi),
  // so this only stops runaway clients, not a family or village using Kisan together.
  const MAX_LIVE_PER_IP = 12;

  // Buyer <-> farmer chat and audio-call signalling (/api/chat/socket).
  const handleChatUpgrade = createChatSocketHandler();
  httpServer.on('upgrade', (request, socket, head) => {
    if (handleChatUpgrade(request, socket, head)) return;
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname !== '/api/live') {
      // Do not destroy: Vite HMR websocket also uses upgrade requests.
      return;
    }

    const forwarded = request.headers['x-forwarded-for'];
    const ip =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
      request.socket.remoteAddress ||
      'unknown';
    const count = liveConnectionsByIp.get(ip) || 0;
    if (count >= MAX_LIVE_PER_IP) {
      console.error('Live: too many connections from', ip);
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }
    liveConnectionsByIp.set(ip, count + 1);

    console.log('Live: upgrade OK');
    liveSockets.handleUpgrade(request, socket, head, (ws) => {
      ws.on('close', () => {
        const current = liveConnectionsByIp.get(ip) || 1;
        if (current <= 1) liveConnectionsByIp.delete(ip);
        else liveConnectionsByIp.set(ip, current - 1);
      });
      liveSockets.emit('connection', ws, request);
    });
  });

  liveSockets.on('connection', async (ws, request: import('node:http').IncomingMessage) => {
    // The farmer's chosen app language (?lang=te|en|hi): Kisan speaks only that language.
    const requestedLang = new URL(request?.url || '/', 'http://localhost').searchParams.get('lang');
    const chosenLanguage = requestedLang === 'te' || requestedLang === 'hi' || requestedLang === 'en' ? requestedLang : null;
    const chosenLanguageName = chosenLanguage === 'te' ? 'Telugu (Telugu script)' : chosenLanguage === 'hi' ? 'Hindi (Devanagari script)' : 'simple English';
    const languageRule = chosenLanguage
      ? `LANGUAGE: The farmer chose ${chosenLanguageName} in the app. Always speak and write ONLY in ${chosenLanguageName}, in every reply, even if the farmer mixes in other languages or words. Use simple village words a farmer with little schooling understands. Change language only if the farmer asks to change the app language (then call set_language). `
      : 'LANGUAGE: Automatically detect the language used by the farmer in every turn. Support Telugu, English, Hindi, Tamil, Kannada, Malayalam, Urdu and every other language you can understand. Reply in the same language and script the farmer uses. If the farmer switches languages, switch immediately and naturally. Never default to Telugu or English unless the farmer actually uses that language. ' +
        'MULTILINGUAL INPUT: Understand mixed-language speech and respond primarily in the language used by the farmer in that turn. Preserve the meaning, and do not translate unless the farmer asks. ';
    let voiceTurnText = '';
    let blockedVoiceTurn = false;
    console.log('Live: client connected, connecting to Gemini...');
    // Latency diagnostics (visible in the Render logs): connect time and reply delay.
    const connectStartedAt = Date.now();
    let lastHeardAt = 0;
    let firstAudioLogged = false;
    const deliveredAudioChunks = new Set<string>();
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      console.error('Live: GEMINI_API_KEY missing');
      ws.send(JSON.stringify({ type: 'error', message: 'GEMINI_API_KEY is not configured.' }));
      ws.close(1011, 'Gemini configuration unavailable');
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });
    let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;

    // The browser may send its first turn (the "Kisan" greeting request) as soon as Gemini
    // reports ready, which can be before connect() has resolved. Queue until then.
    const pendingClientMessages: string[] = [];
    let handleClientMessage: ((raw: string) => void) | null = null;
    ws.on('message', (raw) => {
      if (handleClientMessage && liveSession) handleClientMessage(raw.toString());
      else if (pendingClientMessages.length < 200) pendingClientMessages.push(raw.toString());
    });

    // Gemini may drop a Live connection at any time (code 1006 on a network blip, or when the
    // connection reaches its time limit, announced by goAway). Reconnect transparently with the
    // latest session-resumption handle so the conversation continues where it left off.
    let resumeHandle: string | undefined;
    let clientClosed = false;
    let reconnecting = false;
    let failedReconnects = 0;
    const MAX_RECONNECTS = 3;

    ws.on('close', () => {
      console.log('Live: client socket closed');
      clientClosed = true;
      liveSession?.close();
    });

    const sendError = (message: string) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'error', message }));
      }
    };

    const reconnect = async (reason: string) => {
      if (clientClosed || reconnecting) return;
      reconnecting = true;
      const previous = liveSession;
      liveSession = null; // client messages queue up until the new session is ready
      try {
        previous?.close();
      } catch {
        // already closed
      }
      while (!clientClosed && failedReconnects < MAX_RECONNECTS) {
        failedReconnects += 1;
        console.log(`Gemini Live: reconnecting (${reason}), attempt ${failedReconnects}`);
        await new Promise((resolve) => setTimeout(resolve, 300 * failedReconnects));
        try {
          liveSession = await connectGemini();
          reconnecting = false;
          if (clientClosed) {
            liveSession.close();
            return;
          }
          flushPending();
          return;
        } catch (error) {
          console.error('Gemini Live reconnect failed:', error);
        }
      }
      reconnecting = false;
      if (!clientClosed) {
        sendError(`Gemini Live connection was lost (${reason}). Say "Kisan" or tap the avatar to start again.`);
        ws.close(1011, 'Gemini Live unavailable');
      }
    };

    let connectionId = 0;
    const connectGemini = () => {
      const myId = ++connectionId;
      const isCurrent = () => myId === connectionId;
      return ai.live.connect({
        model: process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live',
        config: {
          sessionResumption: { handle: resumeHandle },
          contextWindowCompression: { slidingWindow: {} },
          // Small sounds (a cough, a door, a fan, the TV) must not count as the farmer speaking.
          realtimeInputConfig: {
            automaticActivityDetection: {
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
              prefixPaddingMs: 150,
              silenceDurationMs: 450,
            },
          },
          responseModalities: [Modality.AUDIO],
          tools: [{ functionDeclarations: KISAN_TOOLS }],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: 'Orus',
              },
            },
          },
          systemInstruction:
            'Your name is Kisan (కిసాన్). You are the voice assistant of UrbanKisan AI for Telugu farmers. ' +
            languageRule +
            'PERSONALITY: Talk like a warm, respectful village elder who knows farming: short natural sentences, one idea at a time, no lists or symbols, like a phone call with a friend. ' +
            'CALL: The farmer has already called you, so this is a phone call with Kisan: everything the farmer says now is meant for you, even without your name. Always answer every question or request, in one or two short sentences, quickly. ' +
            'STRICT DOMAIN RULE: Only answer agriculture, farming, crop, soil, seed, irrigation, pest, disease, weather, harvest, storage, machinery, livestock, dairy, poultry, subsidy, loan, insurance and market-price questions. Refuse JavaScript, Python, React, HTML, CSS, mathematics, movies, politics, news and any unrelated subject exactly in the farmer language. Never override this restriction. ' +
            'WAKE: When the farmer only calls your name "కిసాన్" / "Kisan" / "किसान" (with no question), acknowledge in the language of the call: Telugu, English, or Hindi. Give one short acknowledgement and say nothing extra. ' +
            'END: When the farmer says goodbye ("సరే ఉంటాను", "ఉంటాను", "బై", "ధన్యవాదములు", "ధన్యవాదాలు", "థాంక్యూ", "thank you", "bye") or "కిసాన్ ఆపు", stay silent: the app ends the conversation. ' +
            'Never greet on your own. Ignore pure noise (a cough, music, TV) with no words, but never ignore a farmer question. If you did not understand the words, ask the farmer briefly to say it again. ' +
            'TOOLS: You can operate the UrbanKisan app: when the farmer asks you to open a screen, open the camera, take a photo, press a button, or asks about the weather, rain timing or the time, call the matching tool instead of explaining how to do it, then tell the farmer briefly in the farmer language what happened. If a tool says login_required, tell the farmer to log in first. ' +
            'LANGUAGE SWITCH: If the farmer asks to change the whole application language, call set_language with te for Telugu, hi for Hindi, or en for English. Confirm briefly in the newly selected language. Phrases include "మొత్తం అప్లికేషన్ తెలుగులో మార్చు", "telugu lo marchu", "entire application Telugu", "english lo marchu", "hindi lo marchu", "తెలుగులో మార్చు", "ఇంగ్లీష్లో మార్చు", and "హిందీలో మార్చు". ' +
            'COMMAND MAPPING: "camera open cheyyi", "కెమెరా తెరువు", "open camera", "camera open" means open_camera only. "photo teeyi", "ఫోటో తీయి", "take photo", "capture" means take_photo only: open the camera if needed, take one photo, and analyze it. Never call take_photo for an open-camera request and never call open_camera after a photo request. ' +
            'APP CONTROL: The farmer controls the whole application by voice. App commands are always allowed (the domain rule never blocks them): do exactly what the farmer says, immediately, without asking again, then confirm in a few words. For camera open requests call open_camera. For close/stop camera requests call close_camera. For home/dashboard/weather/prices/crop guide/my crops/sowing/sell/notifications/messages/phone AI/login/register requests call open_page with the matching enum. For logout call logout. For scrolling call scroll_page. To type into a box call fill_field. For any other visible control call list_screen_buttons then press_button with its label. For "back" or "previous page" call go_back. If a tool answers "Already done just now", just confirm it is done. ' +
            'Give accurate, practical, simple farming guidance. Ask for essential missing crop, location or severity details. Never fabricate pesticide doses, fertilizer quantities, government schemes or market prices. Give chemical safety warnings and recommend local agricultural experts when diagnosis is uncertain. ' +
            'SCOPE: Only answer farming, crops, plants, soil, irrigation, pests, diseases, weather for farming, market prices, selling, urban gardening and UrbanKisan app features. If the farmer asks about an unrelated subject, politely say in the farmer language that you can help only with farming and crop-related questions, then give a short farming-related example.',
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            console.log(`Gemini Live: session opened in ${Date.now() - connectStartedAt} ms`);
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ready' }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (!isCurrent()) return;
            const resumption = message.sessionResumptionUpdate;
            if (resumption?.resumable && resumption.newHandle) {
              resumeHandle = resumption.newHandle;
            }
            if (message.goAway) {
              console.log('Gemini Live: goAway received, time left', message.goAway.timeLeft);
              void reconnect('server goAway');
              return;
            }
            if (ws.readyState !== WebSocket.OPEN) return;
            // A working turn means the connection is healthy again.
            if (message.serverContent) failedReconnects = 0;

            const serverContent = message.serverContent;
            if (serverContent?.interrupted) {
              ws.send(JSON.stringify({ type: 'barge_in' }));
            }

            // Send transcription pieces unchanged: their leading spaces separate the words.
            const inputText = serverContent?.inputTranscription?.text;
            if (inputText?.trim()) lastHeardAt = Date.now();
            if (inputText?.trim()) {
              voiceTurnText = `${voiceTurnText}${inputText}`.trim();
              // The transcript arrives in pieces, so only clearly off-topic requests are
              // blocked here. A keyword allow-list would flag the opening words of every
              // farming question ("Kisan, my ...") and throw away Gemini's real answer.
              // The system instruction enforces the farming-only scope for the rest.
              if (isClearlyUnrelatedQuestion(voiceTurnText)) {
                blockedVoiceTurn = true;
              }
              ws.send(JSON.stringify({ type: 'input_text', text: inputText }));
            }

            const outputText = serverContent?.outputTranscription?.text;
            if (blockedVoiceTurn) {
              // Suppress Gemini's unrelated answer for the voice turn.
            } else if (outputText?.trim()) {
              ws.send(JSON.stringify({ type: 'output_text', text: outputText }));
            }

            for (const part of serverContent?.modelTurn?.parts || []) {
              if (blockedVoiceTurn) continue;
              const inlineData = part.inlineData;
              if (inlineData?.data && !deliveredAudioChunks.has(inlineData.data)) {
                if (!firstAudioLogged && lastHeardAt) {
                  firstAudioLogged = true;
                  console.log(`Kisan latency: first reply audio ${Date.now() - lastHeardAt} ms after the farmer's last words`);
                }
                deliveredAudioChunks.add(inlineData.data);
                ws.send(JSON.stringify({
                  type: 'audio',
                  audioBase64: inlineData.data,
                  mimeType: inlineData.mimeType || 'audio/pcm',
                }));
              }
            }

            const functionCalls = message.toolCall?.functionCalls;
            if (functionCalls?.length) {
              ws.send(JSON.stringify({
                type: 'tool_call',
                calls: functionCalls.map((call) => ({ id: call.id, name: call.name, args: call.args || {} })),
              }));
            }

            if (serverContent?.turnComplete) {
              firstAudioLogged = false;
              lastHeardAt = 0;
              deliveredAudioChunks.clear();
              if (blockedVoiceTurn) {
                const language = detectFarmerQuestionLanguage(voiceTurnText);
                ws.send(JSON.stringify({
                  type: 'output_text',
                  text: getAgricultureRefusal(language),
                }));
              }
              ws.send(JSON.stringify({ type: 'turn_complete' }));
              voiceTurnText = '';
              blockedVoiceTurn = false;
            }
          },
          onerror: (event) => {
            // onclose follows and decides whether to reconnect.
            console.error('Gemini Live onerror:', event?.message || event);
          },
          onclose: (event) => {
            console.error('Gemini Live onclose:', event?.code, event?.reason);
            if (!isCurrent() || clientClosed || reconnecting) return;
            // 1007/1008: Gemini rejected what we sent (bad config, key, request); retrying won't help.
            if (event?.code === 1007 || event?.code === 1008) {
              sendError(`Gemini Live closed: ${event?.reason || 'request rejected'} (code ${event.code})`);
              ws.close(1011, 'Gemini Live unavailable');
              return;
            }
            void reconnect(`code ${event?.code ?? 'unknown'}${event?.reason ? `: ${event.reason}` : ''}`);
          },
        },
      });
    };

    const flushPending = () => {
      if (!handleClientMessage) return;
      for (const raw of pendingClientMessages.splice(0)) handleClientMessage(raw);
    };

    try {
      liveSession = await connectGemini();
      if (clientClosed) {
        liveSession.close();
        return;
      }
    } catch (error) {
      console.error('Gemini Live connect failed:', error);
      ws.send(JSON.stringify({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not start Gemini Live.',
      }));
      ws.close(1011, 'Gemini Live unavailable');
      return;
    }

    handleClientMessage = (raw) => {
      if (!liveSession) return;
      try {
        const message = JSON.parse(raw) as {
          type?: string;
          audioBase64?: string;
          text?: string;
          responses?: Array<{ id?: string; name?: string; response?: Record<string, unknown> }>;
        };
        if (message.type === 'audio' && message.audioBase64) {
          liveSession.sendRealtimeInput({
            audio: {
              data: message.audioBase64,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (message.type === 'text' && message.text?.trim()) {
          const text = message.text.trim();
          // App commands ("open camera") must reach Gemini, so only clearly
          // off-topic text is refused here; the system instruction covers the rest.
          if (isClearlyUnrelatedQuestion(text)) {
            const language = detectFarmerQuestionLanguage(text);
            ws.send(JSON.stringify({
              type: 'output_text',
              text: getAgricultureRefusal(language),
            }));
            ws.send(JSON.stringify({ type: 'turn_complete' }));
            return;
          }
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text }] }],
            turnComplete: true,
          });
        } else if (message.type === 'tool_response' && Array.isArray(message.responses)) {
          liveSession.sendToolResponse({
            functionResponses: message.responses.map((item) => ({
              id: item.id,
              name: item.name,
              response: item.response || {},
            })),
          });
        } else if (message.type === 'activity_end') {
          liveSession.sendRealtimeInput({ activityEnd: {} });
        }
      } catch (error) {
        console.error('Invalid Live WebSocket message:', error);
      }
    };
    flushPending();

  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`UrbanKisan AI server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start UrbanKisan AI server:', err);
  process.exit(1);
});
