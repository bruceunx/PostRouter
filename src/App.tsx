/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { AuthProvider, useAuth } from './lib/auth';
import { I18nProvider, useI18n } from './lib/i18n';
import { WorkspaceProvider } from './lib/workspaceStore';
import { router } from './router';
import { BrandMark } from './components/BrandMark';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

function AuthGate() {
  const { loading } = useAuth();
  const { t } = useI18n();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] text-[#475467] dark:bg-[#0B0F17] dark:text-[#94A3B8]">
        <div className="flex items-center gap-2.5 text-sm">
          <BrandMark className="h-6 w-6" />
          <span>{t.login.loadingSession}</span>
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
        <AuthProvider>
          <WorkspaceProvider>
            <AuthGate />
          </WorkspaceProvider>
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
