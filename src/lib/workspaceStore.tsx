import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './auth';
import {
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  type ApiKeyRecord,
  type DeclarativeSelectorConfig,
  type HandoffTokenRecord,
  type MasterPost,
  type MediaAsset,
  type Platform,
  type PostVariant,
  type PublishEvent,
  type SocialAccount,
  type SyncedExternalPost,
  type VariantStatus,
  type WorkspaceMode,
  type WorkspaceState,
  type WorkTask,
} from './schemas';
import { createEmptyWorkspace, createSeedWorkspace } from './seedData';
import {
  fetchWorkspaceSnapshot,
  resetWorkspaceSnapshot,
  saveWorkspaceSnapshot,
} from './workspaceApi';
import { getServerHandoffStatus } from './extensionApi';
import { sha256Hex, uid } from './utils';

const LEGACY_STORAGE_KEYS = [
  'postrouter_workspace_v1',
  'postroute_workspace_v1',
  'draftport_workspace_v1',
];
const THEME_KEY = 'postrouter_theme';
const PENDING_CAPTURES_KEY = 'postrouter_pending_captures';
const PENDING_CAPTURE_TTL_MS = 35 * 60 * 1000;
export const WORKSPACE_QUERY_KEY = ['workspace'] as const;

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
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  toasts: ToastItem[];
  notify: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  updateWorkspaceSettings: (patch: Partial<Pick<WorkspaceState, 'workspaceName' | 'ownerName' | 'ownerRole' | 'timezone'>>) => void;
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
  }) => void;
  createHandoffToken: (variantId: string) => Promise<HandoffTokenRecord>;
  consumeHandoffToken: (handoffId: string) => void;
  addPendingCapture: (entry: PendingCapture) => void;
  removePendingCapture: (handoffId: string) => void;
  extVersion: string | null;
  requestExtensionSyncPull: () => void;
  addTask: (task: Omit<WorkTask, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateTask: (taskId: string, patch: Partial<WorkTask>) => void;
  deleteTask: (taskId: string) => void;
  importSyncedPosts: (candidates: Omit<SyncedExternalPost, 'id' | 'syncedAt'>[]) => { inserted: number; updated: number };
  addMediaAsset: (asset: Omit<MediaAsset, 'id' | 'createdAt' | 'deletedAt' | 'storageDeletedAt'>) => MediaAsset;
  softDeleteMedia: (mediaId: string) => void;
  restoreMedia: (mediaId: string) => void;
  purgeDeletedMedia: () => number;
  upsertSelectorConfig: (config: DeclarativeSelectorConfig, notes: string) => void;
  createApiKey: (name: string) => Promise<{ record: ApiKeyRecord; rawToken: string }>;
  revokeApiKey: (keyId: string) => void;
  updateAccount: (accountId: string, patch: Partial<SocialAccount>) => void;
  addAccount: (account: Omit<SocialAccount, 'id' | 'lastSyncedAt'>) => void;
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

  useEffect(() => {
    clearLegacyWorkspaceStorage();
  }, []);

  useEffect(() => {
    activeUserIdRef.current = userId;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, [userId]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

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

  const query = useQuery({
    queryKey,
    enabled: Boolean(userId),
    staleTime: 30_000,
    queryFn: async () => {
      const res = await fetchWorkspaceSnapshot();
      if (!res.ok) {
        return emptyFallback;
      }
      if (res.state) {
        return res.state;
      }
      if (res.isDemo) {
        const seed = createSeedWorkspace();
        void saveWorkspaceSnapshot(seed);
        return seed;
      }
      return createEmptyWorkspace(user ? { name: user.name, role: user.role } : undefined);
    },
  });

  const scheduleServerSave = useCallback(
    (nextState: WorkspaceState, expectedUserId: string | null) => {
      if (!expectedUserId) return;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        if (activeUserIdRef.current !== expectedUserId) return;
        void saveWorkspaceSnapshot(nextState);
      }, 400);
    },
    []
  );

  const commit = useCallback(
    (updater: (prev: WorkspaceState) => WorkspaceState) => {
      const current = queryClient.getQueryData<WorkspaceState>(queryKey) ?? emptyFallback;
      const next = updater(current);
      queryClient.setQueryData(queryKey, next);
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
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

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
      isLoading: Boolean(userId) && query.isLoading,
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
          const account = data.accounts.find((a) => a.platform === platform);
          const isChina = PLATFORM_SPECS[platform].region === 'china';
          return {
            id: uid('var'),
            postId,
            socialAccountId: account?.id ?? null,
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
            const nextVariants = aiChanged
              ? post.variants.map((v) => {
                  const isChina = PLATFORM_SPECS[v.platform].region === 'china';
                  if (!isChina) return v;
                  return {
                    ...v,
                    aiDisclosureRequired: Boolean(patch.aiGenerated),
                    aiDisclosureConfirmed: patch.aiGenerated ? false : true,
                    updatedAt: now,
                  };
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
        const account = data.accounts.find((a) => a.platform === platform);
        const isChina = PLATFORM_SPECS[platform].region === 'china';
        const needsAi = isChina && Boolean(post?.aiGenerated);
        const siblingWithMedia = post?.variants.find((v) => v.mediaAssetIds.length > 0);
        const variant: PostVariant = {
          id: uid('var'),
          postId,
          socialAccountId: account?.id ?? null,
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
                  variants: p.variants.map((v) =>
                    v.id === variantId ? { ...v, ...patch, updatedAt: now } : v
                  ),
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
      recordPublishEvent: ({ postId, variantId, platform, actorType, eventType, note, nextStatus, publishedUrl, syncSource }) => {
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
        commit((prev) => {
          const isPublishedEvent = eventType === 'marked_published' || eventType === 'url_captured';
          const posts = prev.posts.map((p) => {
            if (p.id !== postId) return p;
            return {
              ...p,
              updatedAt: now,
              variants: p.variants.map((v) => {
                if (v.id !== variantId) return v;
                return {
                  ...v,
                  status: nextStatus ?? (eventType === 'url_captured' ? 'published' : v.status),
                  openedAt: eventType === 'intent_opened' || eventType === 'fill_started' ? now : v.openedAt,
                  filledAt: eventType === 'fill_succeeded' ? now : v.filledAt,
                  publishedAt: isPublishedEvent ? (v.publishedAt ?? now) : v.publishedAt,
                  publishedUrl: publishedUrl !== undefined ? publishedUrl : v.publishedUrl,
                  lastError: eventType === 'fill_fallback' ? note : eventType === 'fill_succeeded' || eventType === 'url_captured' ? null : v.lastError,
                  updatedAt: now,
                };
              }),
            };
          });
          // Also add to synced feed when marked published or auto-captured by extension
          let syncedPosts = prev.syncedPosts;
          if (isPublishedEvent) {
            const targetPost = posts.find((p) => p.id === postId);
            const targetVariant = targetPost?.variants.find((v) => v.id === variantId);
            if (targetVariant) {
              const extKey = publishedUrl ? `url:${publishedUrl}` : `id:local_${variantId}`;
              const accountId = targetVariant.socialAccountId ?? `acc_${platform}`;
              const existingIdx = syncedPosts.findIndex(
                (sp) =>
                  sp.socialAccountId === accountId &&
                  (sp.externalKey === extKey || (Boolean(publishedUrl) && sp.linkedVariantId === variantId && sp.externalUrl === publishedUrl))
              );
              const thumb = resolveVariantThumbnailUrl(targetVariant, prev.media);
              if (existingIdx < 0) {
                syncedPosts = [
                  {
                    id: uid('sync'),
                    socialAccountId: accountId,
                    platform: targetVariant.platform,
                    externalKey: extKey,
                    externalUrl: publishedUrl || undefined,
                    title: targetVariant.title || targetPost?.title || 'Published post',
                    excerpt: targetVariant.body.slice(0, 140),
                    thumbnailUrl: thumb,
                    mediaType: 'image',
                    platformStatus: 'published',
                    metrics: { views: 0, likes: 0, comments: 0, shares: 0 },
                    source: syncSource ?? (eventType === 'url_captured' ? 'extension_publish_capture' : 'manual'),
                    linkedVariantId: variantId,
                    publishedAt: now,
                    syncedAt: now,
                  },
                  ...syncedPosts,
                ];
              } else if (!syncedPosts[existingIdx].thumbnailUrl && thumb) {
                syncedPosts = syncedPosts.map((sp, i) =>
                  i === existingIdx ? { ...sp, thumbnailUrl: thumb } : sp
                );
              }
            }
          }
          return {
            ...prev,
            posts,
            syncedPosts,
            events: [event, ...prev.events].slice(0, 100),
          };
        });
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
        const newTask: WorkTask = {
          ...taskInput,
          id: uid('task'),
          createdAt: now,
          updatedAt: now,
        };
        commit((prev) => ({ ...prev, tasks: [newTask, ...prev.tasks] }));
        notify('Task added', 'success');
      },
      updateTask: (taskId, patch) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, ...patch, updatedAt: now } : t)),
        }));
      },
      deleteTask: (taskId) => {
        commit((prev) => ({ ...prev, tasks: prev.tasks.filter((t) => t.id !== taskId) }));
        notify('Task deleted');
      },
      importSyncedPosts: (candidates) => {
        const now = new Date().toISOString();
        const normalizeUrl = (raw?: string | null): string => {
          if (!raw) return '';
          try {
            const parsed = new URL(raw);
            if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
            if (parsed.searchParams.has('story_fbid')) return parsed.toString();
            return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
          } catch {
            return raw.trim().replace(/\/+$/, '');
          }
        };
        let inserted = 0;
        let updated = 0;
        commit((prev) => {
          const nextList = [...prev.syncedPosts];
          const touchedAccountIds = new Set<string>();
          for (const cand of candidates) {
            const candNormUrl = normalizeUrl(cand.externalUrl);
            const idx = nextList.findIndex((p) => {
              if (p.socialAccountId === cand.socialAccountId && p.externalKey === cand.externalKey) {
                return true;
              }
              if (p.platform === cand.platform && candNormUrl && normalizeUrl(p.externalUrl) === candNormUrl) {
                return true;
              }
              return false;
            });
            if (idx >= 0) {
              const existing = nextList[idx];
              nextList[idx] = {
                ...existing,
                externalUrl: cand.externalUrl || existing.externalUrl,
                externalId: cand.externalId || existing.externalId,
                title: cand.title?.trim() ? cand.title : existing.title,
                excerpt: cand.excerpt?.trim() ? cand.excerpt : existing.excerpt,
                thumbnailUrl: existing.thumbnailUrl || cand.thumbnailUrl,
                linkedVariantId: existing.linkedVariantId ?? cand.linkedVariantId ?? null,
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
                syncedAt: now,
              };
              touchedAccountIds.add(existing.socialAccountId);
              updated += 1;
            } else {
              nextList.unshift({ ...cand, id: uid('sync'), syncedAt: now });
              touchedAccountIds.add(cand.socialAccountId);
              inserted += 1;
            }
          }
          const accounts = prev.accounts.map((a) =>
            touchedAccountIds.has(a.id) ? { ...a, lastSyncedAt: now } : a
          );
          return { ...prev, syncedPosts: nextList, accounts };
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
      createApiKey: async (name) => {
        const randomPart = Math.random().toString(36).slice(2, 10);
        const rawToken = `cm_ext_${randomPart}_${Math.random().toString(36).slice(2, 12)}`;
        const keyHash = await sha256Hex(rawToken);
        const record: ApiKeyRecord = {
          id: uid('key'),
          name: name.trim() || 'Chrome Extension',
          prefix: rawToken.slice(0, 11),
          keyHash,
          scopes: ['extension:read', 'extension:write'],
          lastUsedAt: null,
          revokedAt: null,
          createdAt: new Date().toISOString(),
        };
        commit((prev) => ({ ...prev, apiKeys: [record, ...prev.apiKeys] }));
        notify('Extension key issued (shown once)', 'success');
        return { record, rawToken };
      },
      revokeApiKey: (keyId) => {
        const now = new Date().toISOString();
        commit((prev) => ({
          ...prev,
          apiKeys: prev.apiKeys.map((k) => (k.id === keyId ? { ...k, revokedAt: now } : k)),
        }));
        notify('Extension key revoked', 'warning');
      },
      updateAccount: (accountId, patch) => {
        commit((prev) => ({
          ...prev,
          accounts: prev.accounts.map((a) => (a.id === accountId ? { ...a, ...patch } : a)),
        }));
        notify('Account updated', 'success');
      },
      addAccount: (accountInput) => {
        const account: SocialAccount = {
          ...accountInput,
          id: uid('acc'),
          lastSyncedAt: null,
        };
        commit((prev) => ({ ...prev, accounts: [...prev.accounts, account] }));
        notify(`Connected ${account.displayName}`, 'success');
      },
      addPendingCapture,
      removePendingCapture,
      extVersion,
      requestExtensionSyncPull,
      resetWorkspace: () => {
        if (!userId) return;
        const capturedUserId = userId;
        void resetWorkspaceSnapshot().then((res) => {
          if (activeUserIdRef.current !== capturedUserId) return;
          if (!res.ok) {
            notify(res.error || 'Failed to reset workspace', 'error');
            return;
          }
          if (res.isDemo || isDemoUser) {
            const seed = createSeedWorkspace();
            queryClient.setQueryData(queryKey, seed);
            void saveWorkspaceSnapshot(seed);
            notify('Demo workspace reset to starter dataset', 'success');
          } else {
            const fresh = createEmptyWorkspace(user ? { name: user.name, role: user.role } : undefined);
            queryClient.setQueryData(queryKey, fresh);
            notify('Workspace cleared', 'success');
          }
        });
      },
    };
  }, [addPendingCapture, commit, dismissToast, emptyFallback, extVersion, isDemoUser, notify, query.data, query.isLoading, queryClient, queryKey, removePendingCapture, requestExtensionSyncPull, theme, toggleTheme, toasts, user, userId]);

  const recordPublishEventRef = useRef(value.recordPublishEvent);
  recordPublishEventRef.current = value.recordPublishEvent;
  const importSyncedPostsRef = useRef(value.importSyncedPosts);
  importSyncedPostsRef.current = value.importSyncedPosts;
  const accountsRef = useRef(value.data.accounts);
  accountsRef.current = value.data.accounts;
  const hasWorkspaceData = Boolean(query.data);

  // Global listener for extension readiness and read-only single-page sync batches
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const validPlatforms = new Set<string>(PLATFORM_VALUES);

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'POSTROUTER_EXTENSION_READY') {
        setExtVersion(typeof msg.version === 'string' ? msg.version : '1.0.0');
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
        for (const batch of batches) {
          if (!batch || typeof batch !== 'object' || typeof batch.id !== 'string') continue;
          batchIds.push(batch.id);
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
            const matchingAcc = accountsRef.current.find((a) => a.platform === typedPlatform);
            const safeNum = (v: unknown) => {
              const n = Number(v);
              return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
            };
            const mediaType =
              raw.mediaType === 'video' || raw.mediaType === 'text' || raw.mediaType === 'document'
                ? raw.mediaType
                : 'image';
            candidates.push({
              socialAccountId: matchingAcc?.id ?? `acc_${typedPlatform}`,
              platform: typedPlatform,
              externalKey,
              externalId: typeof raw.externalId === 'string' ? raw.externalId : undefined,
              externalUrl,
              title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 120) : `${PLATFORM_SPECS[typedPlatform].shortName} post`,
              excerpt: typeof raw.excerpt === 'string' ? raw.excerpt.trim().slice(0, 200) : '',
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
              publishedAt:
                typeof raw.publishedAt === 'string' && Number.isFinite(Date.parse(raw.publishedAt))
                  ? new Date(Date.parse(raw.publishedAt)).toISOString()
                  : new Date().toISOString(),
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
    };

    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'POSTROUTER_PING' }, window.location.origin);
    if (userId && hasWorkspaceData) {
      window.postMessage({ type: 'POSTROUTER_PULL_SYNC' }, window.location.origin);
    }

    const onFocus = () => {
      if (userId && hasWorkspaceData) {
        window.postMessage({ type: 'POSTROUTER_PULL_SYNC' }, window.location.origin);
      }
    };
    window.addEventListener('focus', onFocus);

    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('focus', onFocus);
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
