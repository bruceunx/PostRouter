import { z } from 'zod';
import type {
  FeedArticleItem,
  FeedCurationProfileId,
  FeedProvider,
  FeedRelatedLink,
  FeedSubscriptionConfig,
} from '../../shared/newsFeeds';
import type {
  FeedBriefingDigest,
  FeedBriefingHighlight,
  FeedBriefingLanguage,
  FeedCurationConfig,
} from '../../shared/feedCuration';
export type {
  FeedArticleItem,
  FeedBriefingDigest,
  FeedBriefingHighlight,
  FeedBriefingLanguage,
  FeedCurationConfig,
  FeedCurationProfileId,
  FeedProvider,
  FeedRelatedLink,
  FeedSubscriptionConfig,
};

// Enums mirroring SPEC.md PostgreSQL schema
export const PLATFORM_VALUES = [
  'x',
  'linkedin',
  'facebook',
  'instagram',
  'tiktok',
  'reddit',
  'xiaohongshu',
  'douyin',
  'bilibili',
  'wechat_mp',
] as const;

export const PlatformSchema = z.enum(PLATFORM_VALUES);
export type Platform = z.infer<typeof PlatformSchema>;

export const AccountTypeSchema = z.enum(['personal', 'page', 'business', 'creator', 'official_account']);
export type AccountType = z.infer<typeof AccountTypeSchema>;

export const AccountAuthModeSchema = z.enum(['manual', 'extension', 'oauth_api']);
export type AccountAuthMode = z.infer<typeof AccountAuthModeSchema>;

export const MediaTypeSchema = z.enum(['image', 'video', 'document']);
export type MediaType = z.infer<typeof MediaTypeSchema>;

export const StorageProviderSchema = z.enum(['r2', 'oss', 'cos']);
export type StorageProvider = z.infer<typeof StorageProviderSchema>;

export const PostStatusSchema = z.enum(['draft', 'active', 'archived']);
export type PostStatus = z.infer<typeof PostStatusSchema>;

export const VariantStatusSchema = z.enum([
  'draft',
  'ready',
  'reminded',
  'opened',
  'filled',
  'published',
  'failed',
  'skipped',
]);
export type VariantStatus = z.infer<typeof VariantStatusSchema>;

export const ExternalPostSourceSchema = z.enum([
  'manual',
  'extension_publish_capture',
  'extension_page_sync',
  'official_api',
]);
export type ExternalPostSource = z.infer<typeof ExternalPostSourceSchema>;

export const PublishEventTypeSchema = z.enum([
  'intent_opened',
  'fill_started',
  'fill_succeeded',
  'fill_fallback',
  'marked_published',
  'url_captured',
  'copy_pack_used',
]);
export type PublishEventType = z.infer<typeof PublishEventTypeSchema>;

