
import crypto from 'node:crypto';

export type OtpPurpose = 'login' | 'register';

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_SENDS_PER_PHONE_PER_HOUR = 5;
const MAX_SENDS_PER_IP_PER_HOUR = 20;
const HOUR_MS = 60 * 60 * 1000;

interface OtpEntry {
  sentAt: number;
  expiresAt: number;
  attempts: number;
  /** Demo mode only: SHA-256 of the generated code (the code itself is never stored). */
  demoCodeHash?: string;
}

/**
 * Demo OTP mode: OTP_MODE=demo in .env. No SMS provider is called; the server
 * generates a random 6-digit code and returns it to the client so it can be
 * shown on screen. It is switched off automatically when NODE_ENV=production.
 */
export function isDemoOtpMode(): boolean {
  return (
    process.env.OTP_MODE?.trim().toLowerCase() === 'demo' &&
    process.env.NODE_ENV !== 'production'
  );
}

if (process.env.OTP_MODE?.trim().toLowerCase() === 'demo') {
  if (process.env.NODE_ENV === 'production') {
    console.warn('OTP_MODE=demo is ignored in production; SMS OTP is used instead.');
  } else {
    console.log('OTP mode: DEMO (development only, no SMS is sent).');
  }
}

function hashDemoCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

const otpStore = new Map<string, OtpEntry>();
const sendLog = new Map<string, number[]>();

export function normalizeIndianPhone(input: unknown): string | null {
  if (typeof input !== 'string') return null;

  let digits = input.replace(/\D/g, '');

  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }

  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

function canRecordSend(bucket: string, limit: number): boolean {
  const now = Date.now();
  const recent = (sendLog.get(bucket) || []).filter(
    (time) => now - time < HOUR_MS
  );

  sendLog.set(bucket, recent);
  return recent.length < limit;
}

function recordSend(bucket: string): void {
  const now = Date.now();
  const recent = (sendLog.get(bucket) || []).filter(
    (time) => now - time < HOUR_MS
  );

  recent.push(now);
  sendLog.set(bucket, recent);
}

function getApiConfig() {
  const apiKey = process.env.FAST2SMS_API_KEY?.trim();
  const otpId = process.env.FAST2SMS_OTP_ID?.trim();

  if (!apiKey) {
    throw new Error('FAST2SMS_API_KEY is not configured.');
  }

  if (!otpId) {
    throw new Error('FAST2SMS_OTP_ID is missing. Configure a valid Smart OTP Template ID.');
  }

  return { apiKey, otpId };
}

async function sendSms(phone: string): Promise<void> {
  const { apiKey, otpId } = getApiConfig();

  const response = await fetch('https://www.fast2sms.com/dev/otp/send', {
    method: 'POST',
    headers: {
      authorization: apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mobile: phone,
      otp_id: otpId,
      otp_expiry: 5,
      otp_length: 6,
    }),
  });

  const data = await response.json().catch(() => null) as
    | { return?: boolean; message?: unknown }
    | null;

  if (!response.ok || data?.return !== true) {
    console.error('Fast2SMS send error:', response.status, data?.message);
    throw new Error('Could not send OTP SMS. Please try again later.');
  }
}

export type SendOtpResult =
  | { ok: true; demoOtp?: string }
  | { ok: false; status: number; error: string };

