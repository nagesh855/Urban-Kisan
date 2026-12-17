
import express from 'express';
import type { LanguageCode } from '../types.ts';
import {
  askFarmingAssistant,
  detectFarmerQuestionLanguage,
  detectKisanWakeCall,
  generateSpeechAudio,
  transcribeAndDetectLanguage,
} from '../gemini.ts';

const router = express.Router();

// Wake-word check for the hands-free "Kisan" assistant (see detectKisanWakeCall).
// Clips are short (< 5 s); requests are limited per IP to protect the API quota.
const wakeRequestsByIp = new Map<string, number[]>();
const WAKE_LIMIT_PER_MINUTE = 40;
router.post('/wake', async (req, res) => {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const recent = (wakeRequestsByIp.get(ip) || []).filter((time) => now - time < 60_000);
  if (recent.length >= WAKE_LIMIT_PER_MINUTE) {
    res.status(429).json({ error: 'Too many wake checks. Please wait a moment.' });
    return;
  }
  recent.push(now);
  wakeRequestsByIp.set(ip, recent);

  try {
    const body = req.body as Record<string, unknown>;
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
    if (!audioBase64 || !mimeType) {
      res.status(400).json({ error: 'Audio and MIME type are required.' });
      return;
    }
    if (audioBase64.length > 400_000) {
      res.status(413).json({ error: 'Wake clip is too long.' });
      return;
    }
    res.json(await detectKisanWakeCall({ audioBase64, mimeType }));
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : 'Wake check failed.' });
  }
});

router.post('/transcribe', async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const audioBase64 =
      typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const mimeType =
      typeof body.mimeType === 'string' ? body.mimeType.trim() : '';

    if (!audioBase64 || !mimeType) {
      res.status(400).json({ error: 'Recorded audio and MIME type are required.' });
      return;
    }

    if (audioBase64.length > 13_000_000) {
      res.status(413).json({ error: 'Recorded audio is too large.' });
      return;
    }

    const result = await transcribeAndDetectLanguage({
      audioBase64,
      mimeType,
    });

    res.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Could not transcribe speech.';
    res.status(502).json({ error: message });
  }
});

// Gemini TTS route - registered at router level
router.post('/speech', async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const text =
      typeof body.text === 'string' ? body.text.trim() : '';

    const language: LanguageCode =
      body.language === 'te' || body.language === 'hi' || body.language === 'en'
        ? body.language
        : 'te';

    if (!text || text.length > 5000) {
      res.status(400).json({ error: 'Please provide valid text for speech.' });
      return;
    }

    const audio = await generateSpeechAudio(text, language);
    res.json(audio);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to generate speech audio.';
    res.status(502).json({ error: message });
  }
});

router.post('/ask', async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const question =
      typeof body.question === 'string' ? body.question.trim() : '';

    if (!question || question.length > 2000) {
      res.status(400).json({ error: 'Please enter a valid question.' });
      return;
    }

    const requestedLanguage = body.language;

    const language: LanguageCode =
      requestedLanguage === 'te' ||
      requestedLanguage === 'hi' ||
      requestedLanguage === 'en'
        ? requestedLanguage
        : detectFarmerQuestionLanguage(question);

    const answer = await askFarmingAssistant({
      question,
      language,
      farmerName: 'Guest',
      farmerLocation: 'India',
      farmerCrops: [],
      recentChat: [],
    });

    res.json({ answer });
  } catch (error) {
    console.error('Public AI error:', error);
    res.status(502).json({
      error: 'UrbanKisan AI is temporarily unavailable.',
    });
  }
});

export function createPublicAiRouter() {
  return router;
}