// Strict Zod schema for declarative remote selector configs (NO executable JS allowed!)
const SAFE_SELECTOR_FIELD_MODE = z.enum(['react_input', 'paste_event', 'file_transfer', 'text_area', 'rich_html']);
const noScriptPattern = /(<script|javascript:|onerror=|onload=|eval\(|new\s+Function|=>)/i;

export const SelectorFieldSchema = z.object({
  selectors: z
    .array(
      z
        .string()
        .min(1)
        .max(240)
        .refine((s) => !noScriptPattern.test(s), 'Selector contains disallowed script pattern')
    )
    .min(1),
  mode: SAFE_SELECTOR_FIELD_MODE,
});

export const DeclarativeSelectorConfigSchema = z.object({
  platform: PlatformSchema,
  surface: z.enum(['composer', 'list']),
  version: z.number().int().positive(),
  matchHosts: z
    .array(
      z
        .string()
        .min(3)
        .regex(/^[a-z0-9.-]+$/i, 'Hosts must be plain hostnames without protocol or scripts')
    )
    .min(1),
  fields: z.record(z.string(), SelectorFieldSchema),
  checklistReminders: z.array(z.string().min(1).max(280)).default([]),
});
export type DeclarativeSelectorConfig = z.infer<typeof DeclarativeSelectorConfigSchema>;

// Personal Work & Project Task schemas
export const TaskCategorySchema = z.enum([
  'Build',
  'Launch',
  'Campaign',
  'Content Review',
  'Compliance',
  'Personal Focus',
  'Admin',
]);
export type TaskCategory = z.infer<typeof TaskCategorySchema>;

export const PRIMARY_TASK_CATEGORIES: TaskCategory[] = [
  'Build',
  'Launch',
  'Campaign',
  'Personal Focus',
  'Admin',
];

export const TaskStatusSchema = z.enum(['todo', 'in_progress', 'done']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TaskPrioritySchema = z.enum(['low', 'medium', 'high']);
export type TaskPriority = z.infer<typeof TaskPrioritySchema>;

export const TaskRepeatFrequencySchema = z.enum(['none', 'weekly', 'monthly', 'yearly']);
export type TaskRepeatFrequency = z.infer<typeof TaskRepeatFrequencySchema>;

export const TaskRepeatRuleSchema = z.object({
  frequency: TaskRepeatFrequencySchema.default('none'),
  /** Weekdays for 'weekly': 0 = Sun, 1 = Mon, ..., 6 = Sat */
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  /** Day of month (1..31) for 'monthly' */
  monthDay: z.number().int().min(1).max(31).optional(),
  /** Month (1..12) and day (1..31) for 'yearly' */
  yearMonth: z.number().int().min(1).max(12).optional(),
  yearDay: z.number().int().min(1).max(31).optional(),
});
export type TaskRepeatRule = z.infer<typeof TaskRepeatRuleSchema>;

export const WorkTaskSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(160),
  notes: z.string().max(1000).default(''),
  category: TaskCategorySchema,
  status: TaskStatusSchema,
  priority: TaskPrioritySchema,
  dueAt: z.string().nullable().default(null),
  linkedPostId: z.string().nullable().default(null),
  projectId: z.string().nullable().optional(),
  repeat: TaskRepeatRuleSchema.optional(),
  completedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkTask = z.infer<typeof WorkTaskSchema>;

export interface SocialAccount {
  id: string;
  platform: Platform;
  accountType: AccountType;
  authMode: AccountAuthMode;
  displayName: string;
  handle: string;
  profileUrl: string;
  creatorUrl: string;
  lastSyncedAt: string | null;
}

export interface MediaAsset {
  id: string;
  storageProvider: StorageProvider;
  objectKey: string;
  originalFilename: string;
  mimeType: string;
  mediaType: MediaType;
  byteSize: number;
  width?: number;
  height?: number;
  durationSec?: number;
  sha256: string;
  previewUrl: string | null;
  deletedAt: string | null;
  storageDeletedAt: string | null;
  createdAt: string;
}

export interface PostVariant {
  id: string;
  postId: string;
  socialAccountId: string | null;
  platform: Platform;
  title: string;
  body: string;
  hashtags: string[];
  targetUrl: string;
  subreddit: string;
  useOldReddit?: boolean;
  platformMeta: Record<string, string>;
  mediaAssetIds: string[];
  coverAssetId: string | null;
  aiDisclosureRequired: boolean;
  aiDisclosureConfirmed: boolean;
  status: VariantStatus;
  scheduledAt: string | null;
  openedAt: string | null;
  filledAt: string | null;
  publishedAt: string | null;
  publishedUrl: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface MasterPost {
  id: string;
  title: string;
  body: string;
  tags: string[];
  primaryUrl: string;
  campaign: string;
  projectId?: string | null;
  aiGenerated: boolean;
  aiDisclosureNote: string;
  status: PostStatus;
  scheduledAt: string | null;
  sourceMaterialIds?: string[];
  sourceFeedIds?: string[];
  ideaNotes?: string;
  variants: PostVariant[];
  createdAt: string;
  updatedAt: string;
}

export function getEffectiveVariantSchedule(
  variant: Pick<PostVariant, 'scheduledAt'>,
  post: Pick<MasterPost, 'scheduledAt'>
): string | null {
  return variant.scheduledAt ?? post.scheduledAt ?? null;
}

export interface SyncedExternalPost {
  id: string;
  socialAccountId: string;
  accountHandle?: string;
  accountName?: string;
  platform: Platform;
  externalKey: string;
  externalId?: string;
  externalUrl?: string;
  title: string;
  excerpt: string;
  thumbnailUrl?: string;
  mediaType: MediaType | 'text';
  platformStatus: 'published' | 'under_review' | 'private' | 'draft';
  metrics: {
    views: number;
    likes: number;
    comments: number;
    shares: number;
  };
  source: ExternalPostSource;
  linkedVariantId: string | null;
  publishedAt: string;
  syncedAt: string;
}

export const MaterialMetricsSchema = z.object({
  views: z.number().nonnegative().optional(),
  likes: z.number().nonnegative().optional(),
  reposts: z.number().nonnegative().optional(),
  comments: z.number().nonnegative().optional(),
  bookmarks: z.number().nonnegative().optional(),
});
export type MaterialMetrics = z.infer<typeof MaterialMetricsSchema>;

export const SavedMaterialSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(200),
  content: z.string().max(30000).default(''),
  excerpt: z.string().max(1000).default(''),
  sourceUrl: z.string().max(1000),
  sourceType: z.enum(['platform', 'blog']).default('blog'),
  platform: PlatformSchema.optional(),
  siteName: z.string().max(120).default(''),
  author: z.string().max(120).default(''),
  thumbnailUrl: z.string().max(1000).optional(),
  imageUrls: z.array(z.string().max(1000)).max(9).optional(),
  videoUrl: z.string().max(1000).optional(),
  embedUrl: z.string().max(1000).optional(),
  mediaType: z.enum(['text', 'image', 'video']).optional(),
  publishedAt: z.string().max(64).optional(),
  metrics: MaterialMetricsSchema.optional(),
  tags: z.array(z.string().max(40)).max(24).default([]),
  notes: z.string().max(2000).default(''),
  projectId: z.string().nullable().optional(),
  savedAt: z.string(),
  updatedAt: z.string(),
});
export type SavedMaterial = z.infer<typeof SavedMaterialSchema>;

export const ProjectStatusSchema = z.enum(['idea', 'building', 'launched', 'growing', 'paused']);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const ProjectLinkKindSchema = z.enum([
  'website',
  'github',
  'cloudflare',
  'docs',
  'design',
  'store',
  'other',
]);
export type ProjectLinkKind = z.infer<typeof ProjectLinkKindSchema>;

export interface ProjectLink {
  id: string;
  label: string;
  url: string;
  kind: ProjectLinkKind;
}

export interface ProjectMilestone {
  id: string;
  title: string;
  done: boolean;
}

export const LaunchChannelStatusSchema = z.enum(['planned', 'submitted', 'live', 'skipped']);
export type LaunchChannelStatus = z.infer<typeof LaunchChannelStatusSchema>;

export const LaunchChannelCategorySchema = z.enum([
  'directory',
  'review',
  'community',
  'marketplace',
  'china',
  'custom',
]);
export type LaunchChannelCategory = z.infer<typeof LaunchChannelCategorySchema>;

export interface ProjectLaunchChannel {
  id: string;
  name: string;
  url: string;
  category: LaunchChannelCategory;
  status: LaunchChannelStatus;
  listingUrl?: string;
  notes?: string;
  launchedAt?: string | null;
  isDefault?: boolean;
  isCustom?: boolean;
}

export interface ProjectItem {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  primaryUrl: string;
  analyticsSiteId?: string | null;
  links: ProjectLink[];
  milestones: ProjectMilestone[];
  launchChannels?: ProjectLaunchChannel[];
  notes: string;
  targetLaunchAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export function sanitizeProjectUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function computeProjectProgress(
  project: ProjectItem,
  linkedTasks: WorkTask[]
): { percent: number; doneCount: number; totalCount: number } {
  const milestonesDone = project.milestones.filter((m) => m.done).length;
  const milestonesTotal = project.milestones.length;
  const tasksDone = linkedTasks.filter((t) => t.status === 'done').length;
  const tasksTotal = linkedTasks.length;
  const doneCount = milestonesDone + tasksDone;
  const totalCount = milestonesTotal + tasksTotal;
  if (totalCount === 0) {
    const statusDefaults: Record<ProjectStatus, number> = {
      idea: 10,
      building: 40,
      launched: 85,
      growing: 100,
      paused: 25,
    };
    return { percent: statusDefaults[project.status] ?? 0, doneCount: 0, totalCount: 0 };
  }
  return { percent: Math.round((doneCount / totalCount) * 100), doneCount, totalCount };
}

export interface PublishEvent {
  id: string;
  variantId: string;
  postId: string;
  platform: Platform;
  actorType: 'user' | 'extension' | 'system' | 'api';
  eventType: PublishEventType;
  note: string;
  createdAt: string;
}

export interface SelectorConfigRecord {
  id: string;
  platform: Platform;
  surface: 'composer' | 'list';
  version: number;
  minExtensionVersion: string;
  status: 'draft' | 'active' | 'deprecated';
  notes: string;
  config: DeclarativeSelectorConfig;
  updatedAt: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  keyHash: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface HandoffTokenRecord {
  id: string;
  variantId: string;
  tokenPreview: string;
  tokenHash: string;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export type WorkspaceMode = 'unified' | 'marketing' | 'personal';

export interface WorkspaceState {
  workspaceName: string;
  ownerName: string;
  ownerRole: string;
  timezone: string;
  githubUsername?: string;
  mode: WorkspaceMode;
  accounts: SocialAccount[];
  media: MediaAsset[];
  posts: MasterPost[];
  syncedPosts: SyncedExternalPost[];
  projects?: ProjectItem[];
  materials?: SavedMaterial[];
  feedSubscriptions?: FeedSubscriptionConfig[];
  feedItems?: FeedArticleItem[];
  feedCurationConfig?: FeedCurationConfig;
  feedBriefing?: FeedBriefingDigest | null;
  tasks: WorkTask[];
  events: PublishEvent[];
  selectorConfigs: SelectorConfigRecord[];
  apiKeys: ApiKeyRecord[];
  handoffs: HandoffTokenRecord[];
}

export interface PlatformSpec {
  key: Platform;
  name: string;
  shortName: string;
  nativeName: string;
  region: 'global' | 'china';
  titleLimit: number | null;
  bodyLimit: number;
  supportsDirectUrl: boolean;
  directUrlNote: string;
  extensionFillNote: string;
  copyPackNote: string;
  officialApiStatus: string;
  officialApiCostNote?: string;
  composerUrl: string;
  listUrl: string;
  aiChecklist: string[];
  warningNote?: string;
}

export const PLATFORM_SPECS: Record<Platform, PlatformSpec> = {
  x: {
    key: 'x',
    name: 'X (Twitter)',
    shortName: 'X',
    nativeName: 'X',
    region: 'global',
    titleLimit: null,
    bodyLimit: 280,
    supportsDirectUrl: true,
    directUrlNote: 'x.com/intent/post?text=&url=&hashtags= (no media attachment)',
    extensionFillNote: 'Text + images/video via ClipboardEvent & DataTransfer',
    copyPackNote: 'Formatted tweet text + hashtags + media download',
    officialApiStatus: 'Yes (capped)',
    officialApiCostNote: '$0.015/post · $0.20/URL post · $0.005/read — prefer intent/ext',
    composerUrl: 'https://x.com/home',
    listUrl: 'https://x.com/home',
    aiChecklist: ['Add clear context note when sharing AI-generated visuals'],
  },
  linkedin: {
    key: 'linkedin',
    name: 'LinkedIn',
    shortName: 'LinkedIn',
    nativeName: 'LinkedIn',
    region: 'global',
    titleLimit: null,
    bodyLimit: 3000,
    supportsDirectUrl: true,
    directUrlNote: 'sharing/share-offsite/?url= (URL only, paste copy manually)',
    extensionFillNote: 'Text + images/video inside Lexical/ProseMirror composer',
    copyPackNote: 'Full professional post + hashtags + media pack',
    officialApiStatus: 'Pages only',
    officialApiCostNote: 'r_organization_social only; personal profiles closed',
    composerUrl: 'https://www.linkedin.com/feed/',
    listUrl: 'https://www.linkedin.com/creator/grow/manage-content/posts/',
    aiChecklist: ['Disclose AI-assisted media or research summaries where material'],
  },
  facebook: {
    key: 'facebook',
    name: 'Facebook',
    shortName: 'Facebook',
    nativeName: 'Facebook',
    region: 'global',
    titleLimit: null,
    bodyLimit: 63206,
    supportsDirectUrl: true,
    directUrlNote: 'sharer/sharer.php?u= (URL only; iOS Safari app handoff caveat)',
    extensionFillNote: 'Post text + images/video in web composer',
    copyPackNote: 'Full caption + URL + media download',
    officialApiStatus: 'Pages only',
    officialApiCostNote: 'pages_read_engagement for business pages only',
    composerUrl: 'https://www.facebook.com/',
    listUrl: 'https://www.facebook.com/me',
    aiChecklist: ['Label realistic AI-edited imagery in Meta composer settings'],
  },
  instagram: {
    key: 'instagram',
    name: 'Instagram',
    shortName: 'IG',
    nativeName: 'Instagram',
    region: 'global',
    titleLimit: null,
    bodyLimit: 2200,
    supportsDirectUrl: false,
    directUrlNote: 'No web URL pre-fill intent',
    extensionFillNote: 'IG Web upload + caption (links in captions are non-clickable)',
    copyPackNote: 'Mobile-friendly caption + tags + ordered carousel files',
    officialApiStatus: 'Business/Creator',
    officialApiCostNote: '/{id}/media requires linked Facebook Page',
    composerUrl: 'https://www.instagram.com/',
    listUrl: 'https://www.instagram.com/',
    aiChecklist: ['Toggle Meta "Made with AI" label if synthetic media is attached'],
    warningNote: 'Links in Instagram captions are not clickable — reference link in bio.',
  },
  tiktok: {
    key: 'tiktok',
    name: 'TikTok',
    shortName: 'TikTok',
    nativeName: 'TikTok',
    region: 'global',
    titleLimit: null,
    bodyLimit: 2200,
    supportsDirectUrl: false,
    directUrlNote: 'No desktop web intent URL',
    extensionFillNote: 'Video upload + caption + hashtags in TikTok Studio',
    copyPackNote: 'Hook caption + hashtags + video file pack',
    officialApiStatus: 'Content Posting API',
    officialApiCostNote: 'OAuth video.publish (unaudited apps post private-only)',
    composerUrl: 'https://www.tiktok.com/tiktokstudio/upload?from=webapp',
    listUrl: 'https://www.tiktok.com/tiktokstudio/content',
    aiChecklist: ['Toggle TikTok "AI-generated content" disclosure switch if AI-created'],
  },
  reddit: {
    key: 'reddit',
    name: 'Reddit',
    shortName: 'Reddit',
    nativeName: 'Reddit',
    region: 'global',
    titleLimit: 300,
    bodyLimit: 40000,
    supportsDirectUrl: true,
    directUrlNote: '/r/{sub}/submit?title=&url= (body reliable on old.reddit.com)',
    extensionFillNote: 'Title + body + media in composer',
    copyPackNote: 'Subreddit-ready title + markdown body + media pack',
    officialApiStatus: 'No',
    officialApiCostNote: 'Public API closing Mar 2027',
    composerUrl: 'https://www.reddit.com/submit',
    listUrl: 'https://www.reddit.com/user/me/submitted/',
    aiChecklist: ['Check subreddit rules for AI-generated content restrictions'],
  },
  xiaohongshu: {
    key: 'xiaohongshu',
    name: 'Xiaohongshu',
    shortName: '小红书',
    nativeName: '小红书 / RedNote',
    region: 'china',
    titleLimit: 20,
    bodyLimit: 1000,
    supportsDirectUrl: false,
    directUrlNote: 'No desktop web intent URL',
    extensionFillNote: 'Supports creator.xiaohongshu.com & creator.rednote.com',
    copyPackNote: 'Title (<=20 chars) + body + topic tags + vertical cover',
    officialApiStatus: 'No official API',
    composerUrl: 'https://creator.xiaohongshu.com/publish/publish?source=official&target=image',
    listUrl: 'https://creator.xiaohongshu.com/new/note-manager',
    aiChecklist: [
      'Check the "AI-synthesized content" (人工智能生成合成内容) box if AI created or edited this note',
      'Verify title stays within 20 characters before clicking Publish',
      'Confirm vertical 3:4 cover crop and topic tags manually',
    ],
  },
  douyin: {
    key: 'douyin',
    name: 'Douyin',
    shortName: '抖音',
    nativeName: '抖音',
    region: 'china',
    titleLimit: 30,
    bodyLimit: 1000,
    supportsDirectUrl: false,
    directUrlNote: 'No desktop web intent URL',
    extensionFillNote: 'Video/image + title + description + hashtags',
    copyPackNote: 'Short hook title + caption + topic tags + video/cover file',
    officialApiStatus: 'CN entity + ICP',
    officialApiCostNote: 'GET /video/list/ capped at 4 pages',
    composerUrl: 'https://creator.douyin.com/creator-micro/content/upload',
    listUrl: 'https://creator.douyin.com/creator-micro/content/manage',
    aiChecklist: [
      'Add mandatory 5-second AI notice & tick Douyin AI-generated declaration box',
      'Review cover frame and music copyright clearance before publishing',
    ],
  },
  bilibili: {
    key: 'bilibili',
    name: 'Bilibili',
    shortName: 'B站',
    nativeName: 'B站',
    region: 'china',
    titleLimit: 80,
    bodyLimit: 2000,
    supportsDirectUrl: false,
    directUrlNote: 'No desktop web intent URL',
    extensionFillNote: 'Video + title + description + tags + cover + partition hint',
    copyPackNote: 'Title + chapters/description + tags + cover download',
    officialApiStatus: 'CN entity only',
    officialApiCostNote: 'ARC_BASE / ARC_DATA enterprise verification required',
    composerUrl: 'https://member.bilibili.com/platform/upload/video/frame',
    listUrl: 'https://member.bilibili.com/platform/upload-manager/article',
    aiChecklist: [
      'Include AI-generated content disclosure in description or opening caption',
      'Confirm partition/category (分区) and copyright declaration before submit',
    ],
  },
  wechat_mp: {
    key: 'wechat_mp',
    name: 'WeChat MP',
    shortName: '公众号',
    nativeName: '微信公众号',
    region: 'china',
    titleLimit: 64,
    bodyLimit: 20000,
    supportsDirectUrl: false,
    directUrlNote: 'No URL pre-fill intent',
    extensionFillNote: 'Title + rich HTML/text paste helper + cover image',
    copyPackNote: 'Formatted rich HTML + plain text fallback + digest + cover',
    officialApiStatus: 'Verified orgs only',
    officialApiCostNote: 'freepublish/batchget restricted to verified entities',
    composerUrl: 'https://mp.weixin.qq.com/',
    listUrl: 'https://mp.weixin.qq.com/',
    aiChecklist: [
      'Enable WeChat AI-generated content disclosure statement (AI生成声明)',
      'Manually preview mobile formatting — WeChat penalizes unreviewed batch publishing',
    ],
  },
};

export const GLOBAL_PLATFORMS: Platform[] = ['x', 'linkedin', 'facebook', 'instagram', 'tiktok', 'reddit'];
export const CHINA_PLATFORMS: Platform[] = ['xiaohongshu', 'douyin', 'bilibili', 'wechat_mp'];

export function buildDirectIntentUrl(variant: PostVariant): string | null {
  const cleanTags = variant.hashtags.map((t) => t.replace(/^#/, '').trim()).filter(Boolean);
  switch (variant.platform) {
    case 'x': {
      const params = new URLSearchParams();
      if (variant.body) params.set('text', variant.body);
      if (variant.targetUrl) params.set('url', variant.targetUrl);
      if (cleanTags.length) params.set('hashtags', cleanTags.join(','));
      return `https://x.com/intent/post?${params.toString()}`;
    }
    case 'linkedin': {
      if (!variant.targetUrl) return 'https://www.linkedin.com/feed/';
      const params = new URLSearchParams({ url: variant.targetUrl });
      return `https://www.linkedin.com/sharing/share-offsite/?${params.toString()}`;
    }
    case 'facebook': {
      if (!variant.targetUrl) return 'https://www.facebook.com/';
      const params = new URLSearchParams({ u: variant.targetUrl });
      return `https://www.facebook.com/sharer/sharer.php?${params.toString()}`;
    }
    case 'reddit': {
      const host = variant.useOldReddit ? 'https://old.reddit.com' : 'https://www.reddit.com';
      const sub = variant.subreddit.replace(/^r\//, '').trim();
      const base = sub ? `${host}/r/${encodeURIComponent(sub)}/submit` : `${host}/submit`;
      const params = new URLSearchParams();
      if (variant.title) params.set('title', variant.title);
      if (variant.targetUrl && !variant.useOldReddit) {
        params.set('url', variant.targetUrl);
      } else if (variant.body) {
        params.set('selftext', 'true');
        params.set('text', variant.body);
      }
      return `${base}?${params.toString()}`;
    }
    default:
      return null;
  }
}

export interface CopyPackMediaItem {
  name: string;
  url?: string | null;
  externalProvider?: 'youtube' | 'bilibili' | null;
  mediaType?: MediaType;
}

export function stripMarkdownToPlainText(raw: string): string {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(rawLine);
      continue;
    }
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      out.push('');
      continue;
    }
    const line = rawLine
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*[-*+]\s+/, '• ')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/(?<![A-Za-z0-9])_([^_\n]+)_(?![A-Za-z0-9])/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/`([^`]+)`/g, '$1');
    out.push(line.replace(/[ \t]+$/, ''));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function formatCopyPack(
  variant: PostVariant,
  attachedMedia: CopyPackMediaItem[] = []
): string {
  const parts: string[] = [];
  if (variant.platform !== 'x' && variant.title.trim()) {
    parts.push(variant.title.trim());
    parts.push('');
  }
  if (variant.body.trim()) {
    parts.push(
      variant.platform === 'wechat_mp'
        ? stripMarkdownToPlainText(variant.body.trim())
        : variant.body.trim()
    );
  }
  if (variant.targetUrl.trim()) {
    parts.push('');
    parts.push(variant.targetUrl.trim());
  }
  const tags = variant.hashtags.map((t) => (t.startsWith('#') ? t : `#${t}`)).filter((t) => t.length > 1);
  if (tags.length > 0) {
    parts.push('');
    parts.push(tags.join(' '));
  }
  if (attachedMedia.length > 0) {
    parts.push('');
    parts.push('Media:');
    for (const item of attachedMedia) {
      const tag =
        item.externalProvider === 'youtube'
          ? 'YouTube'
          : item.externalProvider === 'bilibili'
            ? 'Bilibili'
            : (item.mediaType || 'file').toUpperCase();
      parts.push(item.url ? `- [${tag}] ${item.name}: ${item.url}` : `- [${tag}] ${item.name}`);
    }
  }
  return parts.join('\n');
}

function escapeWeChatHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderWeChatInlineHtml(raw: string): string {
  let s = escapeWeChatHtml(raw);
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label: string, url: string) => {
    return `<a href="${url}" style="color:#576b95;text-decoration:none;">${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  s = s.replace(
    /`([^`]+)`/g,
    '<code style="background:#f3f4f6;padding:1px 4px;border-radius:3px;font-size:14px;">$1</code>'
  );
  return s;
}

export function formatWeChatHtml(variant: PostVariant): string {
  const lines = String(variant.body || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];
  let paraLines: string[] = [];
  let inFence = false;
  let fenceLines: string[] = [];

  const flushPara = () => {
    if (paraLines.length === 0) return;
    const html = paraLines.map((l) => renderWeChatInlineHtml(l)).join('<br/>');
    blocks.push(
      `<p style="margin:0 0 16px;line-height:1.8;font-size:15px;color:#1f2937;">${html}</p>`
    );
    paraLines = [];
  };
  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    const tag = listType;
    const inner = listItems
      .map(
        (it) =>
          `<li style="margin:0 0 6px;line-height:1.75;color:#1f2937;">${renderWeChatInlineHtml(it)}</li>`
      )
      .join('');
    blocks.push(`<${tag} style="margin:0 0 16px;padding-left:22px;font-size:15px;">${inner}</${tag}>`);
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      if (!inFence) {
        flushPara();
        flushList();
        inFence = true;
        fenceLines = [];
      } else {
        blocks.push(
          `<pre style="margin:0 0 16px;padding:12px;background:#f7f7f7;border-radius:6px;font-size:13px;line-height:1.6;white-space:pre-wrap;color:#1f2937;">${escapeWeChatHtml(fenceLines.join('\n'))}</pre>`
        );
        inFence = false;
        fenceLines = [];
      }
      continue;
    }
    if (inFence) {
      fenceLines.push(rawLine);
      continue;
    }
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      flushPara();
      flushList();
      blocks.push('<hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;"/>');
      continue;
    }
    const hMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      flushPara();
      flushList();
      const lvl = hMatch[1].length;
      const size = lvl <= 2 ? 18 : 16;
      const tag = lvl <= 2 ? 'h2' : 'h3';
      blocks.push(
        `<${tag} style="margin:24px 0 12px;font-size:${size}px;font-weight:700;line-height:1.45;color:#111827;">${renderWeChatInlineHtml(hMatch[2])}</${tag}>`
      );
      continue;
    }
    const bqMatch = /^>\s?(.*)$/.exec(trimmed);
    if (bqMatch) {
      flushPara();
      flushList();
      blocks.push(
        `<blockquote style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #d1d5db;background:#f9fafb;color:#4b5563;font-size:14px;line-height:1.75;">${renderWeChatInlineHtml(bqMatch[1])}</blockquote>`
      );
      continue;
    }
    const ulMatch = /^\s*[-*+•]\s+(.+)$/.exec(rawLine);
    if (ulMatch) {
      flushPara();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(ulMatch[1]);
      continue;
    }
    const olMatch = /^\s*\d+[.)、]\s+(.+)$/.exec(rawLine);
    if (olMatch) {
      flushPara();
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(olMatch[1]);
      continue;
    }
    flushList();
    paraLines.push(trimmed);
  }
  flushPara();
  flushList();
  if (inFence && fenceLines.length > 0) {
    blocks.push(
      `<pre style="margin:0 0 16px;padding:12px;background:#f7f7f7;border-radius:6px;font-size:13px;line-height:1.6;white-space:pre-wrap;color:#1f2937;">${escapeWeChatHtml(fenceLines.join('\n'))}</pre>`
    );
  }

  const titleHtml = variant.title
    ? `<h1 style="font-size:20px;font-weight:700;margin:0 0 20px;color:#111827;">${escapeWeChatHtml(variant.title)}</h1>\n`
    : '';
  const disclaimer = variant.aiDisclosureRequired
    ? `\n<p style="margin:24px 0 0;font-size:12px;color:#6b7280;">声明：本文部分内容或素材由人工智能辅助生成，经人工审核编辑发布。</p>`
    : '';
  return `<section style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;font-size:15px;color:#1f2937;">\n${titleHtml}${blocks.join('\n')}${disclaimer}\n</section>`;
}

