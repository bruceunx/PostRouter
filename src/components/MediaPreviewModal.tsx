import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Video,
  X,
} from 'lucide-react';
import { getSessionToken } from '@/src/lib/auth';
import { useI18n } from '@/src/lib/i18n';
import type { ServerMediaAsset } from '@/src/lib/mediaApi';
import { formatVideoDuration, parseExternalVideoUrl } from '@/src/lib/videoLinks';
import { cn, copyToClipboard, formatBytes, formatDateShort } from '@/src/lib/utils';
import { SafeImage } from './ui';

function buildExternalEmbedUrl(rawUrl?: string | null): string | null {
  const parsed = parseExternalVideoUrl(rawUrl);
  if (!parsed) return null;
  if (parsed.provider === 'youtube') {
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(parsed.videoId)}?rel=0`;
  }
  if (parsed.provider === 'bilibili') {
    if (/^BV/i.test(parsed.videoId)) {
      return `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(parsed.videoId)}&autoplay=0`;
    }
    const aid = parsed.videoId.replace(/^av/i, '');
    if (/^\d+$/.test(aid)) {
      return `https://player.bilibili.com/player.html?aid=${encodeURIComponent(aid)}&autoplay=0`;
    }
  }
  return null;
}

function isPdfAsset(asset: ServerMediaAsset): boolean {
  const mime = (asset.mimeType || '').toLowerCase();
  if (mime.includes('pdf')) return true;
  return /\.pdf$/i.test(asset.originalFilename || '');
}

function isVideoAsset(asset: ServerMediaAsset): boolean {
  if (asset.mediaType === 'video') return true;
  const mime = (asset.mimeType || '').toLowerCase();
  if (mime.startsWith('video/')) return true;
  return /\.(mp4|webm|mov)$/i.test(asset.originalFilename || '');
}

