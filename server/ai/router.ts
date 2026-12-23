/**
 * AI fallback chain: Gemini -> OpenRouter -> NVIDIA NIM -> Cloudflare Workers AI.
 *
 * - Each provider gets a time limit; on timeout, rate limit or error the next one answers.
 * - A provider that just failed is skipped for a while (circuit breaker), so farmers never
 *   wait on a provider that is down or out of free quota.
 * - Order can be changed with AI_PROVIDER_ORDER=gemini,openrouter,nvidia,cloudflare
 * - GET /api/admin/ai-status shows which provider answered recent requests.
 */
import { ProviderError, backupProviders, type GenericAiRequest, type ProviderAnswer } from './providers.ts';

export type ProviderName = 'gemini' | 'openrouter' | 'nvidia' | 'cloudflare';

const DEFAULT_ORDER: ProviderName[] = ['gemini', 'openrouter', 'nvidia', 'cloudflare'];

export function providerOrder(): ProviderName[] {
  const raw = process.env.AI_PROVIDER_ORDER?.split(',').map((item) => item.trim().toLowerCase()) || [];
  const valid = raw.filter((item): item is ProviderName => (DEFAULT_ORDER as string[]).includes(item));
  return valid.length ? [...new Set(valid)] : DEFAULT_ORDER;
}

// ---------------------------------------------------------------- breaker

const cooldownUntil = new Map<ProviderName, number>();
const lastErrorText = new Map<ProviderName, string>();

export function isCoolingDown(name: ProviderName): boolean {
  return (cooldownUntil.get(name) || 0) > Date.now();
}

/** How long to skip a provider after a failure. */
function cooldownMs(error: unknown): number {
  const message = error instanceof Error ? error.message : String(error);
  const status = error instanceof ProviderError ? error.status : 0;
  if (status === 401 || status === 403 || /API key not valid|PERMISSION_DENIED|unauthori[sz]ed/i.test(message)) return 30 * 60_000;
  if (status === 429 || /\b429\b|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(message)) return 90_000;
  if (/timed out|timeout|abort/i.test(message)) return 45_000;
  return 30_000;
}

export function markFailure(name: ProviderName, error: unknown): void {
  cooldownUntil.set(name, Date.now() + cooldownMs(error));
  lastErrorText.set(name, (error instanceof Error ? error.message : String(error)).slice(0, 300));
}

export function markSuccess(name: ProviderName): void {
  cooldownUntil.delete(name);
}

// ------------------------------------------------------------------ stats

interface CallRecord {
  at: string;
  task: string;
  provider: ProviderName | 'none';
  model: string;
  ms: number;
  ok: boolean;
  tried: string[];
  error?: string;
}

const recentCalls: CallRecord[] = [];

export function recordCall(record: CallRecord): void {
  recentCalls.unshift(record);
  if (recentCalls.length > 200) recentCalls.length = 200;
  const status = record.ok ? `${record.provider}/${record.model}` : 'ALL FAILED';
  console.log(`[ai] ${record.task}: ${status} in ${record.ms} ms (tried ${record.tried.join(' > ')})`);
}

export function aiStatus() {
  const configured: Record<ProviderName, boolean> = {
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'),
    openrouter: backupProviders.openrouter.configured(),
    nvidia: backupProviders.nvidia.configured(),
    cloudflare: backupProviders.cloudflare.configured(),
  };
  const counts: Record<string, { ok: number; failed: number }> = {};
  for (const call of recentCalls) {
    const key = call.provider;
    counts[key] = counts[key] || { ok: 0, failed: 0 };
    counts[key][call.ok ? 'ok' : 'failed'] += 1;
  }
  return {
    order: providerOrder(),
    providers: providerOrder().map((name) => ({
      name,
      configured: configured[name],
      coolingDownForSeconds: Math.max(0, Math.round(((cooldownUntil.get(name) || 0) - Date.now()) / 1000)),
      lastError: lastErrorText.get(name) || null,
      answered: counts[name]?.ok || 0,
    })),
    recentCalls: recentCalls.slice(0, 40),
  };
}