export const X_TCO_URL_LENGTH = 23;

const PLATFORMS_COMBINING_EXTRAS = new Set<Platform>([
  'x',
  'linkedin',
  'facebook',
  'instagram',
  'tiktok',
  'xiaohongshu',
  'douyin',
]);

const URL_TOKEN_REGEX = /https?:\/\/[^\s)）\]】>"'，。！？；：、]+/gi;

export function shouldCountExtrasInBody(platform: Platform): boolean {
  return PLATFORMS_COMBINING_EXTRAS.has(platform);
}

export function formatHashtagsLine(hashtags: string[]): string {
  const tags = hashtags
    .map((t) => String(t).replace(/^#/, '').trim())
    .filter(Boolean)
    .map((t) => `#${t}`);
  return tags.join(' ');
}

export function countChars(text: string): number {
  return Array.from(text).length;
}

function getXCodePointWeight(codePoint: number): number {
  // X (twitter-text v3 default config) weights:
  // Latin / basic punctuation ranges = 1; CJK, emoji, full-width, etc. = 2.
  if (
    (codePoint >= 0x0000 && codePoint <= 0x10ff) ||
    (codePoint >= 0x2000 && codePoint <= 0x200d) ||
    (codePoint >= 0x2010 && codePoint <= 0x201f) ||
    (codePoint >= 0x2032 && codePoint <= 0x2037)
  ) {
    return 1;
  }
  return 2;
}

export function countXWeightedChars(text: string): number {
  if (!text) return 0;
  let total = 0;
  let lastIndex = 0;
  URL_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = URL_TOKEN_REGEX.exec(text)) !== null) {
    const before = text.slice(lastIndex, match.index);
    for (const ch of before) {
      total += getXCodePointWeight(ch.codePointAt(0) ?? 0);
    }
    total += X_TCO_URL_LENGTH;
    lastIndex = match.index + match[0].length;
  }
  const rest = text.slice(lastIndex);
  for (const ch of rest) {
    total += getXCodePointWeight(ch.codePointAt(0) ?? 0);
  }
  return total;
}

