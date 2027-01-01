import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { onSignOut, useAuth } from './auth';
import {
  extractCanonicalPostId,
  normalizeSocialPostUrl,
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  type DeclarativeSelectorConfig,
  type FeedArticleItem,
  type FeedBriefingDigest,
  type FeedCurationConfig,
  type FeedSubscriptionConfig,
  type HandoffTokenRecord,
  type MasterPost,
  type MediaAsset,
  type Platform,
  type PostVariant,
  type ProjectItem,
  type PublishEvent,
  type SavedMaterial,
  type SocialAccount,
  type SyncedExternalPost,
  type VariantStatus,
  type WorkspaceMode,
  type WorkspaceState,
  type WorkTask,
} from './schemas';
import {
  DEFAULT_FEED_SUBSCRIPTIONS,
  mergeCrossSourceFeedItems,
  type SingleFeedFetchResult,
} from '../../shared/newsFeeds';
import {
  DEFAULT_FEED_CURATION_CONFIG,
  type FeedCurateResult,
} from '../../shared/feedCuration';
import { createEmptyWorkspace, createSeedWorkspace } from './seedData';
import {
  fetchWorkspaceSnapshot,
  resetWorkspaceSnapshot,
  saveWorkspaceSnapshot,
} from './workspaceApi';
import { getServerHandoffStatus } from './extensionApi';
import { computeNextRepeatDueAt, normalizeTaskRepeatRule } from './taskRepeat';
import { sha256Hex, uid } from './utils';

const LEGACY_STORAGE_KEYS = [
  'postrouter_workspace_v1',
  'postroute_workspace_v1',
  'draftport_workspace_v1',
];
const THEME_KEY = 'postrouter_theme';
const PENDING_CAPTURES_KEY = 'postrouter_pending_captures';
const PENDING_CAPTURE_TTL_MS = 35 * 60 * 1000;
const WORKSPACE_CACHE_PREFIX = 'postrouter_ws_cache_v1:';
const MAX_WORKSPACE_CACHE_CHARS = 1_800_000;
export const WORKSPACE_QUERY_KEY = ['workspace'] as const;

interface CachedWorkspaceEnvelope {
  savedAt: number;
  state: WorkspaceState;
}

function isSafeTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function normalizeWorkspaceState(
  raw: Record<string, unknown>,
  fallback?: WorkspaceState
): WorkspaceState {
  const validPlatforms = new Set<string>(PLATFORM_VALUES);
  const safeArray = <T,>(value: unknown): T[] =>
    Array.isArray(value) ? value.filter((item): item is T => Boolean(item) && typeof item === 'object') : [];

  const posts = safeArray<MasterPost>(raw.posts).map((post) => ({
    ...post,
    variants: safeArray<PostVariant>(post.variants)
      .filter((v) => typeof v.platform === 'string' && validPlatforms.has(v.platform))
      .map((v) => {
        const cleanPublishedUrl = typeof v.publishedUrl === 'string' && v.publishedUrl.trim() ? v.publishedUrl.trim() : null;
        return {
          ...v,
          publishedUrl: cleanPublishedUrl,
          status: cleanPublishedUrl && v.status !== 'skipped' ? 'published' : v.status,
          publishedAt: cleanPublishedUrl ? (v.publishedAt ?? v.updatedAt ?? new Date().toISOString()) : v.publishedAt,
          mediaAssetIds: Array.isArray(v.mediaAssetIds)
            ? v.mediaAssetIds.filter((id): id is string => typeof id === 'string')
            : [],
          hashtags: Array.isArray(v.hashtags)
            ? v.hashtags.filter((tag): tag is string => typeof tag === 'string')
            : [],
        };
      }),
  }));

  const modeRaw = raw.mode;
  const mode: WorkspaceMode =
    modeRaw === 'unified' || modeRaw === 'marketing' || modeRaw === 'personal'
      ? modeRaw
      : fallback?.mode ?? 'unified';

  return {
    ...(fallback ?? {}),
    ...(raw as unknown as WorkspaceState),
    workspaceName: typeof raw.workspaceName === 'string' ? raw.workspaceName : fallback?.workspaceName ?? '',
    ownerName: typeof raw.ownerName === 'string' ? raw.ownerName : fallback?.ownerName ?? '',
    ownerRole: typeof raw.ownerRole === 'string' ? raw.ownerRole : fallback?.ownerRole ?? '',
    timezone: isSafeTimezone(raw.timezone) ? raw.timezone.trim() : fallback?.timezone ?? 'UTC',
    githubUsername: typeof raw.githubUsername === 'string' ? raw.githubUsername : fallback?.githubUsername ?? '',
    mode,
    accounts: safeArray<SocialAccount>(raw.accounts).filter(
      (a) => typeof a.platform === 'string' && validPlatforms.has(a.platform)
    ),
    media: safeArray<MediaAsset>(raw.media),
    posts,
    syncedPosts: safeArray<SyncedExternalPost>(raw.syncedPosts).filter(
      (p) => typeof p.platform === 'string' && validPlatforms.has(p.platform)
    ),
    projects: safeArray<ProjectItem>(raw.projects),
    materials: safeArray<SavedMaterial>(raw.materials),
    tasks: safeArray<WorkTask>(raw.tasks),
    events: safeArray<PublishEvent>(raw.events),
    selectorConfigs: safeArray(raw.selectorConfigs),
    apiKeys: safeArray(raw.apiKeys),
    handoffs: safeArray<HandoffTokenRecord>(raw.handoffs),
    ...(Array.isArray(raw.feedSubscriptions)
      ? { feedSubscriptions: safeArray<FeedSubscriptionConfig>(raw.feedSubscriptions) }
      : {}),
    ...(Array.isArray(raw.feedItems)
      ? { feedItems: safeArray<FeedArticleItem>(raw.feedItems) }
      : {}),
  };
}

function readCachedWorkspace(userId: string | null): CachedWorkspaceEnvelope | null {
  if (!userId || typeof window === 'undefined') return null;
  const cacheKey = `${WORKSPACE_CACHE_PREFIX}${userId}`;
  try {
    const raw = window.localStorage.getItem(cacheKey);
    if (!raw || raw.length > MAX_WORKSPACE_CACHE_CHARS) return null;
    const parsed = JSON.parse(raw) as Partial<CachedWorkspaceEnvelope>;
    if (!parsed || typeof parsed !== 'object' || !parsed.state || typeof parsed.state !== 'object' || Array.isArray(parsed.state)) {
      window.localStorage.removeItem(cacheKey);
      return null;
    }
    const rawState = parsed.state as unknown as Record<string, unknown>;
    if (!Array.isArray(rawState.posts) || !Array.isArray(rawState.tasks)) {
      window.localStorage.removeItem(cacheKey);
      return null;
    }
    return {
      savedAt: typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) ? parsed.savedAt : 0,
      state: normalizeWorkspaceState(rawState),
    };
  } catch {
    try {
      window.localStorage.removeItem(cacheKey);
    } catch {
      // ignore storage errors
    }
    return null;
  }
}

function writeCachedWorkspace(userId: string | null, state: WorkspaceState): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const payload = JSON.stringify({ savedAt: Date.now(), state });
    if (payload.length > MAX_WORKSPACE_CACHE_CHARS) {
      window.localStorage.removeItem(`${WORKSPACE_CACHE_PREFIX}${userId}`);
      return;
    }
    window.localStorage.setItem(`${WORKSPACE_CACHE_PREFIX}${userId}`, payload);
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

