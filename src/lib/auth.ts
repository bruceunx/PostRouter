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

export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role: UserRole;
  emailVerified?: boolean;
}

export interface AdminStackInfo {
  files: string[];
  database: { provider: string; binding: string; name: string };
  media: { provider: string; binding: string };
  kv: { provider: string; binding: string };
  runtime: { provider: string; detail: string };
}

export interface AdminUserRecord {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: UserRole;
  createdAt: string;
}

export interface AdminDemoAccessState {
  enabled: boolean;
  demoEmail: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface AdminSignupAccessState {
  enabled: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

interface AuthResult {
  ok: boolean;
  error?: string;
}

interface AuthConfigResponse {
  provider: string;
  demoLoginEnabled: boolean;
  signupEnabled?: boolean;
  demoEmail: string | null;
  demoName: string | null;
}

function normalizeUser(raw: Partial<AuthUser> & { id: string; name: string; email: string }): AuthUser {
  return {
    id: raw.id,
    name: raw.name,
    email: raw.email,
    image: raw.image ?? null,
    role: raw.role === 'admin' ? 'admin' : 'user',
    emailVerified: Boolean(raw.emailVerified),
  };
}

// HttpOnly cookies remain the primary credential. Mirror the active bearer token in tab-scoped
// sessionStorage as a refresh fallback when embedded previews or strict browsers drop/partition cookies.
// Never stored in localStorage; cleared on tab close, sign-out, or 401/403 from /api/me.
const SESSION_TOKEN_STORAGE_KEY = 'postrouter_session_token';

function readStoredSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

let inMemoryToken: string | null = readStoredSessionToken();
let cachedUser: AuthUser | null = null;

export function getSessionToken(): string | null {
  return inMemoryToken;
}

export function setSessionToken(token: string | null): void {
  const normalized = token && token.trim() ? token.trim() : null;
  inMemoryToken = normalized;
  if (typeof window === 'undefined') return;
  try {
    if (normalized) {
      window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, normalized);
    } else {
      window.sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota or privacy-mode errors
  }
}

export function isAuthenticated(): boolean {
  return Boolean(cachedUser);
}

export function isAdminUser(): boolean {
  return cachedUser?.role === 'admin';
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

// Uses /api/me so the client always receives the authoritative server-side role and avatar.
export async function fetchSessionUser(): Promise<AuthUser | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('/api/me', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: buildAuthHeaders(),
      });
      if (res.status === 401 || res.status === 403) {
        setSessionToken(null);
        cachedUser = null;
        return null;
      }
      if (!res.ok) {
        if (attempt === 0 && res.status >= 500) {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        cachedUser = null;
        return null;
      }
      const payload = (await res.json()) as { user?: AuthUser } | null;
      cachedUser = payload?.user ? normalizeUser(payload.user) : null;
      return cachedUser;
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      cachedUser = null;
      return null;
    }
  }
  cachedUser = null;
  return null;
}

export async function fetchAuthConfig(): Promise<AuthConfigResponse> {
  try {
    const res = await fetch('/api/auth/config', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        provider: 'better-auth',
        demoLoginEnabled: false,
        signupEnabled: false,
        demoEmail: null,
        demoName: null,
      };
    }
    return (await res.json()) as AuthConfigResponse;
  } catch {
    return {
      provider: 'better-auth',
      demoLoginEnabled: false,
      signupEnabled: false,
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
    cachedUser = (await fetchSessionUser()) ?? (data.user ? normalizeUser(data.user) : null);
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
    cachedUser = (await fetchSessionUser()) ?? (data.user ? normalizeUser(data.user) : null);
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
      code?: string;
    };
    if (!res.ok) {
      const base = data.error || 'Demo sign-in is unavailable.';
      return { ok: false, error: data.code ? `${base} (${data.code})` : base };
    }
    setSessionToken(token || data.token || null);
    cachedUser = (await fetchSessionUser()) ?? (data.user ? normalizeUser(data.user) : null);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach authentication server.' };
  }
}