export interface VariantBodyMetrics {
  totalCount: number;
  bodyCount: number;
  linkCount: number;
  hashtagCount: number;
  spacingCount: number;
  extrasOverhead: number;
  includesExtras: boolean;
  hasLinkAdded: boolean;
  hasHashtagsAdded: boolean;
  usesXCounting: boolean;
}

export function getVariantBodyMetrics(
  variant: Pick<PostVariant, 'platform' | 'body' | 'hashtags' | 'targetUrl'>
): VariantBodyMetrics {
  const usesXCounting = variant.platform === 'x';
  const countFn = usesXCounting ? countXWeightedChars : countChars;
  const includesExtras = shouldCountExtrasInBody(variant.platform);

  if (!includesExtras) {
    const bodyCount = countFn(variant.body);
    return {
      totalCount: bodyCount,
      bodyCount,
      linkCount: 0,
      hashtagCount: 0,
      spacingCount: 0,
      extrasOverhead: 0,
      includesExtras: false,
      hasLinkAdded: false,
      hasHashtagsAdded: false,
      usesXCounting,
    };
  }

  const trimmedUrl = variant.targetUrl.trim();
  const hasLinkAdded = Boolean(trimmedUrl && !variant.body.includes(trimmedUrl));
  const hashtagLine = formatHashtagsLine(variant.hashtags);
  const hasHashtagsAdded = Boolean(hashtagLine);

  if (!hasLinkAdded && !hasHashtagsAdded) {
    const bodyCount = countFn(variant.body);
    return {
      totalCount: bodyCount,
      bodyCount,
      linkCount: 0,
      hashtagCount: 0,
      spacingCount: 0,
      extrasOverhead: 0,
      includesExtras: true,
      hasLinkAdded: false,
      hasHashtagsAdded: false,
      usesXCounting,
    };
  }

  const trimmedBody = variant.body.trim();
  const parts: string[] = [];
  if (trimmedBody) parts.push(trimmedBody);
  if (hasLinkAdded) parts.push(trimmedUrl);
  if (hasHashtagsAdded) parts.push(hashtagLine);
  const combined = parts.join('\n\n');

  const bodyCount = countFn(trimmedBody);
  const linkCount = hasLinkAdded ? (usesXCounting ? X_TCO_URL_LENGTH : countChars(trimmedUrl)) : 0;
  const hashtagCount = hasHashtagsAdded ? countFn(hashtagLine) : 0;
  const totalCount = countFn(combined);
  const spacingCount = Math.max(0, totalCount - bodyCount - linkCount - hashtagCount);
  const extrasOverhead = Math.max(0, totalCount - bodyCount);

  return {
    totalCount,
    bodyCount,
    linkCount,
    hashtagCount,
    spacingCount,
    extrasOverhead,
    includesExtras: true,
    hasLinkAdded,
    hasHashtagsAdded,
    usesXCounting,
  };
}