export function clearWorkspaceCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(WORKSPACE_CACHE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

onSignOut(clearWorkspaceCaches);

export function resolveVariantThumbnailUrl(
  variant: Pick<PostVariant, 'coverAssetId' | 'mediaAssetIds'>,
  media: MediaAsset[]
): string | undefined {
  const candidates = [
    ...(variant.coverAssetId ? [variant.coverAssetId] : []),
    ...variant.mediaAssetIds.filter((id) => id !== variant.coverAssetId),
  ];
  for (const id of candidates) {
    const local = media.find((m) => m.id === id);
    if (local?.previewUrl) return local.previewUrl;
    if (!local && id.startsWith('med_')) {
      return `/api/media/${encodeURIComponent(id)}/file`;
    }
  }
  return undefined;
}

export function resolveSyncedPostThumbnail(
  item: Pick<SyncedExternalPost, 'thumbnailUrl' | 'linkedVariantId'>,
  posts: MasterPost[],
  media: MediaAsset[]
): string | undefined {
  if (item.thumbnailUrl) return item.thumbnailUrl;
  if (!item.linkedVariantId) return undefined;
  for (const post of posts) {
    const variant = post.variants.find((v) => v.id === item.linkedVariantId);
    if (variant) {
      return resolveVariantThumbnailUrl(variant, media);
    }
  }
  return undefined;
}

export interface PendingCapture {
  handoffId: string;
  postId: string;
  variantId: string;
  platform: Platform;
  createdAt: number;
}

function readPendingCaptures(): PendingCapture[] {
  try {
    const raw = window.localStorage.getItem(PENDING_CAPTURES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - PENDING_CAPTURE_TTL_MS;
    return parsed.filter(
      (item): item is PendingCapture =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as PendingCapture).handoffId === 'string' &&
        typeof (item as PendingCapture).postId === 'string' &&
        typeof (item as PendingCapture).variantId === 'string' &&
        typeof (item as PendingCapture).platform === 'string' &&
        typeof (item as PendingCapture).createdAt === 'number' &&
        (item as PendingCapture).createdAt > cutoff
    );
  } catch {
    try {
      window.localStorage.removeItem(PENDING_CAPTURES_KEY);
    } catch {
      // ignore storage errors
    }
    return [];
  }
}

function writePendingCaptures(list: PendingCapture[]): void {
  try {
    window.localStorage.setItem(PENDING_CAPTURES_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // ignore storage errors
  }
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'neutral' | 'success' | 'warning' | 'error';
}

export interface DetectedSocialAccountInput {
  platform: Platform;
  handle?: string;
  displayName?: string;
  profileUrl?: string;
  creatorUrl?: string;
  pageUrl?: string;
}

function reconcileDetectedAccounts(
  existingAccounts: SocialAccount[],
  detected: DetectedSocialAccountInput[],
  now: string
): {
  nextAccounts: SocialAccount[];
  resolvedAccounts: SocialAccount[];
  added: number;
  updated: number;
  lastTouchedLabel: string;
} {
  const normHandle = (h?: unknown) =>
    typeof h === 'string'
      ? h
          .trim()
          .toLowerCase()
          .replace(/^@+/, '')
          .replace(/^(?:u|user)\//i, '')
          .replace(/\/+$/, '')
      : '';
  const normDistinctProfileUrl = (u?: unknown) => {
    if (typeof u !== 'string' || !u.trim()) return '';
    try {
      const p = new URL(u.trim());
      if (p.protocol !== 'https:') return '';
      const path = p.pathname.toLowerCase().replace(/\/+$/, '');
      if (!path || path === '/home' || path === '/feed' || path === '/me') return '';
      if (/^\/new\/note-manager|^\/creator-micro\/content|^\/platform\/upload-manager/.test(path)) {
        return '';
      }
      return `${p.origin.toLowerCase()}${path}`;
    } catch {
      return '';
    }
  };
  const safeHttps = (u?: unknown) => {
    if (typeof u !== 'string' || !u.trim()) return '';
    try {
      const p = new URL(u.trim());
      return p.protocol === 'https:' ? p.toString() : '';
    } catch {
      return '';
    }
  };

  const nextAccounts = [...existingAccounts];
  const resolvedAccounts: SocialAccount[] = [];
  let added = 0;
  let updated = 0;
  let lastTouchedLabel = '';

  for (const item of detected) {
    const rawHandle = typeof item.handle === 'string' ? item.handle.trim() : '';
    const rawName = typeof item.displayName === 'string' ? item.displayName.trim() : '';
    if (!rawHandle && !rawName) continue;

    const cleanHandle = rawHandle || rawName;
    const cleanName = rawName || rawHandle;
    const targetNormHandle = normHandle(cleanHandle);
    const targetProfileNorm = normDistinctProfileUrl(item.profileUrl || item.pageUrl);
    const safeProfileUrl = safeHttps(item.profileUrl);
    const safeCreatorUrl = safeHttps(item.creatorUrl);

    let matchIdx = -1;
    if (targetNormHandle) {
      matchIdx = nextAccounts.findIndex(
        (a) => a.platform === item.platform && normHandle(a.handle) === targetNormHandle
      );
    }
    if (matchIdx < 0 && targetProfileNorm) {
      const isSyntheticHandle = (h: string) => /^(?:uid_\d+|dy_[a-z0-9_-]+|xhs_[a-z0-9_-]+)$/i.test(h);
      matchIdx = nextAccounts.findIndex((a) => {
        if (a.platform !== item.platform) return false;
        const existingProf = normDistinctProfileUrl(a.profileUrl);
        if (!existingProf || existingProf !== targetProfileNorm) return false;
        const existingNormHandle = normHandle(a.handle);
        return (
          !existingNormHandle ||
          !targetNormHandle ||
          existingNormHandle === targetNormHandle ||
          isSyntheticHandle(existingNormHandle) ||
          isSyntheticHandle(targetNormHandle)
        );
      });
    }
    if (matchIdx < 0 && cleanName) {
      const nameLower = cleanName.toLowerCase();
      matchIdx = nextAccounts.findIndex((a) => {
        if (a.platform !== item.platform) return false;
        if (a.displayName.trim().toLowerCase() !== nameLower) return false;
        const existingNormHandle = normHandle(a.handle);
        return !existingNormHandle || !targetNormHandle || existingNormHandle === targetNormHandle;
      });
    }

    if (matchIdx >= 0) {
      const existing = nextAccounts[matchIdx];
      const merged: SocialAccount = {
        ...existing,
        authMode: 'extension',
        displayName: cleanName || existing.displayName,
        handle: rawHandle || existing.handle,
        profileUrl: safeProfileUrl || existing.profileUrl,
        creatorUrl: safeCreatorUrl || existing.creatorUrl,
        lastSyncedAt: now,
      };
      nextAccounts[matchIdx] = merged;
      resolvedAccounts.push(merged);
      updated += 1;
      lastTouchedLabel = `${PLATFORM_SPECS[item.platform].shortName} (${rawHandle || cleanName})`;
    } else {
      const created: SocialAccount = {
        id: uid('acc'),
        platform: item.platform,
        accountType: 'personal',
        authMode: 'extension',
        displayName: cleanName,
        handle: cleanHandle,
        profileUrl: safeProfileUrl,
        creatorUrl: safeCreatorUrl,
        lastSyncedAt: now,
      };
      nextAccounts.push(created);
      resolvedAccounts.push(created);
      added += 1;
      lastTouchedLabel = `${PLATFORM_SPECS[item.platform].shortName} (${cleanHandle})`;
    }
  }

  return { nextAccounts, resolvedAccounts, added, updated, lastTouchedLabel };
}

function clearLegacyWorkspaceStorage(): void {
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

interface WorkspaceContextValue {
  data: WorkspaceState;
  isLoading: boolean;
  isSyncing: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  toasts: ToastItem[];
  notify: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  updateWorkspaceSettings: (patch: Partial<Pick<WorkspaceState, 'workspaceName' | 'ownerName' | 'ownerRole' | 'timezone' | 'githubUsername'>>) => void;
  createPost: (post: Omit<MasterPost, 'id' | 'createdAt' | 'updatedAt' | 'variants'>, initialPlatforms?: Platform[]) => MasterPost;
  updatePost: (postId: string, patch: Partial<Omit<MasterPost, 'id' | 'variants' | 'createdAt'>>) => void;
  deletePost: (postId: string) => void;
  addVariant: (postId: string, platform: Platform) => PostVariant;
  updateVariant: (postId: string, variantId: string, patch: Partial<PostVariant>) => void;
  deleteVariant: (postId: string, variantId: string) => void;
  recordPublishEvent: (params: {
    postId: string;
    variantId: string;
    platform: Platform;
    actorType: PublishEvent['actorType'];
    eventType: PublishEvent['eventType'];
    note: string;
    nextStatus?: VariantStatus;
    publishedUrl?: string | null;
    syncSource?: SyncedExternalPost['source'];
    capturedAccount?: Omit<DetectedSocialAccountInput, 'platform'> | null;
  }) => void;
  createHandoffToken: (variantId: string) => Promise<HandoffTokenRecord>;
  consumeHandoffToken: (handoffId: string) => void;
  addPendingCapture: (entry: PendingCapture) => void;
  removePendingCapture: (handoffId: string) => void;
  extVersion: string | null;
  requestExtensionSyncPull: () => void;
  addTask: (task: Omit<WorkTask, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateTask: (taskId: string, patch: Partial<WorkTask>) => { rolledOver: boolean; nextDueAt: string | null };
  deleteTask: (taskId: string) => void;
  importSyncedPosts: (candidates: Omit<SyncedExternalPost, 'id' | 'syncedAt'>[]) => { inserted: number; updated: number };
  addMediaAsset: (asset: Omit<MediaAsset, 'id' | 'createdAt' | 'deletedAt' | 'storageDeletedAt'>) => MediaAsset;
  softDeleteMedia: (mediaId: string) => void;
  restoreMedia: (mediaId: string) => void;
  purgeDeletedMedia: () => number;
  upsertSelectorConfig: (config: DeclarativeSelectorConfig, notes: string) => void;
  upsertSyncedAccounts: (
    detected: DetectedSocialAccountInput[],
    options?: { silent?: boolean }
  ) => { added: number; updated: number };
  requestExtensionAccountScan: (platform?: Platform) => void;
  deleteAccount: (accountId: string) => void;
  updateSyncedPost: (syncedPostId: string, patch: Partial<SyncedExternalPost>) => void;
  deleteSyncedPost: (syncedPostId: string) => void;
  deleteSyncedPosts: (syncedPostIds: string[]) => number;
  addMaterial: (material: Omit<SavedMaterial, 'id' | 'savedAt' | 'updatedAt'>) => SavedMaterial;
  saveMaterials: (candidates: Omit<SavedMaterial, 'id' | 'savedAt' | 'updatedAt'>[]) => { inserted: number; updated: number };
  updateMaterial: (materialId: string, patch: Partial<SavedMaterial>) => void;
  deleteMaterial: (materialId: string) => void;
  deleteMaterials: (materialIds: string[]) => number;
  addProject: (project: Omit<ProjectItem, 'id' | 'createdAt' | 'updatedAt'>) => ProjectItem;
  updateProject: (projectId: string, patch: Partial<ProjectItem>) => void;
  deleteProject: (projectId: string) => void;
  addFeedSubscription: (sub: Omit<FeedSubscriptionConfig, 'id' | 'lastFetchedAt' | 'lastError'>) => FeedSubscriptionConfig;
  updateFeedSubscription: (subId: string, patch: Partial<FeedSubscriptionConfig>) => void;
  deleteFeedSubscription: (subId: string) => void;
  resetFeedSubscriptions: () => void;
  applyFeedFetchResults: (results: SingleFeedFetchResult[]) => {
    added: number;
    updated: number;
    failed: number;
    urlMerged: number;
  };
  setFeedCurationConfig: (patch: Partial<FeedCurationConfig>) => void;
  applyFeedCurationResults: (result: FeedCurateResult) => void;
  clearFeedBriefing: () => void;
  dismissFeedItem: (itemId: string) => void;
  clearFeedItems: (subscriptionId?: string) => void;
  resetWorkspace: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const isDemoUser = (user?.email ?? '').toLowerCase() === 'demo@postrouter.app';
  const queryKey = useMemo(() => [...WORKSPACE_QUERY_KEY, userId ?? 'anon'] as const, [userId]);

  const activeUserIdRef = useRef<string | null>(userId);
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ state: WorkspaceState; userId: string } | null>(null);
  const hasHydratedRef = useRef<boolean>(false);

  const flushPendingSave = useCallback((keepalive = false) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (!pending || activeUserIdRef.current !== pending.userId) return;
    void saveWorkspaceSnapshot(pending.state, { keepalive }).then((res) => {
      if (!res.ok && activeUserIdRef.current === pending.userId && !keepalive) {
        notifyRef.current(res.error || 'Failed to save workspace changes to server.', 'error');
      }
    });
  }, []);

  useEffect(() => {
    clearLegacyWorkspaceStorage();
    return onSignOut(() => {
      hasHydratedRef.current = false;
      pendingSaveRef.current = null;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      queryClient.clear();
    });
  }, [queryClient]);

  useEffect(() => {
    activeUserIdRef.current = userId;
    hasHydratedRef.current = false;
    pendingSaveRef.current = null;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, [userId]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSave(true);
      }
    };
    const onPageHide = () => {
      flushPendingSave(true);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [flushPendingSave]);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [extVersion, setExtVersion] = useState<string | null>(null);
  const [pendingCaptures, setPendingCaptures] = useState<PendingCapture[]>(() =>
    typeof window === 'undefined' ? [] : readPendingCaptures()
  );

  const requestExtensionSyncPull = useCallback(() => {
    if (typeof window === 'undefined') return;
    window.postMessage({ type: 'POSTROUTER_PULL_SYNC', manual: true }, window.location.origin);
  }, []);

  const requestExtensionAccountScan = useCallback((platform?: Platform) => {
    if (typeof window === 'undefined') return;
    window.postMessage(
      { type: 'POSTROUTER_SCAN_OPEN_ACCOUNTS', platform },
      window.location.origin
    );
  }, []);

  const addPendingCapture = useCallback((entry: PendingCapture) => {
    setPendingCaptures((prev) => {
      const next = [entry, ...prev.filter((c) => c.handoffId !== entry.handoffId)].slice(0, 12);
      writePendingCaptures(next);
      return next;
    });
  }, []);

  const removePendingCapture = useCallback((handoffId: string) => {
    setPendingCaptures((prev) => {
      const next = prev.filter((c) => c.handoffId !== handoffId);
      writePendingCaptures(next);
      return next;
    });
  }, []);

  const emptyFallback = useMemo(
    () => createEmptyWorkspace(user ? { name: user.name, role: user.role } : undefined),
    [user]
  );

  const cachedEnvelope = useMemo(() => readCachedWorkspace(userId), [userId]);

  const query = useQuery({
    queryKey,
    enabled: Boolean(userId),
    staleTime: 60_000,
    gcTime: 30 * 60_000,
    retry: 2,
    refetchOnWindowFocus: false,
    placeholderData: cachedEnvelope?.state,
    queryFn: async () => {
      const targetUserId = userId;
      const res = await fetchWorkspaceSnapshot();
      if (!res.ok) {
        throw new Error(res.error || 'Failed to load workspace.');
      }
      let nextState: WorkspaceState;
      if (res.state && typeof res.state === 'object' && !Array.isArray(res.state)) {
        nextState = normalizeWorkspaceState(res.state as unknown as Record<string, unknown>, emptyFallback);
      } else if (res.isDemo) {
        nextState = createSeedWorkspace();
        void saveWorkspaceSnapshot(nextState);
      } else {
        nextState = createEmptyWorkspace(user ? { name: user.name, role: user.role } : undefined);
      }
      if (activeUserIdRef.current === targetUserId) {
        hasHydratedRef.current = true;
      }
      writeCachedWorkspace(targetUserId, nextState);
      return nextState;
    },
  });

  useEffect(() => {
    if (userId && query.isSuccess && !query.isPlaceholderData) {
      hasHydratedRef.current = true;
    }
  }, [userId, query.isPlaceholderData, query.isSuccess]);

  const notifyRef = useRef<(message: string, tone?: ToastItem['tone']) => void>(() => {});
  const loadErrorNotifiedRef = useRef<string | null>(null);

  useEffect(() => {
    if (query.isError && userId) {
      const errMsg = query.error instanceof Error ? query.error.message : 'Unable to load workspace from server.';
      if (loadErrorNotifiedRef.current !== `${userId}:${errMsg}`) {
        loadErrorNotifiedRef.current = `${userId}:${errMsg}`;
        notifyRef.current(errMsg, 'error');
      }
    } else if (query.isSuccess) {
      loadErrorNotifiedRef.current = null;
    }
  }, [query.error, query.isError, query.isSuccess, userId]);

  const scheduleServerSave = useCallback(
    (nextState: WorkspaceState, expectedUserId: string | null) => {
      if (!expectedUserId || !hasHydratedRef.current) return;
      pendingSaveRef.current = { state: nextState, userId: expectedUserId };
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        flushPendingSave(false);
      }, 400);
    },
    [flushPendingSave]
  );

  const commit = useCallback(
    (updater: (prev: WorkspaceState) => WorkspaceState) => {
      if (!hasHydratedRef.current) {
        notifyRef.current('Workspace is still loading. Please try again in a moment.', 'error');
        return;
      }
      const current = queryClient.getQueryData<WorkspaceState>(queryKey) ?? emptyFallback;
      const next = updater(current);
      queryClient.setQueryData(queryKey, next);
      writeCachedWorkspace(userId, next);
      scheduleServerSave(next, userId);
    },
    [emptyFallback, queryClient, queryKey, scheduleServerSave, userId]
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastItem['tone'] = 'neutral') => {
      const id = uid('toast');
      const durationMs = tone === 'error' ? 15_000 : tone === 'warning' ? 6_000 : 3_600;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
    },
    []
  );
  notifyRef.current = notify;

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const value = useMemo<WorkspaceContextValue>(() => {
    const data = query.data ?? emptyFallback;

    return {
      data,
      isLoading: Boolean(userId) && !query.data,
      isSyncing: Boolean(userId) && query.isFetching,
      theme,
      toggleTheme,
      toasts,
      notify,
      dismissToast,
      setWorkspaceMode: (mode) => {
        commit((prev) => ({ ...prev, mode }));
      },
      updateWorkspaceSettings: (patch) => {
        commit((prev) => ({ ...prev, ...patch }));
        notify('Workspace settings saved', 'success');
      },
      createPost: (postInput, initialPlatforms = ['x', 'linkedin', 'xiaohongshu']) => {
        const now = new Date().toISOString();
        const postId = uid('post');
        const variants: PostVariant[] = initialPlatforms.map((platform) => {
          const isChina = PLATFORM_SPECS[platform].region === 'china';
          return {
            id: uid('var'),
            postId,
            socialAccountId: null,
            platform,
            title: postInput.title.slice(0, PLATFORM_SPECS[platform].titleLimit ?? 160),
            body: postInput.body,
            hashtags: [...postInput.tags],
            targetUrl: postInput.primaryUrl,
            subreddit: platform === 'reddit' ? 'marketing' : '',
            useOldReddit: platform === 'reddit',
            platformMeta: {},
            mediaAssetIds: [],
            coverAssetId: null,
            aiDisclosureRequired: isChina && postInput.aiGenerated,
            aiDisclosureConfirmed: !(isChina && postInput.aiGenerated),
            status: 'draft',
            scheduledAt: postInput.scheduledAt,
            openedAt: null,
            filledAt: null,
            publishedAt: null,
            publishedUrl: null,
            lastError: null,
            updatedAt: now,
          };
        });
        const newPost: MasterPost = {
          ...postInput,
          id: postId,
          variants,
          createdAt: now,
          updatedAt: now,
        };
        commit((prev) => ({ ...prev, posts: [newPost, ...prev.posts] }));
        notify('Master post created', 'success');
        return newPost;
      },
      updatePost: (postId, patch) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          posts: prev.posts.map((post) => {
            if (post.id !== postId) return post;
            const aiChanged = typeof patch.aiGenerated === 'boolean' && patch.aiGenerated !== post.aiGenerated;
            const scheduleChanged =
              patch.scheduledAt !== undefined && patch.scheduledAt !== post.scheduledAt;
            const urlChanged =
              typeof patch.primaryUrl === 'string' && patch.primaryUrl !== post.primaryUrl;
            const prevPrimaryTrimmed = post.primaryUrl.trim();
            const nextVariants =
              aiChanged || scheduleChanged || urlChanged
                ? post.variants.map((v) => {
                    let nextV = v;
                    let touched = false;
                    if (aiChanged && PLATFORM_SPECS[v.platform].region === 'china') {
                      nextV = {
                        ...nextV,
                        aiDisclosureRequired: Boolean(patch.aiGenerated),
                        aiDisclosureConfirmed: patch.aiGenerated ? false : true,
                      };
                      touched = true;
                    }
                    if (
                      scheduleChanged &&
                      v.status !== 'published' &&
                      (patch.scheduledAt === null || v.scheduledAt === post.scheduledAt || v.scheduledAt === null)
                    ) {
                      nextV = {
                        ...nextV,
                        scheduledAt: patch.scheduledAt ?? null,
                      };
                      touched = true;
                    }
                    if (urlChanged && v.status !== 'published') {
                      const variantUrlTrimmed = v.targetUrl.trim();
                      if (variantUrlTrimmed === '' || variantUrlTrimmed === prevPrimaryTrimmed) {
                        nextV = {
                          ...nextV,
                          targetUrl: patch.primaryUrl ?? '',
                        };
                        touched = true;
                      }
                    }
                    return touched ? { ...nextV, updatedAt: now } : nextV;
                  })
                : post.variants;
            return { ...post, ...patch, variants: nextVariants, updatedAt: now };
          }),
        }));
      },
      deletePost: (postId) => {
        commit((prev) => ({
          ...prev,
          posts: prev.posts.filter((p) => p.id !== postId),
          events: prev.events.filter((e) => e.postId !== postId),
        }));
        notify('Post deleted');
      },
      addVariant: (postId, platform) => {
        const now = new Date().toISOString();
        const post = data.posts.find((p) => p.id === postId);
        const isChina = PLATFORM_SPECS[platform].region === 'china';
        const needsAi = isChina && Boolean(post?.aiGenerated);
        const siblingWithMedia = post?.variants.find((v) => v.mediaAssetIds.length > 0);
        const variant: PostVariant = {
          id: uid('var'),
          postId,
          socialAccountId: null,
          platform,
          title: post?.title.slice(0, PLATFORM_SPECS[platform].titleLimit ?? 160) ?? '',
          body: post?.body ?? '',
          hashtags: post ? [...post.tags] : [],
          targetUrl: post?.primaryUrl ?? '',
          subreddit: platform === 'reddit' ? 'marketing' : '',
          useOldReddit: platform === 'reddit',
          platformMeta: {},
          mediaAssetIds: siblingWithMedia ? [...siblingWithMedia.mediaAssetIds] : [],
          coverAssetId: siblingWithMedia?.coverAssetId ?? null,
          aiDisclosureRequired: needsAi,
          aiDisclosureConfirmed: !needsAi,
          status: 'draft',
          scheduledAt: post?.scheduledAt ?? null,
          openedAt: null,
          filledAt: null,
          publishedAt: null,
          publishedUrl: null,
          lastError: null,
          updatedAt: now,
        };
        commit((prev) => ({
          ...prev,
          posts: prev.posts.map((p) =>
            p.id === postId ? { ...p, variants: [...p.variants, variant], updatedAt: now } : p
          ),
        }));
        notify(`Added ${PLATFORM_SPECS[platform].name} variant`, 'success');
        return variant;
      },
      updateVariant: (postId, variantId, patch) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          posts: prev.posts.map((p) =>
            p.id !== postId
              ? p
              : {
                  ...p,
                  updatedAt: now,
                  variants: p.variants.map((v) => {
                    if (v.id !== variantId) return v;
                    const merged = { ...v, ...patch, updatedAt: now };
                    const hasPubUrl = typeof merged.publishedUrl === 'string' && merged.publishedUrl.trim().length > 0;
                    if (hasPubUrl && merged.status !== 'skipped' && patch.publishedUrl !== null) {
                      return {
                        ...merged,
                        publishedUrl: merged.publishedUrl!.trim(),
                        status: 'published' as const,
                        publishedAt: merged.publishedAt ?? now,
                      };
                    }
                    return merged;
                  }),
                }
          ),
        }));
      },
      deleteVariant: (postId, variantId) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          posts: prev.posts.map((p) =>
            p.id !== postId
              ? p
              : { ...p, updatedAt: now, variants: p.variants.filter((v) => v.id !== variantId) }
          ),
        }));
        notify('Variant removed');
      },
      recordPublishEvent: ({
        postId,
        variantId,
        platform,
        actorType,
        eventType,
        note,
        nextStatus,
        publishedUrl,
        syncSource,
        capturedAccount,
      }) => {
        const now = new Date().toISOString();
        const event: PublishEvent = {
          id: uid('evt'),
          postId,
          variantId,
          platform,
          actorType,
          eventType,
          note,
          createdAt: now,
        };
        let nextAccountsSnapshot: SocialAccount[] | null = null;
        commit((prev) => {
          const isPublishedEvent = eventType === 'marked_published' || eventType === 'url_captured';
          let accounts = prev.accounts;
          let capturedResolvedAcc: SocialAccount | undefined;

          if (
            isPublishedEvent &&
            capturedAccount &&
            (capturedAccount.handle?.trim() || capturedAccount.displayName?.trim())
          ) {
            const rec = reconcileDetectedAccounts(
              prev.accounts,
              [{ ...capturedAccount, platform }],
              now
            );
            accounts = rec.nextAccounts;
            capturedResolvedAcc = rec.resolvedAccounts[0];
          }
          nextAccountsSnapshot = accounts;

          const posts = prev.posts.map((p) => {
            if (p.id !== postId) return p;
            return {
              ...p,
              updatedAt: now,
              variants: p.variants.map((v) => {
                if (v.id !== variantId) return v;
                const resolvedPubUrl = publishedUrl !== undefined ? publishedUrl : v.publishedUrl;
                const hasPubUrl = typeof resolvedPubUrl === 'string' && resolvedPubUrl.trim().length > 0;
                const resolvedStatus =
                  hasPubUrl && v.status !== 'skipped' && (nextStatus === undefined || nextStatus !== 'draft')
                    ? 'published'
                    : (nextStatus ?? (eventType === 'url_captured' ? 'published' : v.status));
                return {
                  ...v,
                  status: resolvedStatus,
                  openedAt: eventType === 'intent_opened' || eventType === 'fill_started' ? now : v.openedAt,
                  filledAt: eventType === 'fill_succeeded' ? now : v.filledAt,
                  publishedAt:
                    isPublishedEvent || (hasPubUrl && resolvedStatus === 'published')
                      ? (v.publishedAt ?? now)
                      : v.publishedAt,
                  publishedUrl: hasPubUrl ? resolvedPubUrl!.trim() : (publishedUrl !== undefined ? publishedUrl : v.publishedUrl),
                  lastError: eventType === 'fill_fallback' ? note : eventType === 'fill_succeeded' || eventType === 'url_captured' ? null : v.lastError,
                  updatedAt: now,
                };
              }),
            };
          });
          // Add to synced feed when marked published or auto-captured by extension, linked to the resolved account
          let syncedPosts = prev.syncedPosts;
          if (isPublishedEvent) {
            const targetPost = posts.find((p) => p.id === postId);
            const targetVariant = targetPost?.variants.find((v) => v.id === variantId);
            if (targetVariant) {
              const extKey = publishedUrl ? `url:${publishedUrl}` : `id:local_${variantId}`;
              const fallbackAcc = accounts.find((a) => a.platform === platform);
              const matchedAcc =
                capturedResolvedAcc ||
                (targetVariant.socialAccountId
                  ? accounts.find((a) => a.id === targetVariant.socialAccountId)
                  : undefined) ||
                fallbackAcc;
              const accountId = matchedAcc?.id ?? targetVariant.socialAccountId ?? `acc_${platform}`;
              const pubNorm = normalizeSocialPostUrl(publishedUrl);
              const pubId = extractCanonicalPostId(platform, publishedUrl);
              const existingIdx = syncedPosts.findIndex((sp) => {
                if (sp.socialAccountId === accountId && sp.externalKey === extKey) return true;
                if (sp.platform !== platform) return false;
                if (publishedUrl && sp.linkedVariantId === variantId && sp.externalUrl === publishedUrl) return true;
                if (pubId && (extractCanonicalPostId(platform, sp.externalUrl) === pubId || extractCanonicalPostId(platform, sp.externalId) === pubId)) return true;
                if (pubNorm && normalizeSocialPostUrl(sp.externalUrl) === pubNorm) return true;
                return false;
              });
              const thumb = resolveVariantThumbnailUrl(targetVariant, prev.media);
              if (existingIdx < 0) {
                syncedPosts = [
                  {
                    id: uid('sync'),
                    socialAccountId: accountId,
                    accountHandle: matchedAcc?.handle || capturedAccount?.handle || undefined,
                    accountName: matchedAcc?.displayName || capturedAccount?.displayName || undefined,
                    platform: targetVariant.platform,
                    externalKey: extKey,
                    externalUrl: publishedUrl || undefined,
                    title: targetVariant.title || targetPost?.title || 'Published post',
                    excerpt: targetVariant.body.slice(0, 1200),
                    thumbnailUrl: thumb,
                    mediaType: 'image',
                    platformStatus: 'published',
                    metrics: { views: 0, likes: 0, comments: 0, shares: 0 },
                    source: syncSource ?? (eventType === 'url_captured' ? 'extension_publish_capture' : 'manual'),
                    linkedVariantId: variantId,
                    publishedAt: targetVariant.publishedAt ?? now,
                    syncedAt: now,
                  },
                  ...syncedPosts,
                ];
              } else {
                const existing = syncedPosts[existingIdx];
                syncedPosts = syncedPosts.map((sp, i) =>
                  i === existingIdx
                    ? {
                        ...sp,
                        socialAccountId: capturedResolvedAcc ? accountId : sp.socialAccountId,
                        thumbnailUrl: existing.thumbnailUrl || thumb,
                        accountHandle:
                          capturedResolvedAcc?.handle ||
                          capturedAccount?.handle ||
                          existing.accountHandle ||
                          matchedAcc?.handle ||
                          undefined,
                        accountName:
                          capturedResolvedAcc?.displayName ||
                          capturedAccount?.displayName ||
                          existing.accountName ||
                          matchedAcc?.displayName ||
                          undefined,
                        excerpt:
                          targetVariant.body.length > existing.excerpt.length
                            ? targetVariant.body.slice(0, 1200)
                            : existing.excerpt,
                      }
                    : sp
                );
              }
            }
          }
          return {
            ...prev,
            accounts,
            posts,
            syncedPosts,
            events: [event, ...prev.events].slice(0, 100),
          };
        });
        if (nextAccountsSnapshot) {
          accountsRef.current = nextAccountsSnapshot;
        }
      },
      createHandoffToken: async (variantId) => {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
        const raw = `hf_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 8)}`;
        const hash = await sha256Hex(raw);
        const record: HandoffTokenRecord = {
          id: uid('ho'),
          variantId,
          tokenPreview: `${raw.slice(0, 10)}...`,
          tokenHash: hash,
          expiresAt,
          consumedAt: null,
          createdAt: now.toISOString(),
        };
        commit((prev) => ({
          ...prev,
          handoffs: [record, ...prev.handoffs].slice(0, 20),
        }));
        return record;
      },
      consumeHandoffToken: (handoffId) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          handoffs: prev.handoffs.map((h) => (h.id === handoffId ? { ...h, consumedAt: now } : h)),
        }));
      },
      addTask: (taskInput) => {
        const now = new Date().toISOString();
        const normalizedRepeat = normalizeTaskRepeatRule(taskInput.repeat);
        const newTask: WorkTask = {
          ...taskInput,
          repeat: normalizedRepeat,
          id: uid('task'),
          createdAt: now,
          updatedAt: now,
        };
        commit((prev) => ({ ...prev, tasks: [newTask, ...prev.tasks] }));
        notify('Task added', 'success');
      },
      updateTask: (taskId, patch) => {
        const now = new Date().toISOString();
        const current = queryClient.getQueryData<WorkspaceState>(queryKey) ?? emptyFallback;
        const target = current.tasks.find((t) => t.id === taskId);
        let result: { rolledOver: boolean; nextDueAt: string | null } = {
          rolledOver: false,
          nextDueAt: null,
        };
        if (target && patch.status === 'done') {
          const effectiveRepeat = normalizeTaskRepeatRule('repeat' in patch ? patch.repeat : target.repeat);
          if (effectiveRepeat && effectiveRepeat.frequency !== 'none') {
            const baseDue = 'dueAt' in patch ? patch.dueAt : target.dueAt;
            const nextDueAt = computeNextRepeatDueAt(baseDue, effectiveRepeat, current.timezone);
            if (nextDueAt) {
              result = { rolledOver: true, nextDueAt };
            }
          }
        }
        commit((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => {
            if (t.id !== taskId) return t;
            const hasRepeatPatch = 'repeat' in patch;
            const nextRepeat = hasRepeatPatch ? normalizeTaskRepeatRule(patch.repeat) : t.repeat;
            const statusChanged = patch.status !== undefined && patch.status !== t.status;
            const completedAt =
              patch.completedAt !== undefined
                ? patch.completedAt
                : statusChanged
                  ? patch.status === 'done'
                    ? now
                    : null
                  : t.completedAt;
            const merged: WorkTask = {
              ...t,
              ...patch,
              repeat: nextRepeat,
              completedAt,
              updatedAt: now,
            };
            if (patch.status === 'done' && nextRepeat && nextRepeat.frequency !== 'none') {
              const baseDue = 'dueAt' in patch ? patch.dueAt : t.dueAt;
              const nextDueAt = computeNextRepeatDueAt(baseDue, nextRepeat, prev.timezone);
              if (nextDueAt) {
                return {
                  ...merged,
                  status: 'todo',
                  dueAt: nextDueAt,
                  completedAt: null,
                };
              }
            }
            return merged;
          }),
        }));
        return result;
      },
      deleteTask: (taskId) => {
        commit((prev) => ({ ...prev, tasks: prev.tasks.filter((t) => t.id !== taskId) }));
        notify('Task deleted');
      },
      importSyncedPosts: (candidates) => {
        const now = new Date().toISOString();
        let inserted = 0;
        let updated = 0;
        commit((prev) => {
          const nextList = [...prev.syncedPosts];
          const touchedAccountIds = new Set<string>();
          const findMatchingVariant = (platform: Platform, extUrl?: string, extId?: string) => {
            const normUrl = normalizeSocialPostUrl(extUrl);
            const postId = extractCanonicalPostId(platform, extUrl) || extractCanonicalPostId(platform, extId);
            if (!normUrl && !postId) return null;
            for (const mp of prev.posts) {
              for (const v of mp.variants) {
                if (v.platform !== platform || !v.publishedUrl) continue;
                if (postId && extractCanonicalPostId(platform, v.publishedUrl) === postId) return v;
                if (normUrl && normalizeSocialPostUrl(v.publishedUrl) === normUrl) return v;
              }
            }
            return null;
          };
          const matchedExistingIds = new Set<string>();
          for (const cand of candidates) {
            const candNormUrl = normalizeSocialPostUrl(cand.externalUrl);
            const candCanonicalId =
              extractCanonicalPostId(cand.platform, cand.externalUrl) ||
              extractCanonicalPostId(cand.platform, cand.externalId);
            const isDistinctUrl =
              Boolean(candNormUrl) &&
              !/^https:\/\/[a-z0-9.-]+\/(?:[a-z0-9._-]+)?$/i.test(candNormUrl) &&
              Boolean(candCanonicalId);
            const idx = nextList.findIndex((p) => {
              if (p.socialAccountId === cand.socialAccountId && p.externalKey === cand.externalKey) {
                return true;
              }
              if (p.externalKey === cand.externalKey && p.platform === cand.platform) {
                return true;
              }
              if (p.platform !== cand.platform) return false;
              if (isDistinctUrl && normalizeSocialPostUrl(p.externalUrl) === candNormUrl) {
                return true;
              }
              if (candCanonicalId) {
                const existingId =
                  extractCanonicalPostId(p.platform, p.externalUrl) ||
                  extractCanonicalPostId(p.platform, p.externalId);
                if (existingId && existingId === candCanonicalId) return true;
              }
              return false;
            });
            const matchedVariant = findMatchingVariant(cand.platform, cand.externalUrl, cand.externalId);
            const matchedVariantThumb = matchedVariant ? resolveVariantThumbnailUrl(matchedVariant, prev.media) : undefined;
            if (idx >= 0) {
              const existing = nextList[idx];
              matchedExistingIds.add(existing.id);
              const existingPubMs = existing.publishedAt ? Date.parse(existing.publishedAt) : NaN;
              const existingSyncMs = existing.syncedAt ? Date.parse(existing.syncedAt) : NaN;
              const existingLooksLikeSyncTime =
                !existing.publishedAt ||
                !Number.isFinite(existingPubMs) ||
                (existing.source === 'extension_page_sync' &&
                  Number.isFinite(existingSyncMs) &&
                  Math.abs(existingPubMs - existingSyncMs) < 2 * 60 * 1000);
              const candPubMs = cand.publishedAt ? Date.parse(cand.publishedAt) : NaN;
              const nextPublishedAt =
                Number.isFinite(candPubMs) && existingLooksLikeSyncTime
                  ? new Date(candPubMs).toISOString()
                  : existing.publishedAt || (Number.isFinite(candPubMs) ? new Date(candPubMs).toISOString() : '');
              const candExcerpt = cand.excerpt?.trim() || '';
              const existingExcerpt = existing.excerpt?.trim() || '';
              const nextExcerpt =
                candExcerpt.length > existingExcerpt.length ? candExcerpt : existingExcerpt || candExcerpt;
              const hasRealExistingAccount = prev.accounts.some((a) => a.id === existing.socialAccountId);
              const hasRealCandAccount = prev.accounts.some((a) => a.id === cand.socialAccountId);
              const nextAccountId =
                hasRealCandAccount && (!hasRealExistingAccount || existing.source === 'extension_page_sync')
                  ? cand.socialAccountId
                  : existing.socialAccountId;
              const clearBogusThumb =
                existing.source === 'extension_page_sync' &&
                cand.source === 'extension_page_sync' &&
                cand.mediaType === 'text' &&
                !cand.thumbnailUrl &&
                !matchedVariantThumb;
              nextList[idx] = {
                ...existing,
                socialAccountId: nextAccountId,
                accountHandle: cand.accountHandle || existing.accountHandle,
                accountName: cand.accountName || existing.accountName,
                externalUrl: cand.externalUrl || existing.externalUrl,
                externalId: cand.externalId || existing.externalId,
                title: cand.title?.trim() ? cand.title : existing.title,
                excerpt: nextExcerpt,
                thumbnailUrl: clearBogusThumb
                  ? undefined
                  : cand.thumbnailUrl || existing.thumbnailUrl || matchedVariantThumb,
                mediaType: cand.mediaType || existing.mediaType,
                linkedVariantId: existing.linkedVariantId ?? cand.linkedVariantId ?? matchedVariant?.id ?? null,
                source:
                  existing.source === 'extension_publish_capture' || existing.source === 'manual'
                    ? existing.source
                    : cand.source,
                platformStatus: cand.platformStatus || existing.platformStatus,
                metrics: {
                  views: cand.metrics.views > 0 ? cand.metrics.views : existing.metrics.views,
                  likes: cand.metrics.likes > 0 ? cand.metrics.likes : existing.metrics.likes,
                  comments: cand.metrics.comments > 0 ? cand.metrics.comments : existing.metrics.comments,
                  shares: cand.metrics.shares > 0 ? cand.metrics.shares : existing.metrics.shares,
                },
                publishedAt: nextPublishedAt,
                syncedAt: now,
              };
              touchedAccountIds.add(nextAccountId);
              updated += 1;
            } else {
              const createdId = uid('sync');
              matchedExistingIds.add(createdId);
              nextList.unshift({
                ...cand,
                id: createdId,
                thumbnailUrl: cand.thumbnailUrl || matchedVariantThumb,
                linkedVariantId: cand.linkedVariantId ?? matchedVariant?.id ?? null,
                syncedAt: now,
              });
              touchedAccountIds.add(cand.socialAccountId);
              inserted += 1;
            }
          }

          // Clean up stale duplicated-image Facebook /photo/?fbid= artifacts from older extension versions
          const hasFacebookSync = candidates.some((c) => c.platform === 'facebook' && c.source === 'extension_page_sync');
          let cleanedList = nextList;
          if (hasFacebookSync) {
            const thumbCounts = new Map<string, number>();
            for (const p of nextList) {
              if (
                p.platform === 'facebook' &&
                p.source === 'extension_page_sync' &&
                touchedAccountIds.has(p.socialAccountId) &&
                p.thumbnailUrl &&
                /facebook\.com\/photo\/\?fbid=/i.test(p.externalUrl || '')
              ) {
                thumbCounts.set(p.thumbnailUrl, (thumbCounts.get(p.thumbnailUrl) || 0) + 1);
              }
            }
            cleanedList = nextList.filter((p) => {
              if (
                p.platform === 'facebook' &&
                p.source === 'extension_page_sync' &&
                touchedAccountIds.has(p.socialAccountId) &&
                !matchedExistingIds.has(p.id) &&
                p.thumbnailUrl &&
                /facebook\.com\/photo\/\?fbid=/i.test(p.externalUrl || '') &&
                (thumbCounts.get(p.thumbnailUrl) || 0) >= 2
              ) {
                return false;
              }
              return true;
            });
          }

          const accounts = prev.accounts.map((a) =>
            touchedAccountIds.has(a.id) ? { ...a, lastSyncedAt: now } : a
          );
          return { ...prev, syncedPosts: cleanedList, accounts };
        });
        notify(`Sync complete: ${inserted} new, ${updated} updated`, 'success');
        return { inserted, updated };
      },
      addMediaAsset: (assetInput) => {
        const newAsset: MediaAsset = {
          ...assetInput,
          id: uid('med'),
          deletedAt: null,
          storageDeletedAt: null,
          createdAt: new Date().toISOString(),
        };
        commit((prev) => ({ ...prev, media: [newAsset, ...prev.media] }));
        notify(`Uploaded ${newAsset.originalFilename}`, 'success');
        return newAsset;
      },
      softDeleteMedia: (mediaId) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          media: prev.media.map((m) => (m.id === mediaId ? { ...m, deletedAt: now } : m)),
        }));
        notify('Marked for R2 cleanup (24h grace period)', 'warning');
      },
      restoreMedia: (mediaId) => {
        commit((prev) => ({
          ...prev,
          media: prev.media.map((m) => (m.id === mediaId ? { ...m, deletedAt: null } : m)),
        }));
        notify('Asset restored', 'success');
      },
      purgeDeletedMedia: () => {
        const now = new Date().toISOString();
        const pending = data.media.filter((m) => m.deletedAt && !m.storageDeletedAt).length;
        if (pending === 0) {
          notify('No soft-deleted files awaiting R2 purge');
          return 0;
        }
        commit((prev) => ({
          ...prev,
          media: prev.media.map((m) =>
            m.deletedAt && !m.storageDeletedAt ? { ...m, storageDeletedAt: now } : m
          ),
        }));
        notify(`Purged ${pending} orphaned object${pending === 1 ? '' : 's'} from storage queue`, 'success');
        return pending;
      },
      upsertSelectorConfig: (config, notes) => {
        const now = new Date().toISOString();
        commit((prev) => {
          const existing = prev.selectorConfigs.findIndex(
            (s) => s.platform === config.platform && s.surface === config.surface
          );
          const record = {
            id: existing >= 0 ? prev.selectorConfigs[existing].id : uid('sel'),
            platform: config.platform,
            surface: config.surface,
            version: config.version,
            minExtensionVersion: '1.0.0',
            status: 'active' as const,
            notes,
            config,
            updatedAt: now,
          };
          const selectorConfigs =
            existing >= 0
              ? prev.selectorConfigs.map((s, i) => (i === existing ? record : s))
              : [record, ...prev.selectorConfigs];
          return { ...prev, selectorConfigs };
        });
        notify(`Saved selector config for ${PLATFORM_SPECS[config.platform].name} v${config.version}`, 'success');
      },
      upsertSyncedAccounts: (detected, options) => {
        if (!Array.isArray(detected) || detected.length === 0) {
          return { added: 0, updated: 0 };
        }
        const now = new Date().toISOString();
        let added = 0;
        let updated = 0;
        let lastTouchedLabel = '';
        let nextAccountsSnapshot: SocialAccount[] | null = null;

        commit((prev) => {
          const rec = reconcileDetectedAccounts(prev.accounts, detected, now);
          added = rec.added;
          updated = rec.updated;
          lastTouchedLabel = rec.lastTouchedLabel;
          nextAccountsSnapshot = rec.nextAccounts;
          return { ...prev, accounts: rec.nextAccounts };
        });

        if (nextAccountsSnapshot) {
          accountsRef.current = nextAccountsSnapshot;
        }
        if (!options?.silent && (added > 0 || updated > 0)) {
          if (added > 0 && updated === 0) {
            notify(
              added === 1 ? `Connected ${lastTouchedLabel}` : `Connected ${added} accounts via extension`,
              'success'
            );
          } else if (updated > 0 && added === 0) {
            notify(
              updated === 1 ? `Updated ${lastTouchedLabel}` : `Updated ${updated} accounts via extension`,
              'success'
            );
          } else {
            notify(`Synced ${added + updated} accounts via extension`, 'success');
          }
        }
        return { added, updated };
      },
      requestExtensionAccountScan,
      deleteAccount: (accountId) => {
        commit((prev) => ({
          ...prev,
          accounts: prev.accounts.filter((a) => a.id !== accountId),
          posts: prev.posts.map((p) => ({
            ...p,
            variants: p.variants.map((v) =>
              v.socialAccountId === accountId ? { ...v, socialAccountId: null } : v
            ),
          })),
        }));
        notify('Account removed');
      },
      updateSyncedPost: (syncedPostId, patch) => {
        commit((prev) => ({
          ...prev,
          syncedPosts: prev.syncedPosts.map((sp) =>
            sp.id === syncedPostId ? { ...sp, ...patch } : sp
          ),
        }));
      },
      deleteSyncedPost: (syncedPostId) => {
        commit((prev) => ({
          ...prev,
          syncedPosts: prev.syncedPosts.filter((sp) => sp.id !== syncedPostId),
        }));
        notify('Synced post removed');
      },
      deleteSyncedPosts: (syncedPostIds) => {
        const idSet = new Set(syncedPostIds);
        if (idSet.size === 0) return 0;
        let removed = 0;
        commit((prev) => {
          const next = prev.syncedPosts.filter((sp) => !idSet.has(sp.id));
          removed = prev.syncedPosts.length - next.length;
          return removed > 0 ? { ...prev, syncedPosts: next } : prev;
        });
        if (removed > 0) {
          notify(`Removed ${removed} synced post${removed === 1 ? '' : 's'}`);
        }
        return removed;
      },
      addMaterial: (materialInput) => {
        const now = new Date().toISOString();
        const created: SavedMaterial = {
          ...materialInput,
          id: uid('mat'),
          savedAt: now,
          updatedAt: now,
        };
        commit((prev) => ({
          ...prev,
          materials: [created, ...(prev.materials ?? [])],
        }));
        notify(`Saved "${created.title.slice(0, 48)}" to Materials`, 'success');
        return created;
      },
      saveMaterials: (candidates) => {
        const now = new Date().toISOString();
        let inserted = 0;
        let updated = 0;
        const normalizeMaterialUrl = (raw: string) => {
          try {
            const p = new URL(raw.trim());
            p.hash = '';
            return p.toString().replace(/\/+$/, '').toLowerCase();
          } catch {
            return raw.trim().toLowerCase();
          }
        };
        commit((prev) => {
          const nextList = [...(prev.materials ?? [])];
          for (const cand of candidates) {
            const normCand = normalizeMaterialUrl(cand.sourceUrl);
            const idx = nextList.findIndex((m) => normalizeMaterialUrl(m.sourceUrl) === normCand);
            if (idx >= 0) {
              const existing = nextList[idx];
              const cleanedExistingTags = (existing.tags ?? []).filter((tag) => !/^\d+$/.test(tag.trim()));
              nextList[idx] = {
                ...existing,
                title: cand.title || existing.title,
                content: cand.content || existing.content,
                excerpt: cand.excerpt || existing.excerpt,
                siteName: cand.siteName || existing.siteName,
                author: cand.author || existing.author,
                thumbnailUrl: cand.thumbnailUrl || existing.thumbnailUrl,
                imageUrls: cand.imageUrls && cand.imageUrls.length > 0 ? cand.imageUrls : existing.imageUrls,
                videoUrl: cand.videoUrl || existing.videoUrl,
                embedUrl: cand.embedUrl || existing.embedUrl,
                mediaType: cand.mediaType || existing.mediaType,
                publishedAt: cand.publishedAt || existing.publishedAt,
                metrics: cand.metrics
                  ? {
                      views: cand.metrics.views ?? existing.metrics?.views,
                      likes: cand.metrics.likes ?? existing.metrics?.likes,
                      reposts: cand.metrics.reposts ?? existing.metrics?.reposts,
                      comments: cand.metrics.comments ?? existing.metrics?.comments,
                      bookmarks: cand.metrics.bookmarks ?? existing.metrics?.bookmarks,
                    }
                  : existing.metrics,
                tags: cand.tags.length > 0 ? cand.tags : cleanedExistingTags,
                platform: cand.platform || existing.platform,
                sourceType: cand.sourceType,
                updatedAt: now,
              };
              updated++;
            } else {
              nextList.unshift({
                ...cand,
                id: uid('mat'),
                savedAt: now,
                updatedAt: now,
              });
              inserted++;
            }
          }
          return { ...prev, materials: nextList.slice(0, 200) };
        });
        const total = inserted + updated;
        if (total === 1 && candidates[0]) {
          notify(
            updated > 0
              ? `Updated "${candidates[0].title.slice(0, 44)}" in Materials`
              : `Saved "${candidates[0].title.slice(0, 44)}" to Materials`,
            'success'
          );
        } else if (total > 1) {
          notify(`Saved ${inserted} new, updated ${updated} materials`, 'success');
        }
        return { inserted, updated };
      },
      updateMaterial: (materialId, patch) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          materials: (prev.materials ?? []).map((m) =>
            m.id === materialId ? { ...m, ...patch, updatedAt: now } : m
          ),
        }));
      },
      deleteMaterial: (materialId) => {
        commit((prev) => ({
          ...prev,
          materials: (prev.materials ?? []).filter((m) => m.id !== materialId),
        }));
        notify('Material deleted');
      },
      deleteMaterials: (materialIds) => {
        const idSet = new Set(materialIds);
        if (idSet.size === 0) return 0;
        let removed = 0;
        commit((prev) => {
          const list = prev.materials ?? [];
          const next = list.filter((m) => !idSet.has(m.id));
          removed = list.length - next.length;
          return removed > 0 ? { ...prev, materials: next } : prev;
        });
        if (removed > 0) {
          notify(`Deleted ${removed} material${removed === 1 ? '' : 's'}`);
        }
        return removed;
      },
      addProject: (projectInput) => {
        const now = new Date().toISOString();
        const created: ProjectItem = {
          ...projectInput,
          id: uid('proj'),
          createdAt: now,
          updatedAt: now,
        };
        commit((prev) => ({
          ...prev,
          projects: [created, ...(prev.projects ?? [])],
        }));
        notify(`Created project: ${created.name}`, 'success');
        return created;
      },
      updateProject: (projectId, patch) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          projects: (prev.projects ?? []).map((p) =>
            p.id === projectId ? { ...p, ...patch, updatedAt: now } : p
          ),
        }));
      },
      deleteProject: (projectId) => {
        commit((prev) => ({
          ...prev,
          projects: (prev.projects ?? []).filter((p) => p.id !== projectId),
          posts: prev.posts.map((p) => (p.projectId === projectId ? { ...p, projectId: null } : p)),
          tasks: prev.tasks.map((t) => (t.projectId === projectId ? { ...t, projectId: null } : t)),
          materials: (prev.materials ?? []).map((m) =>
            m.projectId === projectId ? { ...m, projectId: null } : m
          ),
        }));
        notify('Project deleted');
      },
      addFeedSubscription: (subInput) => {
        const created: FeedSubscriptionConfig = {
          ...subInput,
          id: uid('fsub'),
          lastFetchedAt: null,
          lastError: null,
        };
        commit((prev) => {
          const base = prev.feedSubscriptions ?? DEFAULT_FEED_SUBSCRIPTIONS;
          return {
            ...prev,
            feedSubscriptions: [created, ...base],
          };
        });
        notify(`Subscribed to ${created.label}`, 'success');
        return created;
      },
      updateFeedSubscription: (subId, patch) => {
        commit((prev) => {
          const base = prev.feedSubscriptions ?? DEFAULT_FEED_SUBSCRIPTIONS;
          return {
            ...prev,
            feedSubscriptions: base.map((s) => (s.id === subId ? { ...s, ...patch } : s)),
          };
        });
      },
      deleteFeedSubscription: (subId) => {
        commit((prev) => {
          const base = prev.feedSubscriptions ?? DEFAULT_FEED_SUBSCRIPTIONS;
          return {
            ...prev,
            feedSubscriptions: base.filter((s) => s.id !== subId),
            feedItems: (prev.feedItems ?? []).filter((item) => item.subscriptionId !== subId),
          };
        });
        notify('Feed subscription removed');
      },
      resetFeedSubscriptions: () => {
        commit((prev) => ({
          ...prev,
          feedSubscriptions: DEFAULT_FEED_SUBSCRIPTIONS.map((s) => ({ ...s })),
          feedItems: [],
        }));
        notify('Updated feeds to Tech & Finance defaults', 'success');
      },
      applyFeedFetchResults: (results) => {
        let added = 0;
        let updated = 0;
        let failed = 0;
        let urlMerged = 0;
        commit((prev) => {
          const baseSubs = prev.feedSubscriptions ?? DEFAULT_FEED_SUBSCRIPTIONS;
          const resultMap = new Map(results.map((r) => [r.subscriptionId, r]));
          const nextSubs = baseSubs.map((sub) => {
            const res = resultMap.get(sub.id);
            if (!res) return sub;
            return {
              ...sub,
              lastFetchedAt: res.fetchedAt,
              lastError: res.ok ? null : res.error || 'Sync failed',
            };
          });

          const byKey = new Map<string, FeedArticleItem>();
          for (const existing of prev.feedItems ?? []) {
            byKey.set(existing.externalKey, existing);
          }

          for (const res of results) {
            if (!res.ok) {
              failed++;
              continue;
            }
            for (const item of res.items) {
              if (byKey.has(item.externalKey)) {
                const old = byKey.get(item.externalKey)!;
                byKey.set(item.externalKey, {
                  ...old,
                  ...item,
                  id: old.id,
                  summary: item.summary || old.summary,
                  thumbnailUrl: item.thumbnailUrl || old.thumbnailUrl,
                  mergedSources: old.mergedSources,
                  relatedUrls: old.relatedUrls,
                  score: old.score,
                  scoreReason: old.scoreReason,
                  aiSummary: old.aiSummary,
                  tags: old.tags,
                  profileId: old.profileId,
                  whyNow: old.whyNow,
                  contentAngle: old.contentAngle,
                  clusterDuplicateCount: old.clusterDuplicateCount,
                  curatedAt: old.curatedAt,
                });
                updated++;
              } else {
                byKey.set(item.externalKey, item);
                added++;
              }
            }
          }

          const deduped = mergeCrossSourceFeedItems(Array.from(byKey.values()));
          urlMerged = deduped.mergedCount;
          const merged = deduped.items
            .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
            .slice(0, 220);

          return {
            ...prev,
            feedSubscriptions: nextSubs,
            feedItems: merged,
          };
        });
        return { added, updated, failed, urlMerged };
      },
      setFeedCurationConfig: (patch) => {
        commit((prev) => ({
          ...prev,
          feedCurationConfig: {
            ...(prev.feedCurationConfig ?? DEFAULT_FEED_CURATION_CONFIG),
            ...patch,
          },
        }));
      },
      applyFeedCurationResults: (result) => {
        commit((prev) => {
          const updatesById = new Map(result.curatedItems.map((u) => [u.id, u]));
          const droppedIds = new Set(Object.keys(result.droppedDuplicateMap));
          const nextItems: FeedArticleItem[] = [];
          for (const item of prev.feedItems ?? []) {
            if (droppedIds.has(item.id)) continue;
            const upd = updatesById.get(item.id);
            if (!upd) {
              nextItems.push(item);
              continue;
            }
            nextItems.push({
              ...item,
              score: upd.score,
              scoreReason: upd.scoreReason,
              aiSummary: upd.aiSummary,
              tags: upd.tags,
              profileId: upd.profileId,
              whyNow: upd.whyNow ?? item.whyNow,
              contentAngle: upd.contentAngle ?? item.contentAngle,
              mergedSources: upd.mergedSources ?? item.mergedSources,
              relatedUrls: upd.relatedUrls ?? item.relatedUrls,
              clusterDuplicateCount: upd.clusterDuplicateCount ?? item.clusterDuplicateCount,
              curatedAt: upd.curatedAt,
            });
          }
          const nextBriefing: FeedBriefingDigest = result.briefing;
          return {
            ...prev,
            feedItems: nextItems,
            feedBriefing: nextBriefing,
          };
        });
      },
      clearFeedBriefing: () => {
        commit((prev) => ({
          ...prev,
          feedBriefing: null,
        }));
      },
      dismissFeedItem: (itemId) => {
        commit((prev) => ({
          ...prev,
          feedItems: (prev.feedItems ?? []).filter((item) => item.id !== itemId),
          feedBriefing: prev.feedBriefing
            ? {
                ...prev.feedBriefing,
                highlights: prev.feedBriefing.highlights.filter((h) => h.itemId !== itemId),
              }
            : null,
        }));
      },
      clearFeedItems: (subscriptionId) => {
        commit((prev) => ({
          ...prev,
          feedItems: subscriptionId
            ? (prev.feedItems ?? []).filter((item) => item.subscriptionId !== subscriptionId)
            : [],
          feedBriefing: subscriptionId ? prev.feedBriefing : null,
        }));
        notify(subscriptionId ? 'Cleared items for this feed' : 'Cleared feed inbox');
      },
      addPendingCapture,
      removePendingCapture,
      extVersion,
      requestExtensionSyncPull,
      resetWorkspace: () => {
        if (!userId) return;
        if (!isDemoUser) {
          notify('Reset Demo Data is only available for the sandbox demo account.', 'error');
          return;
        }
        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        pendingSaveRef.current = null;
        const capturedUserId = userId;
        void resetWorkspaceSnapshot().then((res) => {
          if (activeUserIdRef.current !== capturedUserId) return;
          if (!res.ok) {
            notify(res.error || 'Failed to reset demo workspace', 'error');
            return;
          }
          const seed = createSeedWorkspace();
          queryClient.setQueryData(queryKey, seed);
          writeCachedWorkspace(capturedUserId, seed);
          void saveWorkspaceSnapshot(seed);
          notify('Demo workspace reset to starter dataset', 'success');
        });
      },
    };
  }, [addPendingCapture, commit, dismissToast, emptyFallback, extVersion, isDemoUser, notify, query.data, query.isFetching, queryClient, queryKey, removePendingCapture, requestExtensionAccountScan, requestExtensionSyncPull, theme, toggleTheme, toasts, user, userId]);

  const recordPublishEventRef = useRef(value.recordPublishEvent);
  recordPublishEventRef.current = value.recordPublishEvent;
  const upsertSyncedAccountsRef = useRef(value.upsertSyncedAccounts);
  upsertSyncedAccountsRef.current = value.upsertSyncedAccounts;
  const importSyncedPostsRef = useRef(value.importSyncedPosts);
  importSyncedPostsRef.current = value.importSyncedPosts;
  const saveMaterialsRef = useRef(value.saveMaterials);
  saveMaterialsRef.current = value.saveMaterials;
  const accountsRef = useRef(value.data.accounts);
  accountsRef.current = value.data.accounts;
  const hasWorkspaceData = Boolean(query.data && !query.isPlaceholderData);

  // Global listener for extension readiness and read-only single-page sync batches + saved materials
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const validPlatforms = new Set<string>(PLATFORM_VALUES);

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'POSTROUTER_EXTENSION_READY') {
        setExtVersion(typeof msg.version === 'string' ? msg.version : '1.0.0');
        if (userId && hasWorkspaceData) {
          window.postMessage({ type: 'POSTROUTER_PULL_SYNC' }, window.location.origin);
          window.postMessage({ type: 'POSTROUTER_PULL_MATERIALS' }, window.location.origin);
        }
        return;
      }

      if (msg.type === 'POSTROUTER_SYNC_BATCH') {
        if (!userId || !hasWorkspaceData) return;
        const batches = Array.isArray(msg.batches) ? msg.batches : [];
        if (batches.length === 0) {
          if (msg.manual) {
            notify('No queued sync posts found in extension yet.', 'neutral');
          }
          return;
        }
        const batchIds: string[] = [];
        const candidates: Omit<SyncedExternalPost, 'id' | 'syncedAt'>[] = [];
        const detectedAccounts: DetectedSocialAccountInput[] = [];
        const seenDetectedKeys = new Set<string>();
        const normHandle = (h?: unknown) =>
          typeof h === 'string'
            ? h
                .trim()
                .toLowerCase()
                .replace(/^@+/, '')
                .replace(/^(?:u|user)\//i, '')
                .replace(/\/+$/, '')
            : '';
        const normDistinctUrl = (u?: unknown) => {
          if (typeof u !== 'string' || !u.trim()) return '';
          try {
            const p = new URL(u.trim());
            const path = p.pathname.toLowerCase().replace(/\/+$/, '');
            if (!path || path === '/home' || path === '/feed' || path === '/me') return '';
            if (/^\/new\/note-manager|^\/creator-micro\/content|^\/platform\/upload-manager/.test(path)) {
              return '';
            }
            return `${p.origin.toLowerCase()}${path}`;
          } catch {
            return '';
          }
        };

        for (const batch of batches) {
          if (!batch || typeof batch !== 'object' || typeof batch.id !== 'string') continue;
          batchIds.push(batch.id);
          const batchPlatform = typeof batch.platform === 'string' ? batch.platform : '';
          const batchAccount =
            batch.account && typeof batch.account === 'object' ? (batch.account as Record<string, unknown>) : null;
          if (validPlatforms.has(batchPlatform) && batchAccount) {
            const bHandle = typeof batchAccount.handle === 'string' ? batchAccount.handle.trim() : '';
            const bName = typeof batchAccount.displayName === 'string' ? batchAccount.displayName.trim() : '';
            if (bHandle || bName) {
              const dedupKey = `${batchPlatform}:${normHandle(bHandle) || bName.toLowerCase()}`;
              if (!seenDetectedKeys.has(dedupKey)) {
                seenDetectedKeys.add(dedupKey);
                detectedAccounts.push({
                  platform: batchPlatform as Platform,
                  handle: bHandle || undefined,
                  displayName: bName || undefined,
                  profileUrl:
                    typeof batchAccount.profileUrl === 'string' ? batchAccount.profileUrl : undefined,
                  creatorUrl:
                    typeof batchAccount.creatorUrl === 'string' ? batchAccount.creatorUrl : undefined,
                  pageUrl: typeof batch.pageUrl === 'string' ? batch.pageUrl : undefined,
                });
              }
            }
          }
        }

        // Upsert parsed accounts first so newly added accounts are immediately available for post linking
        if (detectedAccounts.length > 0) {
          const hasAnyPostItems = batches.some(
            (b: unknown) =>
              Boolean(b && typeof b === 'object' && Array.isArray((b as { items?: unknown[] }).items) && (b as { items: unknown[] }).items.length > 0)
          );
          upsertSyncedAccountsRef.current(detectedAccounts, { silent: hasAnyPostItems });
        }

        const matchAccount = (
          platform: Platform,
          rawHandle: unknown,
          rawName: unknown,
          pageUrl: unknown
        ): SocialAccount | undefined => {
          const platformAccounts = accountsRef.current.filter((a) => a.platform === platform);
          if (platformAccounts.length === 0) return undefined;
          const targetHandle = normHandle(rawHandle);
          if (targetHandle) {
            const byHandle = platformAccounts.find((a) => normHandle(a.handle) === targetHandle);
            if (byHandle) return byHandle;
          }
          const targetPage = normDistinctUrl(pageUrl);
          if (targetPage) {
            const byUrl = platformAccounts.find((a) => {
              const pUrl = normDistinctUrl(a.profileUrl);
              const cUrl = normDistinctUrl(a.creatorUrl);
              return (pUrl && targetPage.startsWith(pUrl)) || (cUrl && targetPage.startsWith(cUrl));
            });
            if (byUrl) return byUrl;
          }
          const targetName = typeof rawName === 'string' ? rawName.trim().toLowerCase() : '';
          if (targetName) {
            const byName = platformAccounts.find((a) => a.displayName.trim().toLowerCase() === targetName);
            if (byName) return byName;
          }
          return platformAccounts[0];
        };

        for (const batch of batches) {
          if (!batch || typeof batch !== 'object' || typeof batch.id !== 'string') continue;
          const batchAccount =
            batch.account && typeof batch.account === 'object' ? (batch.account as Record<string, unknown>) : null;
          const rawItems = Array.isArray(batch.items) ? batch.items : [];
          for (const raw of rawItems) {
            if (!raw || typeof raw !== 'object') continue;
            const platform = String(raw.platform || batch.platform || '');
            if (!validPlatforms.has(platform)) continue;
            const typedPlatform = platform as Platform;
            const externalUrl =
              typeof raw.externalUrl === 'string' && raw.externalUrl.startsWith('https://')
                ? raw.externalUrl
                : undefined;
            const thumbnailUrl =
              typeof raw.thumbnailUrl === 'string' && raw.thumbnailUrl.startsWith('https://')
                ? raw.thumbnailUrl
                : undefined;
            const externalKey =
              typeof raw.externalKey === 'string' && raw.externalKey.trim()
                ? raw.externalKey.trim()
                : externalUrl
                  ? `url:${externalUrl}`
                  : '';
            if (!externalKey) continue;
            const rawHandle =
              typeof raw.accountHandle === 'string' && raw.accountHandle.trim()
                ? raw.accountHandle.trim()
                : typeof batchAccount?.handle === 'string' && batchAccount.handle.trim()
                  ? batchAccount.handle.trim()
                  : undefined;
            const rawName =
              typeof raw.accountName === 'string' && raw.accountName.trim()
                ? raw.accountName.trim()
                : typeof batchAccount?.displayName === 'string' && batchAccount.displayName.trim()
                  ? batchAccount.displayName.trim()
                  : undefined;
            const matchingAcc = matchAccount(typedPlatform, rawHandle, rawName, batch.pageUrl);
            const safeNum = (v: unknown) => {
              const n = Number(v);
              return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
            };
            const mediaType =
              raw.mediaType === 'video' || raw.mediaType === 'text' || raw.mediaType === 'document'
                ? raw.mediaType
                : 'image';
            const parsedPublished =
              typeof raw.publishedAt === 'string' && raw.publishedAt.trim() && Number.isFinite(Date.parse(raw.publishedAt))
                ? new Date(Date.parse(raw.publishedAt)).toISOString()
                : '';
            candidates.push({
              socialAccountId: matchingAcc?.id ?? `acc_${typedPlatform}`,
              accountHandle: rawHandle || matchingAcc?.handle || undefined,
              accountName: rawName || matchingAcc?.displayName || undefined,
              platform: typedPlatform,
              externalKey,
              externalId: typeof raw.externalId === 'string' ? raw.externalId : undefined,
              externalUrl,
              title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 120) : `${PLATFORM_SPECS[typedPlatform].shortName} post`,
              excerpt: typeof raw.excerpt === 'string' ? raw.excerpt.trim().slice(0, 1200) : '',
              thumbnailUrl,
              mediaType,
              platformStatus: 'published',
              metrics: {
                views: safeNum(raw.metrics?.views),
                likes: safeNum(raw.metrics?.likes),
                comments: safeNum(raw.metrics?.comments),
                shares: safeNum(raw.metrics?.shares),
              },
              source: 'extension_page_sync',
              linkedVariantId: null,
              publishedAt: parsedPublished,
            });
          }
        }
        if (candidates.length > 0) {
          importSyncedPostsRef.current(candidates);
        }
        if (batchIds.length > 0) {
          window.postMessage({ type: 'POSTROUTER_ACK_SYNC', batchIds }, window.location.origin);
        }
      }

      if (msg.type === 'POSTROUTER_MATERIAL_BATCH') {
        if (!userId || !hasWorkspaceData) return;
        const items = Array.isArray(msg.items) ? msg.items : [];
        if (items.length === 0) return;

        const ackIds: string[] = [];
        const validItems: Omit<SavedMaterial, 'id' | 'savedAt' | 'updatedAt'>[] = [];
        const sanitizeUrl = (u: unknown, httpsOnly = false) => {
          if (typeof u !== 'string' || !u.trim()) return undefined;
          try {
            const parsed = new URL(u.trim());
            if (httpsOnly ? parsed.protocol !== 'https:' : parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
              return undefined;
            }
            return parsed.toString().slice(0, 1000);
          } catch {
            return undefined;
          }
        };

        for (const raw of items) {
          if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
          ackIds.push(raw.id);
          const sourceUrl = sanitizeUrl(raw.sourceUrl, false);
          if (!sourceUrl) continue;
          const rawTitle = typeof raw.title === 'string' ? raw.title.trim() : '';
          if (!rawTitle) continue;
          const platformStr = typeof raw.platform === 'string' ? raw.platform : '';
          const platform = validPlatforms.has(platformStr) ? (platformStr as Platform) : undefined;
          const sourceType = raw.sourceType === 'platform' || platform ? 'platform' : 'blog';
          const tags = Array.isArray(raw.tags)
            ? raw.tags
                .filter(
                  (tag: unknown): tag is string =>
                    typeof tag === 'string' &&
                    tag.trim().length > 0 &&
                    !/^\d+$/.test(tag.trim()) &&
                    /[A-Za-z\u4e00-\u9fa5]/.test(tag.trim())
                )
                .map((tag: string) => tag.trim().slice(0, 40))
                .slice(0, 24)
            : [];
          const sanitizeEmbedUrl = (u: unknown) => {
            const safe = sanitizeUrl(u, true);
            if (!safe) return undefined;
            try {
              const p = new URL(safe);
              const h = p.hostname.toLowerCase();
              const allowed =
                ((h === 'www.youtube.com' || h === 'www.youtube-nocookie.com') && p.pathname.startsWith('/embed/')) ||
                (h === 'player.vimeo.com' && p.pathname.startsWith('/video/')) ||
                (h === 'player.bilibili.com' && p.pathname.startsWith('/player.html')) ||
                (h === 'www.loom.com' && p.pathname.startsWith('/embed/')) ||
                (h === 'www.tiktok.com' && p.pathname.startsWith('/embed/')) ||
                (h === 'www.instagram.com' && /^\/(?:p|reel)\/[A-Za-z0-9_-]+\/embed\/?$/i.test(p.pathname)) ||
                (h === 'platform.twitter.com' && p.pathname === '/embed/Tweet.html') ||
                (h === 'fast.wistia.net' && p.pathname.startsWith('/embed/'));
              return allowed ? p.toString().slice(0, 1000) : undefined;
            } catch {
              return undefined;
            }
          };
          const imageUrls = Array.isArray(raw.imageUrls)
            ? raw.imageUrls
                .map((u: unknown) => sanitizeUrl(u, true))
                .filter((u: string | undefined): u is string => Boolean(u))
                .slice(0, 9)
            : [];
          const videoUrl = sanitizeUrl(raw.videoUrl, true);
          const embedUrl = sanitizeEmbedUrl(raw.embedUrl);
          const thumbnailUrl = sanitizeUrl(raw.thumbnailUrl, true) || imageUrls[0];
          const mediaType =
            raw.mediaType === 'video' || videoUrl || embedUrl
              ? 'video'
              : raw.mediaType === 'image' || imageUrls.length > 0 || thumbnailUrl
                ? 'image'
                : 'text';
          const parsedPublishedAt =
            typeof raw.publishedAt === 'string' &&
            raw.publishedAt.trim() &&
            Number.isFinite(Date.parse(raw.publishedAt))
              ? new Date(Date.parse(raw.publishedAt)).toISOString()
              : undefined;
          const safeMetric = (v: unknown) => {
            const n = Number(v);
            return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
          };
          const rawMetrics =
            raw.metrics && typeof raw.metrics === 'object'
              ? (raw.metrics as Record<string, unknown>)
              : null;
          const cleanedMetrics = rawMetrics
            ? {
                views: safeMetric(rawMetrics.views),
                likes: safeMetric(rawMetrics.likes),
                reposts: safeMetric(rawMetrics.reposts),
                comments: safeMetric(rawMetrics.comments),
                bookmarks: safeMetric(rawMetrics.bookmarks),
              }
            : undefined;
          const hasMetrics = Boolean(
            cleanedMetrics &&
              Object.values(cleanedMetrics).some((val) => typeof val === 'number' && val > 0)
          );

          validItems.push({
            title: rawTitle.slice(0, 200),
            content: typeof raw.content === 'string' ? raw.content.trim().slice(0, 30000) : '',
            excerpt: typeof raw.excerpt === 'string' ? raw.excerpt.trim().slice(0, 1000) : '',
            sourceUrl,
            sourceType,
            platform,
            siteName: typeof raw.siteName === 'string' ? raw.siteName.trim().slice(0, 120) : '',
            author: typeof raw.author === 'string' ? raw.author.trim().slice(0, 120) : '',
            thumbnailUrl,
            imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
            videoUrl,
            embedUrl,
            mediaType,
            publishedAt: parsedPublishedAt,
            metrics: hasMetrics ? cleanedMetrics : undefined,
            tags,
            notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 2000) : '',
          });
        }

        if (validItems.length > 0) {
          saveMaterialsRef.current(validItems);
        }
        if (ackIds.length > 0) {
          window.postMessage({ type: 'POSTROUTER_ACK_MATERIALS', itemIds: ackIds }, window.location.origin);
        }
      }
    };

    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'POSTROUTER_PING' }, window.location.origin);
    if (userId && hasWorkspaceData) {
      window.postMessage({ type: 'POSTROUTER_PULL_SYNC' }, window.location.origin);
      window.postMessage({ type: 'POSTROUTER_PULL_MATERIALS' }, window.location.origin);
    }

    const pullIfReady = () => {
      if (userId && hasWorkspaceData) {
        window.postMessage({ type: 'POSTROUTER_PULL_SYNC' }, window.location.origin);
        window.postMessage({ type: 'POSTROUTER_PULL_MATERIALS' }, window.location.origin);
      }
    };
    window.addEventListener('focus', pullIfReady);
    document.addEventListener('visibilitychange', pullIfReady);

    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('focus', pullIfReady);
      document.removeEventListener('visibilitychange', pullIfReady);
    };
  }, [hasWorkspaceData, notify, userId]);

  // Global poller for auto-captured published post links across all routes (immediately on load/focus + every 3.5s)
  useEffect(() => {
    if (!userId || !hasWorkspaceData || pendingCaptures.length === 0) return;
    let cancelled = false;
    let inFlight = false;

    const checkPending = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const snapshot = [...pendingCaptures];
        for (const item of snapshot) {
          if (cancelled) break;
          if (Date.now() - item.createdAt > PENDING_CAPTURE_TTL_MS) {
            removePendingCapture(item.handoffId);
            continue;
          }
          const res = await getServerHandoffStatus(item.handoffId);
          if (cancelled || !res.ok) continue;
          if (res.publishedUrl) {
            removePendingCapture(item.handoffId);
            recordPublishEventRef.current({
              postId: item.postId,
              variantId: item.variantId,
              platform: item.platform,
              actorType: 'extension',
              eventType: 'url_captured',
              note: res.lastEventNote || `Auto-captured published link: ${res.publishedUrl}`,
              nextStatus: 'published',
              publishedUrl: res.publishedUrl,
              syncSource: 'extension_publish_capture',
              capturedAccount: res.publishedAccount ?? undefined,
            });
            notify(
              `Captured & saved live link from ${PLATFORM_SPECS[item.platform].shortName}`,
              'success'
            );
          }
        }
      } finally {
        inFlight = false;
      }
    };

    void checkPending();
    const timer = window.setInterval(() => {
      void checkPending();
    }, 3500);
    const onFocus = () => {
      void checkPending();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [hasWorkspaceData, notify, pendingCaptures, removePendingCapture, userId]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
