export type UserRole = 'user' | 'admin';

export type ExternalVideoProvider = 'youtube' | 'bilibili';

export interface ParsedExternalVideo {
  provider: ExternalVideoProvider;
  videoId: string;
  canonicalUrl: string;
  thumbnailUrl: string | null;
}

export const DEMO_EMAIL = 'demo@postrouter.app';
export const DEMO_NAME = 'Lin Chen (Demo)';
export const MAX_AVATAR_BYTES = 150 * 1024;
export const MAX_AVATAR_URL_LENGTH = 512;
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
export const MAX_WORKSPACE_BYTES = 2 * 1024 * 1024;

export const ALLOWED_MEDIA_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
]);

export const WORKSPACE_ARRAY_KEYS = [
  'accounts',
  'media',
  'posts',
  'syncedPosts',
  'tasks',
  'events',
  'handoffs',
  'selectorConfigs',
  'apiKeys',
] as const;

export const VALID_WORKSPACE_MODES = new Set(['unified', 'marketing', 'personal']);

export const ADMIN_STACK_INFO = {
  files: ['wrangler.jsonc', 'db/schema.sql', 'worker/index.ts'],
  database: { provider: 'Cloudflare D1', binding: 'DB', name: 'postrouter-db' },
  media: { provider: 'Cloudflare R2', binding: 'MEDIA_BUCKET' },
  kv: { provider: 'Cloudflare KV', binding: 'SELECTORS_KV' },
  runtime: { provider: 'Workers + Cron', detail: 'Bun build · daily' },
} as const;

function isTruthyFlag(value?: string): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function isDemoEnabled(value: string | undefined, defaultWhenUnset: boolean): boolean {
  if (value === undefined || value.trim() === '') return defaultWhenUnset;
  return isTruthyFlag(value);
}

export function isSignupDisabled(value?: string): boolean {
  return isTruthyFlag(value);
}

export function normalizeAuthPath(rawPathname: string): string {
  let decoded = rawPathname;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    decoded = rawPathname;
  }
  return decoded.replace(/\/+/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function isBlockedSignupPath(rawPathname: string): boolean {
  const normalized = normalizeAuthPath(rawPathname);
  return (
    normalized === '/api/auth/sign-up' ||
    normalized.startsWith('/api/auth/sign-up/') ||
    normalized === '/api/auth/register' ||
    normalized.startsWith('/api/auth/register/')
  );
}

export function isEmailAuthPath(rawPathname: string): boolean {
  const normalized = normalizeAuthPath(rawPathname);
  return (
    normalized === '/api/auth/sign-in/email' ||
    normalized === '/api/auth/sign-up/email' ||
    normalized === '/api/auth/register'
  );
}

export function parseAdminEmails(raw?: string): Set<string> {
  return new Set(
    (raw || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function normalizeRole(raw: unknown): UserRole {
  return raw === 'admin' ? 'admin' : 'user';
}

export function validateAvatarImage(
  raw: unknown
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Avatar must be a valid image URL or uploaded image.' };
  }
  const value = raw.trim();
  if (!value) {
    return { ok: true, value: null };
  }
  if (value.startsWith('data:')) {
    const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(value);
    if (!match) {
      return { ok: false, error: 'Only PNG, JPEG, WebP, or GIF image uploads are allowed.' };
    }
    const approxBytes = Math.floor((match[2].length * 3) / 4);
    if (approxBytes > MAX_AVATAR_BYTES) {
      return { ok: false, error: 'Avatar image must be 150 KB or smaller.' };
    }
    return { ok: true, value };
  }
  if (value.length > MAX_AVATAR_URL_LENGTH) {
    return { ok: false, error: 'Avatar URL is too long.' };
  }
  if (value.startsWith('/') && !value.startsWith('//')) {
    return { ok: true, value };
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { ok: true, value: parsed.toString() };
    }
  } catch {
    // fall through to validation error
  }
  return { ok: false, error: 'Avatar URL must start with https://, http://, or /.' };
}

export function sanitizeFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || 'upload';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f"<>:|?*]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 100);
  return cleaned || 'upload';
}

export function getMediaTypeFromMime(mime: string): 'image' | 'video' | 'document' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'document';
}

