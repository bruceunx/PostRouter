import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, X } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { getSessionToken, onSignOut } from '@/src/lib/auth';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C94B26]/40 dark:focus-visible:ring-[#F07C56]/50',
        size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[32px]' : 'px-4 py-2 text-sm min-h-[38px]',
        variant === 'primary' &&
          'bg-[#C94B26] text-white hover:bg-[#B03E1E] dark:bg-[#C94B26] dark:hover:bg-[#B03E1E]',
        variant === 'secondary' &&
          'bg-white text-[#18181B] border border-[#D8D5CF] hover:bg-[#FAF9F7] dark:bg-[#161619] dark:text-[#F4F4F5] dark:border-[#3F3F46] dark:hover:bg-[#27272A]',
        variant === 'ghost' &&
          'text-[#52525B] hover:text-[#18181B] hover:bg-[#F0EEEA] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5] dark:hover:bg-[#27272A]',
        variant === 'danger' &&
          'bg-white text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEF2F2] dark:bg-[#161619] dark:text-[#F87171] dark:border-[#7F1D1D] dark:hover:bg-[#450A0A]/40',
        className
      )}
      {...props}
    />
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full rounded-lg border border-[#D8D5CF] bg-white px-3 py-2 text-sm text-[#18181B] placeholder:text-[#A1A1AA] transition-colors focus:border-[#C94B26] focus:outline-none focus:ring-2 focus:ring-[#C94B26]/15 dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#F4F4F5] dark:placeholder:text-[#71717A] dark:focus:border-[#F07C56] dark:focus:ring-[#F07C56]/20',
        className
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-lg border border-[#D8D5CF] bg-white px-3 py-2.5 text-sm leading-relaxed text-[#18181B] placeholder:text-[#A1A1AA] transition-colors focus:border-[#C94B26] focus:outline-none focus:ring-2 focus:ring-[#C94B26]/15 dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#F4F4F5] dark:placeholder:text-[#71717A] dark:focus:border-[#F07C56] dark:focus:ring-[#F07C56]/20',
        className
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'rounded-lg border border-[#D8D5CF] bg-white px-3 py-2 text-sm text-[#18181B] transition-colors focus:border-[#C94B26] focus:outline-none focus:ring-2 focus:ring-[#C94B26]/15 dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#F4F4F5] dark:focus:border-[#F07C56]',
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Surface({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[#E6E4E0] bg-white dark:border-[#27272A] dark:bg-[#161619]',
        className
      )}
    >
      {children}
    </div>
  );
}

function isProtectedMediaApiUrl(raw?: string | null): boolean {
  if (!raw) return false;
  if (raw.startsWith('/api/media/')) return true;
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(raw, window.location.origin);
    return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/media/');
  } catch {
    return false;
  }
}

const MEDIA_CACHE_NAME = 'postrouter-media-v1';
const MAX_MEDIA_CACHE_ENTRIES = 150;
const MAX_PERSISTED_IMAGE_BYTES = 5 * 1024 * 1024;
const mediaBlobUrlCache = new Map<string, string>();
const mediaBlobInFlight = new Map<string, Promise<string>>();

function getCachedMediaUrl(src: string): string | null {
  const existing = mediaBlobUrlCache.get(src);
  if (!existing) return null;
  // Refresh LRU position
  mediaBlobUrlCache.delete(src);
  mediaBlobUrlCache.set(src, existing);
  return existing;
}

function setCachedMediaUrl(src: string, objectUrl: string): void {
  const prev = mediaBlobUrlCache.get(src);
  if (prev && prev !== objectUrl) {
    URL.revokeObjectURL(prev);
  }
  mediaBlobUrlCache.delete(src);
  mediaBlobUrlCache.set(src, objectUrl);
  while (mediaBlobUrlCache.size > MAX_MEDIA_CACHE_ENTRIES) {
    const oldestKey = mediaBlobUrlCache.keys().next().value;
    if (oldestKey == null) break;
    const oldestUrl = mediaBlobUrlCache.get(oldestKey);
    mediaBlobUrlCache.delete(oldestKey);
    if (oldestUrl) URL.revokeObjectURL(oldestUrl);
  }
}

