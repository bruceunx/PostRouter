import { type ComponentType, lazy, useEffect } from 'react';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  type AsyncRouteComponent,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { AppShell } from './components/AppShell';
import { BrandMark } from './components/BrandMark';
import { LoadingSkeleton } from './components/ui';
import { isAuthenticated } from './lib/auth';
import { attemptStaleChunkReload, isStaleChunkError } from './lib/chunkRecovery';
import { useI18n } from './lib/i18n';
import { type Platform, PlatformSchema } from './lib/schemas';
import { clearWorkspaceCaches } from './lib/workspaceStore';

function lazyPageComponent<
  TModule extends Record<string, unknown>,
  TKey extends keyof TModule,
>(
  importer: () => Promise<TModule>,
  exportName: TKey
): AsyncRouteComponent<TModule[TKey] extends ComponentType<infer TProps> ? TProps : Record<string, never>> {
  type TComp = TModule[TKey] & ComponentType<any>;
  let cachedPromise: Promise<{ default: TComp }> | null = null;

  const loadModule = (): Promise<{ default: TComp }> => {
    if (!cachedPromise) {
      cachedPromise = importer()
        .then((mod) => ({ default: mod[exportName] as TComp }))
        .catch((err) => {
          cachedPromise = null;
          throw err;
        });
    }
    return cachedPromise;
  };

  const LazyComp = lazy(() =>
    loadModule().catch((err) => {
      if (isStaleChunkError(err) && attemptStaleChunkReload()) {
        return new Promise<never>(() => {});
      }
      throw err;
    })
  ) as AsyncRouteComponent<
    TModule[TKey] extends ComponentType<infer TProps> ? TProps : Record<string, never>
  >;

  LazyComp.preload = () => loadModule().then(() => undefined, () => undefined);
  return LazyComp;
}

const OverviewPage = lazyPageComponent(() => import('./pages/OverviewPage'), 'OverviewPage');
const LoginPage = lazyPageComponent(() => import('./pages/LoginPage'), 'LoginPage');
const PostsListPage = lazyPageComponent(() => import('./pages/PostsListPage'), 'PostsListPage');
const PostEditorPage = lazyPageComponent(() => import('./pages/PostEditorPage'), 'PostEditorPage');
const CalendarPage = lazyPageComponent(() => import('./pages/CalendarPage'), 'CalendarPage');
const TasksPage = lazyPageComponent(() => import('./pages/TasksPage'), 'TasksPage');
const FeedPage = lazyPageComponent(() => import('./pages/FeedPage'), 'FeedPage');
const FeedsPage = lazyPageComponent(() => import('./pages/FeedsPage'), 'FeedsPage');
const MediaLibraryPage = lazyPageComponent(() => import('./pages/MediaLibraryPage'), 'MediaLibraryPage');
const MaterialsPage = lazyPageComponent(() => import('./pages/MaterialsPage'), 'MaterialsPage');
const PlatformsPage = lazyPageComponent(() => import('./pages/PlatformsPage'), 'PlatformsPage');
const ExtensionPage = lazyPageComponent(() => import('./pages/ExtensionPage'), 'ExtensionPage');
const AnalyticsPage = lazyPageComponent(() => import('./pages/AnalyticsPage'), 'AnalyticsPage');
const AnalyticsSiteDetailPage = lazyPageComponent(() => import('./pages/AnalyticsPage'), 'AnalyticsSiteDetailPage');
const ProjectsPage = lazyPageComponent(() => import('./pages/ProjectsPage'), 'ProjectsPage');
const ProjectDetailPage = lazyPageComponent(() => import('./pages/ProjectDetailPage'), 'ProjectDetailPage');
const SettingsPage = lazyPageComponent(() => import('./pages/SettingsPage'), 'SettingsPage');
const RedditCampaignsPage = lazyPageComponent(
  () => import('./pages/RedditCampaignsPage'),
  'RedditCampaignsPage'
);
const PrivacyPage = lazyPageComponent(() => import('./pages/PrivacyPage'), 'PrivacyPage');

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

// Home route redirects to /dashboard now; swap isAuthenticated() later to gate /dashboard vs /login
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({
      to: isAuthenticated() ? '/dashboard' : '/login',
      replace: true,
    });
  },
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const raw = typeof search.redirect === 'string' ? search.redirect : '';
    return raw.startsWith('/') && !raw.startsWith('//') ? { redirect: raw } : {};
  },
  beforeLoad: () => {
    if (isAuthenticated()) {
      throw redirect({ to: '/dashboard', replace: true });
    }
  },
  component: LoginPage,
});

const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: PrivacyPage,
});