// ------------------------------------------------------------- time limits

export function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`timed out after ${ms} ms`));
    }, ms);
  });
  return Promise.race([run(controller.signal), timeout]).finally(() => clearTimeout(timer));
}

export function timeLimitMs(kind: 'text' | 'image' | 'audio'): number {
  const fromEnv = Number(process.env.AI_PROVIDER_TIMEOUT_MS);
  const base = Number.isFinite(fromEnv) && fromEnv > 1000 ? fromEnv : 14_000;
  return kind === 'image' ? base + 8_000 : base;
}

/** True when at least one backup provider (OpenRouter, NVIDIA, Cloudflare) has a key and is not cooling down. */
export function hasBackupProvider(): boolean {
  return providerOrder().some((name) => name !== 'gemini' && backupProviders[name]?.configured() && !isCoolingDown(name));
}

// --------------------------------------------------------- backup chain

/** Runs the request on the backup providers (everything after Gemini) in order. */
export async function runBackupChain(
  task: string,
  request: GenericAiRequest,
  tried: string[],
  startedAt: number,
  /** Returns the cleaned answer, or null to reject it (e.g. invalid JSON) and try the next provider. */
  accept: (text: string) => string | null = (text) => text
): Promise<ProviderAnswer & { provider: ProviderName }> {
  let lastError: unknown;
  for (const name of providerOrder()) {
    if (name === 'gemini') continue;
    const provider = backupProviders[name];
    if (!provider?.configured()) continue;
    if (isCoolingDown(name)) {
      tried.push(`${name}(skipped)`);
      continue;
    }
    if (request.image && !provider.supportsImages) continue;
    tried.push(name);
    try {
      const raw = await withTimeout(timeLimitMs(request.image ? 'image' : 'text'), (signal) => provider.generate(request, signal));
      const accepted = accept(raw.text);
      if (accepted === null) throw new ProviderError(`${name} ${raw.model}: answer was not valid JSON`, 502, name);
      const answer = { ...raw, text: accepted };
      markSuccess(name);
      recordCall({ at: new Date().toISOString(), task, provider: name, model: answer.model, ms: Date.now() - startedAt, ok: true, tried: [...tried] });
      return { ...answer, provider: name };
    } catch (error) {
      lastError = error;
      markFailure(name, error);
      console.warn(`[ai] ${task}: ${name} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  recordCall({
    at: new Date().toISOString(),
    task,
    provider: 'none',
    model: '',
    ms: Date.now() - startedAt,
    ok: false,
    tried: [...tried],
    error: lastError instanceof Error ? lastError.message : String(lastError || 'no provider configured'),
  });
  throw new Error('UrbanKisan AI is busy right now. Please try again in a moment.');
}

// --------------------------------------------- Gemini schema -> JSON example

interface SchemaNode {
  type?: unknown;
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  description?: string;
  enum?: string[];
}

/** Turns a Gemini responseSchema into a JSON example the other models can follow. */
export function schemaToExample(schema: SchemaNode | undefined): unknown {
  if (!schema) return {};
  const type = String(schema.type || '').toUpperCase();
  if (type === 'OBJECT') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(schema.properties || {})) out[key] = schemaToExample(value);
    return out;
  }
  if (type === 'ARRAY') return [schemaToExample(schema.items)];
  if (type === 'BOOLEAN') return true;
  if (type === 'NUMBER' || type === 'INTEGER') return 0;
  if (schema.enum?.length) return schema.enum.join('|');
  return schema.description ? `<${schema.description.slice(0, 80)}>` : '';
}

/** Pulls the JSON object out of an answer (code fences, text around it, trailing commas). */
export function extractJsonText(raw: string): string | null {
  const text = raw.replace(/```(?:json)?/gi, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const candidate = text.slice(start, end + 1);
  for (const attempt of [candidate, candidate.replace(/,\s*([}\]])/g, '$1')]) {
    try {
      JSON.parse(attempt);
      return attempt;
    } catch {
      // try the next repair
    }
  }
  return null;
}