export const VARIANT_STATUS_LABEL: Record<VariantStatus, string> = {
  draft: 'Draft',
  ready: 'Ready',
  reminded: 'Reminded',
  opened: 'Opened',
  filled: 'Filled (Review)',
  published: 'Published',
  failed: 'Fallback Needed',
  skipped: 'Skipped',
};

export const VARIANT_STATUS_TONE: Record<VariantStatus, string> = {
  draft: 'text-slate-600 dark:text-slate-400',
  ready: 'text-[#C94B26] dark:text-[#F07C56]',
  reminded: 'text-[#B45309] dark:text-[#FBBF24]',
  opened: 'text-[#C94B26] dark:text-[#F6A082]',
  filled: 'text-[#B45309] dark:text-[#FCD34D]',
  published: 'text-[#15803D] dark:text-[#4ADE80]',
  failed: 'text-[#B91C1C] dark:text-[#F87171]',
  skipped: 'text-slate-400 dark:text-slate-500',
};

export const PLATFORM_SYNC_URLS: Record<Platform, string> = {
  x: 'https://x.com/compose/post',
  linkedin: 'https://www.linkedin.com/creator/grow/manage-content/posts/',
  facebook: 'https://www.facebook.com/me',
  instagram: 'https://www.instagram.com/',
  tiktok: 'https://www.tiktok.com/tiktokstudio/content',
  reddit: 'https://www.reddit.com/user/me/submitted/',
  xiaohongshu: 'https://creator.xiaohongshu.com/new/note-manager',
  douyin: 'https://creator.douyin.com/creator-micro/content/manage',
  bilibili: 'https://member.bilibili.com/platform/upload-manager/article',
  wechat_mp: 'https://mp.weixin.qq.com/',
};