// Pathless layout route protecting all workspace pages with one auth guard
const appLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_app',
  beforeLoad: ({ location }) => {
    if (!isAuthenticated()) {
      throw redirect({
        to: '/login',
        search: { redirect: location.href },
      });
    }
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});

const dashboardRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/dashboard',
  component: OverviewPage,
});

const postsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/posts',
  component: PostsListPage,
});

const newPostRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/posts/new',
  validateSearch: (search: Record<string, unknown>): { materialId?: string; projectId?: string } => {
    const materialId = typeof search.materialId === 'string' ? search.materialId.trim() : '';
    const projectId = typeof search.projectId === 'string' ? search.projectId.trim() : '';
    return {
      ...(materialId ? { materialId } : {}),
      ...(projectId ? { projectId } : {}),
    };
  },
  component: function NewPostRouteComponent() {
    const { materialId, projectId } = newPostRoute.useSearch();
    return <PostEditorPage initialMaterialId={materialId} initialProjectId={projectId} />;
  },
});

const postDetailRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/posts/$postId',
  validateSearch: (search: Record<string, unknown>): { platform?: Platform } => {
    const parsed = PlatformSchema.safeParse(search.platform);
    return parsed.success ? { platform: parsed.data } : {};
  },
  component: function PostDetailRouteComponent() {
    const { postId } = postDetailRoute.useParams();
    const { platform } = postDetailRoute.useSearch();
    return <PostEditorPage postId={postId} initialPlatform={platform} />;
  },
});

const calendarRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/calendar',
  component: CalendarPage,
});

const tasksRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/tasks',
  validateSearch: (search: Record<string, unknown>): { taskId?: string } => ({
    taskId: typeof search.taskId === 'string' && search.taskId.trim() ? search.taskId : undefined,
  }),
  component: function TasksRouteComponent() {
    const { taskId } = tasksRoute.useSearch();
    return <TasksPage initialTaskId={taskId} />;
  },
});

const feedRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/feed',
  component: FeedPage,
});

const feedsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/feeds',
  component: FeedsPage,
});

const materialsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/materials',
  component: MaterialsPage,
});

const mediaRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/media',
  component: MediaLibraryPage,
});

const platformsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/platforms',
  component: PlatformsPage,
});

const projectsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/projects',
  component: ProjectsPage,
});

const projectDetailRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/projects/$projectId',
  component: function ProjectDetailRouteComponent() {
    const { projectId } = projectDetailRoute.useParams();
    return <ProjectDetailPage projectId={projectId} />;
  },
});

const analyticsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/analytics',
  component: AnalyticsPage,
});

const analyticsSiteDetailRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/analytics/$siteId',
  component: function AnalyticsSiteDetailRouteComponent() {
    const { siteId } = analyticsSiteDetailRoute.useParams();
    return <AnalyticsSiteDetailPage siteId={siteId} />;
  },
});

const extensionRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/extension',
  component: ExtensionPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/settings',
  component: SettingsPage,
});

const redditRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/reddit',
  component: RedditCampaignsPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  privacyRoute,
  appLayoutRoute.addChildren([
    dashboardRoute,
    projectsRoute,
    projectDetailRoute,
    postsRoute,
    feedsRoute,
    materialsRoute,
    newPostRoute,
    postDetailRoute,
    calendarRoute,
    tasksRoute,
    feedRoute,
    redditRoute,
    analyticsRoute,
    analyticsSiteDetailRoute,
    mediaRoute,
    platformsRoute,
    extensionRoute,
    settingsRoute,
  ]),
]);

function RouteErrorFallback({ error, reset }: ErrorComponentProps) {
  const { t } = useI18n();

  useEffect(() => {
    if (isStaleChunkError(error)) {
      attemptStaleChunkReload();
      return;
    }
    console.error('[PostRouter] Route error:', error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-12 text-[#18181B] dark:text-[#F4F4F5]">
      <div className="w-full max-w-sm rounded-xl border border-[#E6E4E0] bg-white p-6 text-center shadow-xs dark:border-[#27272A] dark:bg-[#121215]">
        <div className="mx-auto flex h-10 w-10 items-center justify-center">
          <BrandMark className="h-8 w-8" />
        </div>
        <h2 className="mt-3 font-display text-base font-semibold">
          {t.login.routeErrorTitle}
        </h2>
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
            onClick={() => reset()}
            className="inline-flex h-9 items-center justify-center rounded-lg border border-[#D8D5CF] bg-white px-4 text-xs font-medium text-[#3F3F46] transition-colors hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
          >
            {t.login.retrySession}
          </button>
        </div>
      </div>
    </div>
  );
}

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  defaultPendingMs: 150,
  defaultPendingComponent: () => <LoadingSkeleton variant="cards" count={3} />,
  defaultErrorComponent: RouteErrorFallback,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
