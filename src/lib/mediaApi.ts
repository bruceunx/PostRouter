import { getSessionToken } from './auth';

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

export async function listMediaAssets(): Promise<{
  ok: boolean;
  assets: ServerMediaAsset[];
  error?: string;
}> {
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
    if (!res.ok) {
      return { ok: false, assets: [], error: data.error || 'Failed to load media library.' };
    }
    return { ok: true, assets: data.assets ?? [] };
  } catch {
    return { ok: false, assets: [], error: 'Unable to reach media server.' };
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
    return { ok: true, deletedCount: data.deletedCount ?? 0 };
  } catch {
    return { ok: false, error: 'Unable to reach media server.' };
  }
}
