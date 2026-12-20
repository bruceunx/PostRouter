import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PLATFORM_SPECS,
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
import { createSeedWorkspace } from './seedData';
import { sha256Hex, uid } from './utils';

const STORAGE_KEY = 'postrouter_workspace_v1';
const LEGACY_STORAGE_KEYS = ['postroute_workspace_v1', 'draftport_workspace_v1'];
const THEME_KEY = 'postrouter_theme';
export const WORKSPACE_QUERY_KEY = ['workspace'] as const;

export interface ToastItem {
  id: string;
  message: string;
  tone: 'neutral' | 'success' | 'warning' | 'error';
}

function loadWorkspaceFromStorage(): WorkspaceState {
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      for (const legacyKey of LEGACY_STORAGE_KEYS) {
        const found = localStorage.getItem(legacyKey);
        if (found) {
          raw = found;
          break;
        }
      }
    }
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceState;
      if (parsed && Array.isArray(parsed.posts) && Array.isArray(parsed.accounts)) {
        if (!localStorage.getItem(STORAGE_KEY)) {
          localStorage.setItem(STORAGE_KEY, raw);
        }
        return parsed;
      }
    }
  } catch {
    // Fallback to seed data
  }
  const seed = createSeedWorkspace();
  saveWorkspaceToStorage(seed);
  return seed;
}

function saveWorkspaceToStorage(state: WorkspaceState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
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
  }) => void;
  createHandoffToken: (variantId: string) => Promise<HandoffTokenRecord>;
  consumeHandoffToken: (handoffId: string) => void;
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
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const query = useQuery({
    queryKey: WORKSPACE_QUERY_KEY,
    queryFn: async () => loadWorkspaceFromStorage(),
    staleTime: Infinity,
    initialData: () => loadWorkspaceFromStorage(),
  });

  const persistMutation = useMutation({
    mutationFn: async (updater: (prev: WorkspaceState) => WorkspaceState) => {
      const current = queryClient.getQueryData<WorkspaceState>(WORKSPACE_QUERY_KEY) ?? loadWorkspaceFromStorage();
      const next = updater(current);
      saveWorkspaceToStorage(next);
      return next;
    },
    onSuccess: (next) => {
      queryClient.setQueryData(WORKSPACE_QUERY_KEY, next);
    },
  });

  const commit = useCallback(
    (updater: (prev: WorkspaceState) => WorkspaceState) => {
      // Apply synchronously to cache for snappy 60fps UI, then persist
      const current = queryClient.getQueryData<WorkspaceState>(WORKSPACE_QUERY_KEY) ?? loadWorkspaceFromStorage();
      const next = updater(current);
      queryClient.setQueryData(WORKSPACE_QUERY_KEY, next);
      saveWorkspaceToStorage(next);
    },
    [queryClient]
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
    const data = query.data;

    return {
      data,
      isLoading: query.isLoading,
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
          mediaAssetIds: [],
          coverAssetId: null,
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
      recordPublishEvent: ({ postId, variantId, platform, actorType, eventType, note, nextStatus, publishedUrl }) => {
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
          const posts = prev.posts.map((p) => {
            if (p.id !== postId) return p;
            return {
              ...p,
              updatedAt: now,
              variants: p.variants.map((v) => {
                if (v.id !== variantId) return v;
                return {
                  ...v,
                  status: nextStatus ?? v.status,
                  openedAt: eventType === 'intent_opened' || eventType === 'fill_started' ? now : v.openedAt,
                  filledAt: eventType === 'fill_succeeded' ? now : v.filledAt,
                  publishedAt: eventType === 'marked_published' ? now : v.publishedAt,
                  publishedUrl: publishedUrl !== undefined ? publishedUrl : v.publishedUrl,
                  lastError: eventType === 'fill_fallback' ? note : eventType === 'fill_succeeded' ? null : v.lastError,
                  updatedAt: now,
                };
              }),
            };
          });
          // Also add to synced feed when marked published
          let syncedPosts = prev.syncedPosts;
          if (eventType === 'marked_published') {
            const targetPost = posts.find((p) => p.id === postId);
            const targetVariant = targetPost?.variants.find((v) => v.id === variantId);
            if (targetVariant) {
              const extKey = publishedUrl ? `url:${publishedUrl}` : `id:local_${variantId}`;
              const alreadyExists = syncedPosts.some(
                (sp) => sp.socialAccountId === (targetVariant.socialAccountId ?? `acc_${platform}`) && sp.externalKey === extKey
              );
              if (!alreadyExists) {
                const thumb = targetVariant.coverAssetId
                  ? prev.media.find((m) => m.id === targetVariant.coverAssetId)?.previewUrl ?? undefined
                  : targetVariant.mediaAssetIds[0]
                    ? prev.media.find((m) => m.id === targetVariant.mediaAssetIds[0])?.previewUrl ?? undefined
                    : undefined;
                syncedPosts = [
                  {
                    id: uid('sync'),
                    socialAccountId: targetVariant.socialAccountId ?? `acc_${platform}`,
                    platform: targetVariant.platform,
                    externalKey: extKey,
                    externalUrl: publishedUrl || undefined,
                    title: targetVariant.title || targetPost?.title || 'Published post',
                    excerpt: targetVariant.body.slice(0, 140),
                    thumbnailUrl: thumb,
                    mediaType: 'image',
                    platformStatus: 'published',
                    metrics: { views: 0, likes: 0, comments: 0, shares: 0 },
                    source: 'manual',
                    linkedVariantId: variantId,
                    publishedAt: now,
                    syncedAt: now,
                  },
                  ...syncedPosts,
                ];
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
        let inserted = 0;
        let updated = 0;
        commit((prev) => {
          const nextList = [...prev.syncedPosts];
          for (const cand of candidates) {
            const idx = nextList.findIndex(
              (p) => p.socialAccountId === cand.socialAccountId && p.externalKey === cand.externalKey
            );
            if (idx >= 0) {
              nextList[idx] = { ...nextList[idx], ...cand, syncedAt: now };
              updated += 1;
            } else {
              nextList.unshift({ ...cand, id: uid('sync'), syncedAt: now });
              inserted += 1;
            }
          }
          const touchedAccountIds = new Set(candidates.map((c) => c.socialAccountId));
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
      resetWorkspace: () => {
        const seed = createSeedWorkspace();
        persistMutation.mutate(() => seed);
        notify('Workspace reset to starter dataset');
      },
    };
  }, [commit, dismissToast, notify, persistMutation, query.data, query.isLoading, theme, toggleTheme, toasts]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