function isValidSyncListUrl(platform: Platform, raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, '');
    // WeChat MP content management lives behind the root logged-in portal
    if (platform === 'wechat_mp') return host === 'mp.weixin.qq.com';
    // Reject bare home/feed pages and composer/upload/submit/publish routes
    if (path === '' || path === '/home' || path === '/feed') return false;
    if (/\/(compose|submit|upload|publish|login|signin)(\/|$)/.test(path) && !path.includes('upload-manager')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getPlatformSyncUrl(
  platform: Platform,
  handle?: string | null,
  customUrl?: string | null
): string {
  const trimmedCustom = (customUrl || '').trim();
  if (trimmedCustom && isValidSyncListUrl(platform, trimmedCustom)) {
    return trimmedCustom;
  }

  const cleanHandle = (handle || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/^(?:u|user)\//i, '')
    .replace(/\s+/g, '');
  const validSimpleHandle = /^[A-Za-z0-9._-]{2,50}$/.test(cleanHandle);

  if (validSimpleHandle) {
    if (platform === 'x') return `https://x.com/${encodeURIComponent(cleanHandle)}`;
    if (platform === 'instagram') return `https://www.instagram.com/${encodeURIComponent(cleanHandle)}/`;
    if (platform === 'reddit') return `https://www.reddit.com/user/${encodeURIComponent(cleanHandle)}/submitted/`;
    if (platform === 'facebook') return `https://www.facebook.com/${encodeURIComponent(cleanHandle)}`;
  }
  return PLATFORM_SYNC_URLS[platform];
}

export function normalizeSocialPostUrl(raw?: string | null): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    let host = parsed.hostname.toLowerCase().replace(/^(?:www|m|mobile|old|mbasic|web)\./, '');
    if (host === 'twitter.com') host = 'x.com';
    if (host === 'rednote.com') host = 'xiaohongshu.com';
    if (host.endsWith('facebook.com')) {
      if (parsed.searchParams.has('story_fbid')) {
        const fbid = parsed.searchParams.get('story_fbid') || '';
        const id = parsed.searchParams.get('id') || '';
        return `https://facebook.com/permalink.php?story_fbid=${encodeURIComponent(fbid)}${id ? `&id=${encodeURIComponent(id)}` : ''}`;
      }
      if (parsed.searchParams.has('fbid')) {
        const fbid = parsed.searchParams.get('fbid') || '';
        return `https://facebook.com/photo/?fbid=${encodeURIComponent(fbid)}`;
      }
      const watchV = parsed.searchParams.get('v');
      if (/^\/watch\/?$/i.test(parsed.pathname) && watchV) {
        return `https://facebook.com/watch/?v=${encodeURIComponent(watchV)}`;
      }
      const fbPath = parsed.pathname.replace(/\/+$/, '');
      return `https://facebook.com${fbPath}`;
    }
    const path = parsed.pathname
      .replace(/\/+$/, '')
      .replace(/(\/status\/\d+)\/(photo|video|analytics).*$/, '$1');
    return `https://${host}${path}`;
  } catch {
    return raw.trim().replace(/\/+$/, '');
  }
}

