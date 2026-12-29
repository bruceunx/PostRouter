import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { AppShell } from './components/AppShell';
import { isAuthenticated } from './lib/auth';
import { OverviewPage } from './pages/OverviewPage';
import { LoginPage } from './pages/LoginPage';
import { PostsListPage } from './pages/PostsListPage';
import { PostEditorPage } from './pages/PostEditorPage';
import { CalendarPage } from './pages/CalendarPage';
import { TasksPage } from './pages/TasksPage';
import { FeedPage } from './pages/FeedPage';
import { FeedsPage } from './pages/FeedsPage';
import { MediaLibraryPage } from './pages/MediaLibraryPage';
import { MaterialsPage } from './pages/MaterialsPage';
import { PlatformsPage } from './pages/PlatformsPage';
import { ExtensionPage } from './pages/ExtensionPage';
import { AnalyticsPage, AnalyticsSiteDetailPage } from './pages/AnalyticsPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { SettingsPage } from './pages/SettingsPage';
import { type Platform, PlatformSchema } from './lib/schemas';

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

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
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
    analyticsRoute,
    analyticsSiteDetailRoute,
    mediaRoute,
    platformsRoute,
    extensionRoute,
    settingsRoute,
  ]),
]);

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
