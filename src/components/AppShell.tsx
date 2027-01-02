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
  MessageSquare,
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
import { TaskFormModal } from './TaskFormModal';
import { TodayTasksNotification } from './TodayTasksNotification';
import { Button, clearProtectedMediaCache, SafeImage } from './ui';

interface NavItem {
  to: string;
  labelKey: 'overview' | 'projects' | 'posts' | 'feeds' | 'materials' | 'calendar' | 'tasks' | 'feed' | 'reddit' | 'media' | 'analytics' | 'platforms' | 'extension' | 'settings';
  icon: typeof LayoutDashboard;
  group: 'workspace' | 'distribution' | 'system';
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  // Workspace: overview, projects, tasks & research inputs
  { to: '/dashboard', labelKey: 'overview', icon: LayoutDashboard, group: 'workspace' },
  { to: '/projects', labelKey: 'projects', icon: FolderKanban, group: 'workspace' },
  { to: '/tasks', labelKey: 'tasks', icon: CheckSquare, group: 'workspace' },
  { to: '/feeds', labelKey: 'feeds', icon: Newspaper, group: 'workspace' },
  { to: '/materials', labelKey: 'materials', icon: Bookmark, group: 'workspace' },
  // Publishing: end-to-end content workflow (draft -> schedule -> media -> live -> analytics)
  { to: '/posts', labelKey: 'posts', icon: FileText, group: 'distribution' },
  { to: '/calendar', labelKey: 'calendar', icon: CalendarDays, group: 'distribution' },
  { to: '/media', labelKey: 'media', icon: FolderOpen, group: 'distribution' },
  { to: '/feed', labelKey: 'feed', icon: Rss, group: 'distribution' },
  { to: '/reddit', labelKey: 'reddit', icon: MessageSquare, group: 'distribution' },
  { to: '/analytics', labelKey: 'analytics', icon: BarChart3, group: 'distribution' },
  // System: platform rules, extension & settings
  { to: '/platforms', labelKey: 'platforms', icon: Globe2, group: 'system' },
  { to: '/extension', labelKey: 'extension', icon: Puzzle, group: 'system', adminOnly: true },
  { to: '/settings', labelKey: 'settings', icon: Settings, group: 'system' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const navigate = useNavigate();
  const { user, isAdmin, signOut } = useAuth();
  const { data, isLoading, theme, toggleTheme, toasts, dismissToast } = useWorkspace();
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
    '/reddit': t.nav.reddit,
    '/analytics': t.nav.analytics,
    '/media': t.nav.media,
    '/platforms': t.nav.platforms,
    '/extension': t.nav.extension,
    '/settings': t.nav.settings,
  };

