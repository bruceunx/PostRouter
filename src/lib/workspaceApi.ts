import { getSessionToken } from './auth';
import type { WorkspaceState } from './schemas';

function buildWorkspaceHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('X-Requested-With', 'PostRouter');
  const token = getSessionToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

export async function fetchWorkspaceSnapshot(): Promise<{
  ok: boolean;
  state: WorkspaceState | null;
  isDemo: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/workspace', {
      method: 'GET',
      credentials: 'include',
      headers: buildWorkspaceHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      state?: WorkspaceState | null;
      isDemo?: boolean;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, state: null, isDemo: false, error: data.error || 'Failed to load workspace.' };
    }
    return {
      ok: true,
      state: data.state ?? null,
      isDemo: Boolean(data.isDemo),
    };
  } catch {
    return { ok: false, state: null, isDemo: false, error: 'Unable to reach server.' };
  }
}

export async function saveWorkspaceSnapshot(state: WorkspaceState): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/workspace', {
      method: 'PUT',
      credentials: 'include',
      headers: buildWorkspaceHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ state }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to save workspace.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function resetWorkspaceSnapshot(): Promise<{
  ok: boolean;
  isDemo: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/workspace/reset', {
      method: 'POST',
      credentials: 'include',
      headers: buildWorkspaceHeaders({ 'Content-Type': 'application/json' }),
    });
    const data = (await res.json().catch(() => ({}))) as { isDemo?: boolean; error?: string };
    if (!res.ok) {
      return { ok: false, isDemo: false, error: data.error || 'Failed to reset workspace.' };
    }
    return { ok: true, isDemo: Boolean(data.isDemo) };
  } catch {
    return { ok: false, isDemo: false, error: 'Unable to reach server.' };
  }
}