export async function sendOtp(
  purpose: OtpPurpose,
  phone: string,
  ip: string
): Promise<SendOtpResult> {
  const key = `${purpose}:${phone}`;
  const existing = otpStore.get(key);
  const now = Date.now();

  if (existing && now - existing.sentAt < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil(
      (RESEND_COOLDOWN_MS - (now - existing.sentAt)) / 1000
    );

    return {
      ok: false,
      status: 429,
      error: `Please wait ${wait} seconds before requesting a new OTP.`,
    };
  }

  if (
    !canRecordSend(`ip:${ip}`, MAX_SENDS_PER_IP_PER_HOUR) ||
    !canRecordSend(`phone:${phone}`, MAX_SENDS_PER_PHONE_PER_HOUR)
  ) {
    return {
      ok: false,
      status: 429,
      error: 'Too many OTP requests. Please try again after some time.',
    };
  }

  // Fast2SMS Smart OTP maintains the latest OTP for a mobile number.
  // Invalidate any previous pending purpose for this number.
  otpStore.delete(`login:${phone}`);
  otpStore.delete(`register:${phone}`);

  const demo = isDemoOtpMode();
  // Random code for each request; never a fixed value.
  const demoOtp = demo ? crypto.randomInt(0, 1_000_000).toString().padStart(6, '0') : undefined;

  if (!demo) {
    await sendSms(phone);
  }

  recordSend(`ip:${ip}`);
  recordSend(`phone:${phone}`);

  otpStore.set(key, {
    sentAt: now,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    demoCodeHash: demoOtp ? hashDemoCode(demoOtp) : undefined,
  });

  return demoOtp ? { ok: true, demoOtp } : { ok: true };
}

export type VerifyOtpResult =
  | { ok: true }
  | { ok: false; error: string };

export async function verifyOtp(
  purpose: OtpPurpose,
  phone: string,
  otp: unknown
): Promise<VerifyOtpResult> {
  const key = `${purpose}:${phone}`;
  const entry = otpStore.get(key);

  if (!entry || Date.now() > entry.expiresAt) {
    otpStore.delete(key);

    return {
      ok: false,
      error: 'OTP expired or not requested. Please request a new OTP.',
    };
  }

  if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
    otpStore.delete(key);

    return {
      ok: false,
      error: 'Too many wrong attempts. Please request a new OTP.',
    };
  }

  const code = typeof otp === 'string'
    ? otp.replace(/\D/g, '')
    : '';

  if (!/^\d{6}$/.test(code)) {
    entry.attempts += 1;

    return {
      ok: false,
      error: 'Enter a valid 6-digit OTP.',
    };
  }

  if (entry.demoCodeHash) {
    // A demo entry is only honoured while demo mode is still active.
    const expected = Buffer.from(entry.demoCodeHash, 'hex');
    const given = Buffer.from(hashDemoCode(code), 'hex');
    if (!isDemoOtpMode() || !crypto.timingSafeEqual(expected, given)) {
      entry.attempts += 1;
      if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
        otpStore.delete(key);
        return {
          ok: false,
          error: 'Too many wrong attempts. Please request a new OTP.',
        };
      }
      return {
        ok: false,
        error: 'Incorrect OTP. Please check and try again.',
      };
    }
    otpStore.delete(key);
    return { ok: true };
  }

  let apiKey: string;

  try {
    ({ apiKey } = getApiConfig());
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'SMS service is not configured.',
    };
  }

  try {
    const response = await fetch('https://www.fast2sms.com/dev/otp/verify', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mobile: phone,
        otp: code,
      }),
    });

    const data = await response.json().catch(() => null) as
      | { return?: boolean; message?: unknown }
      | null;

    if (!response.ok || data?.return !== true) {
      entry.attempts += 1;

      if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
        otpStore.delete(key);
      }

      return {
        ok: false,
        error: 'Incorrect or expired OTP. Please check and try again.',
      };
    }

    otpStore.delete(key);

    return { ok: true };
  } catch (error) {
    console.error('Fast2SMS verify error:', error);

    return {
      ok: false,
      error: 'OTP verification service is temporarily unavailable.',
    };
  }
}

// Clean expired OTP entries and old rate-limit records.
setInterval(() => {
  const now = Date.now();

  for (const [key, entry] of otpStore) {
    if (now > entry.expiresAt) {
      otpStore.delete(key);
    }
  }

  for (const [key, times] of sendLog) {
    const recent = times.filter((time) => now - time < HOUR_MS);

    if (recent.length) {
      sendLog.set(key, recent);
    } else {
      sendLog.delete(key);
    }
  }
}, 10 * 60 * 1000).unref();

