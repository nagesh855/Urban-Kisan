import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useLanguage } from './LanguageContext';
import type { BuyerType, LanguageCode, PublicUser } from '../types';
import { readJsonResponse } from '../utils/http';
import { clearStoredSession, loadStoredSession, saveStoredSession } from '../native/sessionStore';
import { forgetFarmerPages, primeOfflineCache } from '../offline/apiBridge';

interface RegisterPayload {
  name: string;
  phone: string;
  otp: string;
  location: string;
  preferredLanguage: LanguageCode;
  /** GPS position detected on the registration page, when the farmer allowed it. */
  latitude?: number;
  longitude?: number;
  /** 'buyer' registers a crop buyer / trader / middleman instead of a farmer. */
  role?: 'farmer' | 'buyer';
  businessName?: string;
  buyerType?: BuyerType;
}

interface AdminStatus {
  envConfigured: boolean;
  needsInitialSetup: boolean;
}

interface AuthContextValue {
  user: PublicUser | null;
  token: string | null;
  isAuthenticated: boolean;
  registerFarmer: (payload: RegisterPayload) => Promise<PublicUser>;
  /** Resolves with the demo OTP when the server runs in development demo mode. */
  sendFarmerOtp: (phone: string, purpose: 'login' | 'register') => Promise<string | undefined>;
  loginFarmer: (phone: string, otp: string) => Promise<PublicUser>;
  loginAdmin: (email: string, password: string) => Promise<PublicUser>;
  claimAdmin: (email: string, password: string) => Promise<PublicUser>;
  checkAdminStatus: () => Promise<AdminStatus>;
  syncLanguagePreference: (lang: LanguageCode) => Promise<void>;
  logout: () => void;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const { language, setLanguage } = useLanguage();
  // Farmers stay logged in until they press Logout: the session is saved in app-private
  // storage on Android and in this browser's storage on the web (Capacitor Preferences).
  const [sessionRestored, setSessionRestored] = useState(false);

  useEffect(() => {
    void loadStoredSession()
      .then((stored) => {
        if (stored) {
          setToken(stored.token);
          setUser(stored.user);
        }
      })
      .finally(() => setSessionRestored(true));
  }, []);

  useEffect(() => {
    if (!sessionRestored) return;
    if (token && user) void saveStoredSession({ token, user });
    else void clearStoredSession();
  }, [token, user, sessionRestored]);

  // Android app: save every farmer page for offline use after login and whenever the
  // internet comes back.
  useEffect(() => {
    if (!token || user?.role !== 'farmer') return;
    const prime = () => void primeOfflineCache(token, language);
    const timer = window.setTimeout(prime, 2500);
    window.addEventListener('online', prime);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', prime);
    };
  }, [token, user?.role, language]);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    forgetFarmerPages();
  }, []);

  const authFetch = useCallback(
    async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(input, { ...init, headers });
      if (res.status === 401) {
        setToken(null);
        setUser(null);
      }
      return res;
    },
    [token]
  );

  const applySession = useCallback(
    (nextToken: string, nextUser: PublicUser) => {
      setToken(nextToken);
      setUser(nextUser);
      setLanguage(nextUser.preferredLanguage);
      return nextUser;
    },
    [setLanguage]
  );

  const sendFarmerOtp = useCallback(
  async (
    phone: string,
    purpose: 'login' | 'register'
  ): Promise<string | undefined> => {

    const res = await fetch(
      '/api/auth/otp/send',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ phone, purpose }),
      }
    );

    const result = await readJsonResponse<{
      sent?: boolean;
      demoOtp?: string;
      error?: string;
    }>(res, 'Could not send OTP');

    if (!result.ok || !result.data?.sent) {
      throw new Error(
        result.error || 'Could not send OTP'
      );
    }

    return typeof result.data.demoOtp === 'string'
      ? result.data.demoOtp
      : undefined;
  },
  []
);

  const registerFarmer = useCallback(
    async (payload: RegisterPayload): Promise<PublicUser> => {
      const res = await fetch('/api/auth/otp/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await readJsonResponse<{ token?: string; user?: PublicUser; error?: string }>(
        res,
        'Registration failed'
      );
      if (!result.ok || !result.data?.token || !result.data.user) {
        throw new Error(result.error || 'Registration failed');
      }
      return applySession(result.data.token, result.data.user);
    },
    [applySession]
  );

  const loginFarmer = useCallback(
    async (phone: string, otp: string): Promise<PublicUser> => {
      const res = await fetch('/api/auth/otp/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, otp }),
      });
      const result = await readJsonResponse<{ token?: string; user?: PublicUser; error?: string }>(
        res,
        'Login failed'
      );
      if (!result.ok || !result.data?.token || !result.data.user) {
        throw new Error(result.error || 'Login failed');
      }
      return applySession(result.data.token, result.data.user);
    },
    [applySession]
  );

  const checkAdminStatus = useCallback(async (): Promise<AdminStatus> => {
    const res = await fetch('/api/auth/admin/status');
    const result = await readJsonResponse<AdminStatus>(res, 'Could not check admin status');
    if (!result.ok || !result.data) {
      throw new Error(result.error || 'Could not check admin status');
    }
    return result.data;
  }, []);

  const claimAdmin = useCallback(async (email: string, password: string): Promise<PublicUser> => {
    const res = await fetch('/api/auth/admin/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const result = await readJsonResponse<{ token?: string; user?: PublicUser; error?: string }>(
      res,
      'Admin setup failed'
    );
    if (!result.ok || !result.data?.token || !result.data.user) {
      throw new Error(result.error || 'Admin setup failed');
    }
    const nextToken = result.data.token;
    const nextUser = result.data.user;
    setToken(nextToken);
    setUser(nextUser);
    return nextUser;
  }, []);

  const loginAdmin = useCallback(async (email: string, password: string): Promise<PublicUser> => {
    const res = await fetch('/api/auth/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const result = await readJsonResponse<{ token?: string; user?: PublicUser; error?: string }>(
      res,
      'Invalid admin credentials'
    );
    if (!result.ok || !result.data?.token || !result.data.user) {
      throw new Error(result.error || 'Invalid admin credentials');
    }
    const nextToken = result.data.token;
    const nextUser = result.data.user;
    setToken(nextToken);
    setUser(nextUser);
    return nextUser;
  }, []);

  const syncLanguagePreference = useCallback(
    async (lang: LanguageCode) => {
      setLanguage(lang);
      if (!token) return;
      try {
        const res = await authFetch('/api/auth/language', {
          method: 'PATCH',
          body: JSON.stringify({ language: lang }),
        });
        if (res.ok) {
          const data = (await res.json()) as { user?: PublicUser };
          if (data.user) {
            setUser(data.user);
          }
        }
      } catch {
        // Local language preference already updated
      }
    },
    [authFetch, setLanguage, token]
  );

  // Keep the native splash screen up until the saved session has been read.
  if (!sessionRestored) return null;

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(token && user),
        sendFarmerOtp,
        registerFarmer,
        loginFarmer,
        loginAdmin,
        claimAdmin,
        checkAdminStatus,
        syncLanguagePreference,
        logout,
        authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
