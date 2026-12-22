export type ExternalVideoProvider = 'youtube' | 'bilibili';

export interface ParsedExternalVideo {
  provider: ExternalVideoProvider;
  videoId: string;
  canonicalUrl: string;
  thumbnailUrl: string | null;
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const BILIBILI_HOSTS = new Set(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com']);
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const BILIBILI_ID_RE = /^(BV[0-9A-Za-z]{10}|av[0-9]+)$/i;

/**
 * Strictly validates and canonicalizes a YouTube or Bilibili video URL on the client.
 * Mirrors the server-side validation in `worker/index.ts` and `server.ts`.
 */
export function parseExternalVideoUrl(raw: string): ParsedExternalVideo | null {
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
      if (segments.length >= 2 && (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live')) {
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
    const videoId = rawId.toLowerCase().startsWith('bv') ? `BV${rawId.slice(2)}` : rawId.toLowerCase();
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

export function formatVideoDuration(durationSec?: number | null): string | null {
  if (!durationSec || !Number.isFinite(durationSec) || durationSec <= 0) return null;
  const total = Math.round(durationSec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
