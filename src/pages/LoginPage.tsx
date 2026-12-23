import { useState, type FormEvent } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowRight, Languages } from 'lucide-react';
import { useAuth } from '@/src/lib/auth';
import { useI18n } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';
import { BrandLogo } from '@/src/components/BrandMark';
import { Button, Input, Surface } from '@/src/components/ui';

type AuthTab = 'signin' | 'signup';

export function LoginPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: '/login' });
  const { signIn, signUp, signInDemo, demoEnabled, signupEnabled, demoEmail } = useAuth();
  const { lang, toggleLang, t } = useI18n();

  const [tab, setTab] = useState<AuthTab>('signin');
  const effectiveTab: AuthTab = signupEnabled ? tab : 'signin';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const navigateAfterLogin = () => {
    const target =
      search.redirect && search.redirect.startsWith('/') && !search.redirect.startsWith('//')
        ? search.redirect
        : '/dashboard';
    navigate({ to: target, replace: true });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result =
        effectiveTab === 'signin'
          ? await signIn(email, password)
          : await signUp(name, email, password);
      if (!result.ok) {
        setError(result.error || 'Authentication failed.');
        return;
      }
      navigateAfterLogin();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      const result = await signInDemo();
      if (!result.ok) {
        setError(result.error || 'Demo login failed.');
        return;
      }
      navigateAfterLogin();
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] px-4 py-12 text-[#101828] dark:bg-[#0B0F17] dark:text-[#F1F5F9]">
      <Surface className="w-full max-w-sm p-6 sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-3">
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

        {signupEnabled && (
          <div className="mb-5 grid grid-cols-2 gap-0.5 rounded-lg bg-[#F2F4F7] p-0.5 dark:bg-[#1E293B]">
            {(['signin', 'signup'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setTab(mode);
                  setError(null);
                }}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  effectiveTab === mode
                    ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#667085] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                )}
              >
                {mode === 'signin' ? t.login.tabSignIn : t.login.tabSignUp}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {effectiveTab === 'signup' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.login.nameLabel}
              </label>
              <Input
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t.login.namePlaceholder}
                required
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.login.emailLabel}
            </label>
            <Input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t.login.emailPlaceholder}
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.login.passwordLabel}
            </label>
            <Input
              type="password"
              autoComplete={effectiveTab === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t.login.passwordPlaceholder}
              minLength={8}
              required
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
            >
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={submitting || demoLoading}
          >
            {submitting
              ? t.login.submitting
              : effectiveTab === 'signin'
                ? t.login.signInCta
                : t.login.signUpCta}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>

        {demoEnabled && (
          <div className="mt-5 space-y-2.5">
            <div className="flex items-center gap-3 text-xs text-[#667085] dark:text-[#64748B]">
              <span className="h-px flex-1 bg-[#E4E7EC] dark:bg-[#1E293B]" />
              <span>{t.login.orDivider}</span>
              <span className="h-px flex-1 bg-[#E4E7EC] dark:bg-[#1E293B]" />
            </div>

            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={handleDemoLogin}
              disabled={submitting || demoLoading}
            >
              {demoLoading ? t.login.submitting : t.login.demoCta}
            </Button>

            {demoEmail && (
              <p className="text-center text-xs text-[#667085] dark:text-[#64748B]">
                {demoEmail} · {t.login.demoHint}
              </p>
            )}
          </div>
        )}
      </Surface>
    </div>
  );
}
