import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Bookmark,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  FileText,
  FolderKanban,
  FolderOpen,
  Globe2,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Newspaper,
  Plus,
  Puzzle,
  Rss,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { AVATAR_ASSET } from '@/src/lib/seedData';
import { listAnalyticsSites } from '@/src/lib/analyticsApi';
import { useAuth } from '@/src/lib/auth';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn } from '@/src/lib/utils';
import { BrandLogo } from './BrandMark';
import { TodayTasksNotification } from './TodayTasksNotification';
import { Button, clearProtectedMediaCache, SafeImage } from './ui';

interface NavItem {
  to: string;
  labelKey: 'overview' | 'projects' | 'posts' | 'feeds' | 'materials' | 'calendar' | 'tasks' | 'feed' | 'media' | 'analytics' | 'platforms' | 'extension' | 'settings';
  icon: typeof LayoutDashboard;
  group: 'workspace' | 'distribution' | 'system';
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', labelKey: 'overview', icon: LayoutDashboard, group: 'workspace' },
  { to: '/projects', labelKey: 'projects', icon: FolderKanban, group: 'workspace' },
  { to: '/posts', labelKey: 'posts', icon: FileText, group: 'workspace' },
  { to: '/feeds', labelKey: 'feeds', icon: Newspaper, group: 'workspace' },
  { to: '/materials', labelKey: 'materials', icon: Bookmark, group: 'workspace' },
  { to: '/calendar', labelKey: 'calendar', icon: CalendarDays, group: 'workspace' },
  { to: '/tasks', labelKey: 'tasks', icon: CheckSquare, group: 'workspace' },
  { to: '/feed', labelKey: 'feed', icon: Rss, group: 'distribution' },
  { to: '/analytics', labelKey: 'analytics', icon: BarChart3, group: 'distribution' },
  { to: '/media', labelKey: 'media', icon: FolderOpen, group: 'distribution' },
  { to: '/platforms', labelKey: 'platforms', icon: Globe2, group: 'distribution' },
  { to: '/extension', labelKey: 'extension', icon: Puzzle, group: 'system', adminOnly: true },
  { to: '/settings', labelKey: 'settings', icon: Settings, group: 'system' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();
  const { user, isAdmin, signOut } = useAuth();
  const { data, theme, toggleTheme, toasts, dismissToast } = useWorkspace();
  const { lang, toggleLang, t } = useI18n();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const handleSignOut = async () => {
    clearProtectedMediaCache();
    await signOut();
    navigate({ to: '/login', replace: true });
  };

  const routeTitles: Record<string, string> = {
    '/dashboard': t.nav.overview,
    '/projects': t.nav.projects,
    '/posts': t.nav.posts,
    '/feeds': t.nav.feeds,
    '/materials': t.nav.materials,
    '/posts/new': t.nav.newPost,
    '/calendar': t.nav.calendar,
    '/tasks': t.nav.tasks,
    '/feed': t.nav.feed,
    '/analytics': t.nav.analytics,
    '/media': t.nav.media,
    '/platforms': t.nav.platforms,
    '/extension': t.nav.extension,
    '/settings': t.nav.settings,
  };

  const isProjectDetail = pathname.startsWith('/projects/') && pathname.length > '/projects/'.length;
  const isAnalyticsDetail = pathname.startsWith('/analytics/') && pathname.length > '/analytics/'.length;
  const activeProjectId = isProjectDetail ? decodeURIComponent(pathname.slice('/projects/'.length).split('/')[0] || '') : '';
  const activeAnalyticsSiteId = isAnalyticsDetail ? decodeURIComponent(pathname.slice('/analytics/'.length).split('/')[0] || '') : '';

  const analyticsSitesQuery = useQuery({
    queryKey: ['analytics-sites'],
    queryFn: listAnalyticsSites,
    enabled: isAnalyticsDetail,
    staleTime: 60_000,
    retry: false,
  });

  const activeProject = isProjectDetail
    ? (data.projects ?? []).find((p) => p.id === activeProjectId) ?? null
    : null;
  const activeAnalyticsSite = isAnalyticsDetail
    ? (analyticsSitesQuery.data ?? []).find((s) => s.id === activeAnalyticsSiteId) ?? null
    : null;

  const breadcrumbLabel =
    pathname.startsWith('/posts/') && pathname !== '/posts/new'
      ? t.nav.postEditor
      : isProjectDetail
        ? t.nav.projects
        : isAnalyticsDetail
          ? t.nav.analytics
          : routeTitles[pathname] ?? t.nav.workspace;

  const groups: NavItem['group'][] = ['workspace', 'distribution', 'system'];

  return (
    <div className="flex min-h-screen bg-[#F7F8FA] text-[#101828] dark:bg-[#0B0F17] dark:text-[#F1F5F9]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#0F172A]/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar (248px) */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col border-r border-[#E4E7EC] bg-white transition-transform duration-200 dark:border-[#1E293B] dark:bg-[#0F172A] lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#E4E7EC] px-5 dark:border-[#1E293B]">
          <Link
            to="/dashboard"
            onClick={() => setSidebarOpen(false)}
            className="whitespace-nowrap shrink-0"
          >
            <BrandLogo />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label={t.nav.closeNav}
            className="rounded-lg p-1 text-[#667085] hover:bg-[#F2F4F7] lg:hidden dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Main navigation">
          {groups.map((group) => (
            <div key={group}>
              <div className="mb-1.5 px-2.5 text-xs font-medium text-[#667085] dark:text-[#64748B]">
                {t.nav[group]}
              </div>
              <ul className="space-y-0.5">
                {NAV_ITEMS.filter((item) => item.group === group && (!item.adminOnly || isAdmin)).map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.to === '/dashboard'
                      ? pathname === '/dashboard' || pathname === '/dashboard/'
                      : pathname === item.to || pathname.startsWith(`${item.to}/`);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        onClick={() => setSidebarOpen(false)}
                        className={cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium whitespace-nowrap transition-colors',
                          isActive
                            ? 'bg-[#EFF6FF] text-[#1D4ED8] dark:bg-[#1E3A8A]/35 dark:text-[#93C5FD]'
                            : 'text-[#475467] hover:bg-[#F2F4F7] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]'
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{t.nav[item.labelKey]}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Bottom Profile, Language, Theme & Sign Out Controls */}
        <div className="border-t border-[#E4E7EC] p-3 dark:border-[#1E293B]">
          <Link
            to="/settings"
            onClick={() => setSidebarOpen(false)}
            className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-[#F2F4F7] dark:hover:bg-[#1E293B]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <SafeImage
                src={user?.image || AVATAR_ASSET}
                fallbackSrc={AVATAR_ASSET}
                alt={user?.name || data.ownerName}
                className="h-8 w-8 rounded-full border border-[#E4E7EC] shrink-0 dark:border-[#334155]"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-[#101828] dark:text-[#F1F5F9]">
                    {user?.name || data.ownerName}
                  </span>
                </div>
                <div className="truncate text-xs text-[#667085] dark:text-[#64748B]">
                  {isAdmin ? t.settings.roleAdmin : t.settings.roleMember} · {user?.email || data.ownerRole}
                </div>
              </div>
            </div>
          </Link>
          <div className="mt-1 flex items-center justify-between gap-1 border-t border-[#E4E7EC]/70 px-1 pt-2 dark:border-[#1E293B]">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={toggleLang}
                aria-label="Switch language"
                title={lang === 'en' ? '切换到中文' : 'Switch to English'}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#667085] hover:bg-[#F2F4F7] hover:text-[#101828] cursor-pointer dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
              >
                <Languages className="h-3.5 w-3.5" />
                <span>{lang === 'en' ? '中' : 'EN'}</span>
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? t.nav.switchToLight : t.nav.switchToDark}
                className="rounded-lg p-1.5 text-[#667085] hover:bg-[#F2F4F7] hover:text-[#101828] cursor-pointer dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[#667085] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:text-[#94A3B8] dark:hover:bg-[#450A0A]/40 dark:hover:text-[#FCA5A5]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t.nav.signOut}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-[#E4E7EC] bg-white/95 px-4 backdrop-blur-xs sm:px-6 dark:border-[#1E293B] dark:bg-[#0F172A]/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={t.nav.openNav}
              className="rounded-lg p-2 text-[#475467] hover:bg-[#F2F4F7] lg:hidden dark:text-[#94A3B8] dark:hover:bg-[#1E293B]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              {isProjectDetail ? (
                <>
                  <Link
                    to="/projects"
                    className="shrink-0 whitespace-nowrap font-medium text-[#667085] transition-colors hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC]"
                  >
                    {t.nav.projects}
                  </Link>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#98A2B3] dark:text-[#475569]" />
                  <span className="truncate font-medium text-[#101828] dark:text-[#F8FAFC]">
                    {activeProject?.name ?? t.projects.notFound}
                  </span>
                </>
              ) : isAnalyticsDetail ? (
                <>
                  <Link
                    to="/analytics"
                    className="shrink-0 whitespace-nowrap font-medium text-[#667085] transition-colors hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC]"
                  >
                    {t.nav.analytics}
                  </Link>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#98A2B3] dark:text-[#475569]" />
                  <span className="truncate font-medium text-[#101828] dark:text-[#F8FAFC]">
                    {activeAnalyticsSite?.name ?? (analyticsSitesQuery.isLoading ? '…' : t.analytics.siteNotFound)}
                  </span>
                </>
              ) : (
                <span className="truncate font-medium text-[#101828] whitespace-nowrap dark:text-[#F8FAFC]">
                  {breadcrumbLabel}
                </span>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <TodayTasksNotification />
            <Link to="/posts/new">
              <Button variant="primary" size="sm">
                <Plus className="h-3.5 w-3.5" />
                {t.nav.newPost}
              </Button>
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      {toasts.length > 0 && (
        <div
          className="fixed bottom-4 right-4 z-[60] flex max-w-[min(460px,calc(100vw-2rem))] flex-col items-end gap-2"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={cn(
                'flex w-full items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm shadow-lg transition-all',
                toast.tone === 'success' &&
                  'border-[#BBF7D0] bg-white text-[#14532D] dark:border-[#166534] dark:bg-[#0F172A] dark:text-[#86EFAC]',
                toast.tone === 'warning' &&
                  'border-[#FDE68A] bg-white text-[#92400E] dark:border-[#854D0E] dark:bg-[#0F172A] dark:text-[#FCD34D]',
                toast.tone === 'error' &&
                  'border-[#FECACA] bg-white text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#0F172A] dark:text-[#FCA5A5]',
                toast.tone === 'neutral' &&
                  'border-[#E4E7EC] bg-white text-[#101828] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]'
              )}
            >
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-snug">
                {toast.message}
              </span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label={t.common.dismiss}
                className="mt-0.5 shrink-0 text-current opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
