/**
 * Reads a text aloud with the Gemini Live model (the same voice as Kisan) and returns a WAV.
 * Used for spoken weather alerts, and as the fallback when the Gemini TTS model's quota
 * is exhausted. Results are cached, so the same alert is generated only once.
 */
import { GoogleGenAI, Modality } from '@google/genai';
import type { LanguageCode } from './types.ts';

const cache = new Map<string, { audioBase64: string; mimeType: string }>();
const CACHE_LIMIT = 40; // ~1 MB of WAV each

function pcmToWavBase64(pcm: Buffer, sampleRate: number): string {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString('base64');
}

const LANGUAGE_NAME: Record<LanguageCode, string> = { te: 'Telugu', hi: 'Hindi', en: 'English' };

/** What is read aloud for a notification (title without its emoji, then the message).
 *  Keep in step with WeatherAlertCenter.tsx, so the pre-generated audio is a cache hit. */
export function alertSpeechText(title: string, message: string): string {
  return `${title.replace(/^\S+\s/u, '')}. ${message}`;
}

// Pre-generates alert audio one at a time in the background, so the app plays it at once.
let warmChain: Promise<unknown> = Promise.resolve();
export function prewarmAlertSpeech(title: string, message: string, language: LanguageCode): void {
  warmChain = warmChain
    .then(() => speakWithLive(alertSpeechText(title, message), language))
    .catch((err) => console.error('Alert voice pre-generation failed:', err instanceof Error ? err.message : err));
}

export async function speakWithLive(
  text: string,
  language: LanguageCode
): Promise<{ audioBase64: string; mimeType: string }> {
  const key = `${language}:${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured.');
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });

  const audio = await new Promise<{ audioBase64: string; mimeType: string }>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let sampleRate = 24000;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        session?.close();
      } catch {
        // already closed
      }
      if (error) reject(error);
      else if (!chunks.length) reject(new Error('No audio was generated.'));
      else resolve({ audioBase64: pcmToWavBase64(Buffer.concat(chunks), sampleRate), mimeType: 'audio/wav' });
    };
    const timer = setTimeout(() => finish(new Error('Voice generation timed out.')), 45000);
    let session: Awaited<ReturnType<typeof ai.live.connect>> | null = null;

    ai.live
      .connect({
        model: process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
          systemInstruction: `You are a news reader for farmers. Read aloud exactly the ${LANGUAGE_NAME[language]} text the user sends, word for word, clearly and calmly. Do not add, translate, explain or answer anything. Do not read emoji.`,
        },
        callbacks: {
          onmessage: (message) => {
            for (const part of message.serverContent?.modelTurn?.parts || []) {
              if (part.inlineData?.data) {
                chunks.push(Buffer.from(part.inlineData.data, 'base64'));
                const rate = /rate=(\d+)/.exec(part.inlineData.mimeType || '');
                if (rate) sampleRate = Number(rate[1]) || sampleRate;
              }
            }
            if (message.serverContent?.turnComplete) finish();
          },
          onerror: (event) => finish(new Error(event?.message || 'Gemini Live voice error.')),
          onclose: (event) => {
            if (!settled && chunks.length === 0) finish(new Error(`Gemini Live closed (code ${event?.code}).`));
            else finish();
          },
        },
      })
      .then((connected) => {
        session = connected;
        if (settled) {
          connected.close();
          return;
        }
        connected.sendClientContent({ turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true });
      })
      .catch((err) => finish(err instanceof Error ? err : new Error(String(err))));
  });

  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(key, audio);
  return audio;
}