export function clearProtectedMediaCache(): void {
  for (const url of mediaBlobUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  mediaBlobUrlCache.clear();
  mediaBlobInFlight.clear();
  if (typeof caches !== 'undefined') {
    void caches.delete(MEDIA_CACHE_NAME).catch(() => {});
  }
}

onSignOut(clearProtectedMediaCache);

function isValidImageResponse(res: Response): boolean {
  if (!res.ok) return false;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (
    contentType.includes('application/json') ||
    contentType.includes('text/html') ||
    contentType.includes('text/plain')
  ) {
    return false;
  }
  return true;
}

function loadProtectedMediaObjectUrl(src: string): Promise<string> {
  const memHit = getCachedMediaUrl(src);
  if (memHit) return Promise.resolve(memHit);

  const pending = mediaBlobInFlight.get(src);
  if (pending) return pending;

  const task = (async () => {
    const canUseCacheApi = typeof caches !== 'undefined';
    let cache: Cache | null = null;
    if (canUseCacheApi) {
      try {
        cache = await caches.open(MEDIA_CACHE_NAME);
        const cached = await cache.match(src);
        if (cached && isValidImageResponse(cached)) {
          const blob = await cached.blob();
          if (blob.size > 0) {
            const url = URL.createObjectURL(blob);
            setCachedMediaUrl(src, url);
            return url;
          }
        }
      } catch {
        cache = null;
      }
    }

    const headers = new Headers();
    headers.set('X-Requested-With', 'PostRouter');
    const token = getSessionToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(src, {
      method: 'GET',
      credentials: 'include',
      cache: 'force-cache',
      headers,
    });
    if (res.status === 401) {
      clearProtectedMediaCache();
      throw new Error('HTTP 401');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (!isValidImageResponse(res)) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      throw new Error(`Unexpected content-type: ${contentType}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const contentLengthHeader = Number(res.headers.get('content-length') || '0');
    const cacheableResponse =
      cache &&
      res.status === 200 &&
      contentType.startsWith('image/') &&
      (!Number.isFinite(contentLengthHeader) || contentLengthHeader <= MAX_PERSISTED_IMAGE_BYTES)
        ? res.clone()
        : null;

    const blob = await res.blob();
    if (!blob.size) {
      throw new Error('Empty image body');
    }
    if (cache && cacheableResponse && blob.size <= MAX_PERSISTED_IMAGE_BYTES) {
      void cache.put(src, cacheableResponse).catch(() => {});
    }
    const objectUrl = URL.createObjectURL(blob);
    setCachedMediaUrl(src, objectUrl);
    return objectUrl;
  })().finally(() => {
    mediaBlobInFlight.delete(src);
  });

  mediaBlobInFlight.set(src, task);
  return task;
}

export function SafeImage({
  src,
  alt,
  className,
  fallbackLabel,
  fallbackSrc,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  fallbackSrc?: string;
}) {
  const needsAuthFetch = isProtectedMediaApiUrl(src);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [blobSrc, setBlobSrc] = useState<string | null>(() =>
    src && needsAuthFetch ? getCachedMediaUrl(src) : null
  );

  useEffect(() => {
    setFailedSrc(null);
    if (!src || !needsAuthFetch) {
      setBlobSrc(null);
      return;
    }

    const memHit = getCachedMediaUrl(src);
    if (memHit) {
      setBlobSrc(memHit);
      return;
    }

    let active = true;
    setBlobSrc(null);

    loadProtectedMediaObjectUrl(src)
      .then((objectUrl) => {
        if (!active) return;
        setBlobSrc(objectUrl);
      })
      .catch((err) => {
        if (!active) return;
        console.warn('[PostRouter] Failed to load media image:', src, err instanceof Error ? err.message : String(err));
        setFailedSrc(src);
      });

    return () => {
      active = false;
    };
  }, [src, needsAuthFetch]);

  if (needsAuthFetch && !blobSrc && failedSrc !== src) {
    return (
      <div
        className={cn(
          'animate-pulse bg-gradient-to-br from-[#F4F4F5] to-[#E4E4E7] dark:from-[#27272A] dark:to-[#121215]',
          className
        )}
        aria-busy="true"
      />
    );
  }

  const resolvedPrimary = needsAuthFetch ? blobSrc : src;
  const effectiveSrc = !src || failedSrc === src || !resolvedPrimary ? fallbackSrc || null : resolvedPrimary;

  if (!effectiveSrc) {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#F4F4F5] to-[#E4E4E7] text-[#71717A] dark:from-[#27272A] dark:to-[#121215] dark:text-[#A1A1AA]',
          className
        )}
      >
        <ImageIcon className="h-5 w-5 opacity-70" />
        {fallbackLabel && <span className="text-xs px-2 truncate max-w-full">{fallbackLabel}</span>}
      </div>
    );
  }
  return (
    <img
      src={effectiveSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy={needsAuthFetch ? undefined : 'no-referrer'}
      onError={() => {
        if (src && effectiveSrc !== fallbackSrc) {
          setFailedSrc(src);
        }
      }}
      className={cn('object-cover', className)}
    />
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide,
  closeOnBackdropClick = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
  closeOnBackdropClick?: boolean;
}) {
  const backdropMouseDownRef = useRef(false);

  useEffect(() => {
    if (!open) {
      backdropMouseDownRef.current = false;
    }
  }, [open]);

  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121215]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const shouldClose =
          closeOnBackdropClick &&
          backdropMouseDownRef.current &&
          e.target === e.currentTarget;
        backdropMouseDownRef.current = false;
        if (shouldClose) {
          onClose();
        }
      }}
    >
      <div
        className={cn(
          'max-h-[90vh] w-full overflow-y-auto rounded-xl border border-[#E6E4E0] bg-white p-6 shadow-xl dark:border-[#3F3F46] dark:bg-[#161619]',
          wide ? 'max-w-3xl' : 'max-w-lg'
        )}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-4 border-b border-[#E6E4E0] pb-4 dark:border-[#27272A]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm text-[#52525B] dark:text-[#A1A1AA]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1
          className="font-display text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#FAFAFA]"
          style={{ textWrap: 'balance' }}
        >
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-2xl">{description}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D8D5CF] px-6 py-12 text-center dark:border-[#3F3F46]">
      <h3 className="font-display text-base font-semibold text-[#18181B] dark:text-[#F4F4F5]">
        {title}
      </h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#71717A] dark:text-[#A1A1AA]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function LoadingSkeleton({
  variant = 'cards',
  count = 6,
}: {
  variant?: 'cards' | 'table' | 'detail';
  count?: number;
}) {
  if (variant === 'detail') {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true" aria-live="polite">
        <div className="h-7 w-56 rounded-lg bg-[#E6E4E0]/70 dark:bg-[#27272A]" />
        <div className="h-4 w-80 max-w-full rounded bg-[#E6E4E0]/60 dark:bg-[#27272A]/80" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-[#E6E4E0] bg-white p-5 dark:border-[#27272A] dark:bg-[#161619]"
            >
              <div className="h-3.5 w-24 rounded bg-[#E6E4E0]/70 dark:bg-[#27272A]" />
              <div className="mt-4 h-7 w-20 rounded bg-[#E6E4E0]/70 dark:bg-[#27272A]" />
            </div>
          ))}
        </div>
        <div className="h-64 rounded-xl border border-[#E6E4E0] bg-white p-5 dark:border-[#27272A] dark:bg-[#161619]" />
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <Surface className="overflow-hidden">
        <div className="divide-y divide-[#E6E4E0] animate-pulse dark:divide-[#27272A]" aria-busy="true" aria-live="polite">
          {Array.from({ length: count }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3.5">
              <div className="h-4 w-4 rounded bg-[#E6E4E0]/70 dark:bg-[#27272A]" />
              <div className="h-4 flex-1 max-w-sm rounded bg-[#E6E4E0]/70 dark:bg-[#27272A]" />
              <div className="hidden h-4 w-24 rounded bg-[#E6E4E0]/60 sm:block dark:bg-[#27272A]/80" />
              <div className="hidden h-4 w-20 rounded bg-[#E6E4E0]/60 md:block dark:bg-[#27272A]/80" />
            </div>
          ))}
        </div>
      </Surface>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 animate-pulse" aria-busy="true" aria-live="polite">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="rounded-xl border border-[#E6E4E0] bg-white p-5 dark:border-[#27272A] dark:bg-[#161619]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="h-5 w-40 rounded bg-[#E6E4E0]/80 dark:bg-[#27272A]" />
            <div className="h-5 w-16 rounded-md bg-[#E6E4E0]/60 dark:bg-[#27272A]/80" />
          </div>
          <div className="mt-3 h-3.5 w-full rounded bg-[#E6E4E0]/60 dark:bg-[#27272A]/80" />
          <div className="mt-2 h-3.5 w-2/3 rounded bg-[#E6E4E0]/60 dark:bg-[#27272A]/80" />
          <div className="mt-5 h-2 w-full rounded-full bg-[#F0EEEA] dark:bg-[#27272A]" />
          <div className="mt-4 flex items-center gap-3 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <div className="h-3.5 w-10 rounded bg-[#E6E4E0]/60 dark:bg-[#27272A]/80" />
            <div className="h-3.5 w-10 rounded bg-[#E6E4E0]/60 dark:bg-[#27272A]/80" />
            <div className="h-3.5 w-10 rounded bg-[#E6E4E0]/60 dark:bg-[#27272A]/80" />
          </div>
        </div>
      ))}
    </div>
  );
}
