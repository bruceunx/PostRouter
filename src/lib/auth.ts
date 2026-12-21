import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createAuthClient } from 'better-auth/react';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  emailVerified?: boolean;
}

interface AuthResult {
  ok: boolean;
  error?: string;
}

interface AuthConfigResponse {
  provider: string;
  demoLoginEnabled: boolean;
  demoEmail: string | null;
  demoName: string | null;
}

// Session token is kept strictly in JS memory (never written to localStorage/sessionStorage).
// On HTTPS origins, Better Auth also issues an HttpOnly; Secure; SameSite=None; Partitioned cookie.
let inMemoryToken: string | null = null;
let cachedUser: AuthUser | null = null;

export function getSessionToken(): string | null {
  return inMemoryToken;
}

export function setSessionToken(token: string | null): void {
  inMemoryToken = token;
}

export function isAuthenticated(): boolean {
  return Boolean(cachedUser);
}

export function getCurrentAuthUser(): AuthUser | null {
  return cachedUser;
}

function buildAuthHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('X-Requested-With', 'PostRouter');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  return headers;
}

export const authClient = createAuthClient({
  fetchOptions: {
    credentials: 'include',
    onRequest: (context) => {
      context.headers.set('X-Requested-With', 'PostRouter');
      if (inMemoryToken) {
        context.headers.set('Authorization', `Bearer ${inMemoryToken}`);
      }
    },
    onSuccess: (context) => {
      const token = context.response.headers.get('set-auth-token');
      if (token) {
        setSessionToken(token);
      }
    },
  },
});

export async function fetchSessionUser(): Promise<AuthUser | null> {
  try {
    const res = await fetch('/api/auth/get-session', {
      method: 'GET',
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) {
      cachedUser = null;
      return null;
    }
    const payload = (await res.json()) as { user?: AuthUser } | null;
    cachedUser = payload?.user ?? null;
    return cachedUser;
  } catch {
    cachedUser = null;
    return null;
  }
}

export async function fetchAuthConfig(): Promise<AuthConfigResponse> {
  try {
    const res = await fetch('/api/auth/config', {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) {
      return {
        provider: 'better-auth',
        demoLoginEnabled: false,
        demoEmail: null,
        demoName: null,
      };
    }
    return (await res.json()) as AuthConfigResponse;
  } catch {
    return {
      provider: 'better-auth',
      demoLoginEnabled: false,
      demoEmail: null,
      demoName: null,
    };
  }
}

export async function signInWithEmail(email: string, password: string): Promise<AuthResult> {
  try {
    const res = await fetch('/api/auth/sign-in/email', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email: email.trim(), password }),
    });
    const token = res.headers.get('set-auth-token');
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      user?: AuthUser;
      message?: string;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.message || data.error || 'Invalid email or password.' };
    }
    setSessionToken(token || data.token || null);
    cachedUser = data.user ?? (await fetchSessionUser());
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string
): Promise<AuthResult> {
  try {
    const res = await fetch('/api/auth/sign-up/email', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
    });
    const token = res.headers.get('set-auth-token');
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      user?: AuthUser;
      message?: string;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.message || data.error || 'Could not create account.' };
    }
    setSessionToken(token || data.token || null);
    cachedUser = data.user ?? (await fetchSessionUser());
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function signInWithDemo(): Promise<AuthResult> {
  try {
    const res = await fetch('/api/auth/demo', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    });
    const token = res.headers.get('set-auth-token');
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      user?: AuthUser;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Demo sign-in is unavailable.' };
    }
    setSessionToken(token || data.token || null);
    cachedUser = data.user ?? (await fetchSessionUser());
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function signOutSession(): Promise<void> {
  try {
    await fetch('/api/auth/sign-out', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: '{}',
    });
  } finally {
    setSessionToken(null);
    cachedUser = null;
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  demoEnabled: boolean;
  demoEmail: string | null;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (name: string, email: string, password: string) => Promise<AuthResult>;
  signInDemo: () => Promise<AuthResult>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [demoEmail, setDemoEmail] = useState<string | null>(null);

  const refreshSession = useCallback(async () => {
    const nextUser = await fetchSessionUser();
    setUser(nextUser);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [sessionUser, config] = await Promise.all([
        fetchSessionUser(),
        fetchAuthConfig(),
      ]);
      if (!active) return;
      setUser(sessionUser);
      setDemoEnabled(config.demoLoginEnabled);
      setDemoEmail(config.demoEmail);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await signInWithEmail(email, password);
    if (result.ok) {
      setUser(cachedUser);
    }
    return result;
  }, []);

  const signUp = useCallback(async (name: string, email: string, password: string) => {
    const result = await signUpWithEmail(name, email, password);
    if (result.ok) {
      setUser(cachedUser);
    }
    return result;
  }, []);

  const signInDemo = useCallback(async () => {
    const result = await signInWithDemo();
    if (result.ok) {
      setUser(cachedUser);
    }
    return result;
  }, []);

  const signOut = useCallback(async () => {
    await signOutSession();
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      demoEnabled,
      demoEmail,
      signIn,
      signUp,
      signInDemo,
      signOut,
      refreshSession,
    }),
    [user, loading, demoEnabled, demoEmail, signIn, signUp, signInDemo, signOut, refreshSession]
  );

  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