export async function updateUserProfile(patch: {
  name?: string;
  image?: string | null;
}): Promise<AuthResult> {
  try {
    const res = await fetch('/api/profile', {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as {
      user?: AuthUser;
      error?: string;
    };
    if (!res.ok || !data.user) {
      return { ok: false, error: data.error || 'Could not update profile.' };
    }
    cachedUser = normalizeUser(data.user);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchAdminStack(): Promise<AdminStackInfo | null> {
  try {
    const res = await fetch('/api/admin/stack', {
      method: 'GET',
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as AdminStackInfo;
  } catch {
    return null;
  }
}

export async function fetchAdminUsers(): Promise<AdminUserRecord[] | null> {
  try {
    const res = await fetch('/api/admin/users', {
      method: 'GET',
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { users?: AdminUserRecord[] };
    return data.users ?? [];
  } catch {
    return null;
  }
}

export async function updateAdminUserRole(
  userId: string,
  role: UserRole
): Promise<AuthResult> {
  try {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ role }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Could not update user role.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchAdminDemoAccess(): Promise<AdminDemoAccessState | null> {
  try {
    const res = await fetch('/api/admin/demo-access', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as AdminDemoAccessState;
  } catch {
    return null;
  }
}

export async function updateAdminDemoAccess(
  enabled: boolean
): Promise<{ ok: true; state: AdminDemoAccessState } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/admin/demo-access', {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ enabled }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<AdminDemoAccessState> & {
      error?: string;
    };
    if (!res.ok || typeof data.enabled !== 'boolean') {
      return { ok: false, error: data.error || 'Could not update demo account status.' };
    }
    return {
      ok: true,
      state: {
        enabled: data.enabled,
        demoEmail: data.demoEmail || 'demo@postrouter.app',
        updatedBy: data.updatedBy ?? null,
        updatedAt: data.updatedAt ?? null,
      },
    };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function fetchAdminSignupAccess(): Promise<AdminSignupAccessState | null> {
  try {
    const res = await fetch('/api/admin/signup-access', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as AdminSignupAccessState;
  } catch {
    return null;
  }
}

export async function updateAdminSignupAccess(
  enabled: boolean
): Promise<{ ok: true; state: AdminSignupAccessState } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/admin/signup-access', {
      method: 'PATCH',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ enabled }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<AdminSignupAccessState> & {
      error?: string;
    };
    if (!res.ok || typeof data.enabled !== 'boolean') {
      return { ok: false, error: data.error || 'Could not update registration status.' };
    }
    return {
      ok: true,
      state: {
        enabled: data.enabled,
        updatedBy: data.updatedBy ?? null,
        updatedAt: data.updatedAt ?? null,
      },
    };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

const signOutListeners = new Set<() => void>();

export function onSignOut(listener: () => void): () => void {
  signOutListeners.add(listener);
  return () => {
    signOutListeners.delete(listener);
  };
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
    for (const listener of signOutListeners) {
      try {
        listener();
      } catch {
        // ignore listener errors during sign-out cleanup
      }
    }
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  isAdmin: boolean;
  loading: boolean;
  demoEnabled: boolean;
  signupEnabled: boolean;
  demoEmail: string | null;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (name: string, email: string, password: string) => Promise<AuthResult>;
  signInDemo: () => Promise<AuthResult>;
  updateProfile: (patch: { name?: string; image?: string | null }) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
  refreshAuthConfig: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [signupEnabled, setSignupEnabled] = useState(false);
  const [demoEmail, setDemoEmail] = useState<string | null>(null);

  const refreshSession = useCallback(async () => {
    const nextUser = await fetchSessionUser();
    setUser(nextUser);
  }, []);

  const refreshAuthConfig = useCallback(async () => {
    const config = await fetchAuthConfig();
    setDemoEnabled(config.demoLoginEnabled);
    setSignupEnabled(Boolean(config.signupEnabled));
    setDemoEmail(config.demoEmail);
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
      setSignupEnabled(Boolean(config.signupEnabled));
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

  const updateProfile = useCallback(async (patch: { name?: string; image?: string | null }) => {
    const result = await updateUserProfile(patch);
    if (result.ok) {
      setUser(cachedUser);
    }
    return result;
  }, []);

  const signOut = useCallback(async () => {
    await signOutSession();
    setUser(null);
  }, []);

  const isAdmin = user?.role === 'admin';

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAdmin,
      loading,
      demoEnabled,
      signupEnabled,
      demoEmail,
      signIn,
      signUp,
      signInDemo,
      updateProfile,
      signOut,
      refreshSession,
      refreshAuthConfig,
    }),
    [user, isAdmin, loading, demoEnabled, signupEnabled, demoEmail, signIn, signUp, signInDemo, updateProfile, signOut, refreshSession, refreshAuthConfig]
  );

  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
