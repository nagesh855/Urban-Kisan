import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import {
  createBuyer,
  createFarmer,
  findUserById,
  findUserByIdentifier,
  getAdminRecord,
  normalizeIdentifier,
  restoreFarmerFromToken,
  toPublicUser,
  updateUserLanguage,
  upsertAdminRecord,
} from './db.ts';
import { normalizeIndianPhone, sendOtp, verifyOtp } from './otp.ts';
import { checkForecastAlertsForFarmer } from './notifications.ts';
import type { BuyerType, LanguageCode, PublicUser, UserRecord, UserRole } from './types.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
let warnedAboutSecret = false;
/**
 * Signs login tokens. Set SESSION_SECRET in production. Without it we derive a stable
 * secret from the Gemini key, so logins survive server restarts (Render's free plan
 * restarts after every sleep); a random secret would log every farmer out each time.
 */
function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  const fallbackSource = process.env.GEMINI_API_KEY?.trim();
  if (!warnedAboutSecret) {
    warnedAboutSecret = true;
    console.warn('SESSION_SECRET is not set: set it (32+ random characters) so logins stay valid across restarts.');
  }
  if (fallbackSource) return crypto.createHash('sha256').update(`urbankisan-session:${fallbackSource}`).digest('hex');
  return EPHEMERAL_SECRET;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Farmers stay logged in for 90 days (they should not have to log in again in the field). */
const FARMER_SESSION_MS = 90 * DAY_MS;
const ADMIN_SESSION_MS = 7 * DAY_MS;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

interface TokenPayload {
  sub: string;
  role: UserRole;
  exp: number;
  /**
   * Farmer / buyer profile, so the account can be restored if the server loses its data
   * file. b and t: buyer business name and type.
   */
  p?: { n: string; i: string; l: string; g: LanguageCode; b?: string; t?: BuyerType };
}

function signToken(payload: TokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as TokenPayload;
    if (!parsed.sub || !parsed.role || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  let user = findUserById(payload.sub);
  if (!user && (payload.role === 'farmer' || payload.role === 'buyer') && payload.p) {
    user = restoreFarmerFromToken({
      id: payload.sub,
      name: payload.p.n,
      identifier: payload.p.i,
      location: payload.p.l,
      preferredLanguage: payload.p.g,
      role: payload.role,
      businessName: payload.p.b,
      buyerType: payload.p.t,
    });
  }
  if (!user || user.role !== payload.role) {
    res.status(401).json({ error: 'User account not found' });
    return;
  }
  if (user.isBlocked) {
    res.status(403).json({
      error: 'Your account has been blocked by an administrator.',
    });
    return;
  }
  req.authUser = toPublicUser(user);
  next();
}

export function requireRole(role: UserRole) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.authUser.role !== role) {
      res.status(403).json({ error: 'Access denied for this role' });
      return;
    }
    next();
  };
}

const BUYER_TYPES: BuyerType[] = ['buyer', 'trader', 'middleman'];

/** A farmer or buyer account with this phone (both log in with phone + OTP). */
function findPhoneAccount(phone: string): UserRecord | undefined {
  return findUserByIdentifier(phone, 'farmer') || findUserByIdentifier(phone, 'buyer');
}

function isValidLanguage(value: unknown): value is LanguageCode {
  return value === 'te' || value === 'en' || value === 'hi';
}

function getEnvAdminConfig(): { email: string; password: string } | null {
  const email = process.env.ADMIN_EMAIL?.trim();
  const password = process.env.ADMIN_PASSWORD?.trim();
  if (email && password) {
    return { email, password };
  }
  return null;
}

export async function seedEnvAdminIfConfigured(): Promise<void> {
  const cfg = getEnvAdminConfig();
  if (!cfg) return;
  await upsertAdminRecord({
    name: process.env.ADMIN_NAME?.trim() || 'UrbanKisan Admin',
    email: cfg.email,
    passwordHash: hashPassword(cfg.password),
  });
}

