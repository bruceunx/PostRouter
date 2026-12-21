import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, Languages } from 'lucide-react';
import { useI18n } from '@/src/lib/i18n';
import { BrandLogo } from '@/src/components/BrandMark';
import { Button, Surface } from '@/src/components/ui';

export function LoginPage() {
  const navigate = useNavigate();
  const { lang, toggleLang, t } = useI18n();

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] px-4 py-12 text-[#101828] dark:bg-[#0B0F17] dark:text-[#F1F5F9]">
      <Surface className="w-full max-w-sm p-6 sm:p-7">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div>
            <BrandLogo iconClassName="h-8 w-8" className="gap-2.5" />
            <p className="mt-1.5 text-sm text-[#475467] dark:text-[#94A3B8]">
              {t.login.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E4E7EC] px-2.5 py-1 text-xs font-medium text-[#475467] hover:bg-[#F2F4F7] cursor-pointer shrink-0 dark:border-[#334155] dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
          >
            <Languages className="h-3.5 w-3.5" />
            {lang === 'en' ? '中文' : 'EN'}
          </button>
        </div>

        <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3.5 text-xs leading-relaxed text-[#475467] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
          {t.login.notice}
        </div>

        <Button
          variant="primary"
          className="mt-5 w-full"
          onClick={() => navigate({ to: '/dashboard' })}
        >
          {t.login.cta}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </Surface>
    </div>
  );
}