export function extractCanonicalPostId(platform: Platform, raw?: string | null): string | null {
  if (!raw) return null;
  let decoded = String(raw);
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep raw
  }
  switch (platform) {
    case 'x': {
      const m = /\/status\/(\d+)/.exec(decoded);
      return m ? m[1] : null;
    }
    case 'linkedin': {
      const urn = /urn:li:(?:activity|ugcPost|share):(\d+)/i.exec(decoded);
      if (urn) return urn[1];
      const act = /activity[-_](\d{15,22})/i.exec(decoded);
      return act ? act[1] : null;
    }
    case 'instagram': {
      const m = /\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/.exec(decoded);
      return m ? m[1] : null;
    }
    case 'tiktok': {
      const m = /\/(?:video|photo)\/(\d+)/.exec(decoded);
      return m ? m[1] : null;
    }
    case 'reddit': {
      const m = /\/comments\/([a-z0-9]+)/i.exec(decoded);
      return m ? m[1].toLowerCase() : null;
    }
    case 'xiaohongshu': {
      const m = /\/(?:explore|discovery\/item)\/([a-zA-Z0-9]{12,})/.exec(decoded);
      return m ? m[1] : null;
    }
    case 'douyin': {
      const m = /\/(?:video|note)\/(\d{8,})/.exec(decoded);
      return m ? m[1] : null;
    }
    case 'bilibili': {
      const m = /(BV[0-9A-Za-z]+|cv\d+)/.exec(decoded);
      if (m) return m[1];
      const opus = /\/opus\/(\d{10,})/.exec(decoded);
      if (opus) return opus[1];
      const dyn = /t\.bilibili\.com\/(\d{10,})/.exec(decoded);
      return dyn ? dyn[1] : null;
    }
    case 'wechat_mp': {
      const m = /\/s\/([A-Za-z0-9_-]+)/.exec(decoded);
      return m ? m[1] : null;
    }
    case 'facebook': {
      const fbid = /[?&]story_fbid=([A-Za-z0-9]+)/.exec(decoded);
      if (fbid) return fbid[1];
      const photoFbid = /[?&]fbid=(\d{6,})/.exec(decoded);
      if (photoFbid) return photoFbid[1];
      const p = /\/(?:posts|permalink)\/([A-Za-z0-9._-]+)/.exec(decoded);
      if (p) return p[1];
      const share = /\/share\/[prv]\/([A-Za-z0-9_-]+)/i.exec(decoded);
      if (share) return share[1];
      const vid = /\/(?:videos|reel)\/(\d{6,})/i.exec(decoded);
      if (vid) return vid[1];
      const watchV = /[?&]v=(\d{6,})/.exec(decoded);
      return watchV ? watchV[1] : null;
    }
    default:
      return null;
  }
}