export function createAuthRouter(): express.Router {
  const router = express.Router();

  // Farmers and buyers both stay logged in for 90 days.
  const issueFarmerSession = (user: UserRecord) => ({
    token: signToken({
      sub: user.id,
      role: user.role === 'buyer' ? 'buyer' : 'farmer',
      exp: Date.now() + FARMER_SESSION_MS,
      p: {
        n: user.name,
        i: user.displayIdentifier || user.identifier,
        l: user.location,
        g: user.preferredLanguage,
        ...(user.role === 'buyer' ? { b: user.businessName || '', t: user.buyerType || 'buyer' } : {}),
      },
    }),
    user: toPublicUser(user),
  });

  // Step 1 (login or register): send an OTP SMS to the farmer's phone
  // (called by AuthContext.sendFarmerOtp as POST /api/auth/otp/send)
  router.post('/otp/send', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const purpose = body.purpose === 'register' ? 'register' : body.purpose === 'login' ? 'login' : null;
    const phone = normalizeIndianPhone(body.phone);
    
    if (!purpose) {
      res.status(400).json({ error: 'Invalid OTP request.' });
      return;
    }
    if (!phone) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }

    const existing = findPhoneAccount(phone);
    if (purpose === 'login') {
      if (!existing || existing.isPlaceholder) {
        res.status(404).json({ error: 'No account found with this number. Please register first.' });
        return;
      }
      if (existing.isBlocked) {
        res.status(403).json({ error: 'Your account has been blocked by an administrator.' });
        return;
      }
    } else if (findUserByIdentifier(phone)) {
      res.status(409).json({ error: 'An account with this phone number already exists. Please log in.' });
      return;
    }

    try {
      const result = await sendOtp(purpose, phone, req.ip || 'unknown');
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      // demoOtp is only present in development demo mode (see isDemoOtpMode)
      res.json(result.demoOtp ? { sent: true, phone, demoOtp: result.demoOtp } : { sent: true, phone });
    } catch (error) {
      res.status(502).json({ error: error instanceof Error ? error.message : 'Could not send OTP.' });
    }
  });

  // Step 2a: verify OTP and log in
 router.post('/otp/login', async (req: Request, res: Response)=> {
    const body = req.body as Record<string, unknown>;
    const phone = normalizeIndianPhone(body.phone);
    if (!phone) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    const check = await verifyOtp('login', phone, body.otp);
    if (!check.ok) {
      res.status(401).json({ error: check.error });
      return;
    }
    const user = findPhoneAccount(phone);
    if (!user || user.isPlaceholder) {
      res.status(404).json({ error: 'No account found with this number. Please register first.' });
      return;
    }
    if (user.isBlocked) {
      res.status(403).json({ error: 'Your account has been blocked by an administrator.' });
      return;
    }
    res.json(issueFarmerSession(user));
  });

  // Step 2b: verify OTP and create the account (farmer, or buyer / trader / middleman)
  router.post('/otp/register', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const phone = normalizeIndianPhone(body.phone);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const location = typeof body.location === 'string' ? body.location.trim() : '';
    const preferredLanguage: LanguageCode = isValidLanguage(body.preferredLanguage)
      ? body.preferredLanguage
      : 'en';
    const isBuyer = body.role === 'buyer';
    const businessName = typeof body.businessName === 'string' ? body.businessName.trim() : '';
    const buyerType: BuyerType = BUYER_TYPES.includes(body.buyerType as BuyerType) ? (body.buyerType as BuyerType) : 'buyer';

    if (!phone) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Please enter your full name (2-80 characters).' });
      return;
    }
    if (location.length < 2 || location.length > 100) {
      res.status(400).json({ error: 'Please enter your city or locality.' });
      return;
    }
    if (isBuyer && businessName.length > 100) {
      res.status(400).json({ error: 'Business name must be under 100 characters.' });
      return;
    }
    const check = await verifyOtp('register', phone, body.otp);
    if (!check.ok) {
      res.status(401).json({ error: check.error });
      return;
    }
    if (findUserByIdentifier(phone)) {
      res.status(409).json({ error: 'An account with this phone number already exists. Please log in.' });
      return;
    }

    // GPS position detected automatically on the registration page (optional).
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const hasCoords =
      body.latitude !== undefined &&
      body.longitude !== undefined &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180;

    if (isBuyer) {
      const buyer = await createBuyer({
        name,
        identifier: phone,
        location,
        preferredLanguage,
        businessName,
        buyerType,
        ...(hasCoords ? { latitude, longitude } : {}),
      });
      res.status(201).json(issueFarmerSession(buyer));
      return;
    }

    const user = await createFarmer({
      name,
      identifier: phone,
      passwordHash: '',
      location,
      preferredLanguage,
      ...(hasCoords ? { latitude, longitude } : {}),
    });
    res.status(201).json(issueFarmerSession(user));

    // The new farmer gets today's weather briefing and any rain / heat / wind / lightning
    // alerts for their place right away, not only at the next hourly run.
    void checkForecastAlertsForFarmer(user, { includeDailyBriefing: true }).catch((err) => {
      console.error('First weather alerts failed for new farmer:', err);
    });
  });

  // Admin setup status (for preview before env secrets are configured)
  router.get('/admin/status', (_req: Request, res: Response) => {
    const envConfigured = Boolean(getEnvAdminConfig());
    const adminRecord = getAdminRecord();
    const hasClaimedAdmin = Boolean(adminRecord && adminRecord.passwordHash);
    res.json({
      envConfigured,
      needsInitialSetup: !envConfigured && !hasClaimedAdmin,
    });
  });

  // One-time admin claim route (locked once claimed or when env vars are set)
  router.post('/admin/claim', async (req: Request, res: Response) => {
    if (getEnvAdminConfig()) {
      res.status(403).json({ error: 'Admin account is already configured via environment variables.' });
      return;
    }
    const existingAdmin = getAdminRecord();
    if (existingAdmin && existingAdmin.passwordHash) {
      res.status(403).json({ error: 'Admin account has already been claimed.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid admin email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
      return;
    }

    const admin = await upsertAdminRecord({
      name: 'UrbanKisan Admin',
      email,
      passwordHash: hashPassword(password),
    });

    const token = signToken({
      sub: admin.id,
      role: 'admin',
      exp: Date.now() + ADMIN_SESSION_MS,
    });

    res.status(201).json({
      token,
      user: toPublicUser(admin),
    });
  });

  // Admin login (no public registration)
  router.post('/admin/login', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Admin email and password are required.' });
      return;
    }

    const envCfg = getEnvAdminConfig();
    if (envCfg) {
      const emailMatches = normalizeIdentifier(email) === normalizeIdentifier(envCfg.email);
      const pwBuf = Buffer.from(password, 'utf-8');
      const envPwBuf = Buffer.from(envCfg.password, 'utf-8');
      const passwordMatches =
        pwBuf.length === envPwBuf.length && crypto.timingSafeEqual(pwBuf, envPwBuf);

      if (!emailMatches || !passwordMatches) {
        res.status(401).json({ error: 'Invalid admin credentials.' });
        return;
      }

      const admin = await upsertAdminRecord({
        name: process.env.ADMIN_NAME?.trim() || 'UrbanKisan Admin',
        email: envCfg.email,
        passwordHash: hashPassword(envCfg.password),
      });

      const token = signToken({
        sub: admin.id,
        role: 'admin',
        exp: Date.now() + ADMIN_SESSION_MS,
      });

      res.json({
        token,
        user: toPublicUser(admin),
      });
      return;
    }

    const adminRecord = getAdminRecord();
    if (
      !adminRecord ||
      !adminRecord.passwordHash ||
      adminRecord.identifier !== normalizeIdentifier(email) ||
      !verifyPassword(password, adminRecord.passwordHash)
    ) {
      res.status(401).json({ error: 'Invalid admin credentials.' });
      return;
    }

    const token = signToken({
      sub: adminRecord.id,
      role: 'admin',
      exp: Date.now() + ADMIN_SESSION_MS,
    });

    res.json({
      token,
      user: toPublicUser(adminRecord),
    });
  });

  // Current authenticated user
  router.get('/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  // Persist language choice on user profile
  router.patch('/language', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (!isValidLanguage(body.language)) {
      res.status(400).json({ error: 'Unsupported language code' });
      return;
    }
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const updated = await updateUserLanguage(req.authUser.id, body.language);
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: toPublicUser(updated) });
  });

  return router;
}
