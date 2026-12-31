/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { AuthProvider, useAuth } from './lib/auth';
import { attemptStaleChunkReload, isStaleChunkError } from './lib/chunkRecovery';
import { I18nProvider, useI18n } from './lib/i18n';
import { clearWorkspaceCaches, WorkspaceProvider } from './lib/workspaceStore';
import { router } from './router';
import { BrandMark } from './components/BrandMark';

class RootErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    if (isStaleChunkError(error) && attemptStaleChunkReload()) {
      return;
    }
    console.error('[PostRouter] Root render error:', error, errorInfo);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return <RootErrorFallback onReset={() => this.setState({ hasError: false })} />;
  }
}

function RootErrorFallback({ onReset }: { onReset: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F3F1] px-4 text-[#18181B] dark:bg-[#0C0C0E] dark:text-[#F4F4F5]">
      <div className="w-full max-w-sm rounded-xl border border-[#E6E4E0] bg-white p-6 text-center shadow-xs dark:border-[#27272A] dark:bg-[#121215]">
        <div className="mx-auto flex h-10 w-10 items-center justify-center">
          <BrandMark className="h-8 w-8" />
        </div>
        <h1 className="mt-3 font-display text-base font-semibold">
          {t.login.routeErrorTitle}
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
          {t.login.routeErrorDesc}
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              clearWorkspaceCaches();
              window.location.reload();
            }}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-[#C94B26] px-4 text-xs font-medium text-white transition-colors hover:bg-[#B03E1E] cursor-pointer dark:bg-[#D95833] dark:hover:bg-[#C94B26]"
          >
            {t.login.reloadPage}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-9 items-center justify-center rounded-lg border border-[#D8D5CF] bg-white px-4 text-xs font-medium text-[#3F3F46] transition-colors hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
          >
            {t.login.retrySession}
          </button>
        </div>
      </div>
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 15 * 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

function AuthGate() {
  const { loading, sessionError, refreshSession } = useAuth();
  const { t } = useI18n();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F3F1] text-[#52525B] dark:bg-[#0C0C0E] dark:text-[#A1A1AA]">
        <div className="flex items-center gap-2.5 text-sm">
          <BrandMark className="h-6 w-6" />
          <span>{t.login.loadingSession}</span>
        </div>
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F3F1] px-4 text-[#18181B] dark:bg-[#0C0C0E] dark:text-[#F4F4F5]">
        <div className="w-full max-w-sm rounded-xl border border-[#E6E4E0] bg-white p-6 text-center shadow-xs dark:border-[#27272A] dark:bg-[#121215]">
          <div className="mx-auto flex h-10 w-10 items-center justify-center">
            <BrandMark className="h-8 w-8" />
          </div>
          <h1 className="mt-3 font-display text-base font-semibold">
            {t.login.sessionErrorTitle}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t.login.sessionErrorDesc}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="inline-flex h-9 items-center justify-center rounded-lg bg-[#C94B26] px-4 text-xs font-medium text-white transition-colors hover:bg-[#B03E1E] cursor-pointer dark:bg-[#D95833] dark:hover:bg-[#C94B26]"
            >
              {t.login.retrySession}
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-[#D8D5CF] bg-white px-4 text-xs font-medium text-[#3F3F46] transition-colors hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
            >
              {t.login.reloadPage}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <RouterProvider router={router} />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RootErrorBoundary>
          <AuthProvider>
            <WorkspaceProvider>
              <AuthGate />
            </WorkspaceProvider>
          </AuthProvider>
        </RootErrorBoundary>
      </I18nProvider>
    </QueryClientProvider>
  );
}
