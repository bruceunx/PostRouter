import { getSessionToken, onSignOut } from './auth';

export interface ServerMediaAsset {
  id: string;
  storageProvider: string;
  objectKey: string;
  originalFilename: string;
  mimeType: string;
  mediaType: 'image' | 'video' | 'document';
  byteSize: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sha256: string | null;
  externalProvider: 'youtube' | 'bilibili' | null;
  externalUrl: string | null;
  previewUrl: string | null;
  deletedAt: string | null;
  storageDeletedAt: string | null;
  createdAt: string;
}

function buildMediaHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('X-Requested-With', 'PostRouter');
  const token = getSessionToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

const MEDIA_LIST_TTL_MS = 30_000;
let mediaListCache: { expiresAt: number; tokenKey: string; assets: ServerMediaAsset[] } | null = null;
let mediaListInFlight: { tokenKey: string; promise: Promise<{ ok: boolean; assets: ServerMediaAsset[]; error?: string }> } | null = null;

export function invalidateMediaAssetsCache(): void {
  mediaListCache = null;
  mediaListInFlight = null;
}

onSignOut(invalidateMediaAssetsCache);

export async function listMediaAssets(options?: { force?: boolean }): Promise<{
  ok: boolean;
  assets: ServerMediaAsset[];
  error?: string;
}> {
  const tokenKey = getSessionToken() || 'cookie';
  const now = Date.now();
  if (
    !options?.force &&
    mediaListCache &&
    mediaListCache.tokenKey === tokenKey &&
    mediaListCache.expiresAt > now
  ) {
    return { ok: true, assets: mediaListCache.assets };
  }
  if (!options?.force && mediaListInFlight && mediaListInFlight.tokenKey === tokenKey) {
    return mediaListInFlight.promise;
  }

  const promise = (async () => {
    try {
      const res = await fetch('/api/media', {
        method: 'GET',
        credentials: 'include',
        headers: buildMediaHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        assets?: ServerMediaAsset[];
        error?: string;
      };
      if (res.status === 401) {
        invalidateMediaAssetsCache();
      }
      if (!res.ok) {
        return { ok: false, assets: [], error: data.error || 'Failed to load media library.' };
      }
      const assets = data.assets ?? [];
      mediaListCache = { expiresAt: Date.now() + MEDIA_LIST_TTL_MS, tokenKey, assets };
      return { ok: true, assets };
    } catch {
      return { ok: false, assets: [], error: 'Unable to reach media server.' };
    } finally {
      if (mediaListInFlight?.tokenKey === tokenKey) {
        mediaListInFlight = null;
      }
    }
  })();

  mediaListInFlight = { tokenKey, promise };
  return promise;
}

export interface MediaLibrarySummary {
  activeCount: number;
  trashCount: number;
  totalBytes: number;
  linkedVideoCount: number;
}

export async function listMediaAssetsPage(params: {
  status: 'active' | 'trash';
  limit: number;
  offset: number;
}): Promise<{
  ok: boolean;
  assets: ServerMediaAsset[];
  total: number;
  summary: MediaLibrarySummary;
  error?: string;
}> {
  const emptySummary: MediaLibrarySummary = {
    activeCount: 0,
    trashCount: 0,
    totalBytes: 0,
    linkedVideoCount: 0,
  };
  try {
    const qs = new URLSearchParams({
      status: params.status,
      limit: String(params.limit),
      offset: String(params.offset),
    });
    const res = await fetch(`/api/media?${qs.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers: buildMediaHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      assets?: ServerMediaAsset[];
      total?: number;
      summary?: MediaLibrarySummary;
      error?: string;
    };
    if (res.status === 401) {
      invalidateMediaAssetsCache();
    }
    if (!res.ok) {
      return {
        ok: false,
        assets: [],
        total: 0,
        summary: emptySummary,
        error: data.error || 'Failed to load media library.',
      };
    }
    return {
      ok: true,
      assets: data.assets ?? [],
      total: data.total ?? 0,
      summary: data.summary ?? emptySummary,
    };
  } catch {
    return {
      ok: false,
      assets: [],
      total: 0,
      summary: emptySummary,
      error: 'Unable to reach media server.',
    };
  }
}

export async function uploadMediaFile(file: File): Promise<{
  ok: boolean;
  asset?: ServerMediaAsset;
  error?: string;
}> {
  try {
    const res = await fetch('/api/media', {
      method: 'POST',
      credentials: 'include',
      headers: buildMediaHeaders({
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
      }),
      body: file,
    });
    const data = (await res.json().catch(() => ({}))) as {
      asset?: ServerMediaAsset;
      error?: string;
    };
    if (!res.ok || !data.asset) {
      return { ok: false, error: data.error || 'Upload failed.' };
    }
    invalidateMediaAssetsCache();
    return { ok: true, asset: data.asset };
  } catch {
    return { ok: false, error: 'Unable to upload file.' };
  }
}

export async function createExternalVideoAsset(payload: {
  url: string;
  title?: string;
  durationSec?: number | null;
}): Promise<{
  ok: boolean;
  asset?: ServerMediaAsset;
  error?: string;
}> {
  try {
    const res = await fetch('/api/media/external', {
      method: 'POST',
      credentials: 'include',
      headers: buildMediaHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      asset?: ServerMediaAsset;
      error?: string;
    };
    if (!res.ok || !data.asset) {
      return { ok: false, error: data.error || 'Could not save video link.' };
    }
    invalidateMediaAssetsCache();
    return { ok: true, asset: data.asset };
  } catch {
    return { ok: false, error: 'Unable to reach media server.' };
  }
}

export async function updateMediaAssetStatus(
  mediaId: string,
  action: 'soft_delete' | 'restore'
): Promise<{ ok: boolean; deletedAt?: string | null; error?: string }> {
  try {
    const res = await fetch(`/api/media/${encodeURIComponent(mediaId)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: buildMediaHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      deletedAt?: string | null;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Could not update media item.' };
    }
    invalidateMediaAssetsCache();
    return { ok: true, deletedAt: data.deletedAt ?? null };
  } catch {
    return { ok: false, error: 'Unable to reach media server.' };
  }
}

export async function cleanupDeletedMedia(): Promise<{
  ok: boolean;
  deletedCount?: number;
  error?: string;
}> {
  try {
    const res = await fetch('/api/media/cleanup', {
      method: 'POST',
      credentials: 'include',
      headers: buildMediaHeaders({ 'Content-Type': 'application/json' }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      deletedCount?: number;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Cleanup failed.' };
    }
    invalidateMediaAssetsCache();
    return { ok: true, deletedCount: data.deletedCount ?? 0 };
  } catch {
    return { ok: false, error: 'Unable to reach media server.' };
  }
}
