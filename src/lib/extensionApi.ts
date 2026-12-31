import { getSessionToken } from './auth';
import type { HandoffTokenRecord, MediaType, Platform } from './schemas';

export interface HandoffMediaInput {
  id: string;
  name: string;
  mimeType?: string;
  mediaType: MediaType;
  source: 'asset' | 'static' | 'external';
  url?: string | null;
}

export interface CreateHandoffRequest {
  postId: string;
  variantId: string;
  platform: Platform;
  title: string;
  body: string;
  hashtags: string[];
  targetUrl: string;
  subreddit: string;
  aiDisclosureRequired: boolean;
  media: HandoffMediaInput[];
}

export interface CreateHandoffResponse {
  ok: boolean;
  handoff?: HandoffTokenRecord;
  token?: string;
  payload?: Record<string, unknown>;
  error?: string;
}

export interface PublishedAccountInfo {
  handle?: string;
  displayName?: string;
  profileUrl?: string;
  creatorUrl?: string;
}

export interface HandoffStatusResponse {
  ok: boolean;
  consumedAt?: string | null;
  lastEventType?: 'fill_succeeded' | 'fill_fallback' | 'publish_captured' | null;
  lastEventNote?: string | null;
  lastEventAt?: string | null;
  expiresAt?: string;
  publishedUrl?: string | null;
  publishedCapturedAt?: string | null;
  publishedAccount?: PublishedAccountInfo | null;
}

function buildHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('X-Requested-With', 'PostRouter');
  const token = getSessionToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

export async function createServerHandoff(
  payload: CreateHandoffRequest
): Promise<CreateHandoffResponse> {
  try {
    const res = await fetch('/api/extension/handoffs', {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      handoff?: HandoffTokenRecord;
      token?: string;
      payload?: Record<string, unknown>;
      error?: string;
    };
    if (!res.ok || !data.handoff || !data.token) {
      return {
        ok: false,
        error: data.error || `Could not create handoff token (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      handoff: data.handoff,
      token: data.token,
      payload: data.payload,
    };
  } catch {
    return { ok: false, error: 'Unable to reach handoff server.' };
  }
}

export async function getServerHandoffStatus(
  handoffId: string
): Promise<HandoffStatusResponse> {
  try {
    const res = await fetch(`/api/extension/handoffs/${encodeURIComponent(handoffId)}/status`, {
      method: 'GET',
      credentials: 'include',
      headers: buildHeaders(),
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => ({}))) as Omit<HandoffStatusResponse, 'ok'>;
    return { ok: true, ...data };
  } catch {
    return { ok: false };
  }
}