export function MediaPreviewModal({
  asset,
  assets,
  onSelect,
  onClose,
  onNotify,
}: {
  asset: ServerMediaAsset | null;
  assets: ServerMediaAsset[];
  onSelect: (next: ServerMediaAsset) => void;
  onClose: () => void;
  onNotify?: (message: string, tone?: 'neutral' | 'success' | 'warning' | 'error') => void;
}) {
  const { lang, t } = useI18n();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [blobLoading, setBlobLoading] = useState(false);
  const [blobError, setBlobError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const currentIndex = useMemo(() => {
    if (!asset) return -1;
    return assets.findIndex((item) => item.id === asset.id);
  }, [asset, assets]);

  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < assets.length - 1;

  const isExternal = Boolean(asset?.externalUrl && asset?.externalProvider);
  const isStoredDeleted = Boolean(asset?.storageDeletedAt);
  const isPdf = Boolean(asset && !isExternal && isPdfAsset(asset));
  const isStoredVideo = Boolean(asset && !isExternal && isVideoAsset(asset));
  const isImage = Boolean(asset && !isExternal && !isPdf && !isStoredVideo);
  const externalEmbedUrl = useMemo(
    () => (isExternal ? buildExternalEmbedUrl(asset?.externalUrl) : null),
    [asset?.externalUrl, isExternal]
  );

  const isServerBacked = Boolean(asset && !isExternal && asset.id.startsWith('med_'));
  const fileEndpoint = useMemo(
    () => (asset && isServerBacked ? `/api/media/${encodeURIComponent(asset.id)}/file` : null),
    [asset, isServerBacked]
  );

  // Keyboard navigation (Escape, ArrowLeft, ArrowRight)
  useEffect(() => {
    if (!asset) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        e.preventDefault();
        onSelect(assets[currentIndex - 1]);
      } else if (e.key === 'ArrowRight' && hasNext) {
        e.preventDefault();
        onSelect(assets[currentIndex + 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [asset, assets, currentIndex, hasNext, hasPrev, onClose, onSelect]);

  // Fetch authenticated blob URL for stored video and PDF previews
  useEffect(() => {
    if (!asset || !fileEndpoint || (!isStoredVideo && !isPdf) || isStoredDeleted) {
      setBlobUrl(null);
      setBlobLoading(false);
      setBlobError(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();

    setBlobUrl(null);
    setBlobLoading(true);
    setBlobError(null);

    const headers = new Headers({ 'X-Requested-With': 'PostRouter' });
    const token = getSessionToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    fetch(fileEndpoint, {
      method: 'GET',
      credentials: 'include',
      headers,
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const rawBlob = await res.blob();
        if (!rawBlob.size) {
          throw new Error('Empty file');
        }
        const normalizedBlob =
          isPdf && !rawBlob.type.includes('pdf')
            ? new Blob([rawBlob], { type: 'application/pdf' })
            : rawBlob;
        objectUrl = URL.createObjectURL(normalizedBlob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setBlobUrl(objectUrl);
        setBlobLoading(false);
      })
      .catch((err) => {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setBlobError(isPdf ? t.media.pdfLoadError : t.media.videoLoadError);
        setBlobLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [asset, fileEndpoint, isPdf, isStoredDeleted, isStoredVideo, t.media.pdfLoadError, t.media.videoLoadError]);

  if (!asset) return null;

  const durationText = formatVideoDuration(asset.durationSec);
  const providerLabel =
    asset.externalProvider === 'youtube'
      ? 'YouTube'
      : asset.externalProvider === 'bilibili'
        ? 'Bilibili'
        : null;

  const handleDownload = async () => {
    if (!fileEndpoint || downloading) return;
    setDownloading(true);
    try {
      const headers = new Headers({ 'X-Requested-With': 'PostRouter' });
      const token = getSessionToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      const res = await fetch(fileEndpoint, {
        method: 'GET',
        credentials: 'include',
        headers,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = asset.originalFilename || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      onNotify?.(
        lang === 'zh' ? '下载失败，请稍后重试。' : 'Download failed. Please try again.',
        'error'
      );
    } finally {
      setDownloading(false);
    }
  };

  const metaParts: string[] = [];
  if (isExternal && providerLabel) {
    metaParts.push(`${t.media.externalBadge} · ${providerLabel}`);
  } else {
    metaParts.push(asset.mediaType.toUpperCase());
    metaParts.push(formatBytes(asset.byteSize));
  }
  if (asset.width && asset.height) {
    metaParts.push(`${asset.width}×${asset.height}`);
  }
  if (durationText) {
    metaParts.push(durationText);
  }
  metaParts.push(
    asset.deletedAt
      ? `${t.media.deleted} ${formatDateShort(asset.deletedAt)}`
      : `${t.media.added} ${formatDateShort(asset.createdAt)}`
  );

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${t.media.preview}: ${asset.originalFilename}`}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#09090B]/80 p-3 sm:p-6 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#27272A] bg-white shadow-2xl dark:bg-[#121215]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E6E4E0] px-4 py-3 sm:px-5 dark:border-[#27272A]">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {asset.originalFilename}
            </h2>
            <p className="mt-0.5 truncate font-mono text-[12px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
              {metaParts.join(' · ')}
              {assets.length > 1 && currentIndex >= 0 ? ` · ${currentIndex + 1} / ${assets.length}` : ''}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isExternal && asset.externalUrl ? (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    await copyToClipboard(asset.externalUrl!);
                    onNotify?.(t.media.linkCopied, 'success');
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#3F3F46] hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t.media.copyLink}</span>
                </button>
                <a
                  href={asset.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#3F3F46] hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t.media.openVideo}</span>
                </a>
              </>
            ) : (
              fileEndpoint &&
              !isStoredDeleted && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#3F3F46] hover:bg-[#FAF9F7] cursor-pointer disabled:opacity-50 dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
                >
                  {downloading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">{t.media.download}</span>
                </button>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t.media.closePreview}
              title={t.media.closePreview}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F0EEEA] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#FAFAFA]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Preview Stage */}
        <div className="relative flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-[#F4F3F1] p-3 sm:p-5 dark:bg-[#0C0C0E]">
          {hasPrev && (
            <button
              type="button"
              onClick={() => onSelect(assets[currentIndex - 1])}
              aria-label={t.media.previous}
              title={t.media.previous}
              className="absolute left-3 top-1/2 z-10 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D8D5CF]/80 bg-white/90 text-[#18181B] shadow-md backdrop-blur-xs transition-colors hover:bg-white cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B]/90 dark:text-[#FAFAFA] dark:hover:bg-[#27272A]"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          {hasNext && (
            <button
              type="button"
              onClick={() => onSelect(assets[currentIndex + 1])}
              aria-label={t.media.next}
              title={t.media.next}
              className="absolute right-3 top-1/2 z-10 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D8D5CF]/80 bg-white/90 text-[#18181B] shadow-md backdrop-blur-xs transition-colors hover:bg-white cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B]/90 dark:text-[#FAFAFA] dark:hover:bg-[#27272A]"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}

          {isExternal ? (
            externalEmbedUrl ? (
              <div className="aspect-video w-full max-w-4xl overflow-hidden rounded-lg bg-black shadow-lg">
                <iframe
                  src={externalEmbedUrl}
                  title={asset.originalFilename}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="h-full w-full border-0"
                />
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-center text-[#52525B] dark:text-[#A1A1AA]">
                <Video className="h-10 w-10 opacity-70" />
                <p className="text-sm">{t.media.previewUnavailable}</p>
                {asset.externalUrl && (
                  <a
                    href={asset.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#C94B26] px-4 py-2 text-xs font-medium text-white hover:bg-[#B03E1E]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t.media.openVideo}
                  </a>
                )}
              </div>
            )
          ) : isStoredDeleted ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-[#52525B] dark:text-[#A1A1AA]">
              <FileText className="h-10 w-10 opacity-70" />
              <p className="text-sm">{t.media.previewUnavailable}</p>
            </div>
          ) : isImage ? (
            <SafeImage
              src={asset.previewUrl || fileEndpoint}
              alt={asset.originalFilename}
              fallbackLabel={`${asset.mediaType.toUpperCase()} · ${formatBytes(asset.byteSize)}`}
              className="max-h-[74vh] w-auto max-w-full rounded-lg object-contain shadow-sm"
            />
          ) : blobLoading ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              <Loader2 className="h-6 w-6 animate-spin text-[#C94B26] dark:text-[#F07C56]" />
              <span>{t.login.submitting}</span>
            </div>
          ) : blobError || !blobUrl ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center text-[#52525B] dark:text-[#A1A1AA]">
              {isStoredVideo ? <Video className="h-10 w-10 opacity-70" /> : <FileText className="h-10 w-10 opacity-70" />}
              <p className="text-sm">{blobError || t.media.previewUnavailable}</p>
              {fileEndpoint && (
                <button
                  type="button"
                  onClick={() => void handleDownload()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C94B26] px-4 py-2 text-xs font-medium text-white hover:bg-[#B03E1E] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.media.download}
                </button>
              )}
            </div>
          ) : isStoredVideo ? (
            <video
              key={blobUrl}
              src={blobUrl}
              controls
              playsInline
              className="max-h-[74vh] w-auto max-w-full rounded-lg bg-black shadow-lg"
            />
          ) : isPdf ? (
            <iframe
              key={blobUrl}
              src={blobUrl}
              title={asset.originalFilename}
              className={cn(
                'h-[72vh] w-full rounded-lg border border-[#E6E4E0] bg-white shadow-sm dark:border-[#27272A]'
              )}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-[#52525B] dark:text-[#A1A1AA]">
              <FileText className="h-10 w-10 opacity-70" />
              <p className="text-sm">{t.media.previewUnavailable}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document === 'undefined' ? null : createPortal(modal, document.body);
}
