import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, X } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { getSessionToken } from '@/src/lib/auth';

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
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/40 dark:focus-visible:ring-[#60A5FA]/50',
        size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[32px]' : 'px-4 py-2 text-sm min-h-[38px]',
        variant === 'primary' &&
          'bg-[#1D4ED8] text-white hover:bg-[#1E40AF] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8]',
        variant === 'secondary' &&
          'bg-white text-[#101828] border border-[#D0D5DD] hover:bg-[#F9FAFB] dark:bg-[#111827] dark:text-[#F1F5F9] dark:border-[#334155] dark:hover:bg-[#1E293B]',
        variant === 'ghost' &&
          'text-[#475467] hover:text-[#101828] hover:bg-[#F2F4F7] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9] dark:hover:bg-[#1E293B]',
        variant === 'danger' &&
          'bg-white text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEF2F2] dark:bg-[#111827] dark:text-[#F87171] dark:border-[#7F1D1D] dark:hover:bg-[#450A0A]/40',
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
        'w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828] placeholder:text-[#98A2B3] transition-colors focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:placeholder:text-[#64748B] dark:focus:border-[#60A5FA] dark:focus:ring-[#60A5FA]/20',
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
        'w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2.5 text-sm leading-relaxed text-[#101828] placeholder:text-[#98A2B3] transition-colors focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:placeholder:text-[#64748B] dark:focus:border-[#60A5FA] dark:focus:ring-[#60A5FA]/20',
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
        'rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828] transition-colors focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15 dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9] dark:focus:border-[#60A5FA]',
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
        'rounded-xl border border-[#E4E7EC] bg-white dark:border-[#1E293B] dark:bg-[#111827]',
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
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [blobSrc, setBlobSrc] = useState<string | null>(null);

  const needsAuthFetch = isProtectedMediaApiUrl(src);

  useEffect(() => {
    setFailedSrc(null);
    if (!src || !needsAuthFetch) {
      setBlobSrc(null);
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;
    let active = true;
    setBlobSrc(null);

    const headers = new Headers();
    headers.set('X-Requested-With', 'PostRouter');
    const token = getSessionToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    fetch(src, {
      method: 'GET',
      credentials: 'include',
      headers,
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (
          contentType.includes('application/json') ||
          contentType.includes('text/html') ||
          contentType.includes('text/plain')
        ) {
          throw new Error(`Unexpected content-type: ${contentType}`);
        }
        const blob = await res.blob();
        if (!blob.size) {
          throw new Error('Empty image body');
        }
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setBlobSrc(objectUrl);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        console.warn('[PostRouter] Failed to load media image:', src, err instanceof Error ? err.message : String(err));
        setFailedSrc(src);
      });

    return () => {
      active = false;
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src, needsAuthFetch]);

  if (needsAuthFetch && !blobSrc && failedSrc !== src) {
    return (
      <div
        className={cn(
          'animate-pulse bg-gradient-to-br from-[#F1F5F9] to-[#E2E8F0] dark:from-[#1E293B] dark:to-[#0F172A]',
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
          'flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#F1F5F9] to-[#E2E8F0] text-[#64748B] dark:from-[#1E293B] dark:to-[#0F172A] dark:text-[#94A3B8]',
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-[2px]"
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
          'max-h-[90vh] w-full overflow-y-auto rounded-xl border border-[#E4E7EC] bg-white p-6 shadow-xl dark:border-[#334155] dark:bg-[#111827]',
          wide ? 'max-w-3xl' : 'max-w-lg'
        )}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-4 border-b border-[#E4E7EC] pb-4 dark:border-[#1E293B]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm text-[#475467] dark:text-[#94A3B8]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[#667085] hover:bg-[#F2F4F7] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9] cursor-pointer"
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
          className="font-display text-2xl font-semibold tracking-tight text-[#101828] dark:text-[#F8FAFC]"
          style={{ textWrap: 'balance' }}
        >
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-[#475467] dark:text-[#94A3B8] max-w-2xl">{description}</p>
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
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D0D5DD] px-6 py-12 text-center dark:border-[#334155]">
      <h3 className="font-display text-base font-semibold text-[#101828] dark:text-[#F1F5F9]">
        {title}
      </h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#667085] dark:text-[#94A3B8]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
