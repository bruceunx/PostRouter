import { cn } from '@/src/lib/utils';

interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn('h-7 w-7 shrink-0', className)}
    >
      <rect width="32" height="32" rx="8" className="fill-[#1D4ED8] dark:fill-[#2563EB]" />
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="7.5"
        stroke="#FFFFFF"
        strokeOpacity="0.16"
      />
      <rect x="6.8" y="13.6" width="4.8" height="4.8" rx="1.4" fill="#FFFFFF" />
      <path
        d="M11.6 16C15.4 16 15.4 10 19.7 10H23.9"
        stroke="#FFFFFF"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21.3 7.4L24.1 10L21.3 12.6"
        stroke="#FFFFFF"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11.6 16C15.4 16 15.4 22 19.7 22H23.9"
        stroke="#FFFFFF"
        strokeOpacity="0.8"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21.3 19.4L24.1 22L21.3 24.6"
        stroke="#FFFFFF"
        strokeOpacity="0.8"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandLogo({
  className,
  iconClassName,
}: {
  className?: string;
  iconClassName?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 whitespace-nowrap shrink-0', className)}>
      <BrandMark className={iconClassName} />
      <span className="font-display text-lg font-bold tracking-tight text-[#101828] dark:text-[#F8FAFC]">
        PostRouter
      </span>
    </span>
  );
}