  const safeDecodeSegment = (raw: string): string => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  };
  const isProjectDetail = pathname.startsWith('/projects/') && pathname.length > '/projects/'.length;
  const isAnalyticsDetail = pathname.startsWith('/analytics/') && pathname.length > '/analytics/'.length;
  const activeProjectId = isProjectDetail ? safeDecodeSegment(pathname.slice('/projects/'.length).split('/')[0] || '') : '';
  const activeAnalyticsSiteId = isAnalyticsDetail ? safeDecodeSegment(pathname.slice('/analytics/'.length).split('/')[0] || '') : '';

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
    <div className="flex min-h-screen bg-[#F4F3F1] text-[#18181B] dark:bg-[#0C0C0E] dark:text-[#F4F4F5]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#121215]/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar (248px) */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col border-r border-[#E6E4E0] bg-white transition-transform duration-200 dark:border-[#27272A] dark:bg-[#121215] lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#E6E4E0] px-5 dark:border-[#27272A]">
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
            className="rounded-lg p-1 text-[#71717A] hover:bg-[#F0EEEA] lg:hidden dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Main navigation">
          {groups.map((group) => (
            <div key={group}>
              <div className="mb-1.5 px-2.5 text-xs font-medium text-[#71717A] dark:text-[#71717A]">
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
                            ? 'bg-[#FDF1EC] text-[#B03E1E] dark:bg-[#431A0F]/45 dark:text-[#F6A082]'
                            : 'text-[#52525B] hover:bg-[#F0EEEA] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]'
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
        <div className="border-t border-[#E6E4E0] p-3 dark:border-[#27272A]">
          <Link
            to="/settings"
            onClick={() => setSidebarOpen(false)}
            className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-[#F0EEEA] dark:hover:bg-[#27272A]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <SafeImage
                src={user?.image || AVATAR_ASSET}
                fallbackSrc={AVATAR_ASSET}
                alt={user?.name || data.ownerName}
                className="h-8 w-8 rounded-full border border-[#E6E4E0] shrink-0 dark:border-[#3F3F46]"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    {user?.name || data.ownerName}
                  </span>
                </div>
                <div className="truncate text-xs text-[#71717A] dark:text-[#71717A]">
                  {isAdmin ? t.settings.roleAdmin : t.settings.roleMember} · {user?.email || data.ownerRole}
                </div>
              </div>
            </div>
          </Link>
          <div className="mt-1 flex items-center justify-between gap-1 border-t border-[#E6E4E0]/70 px-1 pt-2 dark:border-[#27272A]">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={toggleLang}
                aria-label="Switch language"
                title={lang === 'en' ? '切换到中文' : 'Switch to English'}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]"
              >
                <Languages className="h-3.5 w-3.5" />
                <span>{lang === 'en' ? '中' : 'EN'}</span>
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? t.nav.switchToLight : t.nav.switchToDark}
                className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[#71717A] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#450A0A]/40 dark:hover:text-[#FCA5A5]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t.nav.signOut}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-[#E6E4E0] bg-white/95 px-4 backdrop-blur-xs sm:px-6 dark:border-[#27272A] dark:bg-[#121215]/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={t.nav.openNav}
              className="rounded-lg p-2 text-[#52525B] hover:bg-[#F0EEEA] lg:hidden dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              {isProjectDetail ? (
                <>
                  <Link
                    to="/projects"
                    className="shrink-0 whitespace-nowrap font-medium text-[#71717A] transition-colors hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                  >
                    {t.nav.projects}
                  </Link>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#A1A1AA] dark:text-[#475569]" />
                  <span className="truncate font-medium text-[#18181B] dark:text-[#FAFAFA]">
                    {activeProject?.name ?? (isLoading ? '…' : t.projects.notFound)}
                  </span>
                </>
              ) : isAnalyticsDetail ? (
                <>
                  <Link
                    to="/analytics"
                    className="shrink-0 whitespace-nowrap font-medium text-[#71717A] transition-colors hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                  >
                    {t.nav.analytics}
                  </Link>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#A1A1AA] dark:text-[#475569]" />
                  <span className="truncate font-medium text-[#18181B] dark:text-[#FAFAFA]">
                    {activeAnalyticsSite?.name ?? (analyticsSitesQuery.isLoading ? '…' : t.analytics.siteNotFound)}
                  </span>
                </>
              ) : (
                <span className="truncate font-medium text-[#18181B] whitespace-nowrap dark:text-[#FAFAFA]">
                  {breadcrumbLabel}
                </span>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <TodayTasksNotification />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNewTaskOpen(true)}
              aria-label={t.tasks.newTask}
              title={t.tasks.newTask}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.tasks.newTask}</span>
            </Button>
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
                  'border-[#BBF7D0] bg-white text-[#14532D] dark:border-[#166534] dark:bg-[#121215] dark:text-[#86EFAC]',
                toast.tone === 'warning' &&
                  'border-[#FDE68A] bg-white text-[#92400E] dark:border-[#854D0E] dark:bg-[#121215] dark:text-[#FCD34D]',
                toast.tone === 'error' &&
                  'border-[#FECACA] bg-white text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#121215] dark:text-[#FCA5A5]',
                toast.tone === 'neutral' &&
                  'border-[#E6E4E0] bg-white text-[#18181B] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#F4F4F5]'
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
      <TaskFormModal
        open={newTaskOpen}
        onClose={() => setNewTaskOpen(false)}
        editingTask={null}
        defaultProjectId={activeProject?.id ?? null}
      />
    </div>
  );
}
