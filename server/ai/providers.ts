/**
 * Backup AI providers used when Gemini does not answer: OpenRouter, NVIDIA NIM and
 * Cloudflare Workers AI. All three speak the OpenAI "chat completions" format.
 *
 * Each provider switches on only when its key is set in .env:
 *   OPENROUTER_API_KEY
 *   NVIDIA_API_KEY
 *   CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN
 * Model lists can be overridden with *_MODELS / *_VISION_MODELS (comma separated).
 */

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface GenericAiRequest {
  system?: string;
  /** Text of the user turn (already includes any JSON format instructions). */
  prompt: string;
  history?: ChatTurn[];
  image?: { base64: string; mimeType: string };
  temperature?: number;
  maxTokens?: number;
  /** Ask for a JSON object (sent as response_format when the provider supports it). */
  json?: boolean;
}

export interface ProviderAnswer {
  text: string;
  model: string;
  finishReason: string;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly provider: string
  ) {
    super(message);
  }
}

export interface ChatProvider {
  name: string;
  configured: () => boolean;
  supportsImages: boolean;
  generate: (request: GenericAiRequest, signal: AbortSignal) => Promise<ProviderAnswer>;
}

const list = (value: string | undefined, fallback: string[]) =>
  value?.trim() ? value.split(',').map((item) => item.trim()).filter(Boolean) : fallback;

function buildMessages(request: GenericAiRequest) {
  const messages: Array<{ role: string; content: unknown }> = [];
  if (request.system) messages.push({ role: 'system', content: request.system });
  for (const turn of request.history || []) {
    if (turn.text.trim()) messages.push({ role: turn.role, content: turn.text });
  }
  messages.push({
    role: 'user',
    content: request.image
      ? [
          { type: 'image_url', image_url: { url: `data:${request.image.mimeType};base64,${request.image.base64}` } },
          { type: 'text', text: request.prompt },
        ]
      : request.prompt,
  });
  return messages;
}

/** Removes reasoning blocks some open models print before the answer. */
export function stripReasoning(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*?<\/think>/i, '').trim();
}

function openAiCompatible(options: {
  name: string;
  baseUrl: () => string;
  apiKey: () => string | undefined;
  configured: () => boolean;
  textModels: () => string[];
  visionModels: () => string[];
  extraHeaders?: Record<string, string>;
  jsonMode?: boolean;
}): ChatProvider {
  return {
    name: options.name,
    configured: options.configured,
    supportsImages: true,
    async generate(request, signal) {
      const models = request.image ? options.visionModels() : options.textModels();
      let lastError: unknown;
      // Second model only when the first fails fast (model busy / removed), not on timeout.
      for (const model of models.slice(0, 2)) {
        if (signal.aborted) break;
        try {
          const response = await fetch(`${options.baseUrl()}/chat/completions`, {
            method: 'POST',
            signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${options.apiKey()}`,
              ...options.extraHeaders,
            },
            body: JSON.stringify({
              model,
              messages: buildMessages(request),
              temperature: request.temperature ?? 0.3,
              max_tokens: request.maxTokens ?? 1200,
              stream: false,
              ...(request.json && options.jsonMode ? { response_format: { type: 'json_object' } } : {}),
            }),
          });
          const bodyText = await response.text();
          if (!response.ok) {
            throw new ProviderError(`${options.name} ${model}: HTTP ${response.status} ${bodyText.slice(0, 200)}`, response.status, options.name);
          }
          const data = JSON.parse(bodyText) as {
            choices?: Array<{ message?: { content?: string | Array<{ text?: string }> }; finish_reason?: string }>;
            result?: { response?: string };
          };
          const choice = data.choices?.[0];
          const content = choice?.message?.content;
          const raw = typeof content === 'string' ? content : Array.isArray(content) ? content.map((part) => part.text || '').join('') : data.result?.response || '';
          const text = stripReasoning(raw);
          if (!text) throw new ProviderError(`${options.name} ${model}: empty answer`, 502, options.name);
          return { text, model, finishReason: String(choice?.finish_reason || 'stop') };
        } catch (error) {
          lastError = error;
          if (signal.aborted) break;
          // Bad key / no permission: the other model will fail the same way.
          if (error instanceof ProviderError && (error.status === 401 || error.status === 403)) break;
        }
      }
      throw lastError instanceof Error ? lastError : new ProviderError(`${options.name}: no answer`, 502, options.name);
    },
  };
}

export const openRouter = openAiCompatible({
  name: 'openrouter',
  baseUrl: () => process.env.OPENROUTER_BASE_URL?.trim() || 'https://openrouter.ai/api/v1',
  apiKey: () => process.env.OPENROUTER_API_KEY?.trim(),
  configured: () => Boolean(process.env.OPENROUTER_API_KEY?.trim()),
  textModels: () => list(process.env.OPENROUTER_MODELS, ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free']),
  visionModels: () => list(process.env.OPENROUTER_VISION_MODELS, ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free']),
  extraHeaders: { 'HTTP-Referer': 'https://urbankisan-ai.onrender.com', 'X-Title': 'UrbanKisan AI' },
});

export const nvidiaNim = openAiCompatible({
  name: 'nvidia',
  baseUrl: () => process.env.NVIDIA_BASE_URL?.trim() || 'https://integrate.api.nvidia.com/v1',
  apiKey: () => process.env.NVIDIA_API_KEY?.trim(),
  configured: () => Boolean(process.env.NVIDIA_API_KEY?.trim()),
  textModels: () => list(process.env.NVIDIA_MODELS, ['google/gemma-3-12b-it', 'qwen/qwen4-35b-a3b']),
  visionModels: () => list(process.env.NVIDIA_VISION_MODELS, ['google/gemma-3-12b-it', 'nvidia/nemotron-3.5-super-vl-120b-a12b']),
});

const cloudflareBase = () =>
  `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID?.trim()}/ai`;

export const cloudflare = openAiCompatible({
  name: 'cloudflare',
  baseUrl: () => `${cloudflareBase()}/v1`,
  apiKey: () => process.env.CLOUDFLARE_API_TOKEN?.trim(),
  configured: () => Boolean(process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_API_TOKEN?.trim()),
  textModels: () => list(process.env.CLOUDFLARE_MODELS, ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-4-scout-17b-16e-instruct']),
  visionModels: () => list(process.env.CLOUDFLARE_VISION_MODELS, ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-4-scout-17b-16e-instruct']),
});

export const backupProviders: Record<string, ChatProvider> = {
  openrouter: openRouter,
  nvidia: nvidiaNim,
  cloudflare,
};

/** Speech-to-text backup: Cloudflare Whisper (large-v3-turbo). */
export async function cloudflareWhisper(params: {
  audioBase64: string;
  language?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; language?: string }> {
  if (!cloudflare.configured()) throw new ProviderError('Cloudflare is not configured.', 503, 'cloudflare');
  const response = await fetch(`${cloudflareBase()}/run/@cf/openai/whisper-large-v3-turbo`, {
    method: 'POST',
    signal: params.signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN?.trim()}`,
    },
    body: JSON.stringify({ audio: params.audioBase64, ...(params.language ? { language: params.language } : {}), vad_filter: true }),
  });
  const bodyText = await response.text();
  if (!response.ok) throw new ProviderError(`cloudflare whisper: HTTP ${response.status} ${bodyText.slice(0, 200)}`, response.status, 'cloudflare');
  const data = JSON.parse(bodyText) as {
    result?: { text?: string; transcription_info?: { language?: string } };
  };
  return { text: data.result?.text?.trim() || '', language: data.result?.transcription_info?.language };
}
