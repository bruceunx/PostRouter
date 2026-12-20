import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';
import { AppShell } from './components/AppShell';
import { OverviewPage } from './pages/OverviewPage';
import { PostsListPage } from './pages/PostsListPage';
import { PostEditorPage } from './pages/PostEditorPage';
import { CalendarPage } from './pages/CalendarPage';
import { TasksPage } from './pages/TasksPage';
import { FeedPage } from './pages/FeedPage';
import { MediaLibraryPage } from './pages/MediaLibraryPage';
import { PlatformsPage } from './pages/PlatformsPage';
import { ExtensionPage } from './pages/ExtensionPage';
import { SettingsPage } from './pages/SettingsPage';
import { type Platform, PlatformSchema } from './lib/schemas';

const rootRoute = createRootRoute({
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});

const overviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: OverviewPage,
});

const postsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/posts',
  component: PostsListPage,
});

const newPostRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/posts/new',
  component: () => <PostEditorPage />,
});

const postDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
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
  getParentRoute: () => rootRoute,
  path: '/calendar',
  component: CalendarPage,
});

const tasksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tasks',
  component: TasksPage,
});

const feedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/feed',
  component: FeedPage,
});

const mediaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/media',
  component: MediaLibraryPage,
});

const platformsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/platforms',
  component: PlatformsPage,
});

const extensionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/extension',
  component: ExtensionPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  overviewRoute,
  postsRoute,
  newPostRoute,
  postDetailRoute,
  calendarRoute,
  tasksRoute,
  feedRoute,
  mediaRoute,
  platformsRoute,
  extensionRoute,
  settingsRoute,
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