export function parseMediaMime(raw: string | null | undefined): string {
  return (raw || '').split(';')[0].trim().toLowerCase();
}

const GENERIC_MIME_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

export function inferMimeFromFilename(filename: string): string | null {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'pdf':
      return 'application/pdf';
    default:
      return null;
  }
}

export function resolveServedMediaContentType(
  objectContentType: string | undefined,
  rowMimeType: string,
  filename: string
): string {
  const httpMime = parseMediaMime(objectContentType);
  if (!GENERIC_MIME_TYPES.has(httpMime)) return httpMime;
  const dbMime = parseMediaMime(rowMimeType);
  if (!GENERIC_MIME_TYPES.has(dbMime)) return dbMime;
  return inferMimeFromFilename(filename) || 'application/octet-stream';
}

export function userWorkspaceId(userId: string): string {
  return `ws_${userId}`;
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const BILIBILI_HOSTS = new Set(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com']);
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const BILIBILI_ID_RE = /^(BV[0-9A-Za-z]{10}|av[0-9]+)$/i;

export function parseExternalVideoUrl(raw: unknown): ParsedExternalVideo | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();

  if (YOUTUBE_HOSTS.has(host)) {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else {
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (
        segments.length >= 2 &&
        (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live')
      ) {
        videoId = segments[1];
      }
    }
    if (!YOUTUBE_ID_RE.test(videoId)) return null;
    return {
      provider: 'youtube',
      videoId,
      canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  }

  if (BILIBILI_HOSTS.has(host)) {
    const match = /^\/video\/(BV[0-9A-Za-z]{10}|av[0-9]+)\/?/i.exec(parsed.pathname);
    if (!match) return null;
    const rawId = match[1];
    const videoId = rawId.toLowerCase().startsWith('bv')
      ? `BV${rawId.slice(2)}`
      : rawId.toLowerCase();
    if (!BILIBILI_ID_RE.test(videoId)) return null;
    return {
      provider: 'bilibili',
      videoId,
      canonicalUrl: `https://www.bilibili.com/video/${videoId}`,
      thumbnailUrl: null,
    };
  }

  return null;
}

export function sanitizeVideoTitle(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 120);
  return cleaned || fallback;
}

export function deriveExternalThumbnail(
  provider: string | null,
  externalUrl: string | null
): string | null {
  if (provider !== 'youtube' || !externalUrl) return null;
  return parseExternalVideoUrl(externalUrl)?.thumbnailUrl ?? null;
}

export interface MediaRowInput {
  id: string;
  storage_provider: string;
  object_key: string;
  original_filename: string;
  mime_type: string;
  media_type: string;
  byte_size: number;
  width: number | null;
  height: number | null;
  duration_sec?: number | null;
  sha256: string | null;
  external_provider?: string | null;
  external_url?: string | null;
  deleted_at: string | null;
  storage_deleted_at: string | null;
  created_at: string;
}

export function mapMediaRow(row: MediaRowInput) {
  const externalProvider: ExternalVideoProvider | null =
    row.external_provider === 'youtube' || row.external_provider === 'bilibili'
      ? row.external_provider
      : null;
  const externalUrl = row.external_url || null;
  const isImage = row.media_type === 'image' || parseMediaMime(row.mime_type).startsWith('image/');
  const previewUrl = row.storage_deleted_at
    ? null
    : externalUrl
      ? deriveExternalThumbnail(externalProvider, externalUrl)
      : isImage
        ? `/api/media/${row.id}/file`
        : null;
  return {
    id: row.id,
    storageProvider: externalProvider || row.storage_provider,
    objectKey: row.object_key,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    mediaType: row.media_type,
    byteSize: row.byte_size,
    width: row.width,
    height: row.height,
    durationSec: row.duration_sec ?? null,
    sha256: row.sha256,
    externalProvider,
    externalUrl,
    previewUrl,
    deletedAt: row.deleted_at,
    storageDeletedAt: row.storage_deleted_at,
    createdAt: row.created_at,
  };
}

export function validateAndSanitizeWorkspaceState(
  rawState: unknown,
  fallbackUser: { name: string; role: UserRole }
):
  | { ok: true; sanitized: Record<string, unknown>; stateJson: string }
  | { ok: false; status: 400 | 413; error: string } {
  if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
    return { ok: false, status: 400, error: 'Workspace state must be an object.' };
  }
  const input = rawState as Record<string, unknown>;
  const mode =
    typeof input.mode === 'string' && VALID_WORKSPACE_MODES.has(input.mode)
      ? input.mode
      : 'unified';
  const sanitized: Record<string, unknown> = {
    workspaceName:
      typeof input.workspaceName === 'string' ? input.workspaceName.trim().slice(0, 120) : '',
    ownerName:
      typeof input.ownerName === 'string' ? input.ownerName.trim().slice(0, 120) : fallbackUser.name,
    ownerRole:
      typeof input.ownerRole === 'string'
        ? input.ownerRole.trim().slice(0, 80)
        : fallbackUser.role === 'admin'
          ? 'Admin'
          : 'Member',
    timezone:
      typeof input.timezone === 'string' && input.timezone.trim()
        ? input.timezone.trim().slice(0, 64)
        : 'UTC',
    githubUsername:
      typeof input.githubUsername === 'string'
        ? input.githubUsername.trim().replace(/^@+/, '').slice(0, 120)
        : '',
    mode,
  };
  for (const key of WORKSPACE_ARRAY_KEYS) {
    if (!Array.isArray(input[key])) {
      return { ok: false, status: 400, error: `Field "${key}" must be an array.` };
    }
    sanitized[key] = input[key];
  }
  if (input.materials !== undefined && !Array.isArray(input.materials)) {
    return { ok: false, status: 400, error: 'Field "materials" must be an array.' };
  }
  sanitized.materials = Array.isArray(input.materials) ? input.materials : [];
  if (input.projects !== undefined && !Array.isArray(input.projects)) {
    return { ok: false, status: 400, error: 'Field "projects" must be an array.' };
  }
  sanitized.projects = Array.isArray(input.projects) ? input.projects.slice(0, 50) : [];
  if (input.feedSubscriptions !== undefined && !Array.isArray(input.feedSubscriptions)) {
    return { ok: false, status: 400, error: 'Field "feedSubscriptions" must be an array.' };
  }
  if (Array.isArray(input.feedSubscriptions)) {
    sanitized.feedSubscriptions = input.feedSubscriptions.slice(0, 50);
  }
  if (input.feedItems !== undefined && !Array.isArray(input.feedItems)) {
    return { ok: false, status: 400, error: 'Field "feedItems" must be an array.' };
  }
  if (Array.isArray(input.feedItems)) {
    sanitized.feedItems = input.feedItems.slice(0, 250);
  }
  if (input.feedCurationConfig !== undefined && input.feedCurationConfig !== null) {
    if (typeof input.feedCurationConfig !== 'object' || Array.isArray(input.feedCurationConfig)) {
      return { ok: false, status: 400, error: 'Field "feedCurationConfig" must be an object.' };
    }
    sanitized.feedCurationConfig = input.feedCurationConfig;
  }
  if (input.feedBriefing !== undefined) {
    if (
      input.feedBriefing !== null &&
      (typeof input.feedBriefing !== 'object' || Array.isArray(input.feedBriefing))
    ) {
      return { ok: false, status: 400, error: 'Field "feedBriefing" must be an object or null.' };
    }
    sanitized.feedBriefing = input.feedBriefing;
  }
  const stateJson = JSON.stringify(sanitized);
  if (stateJson.length > MAX_WORKSPACE_BYTES) {
    return { ok: false, status: 413, error: 'Workspace data exceeds the 2 MB limit.' };
  }
  return { ok: true, sanitized, stateJson };
}
