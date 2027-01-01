import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useForm } from '@tanstack/react-form';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  Download,
  Eye,
  ImagePlus,
  Link2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import {
  CHINA_PLATFORMS,
  countChars,
  formatWeChatHtml,
  getEffectiveVariantSchedule,
  getVariantBodyMetrics,
  GLOBAL_PLATFORMS,
  PLATFORM_SPECS,
  type HandoffTokenRecord,
  type Platform,
  VARIANT_STATUS_TONE,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { requestAiAssist, TARGET_LANGUAGES, useAiSettings, type AiAssistAction } from '@/src/lib/aiApi';
import { listMediaAssets, uploadMediaFile, type ServerMediaAsset } from '@/src/lib/mediaApi';
import { createServerHandoff, getServerHandoffStatus } from '@/src/lib/extensionApi';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, copyToClipboard, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, EmptyState, Input, LoadingSkeleton, Modal, SafeImage, Select, Surface, Textarea } from '@/src/components/ui';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { DateTimePicker } from '@/src/components/DateTimePicker';
import { MediaPreviewModal } from '@/src/components/MediaPreviewModal';
import { Pagination, usePagination } from '@/src/components/Pagination';
import { buildSourceContextText, SourceContextPanel } from '@/src/components/SourceContextPanel';

function isoToLocalInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultTomorrowNineAmLocal(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
}

export function PostEditorPage({
  postId,
  initialPlatform,
  initialMaterialId,
  initialProjectId,
}: {
  postId?: string;
  initialPlatform?: Platform;
  initialMaterialId?: string;
  initialProjectId?: string;
}) {
  const navigate = useNavigate();
  const { lang, t } = useI18n();
  const {
    data,
    isLoading,
    createPost,
    updatePost,
    deletePost,
    addVariant,
    updateVariant,
    deleteVariant,
    recordPublishEvent,
    createHandoffToken,
    consumeHandoffToken,
    addPendingCapture,
    removePendingCapture,
    notify,
  } = useWorkspace();

  const existingPost = postId ? data.posts.find((p) => p.id === postId) : undefined;
  const sourceMaterial = useMemo(
    () =>
      !postId && initialMaterialId
        ? (data.materials ?? []).find((m) => m.id === initialMaterialId)
        : undefined,
    [data.materials, initialMaterialId, postId]
  );
  const sourceProject = useMemo(
    () =>
      !postId && initialProjectId
        ? (data.projects ?? []).find((p) => p.id === initialProjectId)
        : undefined,
    [data.projects, initialProjectId, postId]
  );
  const appliedMaterialRef = useRef<string | null>(null);
  const appliedProjectRef = useRef<string | null>(null);
  const [selectedPlatformsForNew, setSelectedPlatformsForNew] = useState<Platform[]>([
    'x',
    'linkedin',
    'xiaohongshu',
  ]);
  const [confirmDeletePostOpen, setConfirmDeletePostOpen] = useState(false);
  const [pendingDeleteVariantId, setPendingDeleteVariantId] = useState<string | null>(null);
  const [newSourceMaterialIds, setNewSourceMaterialIds] = useState<string[]>([]);
  const [newSourceFeedIds, setNewSourceFeedIds] = useState<string[]>([]);
  const [newIdeaNotes, setNewIdeaNotes] = useState('');

  // Create New Post form powered by @tanstack/react-form
  const newPostForm = useForm({
    defaultValues: {
      title: '',
      campaign: '',
      body: '',
      tagsText: '',
      primaryUrl: '',
      aiGenerated: false,
      aiDisclosureNote: '',
      scheduledLocal: defaultTomorrowNineAmLocal(),
    },
    onSubmit: async ({ value }) => {
      const explicitTitle = value.title.trim();
      const firstBodyLine = value.body
        .split(/\r?\n/)
        .map((line) => line.trim().replace(/^#+\s*/, ''))
        .find(Boolean);
      const firstMaterialTitle =
        newSourceMaterialIds.length > 0
          ? (data.materials ?? []).find((m) => m.id === newSourceMaterialIds[0])?.title.trim()
          : '';
      const firstFeedTitle =
        newSourceFeedIds.length > 0
          ? (data.feedItems ?? []).find((f) => f.id === newSourceFeedIds[0])?.title.trim()
          : '';
      const firstIdeaLine = newIdeaNotes
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
      const resolvedTitle = (
        explicitTitle ||
        firstBodyLine ||
        firstMaterialTitle ||
        firstFeedTitle ||
        firstIdeaLine ||
        value.campaign.trim() ||
        (lang === 'zh' ? '未命名草稿' : 'Untitled Draft')
      ).slice(0, 160);

      const tags = value.tagsText
        .split(',')
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean);
      const created = createPost(
        {
          title: resolvedTitle,
          campaign: value.campaign.trim(),
          projectId: sourceProject?.id ?? sourceMaterial?.projectId ?? null,
          body: value.body.trim(),
          tags,
          primaryUrl: value.primaryUrl.trim(),
          aiGenerated: value.aiGenerated,
          aiDisclosureNote: value.aiDisclosureNote.trim(),
          status: 'draft',
          scheduledAt: value.scheduledLocal ? new Date(value.scheduledLocal).toISOString() : null,
          sourceMaterialIds: newSourceMaterialIds.length > 0 ? newSourceMaterialIds : undefined,
          sourceFeedIds: newSourceFeedIds.length > 0 ? newSourceFeedIds : undefined,
          ideaNotes: newIdeaNotes.trim() || undefined,
        },
        selectedPlatformsForNew.length > 0 ? selectedPlatformsForNew : ['x']
      );
      navigate({ to: '/posts/$postId', params: { postId: created.id } });
    },
  });

  useEffect(() => {
    if (!sourceMaterial || appliedMaterialRef.current === sourceMaterial.id) return;
    appliedMaterialRef.current = sourceMaterial.id;
    setNewSourceMaterialIds((prev) =>
      prev.includes(sourceMaterial.id) ? prev : [...prev, sourceMaterial.id]
    );
    newPostForm.setFieldValue('title', sourceMaterial.title.slice(0, 160));
    newPostForm.setFieldValue('primaryUrl', sourceMaterial.sourceUrl);
    if (sourceMaterial.notes?.trim()) {
      setNewIdeaNotes((prev) => (prev.trim() ? prev : sourceMaterial.notes.trim()));
    }
    if (sourceMaterial.tags.length > 0) {
      newPostForm.setFieldValue('tagsText', sourceMaterial.tags.join(', '));
    }
  }, [newPostForm, sourceMaterial]);

  useEffect(() => {
    if (!sourceProject || appliedProjectRef.current === sourceProject.id) return;
    appliedProjectRef.current = sourceProject.id;
    newPostForm.setFieldValue('campaign', sourceProject.name);
    if (!sourceMaterial && sourceProject.primaryUrl) {
      newPostForm.setFieldValue('primaryUrl', sourceProject.primaryUrl);
    }
  }, [newPostForm, sourceMaterial, sourceProject]);

  const [activePlatform, setActivePlatform] = useState<Platform>(
    initialPlatform && existingPost?.variants.some((v) => v.platform === initialPlatform)
      ? initialPlatform
      : existingPost?.variants[0]?.platform ?? 'x'
  );
  const [handoffModalOpen, setHandoffModalOpen] = useState(false);
  const [activeHandoff, setActiveHandoff] = useState<HandoffTokenRecord | null>(null);
  const [fillStep, setFillStep] = useState<'created' | 'sending' | 'sent' | 'filled' | 'fallback'>('created');
  const [activeRawToken, setActiveRawToken] = useState<string | null>(null);
  const [activeHandoffError, setActiveHandoffError] = useState<string | null>(null);
  const [extVersion, setExtVersion] = useState<string | null>(null);
  const [issuingHandoff, setIssuingHandoff] = useState(false);
  const [autoCloseSec, setAutoCloseSec] = useState<number | null>(null);
  const [publishUrlInput, setPublishUrlInput] = useState('');
  const [addVariantOpen, setAddVariantOpen] = useState(false);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [mediaPickerSearch, setMediaPickerSearch] = useState('');
  const [mediaPickerType, setMediaPickerType] = useState<'all' | 'image' | 'video'>('all');
  const [previewAsset, setPreviewAsset] = useState<ServerMediaAsset | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [isDraggingMedia, setIsDraggingMedia] = useState(false);
  const mediaDragDepthRef = useRef(0);
  const [isDraggingPickerMedia, setIsDraggingPickerMedia] = useState(false);
  const pickerDragDepthRef = useRef(0);
  const mediaUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [showHtmlPreview, setShowHtmlPreview] = useState(false);
  const [serverMedia, setServerMedia] = useState<ServerMediaAsset[]>([]);
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiGenerateLang, setAiGenerateLang] = useState(() =>
    lang === 'zh' ? 'Simplified Chinese (简体中文)' : 'English'
  );
  const [platformLangs, setPlatformLangs] = useState<Partial<Record<Platform, string>>>({});
  const getPlatformPolishLang = (platform: Platform) =>
    platformLangs[platform] ??
    (PLATFORM_SPECS[platform].region === 'china'
      ? 'Simplified Chinese (简体中文)'
      : 'English');
  const [aiLoadingAction, setAiLoadingAction] = useState<AiAssistAction | null>(null);
  const { settings: aiSettings } = useAiSettings();
  const [newFormUndo, setNewFormUndo] = useState<{
    title: string;
    body: string;
    tagsText: string;
  } | null>(null);
  const [variantUndo, setVariantUndo] = useState<{
    variantId: string;
    title: string;
    body: string;
    hashtags: string[];
  } | null>(null);
  const [masterAiLoading, setMasterAiLoading] = useState<AiAssistAction | null>(null);
  const [masterUndo, setMasterUndo] = useState<{
    title: string;
    body: string;
    tags: string[];
  } | null>(null);
  const [polishAllProgress, setPolishAllProgress] = useState<{
    current: number;
    total: number;
    platform: Platform;
  } | null>(null);

  const newSourceContextText = useMemo(() => {
    const matSet = new Set(newSourceMaterialIds);
    const feedSet = new Set(newSourceFeedIds);
    const mats = (data.materials ?? []).filter((m) => matSet.has(m.id));
    const feeds = (data.feedItems ?? []).filter((f) => feedSet.has(f.id));
    return buildSourceContextText(mats, feeds, newIdeaNotes);
  }, [data.feedItems, data.materials, newIdeaNotes, newSourceFeedIds, newSourceMaterialIds]);

  const existingSourceContextText = useMemo(() => {
    if (!existingPost) return '';
    const matSet = new Set(existingPost.sourceMaterialIds ?? []);
    const feedSet = new Set(existingPost.sourceFeedIds ?? []);
    const mats = (data.materials ?? []).filter((m) => matSet.has(m.id));
    const feeds = (data.feedItems ?? []).filter((f) => feedSet.has(f.id));
    return buildSourceContextText(mats, feeds, existingPost.ideaNotes ?? '');
  }, [data.feedItems, data.materials, existingPost]);

  useEffect(() => {
    let active = true;
    void listMediaAssets().then((res) => {
      if (active && res.ok) {
        setServerMedia(res.assets);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Detect installed PostRouter Chrome extension via origin-checked postMessage bridge
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'POSTROUTER_EXTENSION_READY') {
        setExtVersion(typeof msg.version === 'string' ? msg.version : '1.0.0');
      } else if (msg.type === 'POSTROUTER_HANDOFF_RESULT') {
        if (msg.ok) {
          setFillStep('sent');
          setActiveHandoffError(null);
          notify(
            lang === 'zh'
              ? `已打开草稿并发送 ${msg.mediaFetched ?? 0} 个素材文件`
              : `Opened composer and sent ${msg.mediaFetched ?? 0} media file(s)`,
            'success'
          );
        } else {
          setFillStep('created');
          setActiveHandoffError(typeof msg.error === 'string' ? msg.error : 'Extension handoff failed.');
        }
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'POSTROUTER_PING' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, [lang, notify]);

  useEffect(() => {
    if (existingPost) {
      if (!existingPost.variants.some((v) => v.platform === activePlatform)) {
        setActivePlatform(existingPost.variants[0]?.platform ?? 'x');
      }
    }
  }, [activePlatform, existingPost]);

  const activeVariant = useMemo(
    () => existingPost?.variants.find((v) => v.platform === activePlatform),
    [activePlatform, existingPost]
  );

  // Keep the published link input synced to the active platform variant
  useEffect(() => {
    setPublishUrlInput(activeVariant?.publishedUrl ?? '');
  }, [activeVariant?.id, activeVariant?.publishedUrl]);

  // Poll handoff status while modal is open so real extension fill events update the workspace
  useEffect(() => {
    if (!handoffModalOpen || !activeHandoff || !existingPost || !activeVariant) return;
    if (fillStep === 'filled' || fillStep === 'fallback') return;
    if (!activeRawToken) return;

    let cancelled = false;
    const timer = window.setInterval(() => {
      void getServerHandoffStatus(activeHandoff.id).then((res) => {
        if (cancelled || !res.ok || !res.lastEventType) return;
        const note = res.lastEventNote || `Reported by Chrome extension.`;
        if (res.lastEventType === 'publish_captured' && res.publishedUrl) {
          setFillStep('filled');
          consumeHandoffToken(activeHandoff.id);
          removePendingCapture(activeHandoff.id);
          setPublishUrlInput(res.publishedUrl);
          recordPublishEvent({
            postId: existingPost.id,
            variantId: activeVariant.id,
            platform: activeVariant.platform,
            actorType: 'extension',
            eventType: 'url_captured',
            note,
            nextStatus: 'published',
            publishedUrl: res.publishedUrl,
            syncSource: 'extension_publish_capture',
            capturedAccount: res.publishedAccount ?? undefined,
          });
          notify(
            lang === 'zh'
              ? `已自动捕获发布链接并保存：${PLATFORM_SPECS[activeVariant.platform].shortName}`
              : `Captured & saved live link from ${PLATFORM_SPECS[activeVariant.platform].shortName}`,
            'success'
          );
        } else if (res.lastEventType === 'fill_succeeded') {
          setFillStep('filled');
          consumeHandoffToken(activeHandoff.id);
          recordPublishEvent({
            postId: existingPost.id,
            variantId: activeVariant.id,
            platform: activeVariant.platform,
            actorType: 'extension',
            eventType: 'fill_succeeded',
            note,
            nextStatus: 'filled',
          });
          notify(
            lang === 'zh' ? '扩展已完成预填 — 请人工核对后发布' : 'Extension filled draft — review & publish manually',
            'success'
          );
        } else if (res.lastEventType === 'fill_fallback') {
          setFillStep('fallback');
          consumeHandoffToken(activeHandoff.id);
          recordPublishEvent({
            postId: existingPost.id,
            variantId: activeVariant.id,
            platform: activeVariant.platform,
            actorType: 'extension',
            eventType: 'fill_fallback',
            note,
            nextStatus: 'failed',
          });
          notify(
            lang === 'zh' ? '扩展触发降级复制 — 请手动粘贴' : 'Extension fallback overlay shown — paste manually',
            'warning'
          );
        }
      });
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    activeHandoff,
    activeRawToken,
    activeVariant,
    consumeHandoffToken,
    existingPost,
    fillStep,
    handoffModalOpen,
    lang,
    notify,
    recordPublishEvent,
    removePendingCapture,
  ]);

  // Auto-close the Open & Fill handoff modal a few seconds after extension confirms launch/fill
  useEffect(() => {
    const shouldAutoClose =
      handoffModalOpen &&
      !activeHandoffError &&
      (fillStep === 'sent' || fillStep === 'filled');
    if (!shouldAutoClose) {
      setAutoCloseSec(null);
      return;
    }
    const initialSec = fillStep === 'filled' ? 3 : 4;
    setAutoCloseSec(initialSec);
    const interval = window.setInterval(() => {
      setAutoCloseSec((prev) => {
        if (prev === null || prev <= 1) {
          window.clearInterval(interval);
          setHandoffModalOpen(false);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      window.clearInterval(interval);
    };
  }, [activeHandoffError, fillStep, handoffModalOpen]);

  const variantEvents = useMemo(
    () =>
      existingPost && activeVariant
        ? data.events.filter((e) => e.variantId === activeVariant.id).slice(0, 8)
        : [],
    [activeVariant, data.events, existingPost]
  );

  const activeMediaLibrary = useMemo(() => {
    const serverActive = serverMedia
      .filter((m) => !m.deletedAt && !m.storageDeletedAt)
      .map((m) => ({
        id: m.id,
        originalFilename: m.originalFilename,
        mediaType: m.mediaType,
        previewUrl: m.previewUrl,
        externalProvider: m.externalProvider,
        externalUrl: m.externalUrl,
        previewItem: m as ServerMediaAsset,
      }));
    const seen = new Set(serverActive.map((m) => m.id));
    const localActive = data.media
      .filter((m) => !m.deletedAt && !seen.has(m.id))
      .map((m) => ({
        id: m.id,
        originalFilename: m.originalFilename,
        mediaType: m.mediaType,
        previewUrl: m.previewUrl,
        externalProvider: null as 'youtube' | 'bilibili' | null,
        externalUrl: null as string | null,
        previewItem: {
          id: m.id,
          storageProvider: m.storageProvider,
          objectKey: m.objectKey,
          originalFilename: m.originalFilename,
          mimeType: m.mimeType,
          mediaType: m.mediaType,
          byteSize: m.byteSize,
          width: m.width ?? null,
          height: m.height ?? null,
          durationSec: null,
          sha256: m.sha256 ?? null,
          externalProvider: null,
          externalUrl: null,
          previewUrl: m.previewUrl ?? null,
          deletedAt: m.deletedAt ?? null,
          storageDeletedAt: m.storageDeletedAt ?? null,
          createdAt: m.createdAt,
        } satisfies ServerMediaAsset,
      }));
    return [...serverActive, ...localActive];
  }, [data.media, serverMedia]);

  const filteredPickerMedia = useMemo(() => {
    const q = mediaPickerSearch.trim().toLowerCase();
    return activeMediaLibrary.filter((asset) => {
      if (mediaPickerType === 'image' && asset.mediaType !== 'image') return false;
      if (mediaPickerType === 'video' && asset.mediaType !== 'video') return false;
      if (q && !asset.originalFilename.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeMediaLibrary, mediaPickerSearch, mediaPickerType]);

  const mediaPickerPagination = usePagination(filteredPickerMedia.length, {
    defaultPageSize: 12,
    resetKey: `${mediaPickerType}|${mediaPickerSearch}|${mediaPickerOpen}`,
  });

  const pagedPickerMedia = useMemo(
    () =>
      filteredPickerMedia.slice(
        mediaPickerPagination.startIndex,
        mediaPickerPagination.endIndex
      ),
    [filteredPickerMedia, mediaPickerPagination.endIndex, mediaPickerPagination.startIndex]
  );

  const handleNewFormGenerate = async () => {
    if (aiLoadingAction) return;
    const values = newPostForm.state.values;
    const title = values.title.trim();
    const campaign = values.campaign.trim();
    const body = values.body.trim();
    const instruction = aiInstruction.trim();
    const sourceContext = [
      campaign ? `Topic: ${campaign}` : '',
      newSourceContextText,
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 12000);
    const hashtags = values.tagsText
      .split(',')
      .map((tag) => tag.trim().replace(/^#/, ''))
      .filter(Boolean);

    if (!title && !campaign && !body && !instruction && !sourceContext) {
      notify(t.ai.needInputNotice, 'warning');
      return;
    }

    setAiLoadingAction('generate');
    const res = await requestAiAssist({
      action: 'generate',
      title: title || campaign,
      body,
      instruction,
      targetLanguage: aiGenerateLang,
      platform: 'general',
      hashtags,
      sourceContext: sourceContext || undefined,
    });
    setAiLoadingAction(null);

    if (!res.ok) {
      notify(res.error, 'error');
      return;
    }

    setNewFormUndo({
      title: values.title,
      body: values.body,
      tagsText: values.tagsText,
    });
    if (res.title) {
      newPostForm.setFieldValue('title', res.title);
    }
    if (res.body) {
      newPostForm.setFieldValue('body', res.body);
    }
    if (res.hashtags.length > 0) {
      newPostForm.setFieldValue('tagsText', res.hashtags.join(', '));
    }
    notify(t.ai.applied, 'success');
  };

  // New Post creation screen
  if (!postId) {
    const allPlatforms = [...GLOBAL_PLATFORMS, ...CHINA_PLATFORMS];
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center gap-3">
          <Link
            to="/posts"
            className="inline-flex items-center gap-1.5 text-sm text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
          >
            <ArrowLeft className="h-4 w-4" />
            {t.editor.backToPosts}
          </Link>
        </div>

        <div>
          <h1 className="font-display text-2xl font-semibold text-[#18181B] dark:text-[#FAFAFA]">
            {t.editor.newTitle}
          </h1>
          <p className="mt-1 text-sm text-[#52525B] dark:text-[#A1A1AA]">
            {t.editor.newDesc}
          </p>
        </div>

        {sourceMaterial && (
          <Surface className="flex flex-wrap items-center justify-between gap-2 border-[#F4C8B8] bg-[#FDF1EC]/60 px-4 py-3 text-xs dark:border-[#431A0F] dark:bg-[#172554]/40">
            <div className="min-w-0">
              <span className="font-medium text-[#C94B26] dark:text-[#F6A082]">
                {lang === 'zh' ? '基于灵感素材创建：' : 'Drafting from Material: '}
              </span>
              <span className="font-medium text-[#18181B] dark:text-[#FAFAFA]">
                {sourceMaterial.title}
              </span>
            </div>
            <Link
              to="/materials"
              className="shrink-0 font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
            >
              {t.materials.title}
            </Link>
          </Surface>
        )}

        <Surface className="p-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              newPostForm.handleSubmit();
            }}
            className="space-y-5"
          >
            <newPostForm.Field name="title">
              {(field) => (
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    {t.editor.masterTitleOptional}
                  </label>
                  <Input
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder={lang === 'zh' ? '留空将根据正文或素材自动生成' : 'Optional — auto-filled or generated from content'}
                  />
                </div>
              )}
            </newPostForm.Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <newPostForm.Field name="campaign">
                {(field) => (
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                      {t.editor.campaignOptional}
                    </label>
                    <Input
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder={lang === 'zh' ? '例如：教程、随笔、产品更新' : 'e.g. Tutorial, Notes, Product'}
                    />
                  </div>
                )}
              </newPostForm.Field>
              <newPostForm.Field name="scheduledLocal">
                {(field) => (
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                      {t.editor.targetTime}
                    </label>
                    <DateTimePicker
                      value={field.state.value}
                      onChange={(next) => field.handleChange(next)}
                      ariaLabel={t.editor.targetTime}
                    />
                    <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                      {t.editor.targetTimeHint}
                    </p>
                  </div>
                )}
              </newPostForm.Field>
            </div>

            <SourceContextPanel
              materials={data.materials ?? []}
              feedItems={data.feedItems ?? []}
              selectedMaterialIds={newSourceMaterialIds}
              selectedFeedIds={newSourceFeedIds}
              ideaNotes={newIdeaNotes}
              onChangeMaterialIds={setNewSourceMaterialIds}
              onChangeFeedIds={setNewSourceFeedIds}
              onChangeIdeaNotes={setNewIdeaNotes}
            />

            <div className="rounded-lg border border-[#E6E4E0] bg-[#FAFAFA] p-3.5 space-y-2.5 dark:border-[#27272A] dark:bg-[#121215]/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Wand2 className="h-3.5 w-3.5 shrink-0 text-[#C94B26] dark:text-[#F07C56]" />
                  <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">{t.ai.title}</span>
                  <span className="text-[#71717A] dark:text-[#A1A1AA]">
                    {aiSettings.configured
                      ? `${t.ai.generalSubtitle} · ${aiSettings.model}`
                      : t.ai.generalSubtitle}
                  </span>
                  {!aiSettings.configured && (
                    <Link
                      to="/settings"
                      className="font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
                    >
                      {t.ai.configureInSettings} →
                    </Link>
                  )}
                </div>
                {newFormUndo && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      newPostForm.setFieldValue('title', newFormUndo.title);
                      newPostForm.setFieldValue('body', newFormUndo.body);
                      newPostForm.setFieldValue('tagsText', newFormUndo.tagsText);
                      setNewFormUndo(null);
                      notify(t.ai.reverted, 'neutral');
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t.ai.undo}
                  </Button>
                )}
              </div>
              <Input
                value={aiInstruction}
                onChange={(e) => setAiInstruction(e.target.value)}
                placeholder={t.ai.instructionPlaceholder}
                className="text-xs"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label={t.ai.outputLangLabel}
                    value={aiGenerateLang}
                    onChange={(e) => setAiGenerateLang(e.target.value)}
                    className="h-8 py-1 text-xs"
                  >
                    {TARGET_LANGUAGES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {lang === 'zh' ? opt.labelZh : opt.labelEn}
                      </option>
                    ))}
                  </Select>
                  <newPostForm.Subscribe
                    selector={(state) => ({
                      title: state.values.title,
                      campaign: state.values.campaign,
                      body: state.values.body,
                    })}
                  >
                    {({ title, campaign, body }) => {
                      const canGenerate = Boolean(
                        title.trim() ||
                          campaign.trim() ||
                          body.trim() ||
                          aiInstruction.trim() ||
                          newSourceMaterialIds.length > 0 ||
                          newSourceFeedIds.length > 0 ||
                          newIdeaNotes.trim()
                      );
                      return (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={aiLoadingAction !== null || !canGenerate}
                          onClick={() => void handleNewFormGenerate()}
                        >
                          {aiLoadingAction === 'generate' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Wand2 className="h-3.5 w-3.5" />
                          )}
                          {aiLoadingAction === 'generate' ? t.ai.working : t.ai.generate}
                        </Button>
                      );
                    }}
                  </newPostForm.Subscribe>
                </div>
              </div>
            </div>

            <newPostForm.Field name="body">
              {(field) => (
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    {t.editor.coreCopy}
                  </label>
                  <Textarea
                    rows={5}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder={
                      lang === 'zh'
                        ? '撰写主内容文案，下一步可按各平台独立调整语气、链接与字数。'
                        : 'Write your main post. You can adjust it for each platform next.'
                    }
                  />
                </div>
              )}
            </newPostForm.Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <newPostForm.Field name="primaryUrl">
                {(field) => (
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                      {t.editor.primaryUrl}
                    </label>
                    <Input
                      type="url"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="https://example.com/article"
                    />
                  </div>
                )}
              </newPostForm.Field>
              <newPostForm.Field name="tagsText">
                {(field) => (
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                      {t.editor.hashtags}
                    </label>
                    <Input
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="marketing, crossborder, workflow"
                    />
                  </div>
                )}
              </newPostForm.Field>
            </div>

            {/* Target Platform Selection */}
            <div>
              <div className="mb-2 text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                {t.editor.initialPlatforms}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {allPlatforms.map((platform) => {
                  const spec = PLATFORM_SPECS[platform];
                  const checked = selectedPlatformsForNew.includes(platform);
                  return (
                    <button
                      key={platform}
                      type="button"
                      onClick={() =>
                        setSelectedPlatformsForNew((prev) =>
                          prev.includes(platform)
                            ? prev.filter((p) => p !== platform)
                            : [...prev, platform]
                        )
                      }
                      className={cn(
                        'flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer',
                        checked
                          ? 'border-[#C94B26] bg-[#FDF1EC] text-[#B03E1E] dark:border-[#F07C56] dark:bg-[#431A0F]/35 dark:text-[#F6A082]'
                          : 'border-[#E6E4E0] bg-white text-[#52525B] hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]'
                      )}
                    >
                      <span>{lang === 'zh' ? spec.nativeName : spec.name}</span>
                      <span className="text-[12px] opacity-70">{t.common[spec.region]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* AI Disclosure Toggle */}
            <newPostForm.Field name="aiGenerated">
              {(field) => (
                <div className="rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-4 dark:border-[#3F3F46] dark:bg-[#121215]">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={field.state.value}
                      onChange={(e) => field.handleChange(e.target.checked)}
                      className="mt-1 rounded border-[#D8D5CF] text-[#C94B26] focus:ring-[#C94B26]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                        {t.editor.aiContains}
                      </div>
                      <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                        {t.editor.aiContainsDesc}
                      </p>
                    </div>
                  </label>
                </div>
              )}
            </newPostForm.Field>

            <div className="flex items-center justify-end gap-2 border-t border-[#E6E4E0] pt-4 dark:border-[#27272A]">
              <Link to="/posts">
                <Button variant="secondary">{t.common.cancel}</Button>
              </Link>
              <newPostForm.Subscribe selector={(state) => state.values.body}>
                {(body) => (
                  <Button type="submit" variant="primary" disabled={!body.trim()}>
                    {t.editor.createAndAdapt}
                  </Button>
                )}
              </newPostForm.Subscribe>
            </div>
          </form>
        </Surface>
      </div>
    );
  }

  if (isLoading) {
    return <LoadingSkeleton variant="detail" />;
  }

  if (!existingPost) {
    return (
      <EmptyState
        title={t.editor.notFoundTitle}
        description={t.editor.notFoundDesc}
        action={
          <Link to="/posts">
            <Button variant="primary">{t.editor.backToPosts}</Button>
          </Link>
        }
      />
    );
  }

  const spec = activeVariant ? PLATFORM_SPECS[activeVariant.platform] : null;
  const bodyMetrics = activeVariant ? getVariantBodyMetrics(activeVariant) : null;
  const bodyLen = bodyMetrics ? bodyMetrics.totalCount : 0;
  const titleLen = activeVariant ? countChars(activeVariant.title) : 0;
  const titleOver = Boolean(spec?.titleLimit && titleLen > spec.titleLimit);
  const bodyOver = Boolean(spec && bodyLen > spec.bodyLimit);
  const mediaById = new Map(activeMediaLibrary.map((m) => [m.id, m]));
  const attachedMediaAssets = activeVariant
    ? activeVariant.mediaAssetIds
        .map((id) => mediaById.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    : [];
  const externalVideoAssets = activeMediaLibrary.filter(
    (m) => Boolean(m.externalUrl && m.externalProvider)
  );
  const unusedPlatforms = [...GLOBAL_PLATFORMS, ...CHINA_PLATFORMS].filter(
    (p) => !existingPost.variants.some((v) => v.platform === p)
  );

  const isSupportedMediaFile = (file: File) => {
    const mime = (file.type || '').toLowerCase();
    if (mime.startsWith('image/') || mime.startsWith('video/')) return true;
    return /\.(png|jpe?g|webp|gif|avif|bmp|svg|mp4|webm|mov|m4v|avi|mkv)$/i.test(file.name);
  };

  const handleUploadAndAttach = async (files: FileList | File[] | null) => {
    if (!files || !activeVariant) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    const accepted = list.filter(isSupportedMediaFile);
    const rejectedCount = list.length - accepted.length;
    if (rejectedCount > 0) {
      notify(
        lang === 'zh'
          ? `已忽略 ${rejectedCount} 个不支持的文件（仅支持图片和视频）`
          : `Skipped ${rejectedCount} unsupported file${rejectedCount === 1 ? '' : 's'} (images and videos only)`,
        'error'
      );
    }
    if (accepted.length === 0) return;

    setUploadingMedia(true);
    const addedIds: string[] = [];
    for (const file of accepted) {
      const res = await uploadMediaFile(file);
      if (res.ok && res.asset) {
        const uploaded = res.asset;
        setServerMedia((prev) => [uploaded, ...prev.filter((item) => item.id !== uploaded.id)]);
        addedIds.push(uploaded.id);
      } else {
        notify(res.error || 'Upload failed', 'error');
      }
    }
    setUploadingMedia(false);
    if (addedIds.length > 0) {
      const nextIds = [...activeVariant.mediaAssetIds];
      for (const id of addedIds) {
        if (!nextIds.includes(id)) nextIds.push(id);
      }
      updateVariant(existingPost.id, activeVariant.id, { mediaAssetIds: nextIds });
      notify(
        lang === 'zh'
          ? `已上传并关联 ${addedIds.length} 个文件`
          : `Uploaded and attached ${addedIds.length} file${addedIds.length === 1 ? '' : 's'}`,
        'success'
      );
    }
  };

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types || []).includes('Files');

  const handleMediaDragEnter = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    mediaDragDepthRef.current += 1;
    setIsDraggingMedia(true);
  };

  const handleMediaDragOver = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = uploadingMedia ? 'none' : 'copy';
    if (!isDraggingMedia) setIsDraggingMedia(true);
  };

  const handleMediaDragLeave = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    mediaDragDepthRef.current = Math.max(0, mediaDragDepthRef.current - 1);
    if (mediaDragDepthRef.current === 0) {
      setIsDraggingMedia(false);
    }
  };

  const handleMediaDrop = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    mediaDragDepthRef.current = 0;
    setIsDraggingMedia(false);
    if (uploadingMedia) return;
    void handleUploadAndAttach(e.dataTransfer.files);
  };

  const handlePickerDragEnter = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    pickerDragDepthRef.current += 1;
    setIsDraggingPickerMedia(true);
  };

  const handlePickerDragOver = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = uploadingMedia ? 'none' : 'copy';
    if (!isDraggingPickerMedia) setIsDraggingPickerMedia(true);
  };

  const handlePickerDragLeave = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    pickerDragDepthRef.current = Math.max(0, pickerDragDepthRef.current - 1);
    if (pickerDragDepthRef.current === 0) {
      setIsDraggingPickerMedia(false);
    }
  };

  const handlePickerDrop = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    pickerDragDepthRef.current = 0;
    setIsDraggingPickerMedia(false);
    if (uploadingMedia) return;
    void handleUploadAndAttach(e.dataTransfer.files);
  };

  const dispatchToExtension = (rawToken: string) => {
    setFillStep('sending');
    setActiveHandoffError(null);
    window.postMessage(
      {
        type: 'POSTROUTER_HANDOFF',
        token: rawToken,
      },
      window.location.origin
    );
  };

  const isMediaTransferable = (id: string) => {
    const srv = serverMedia.find((m) => m.id === id && !m.deletedAt && !m.storageDeletedAt);
    if (srv) return !srv.externalUrl && !srv.externalProvider;
    const loc = data.media.find((m) => m.id === id && !m.deletedAt);
    return Boolean(loc?.previewUrl && loc.previewUrl.startsWith('/src/assets/images/'));
  };

  const buildHandoffMedia = () => {
    if (!activeVariant) return [];
    const serverMediaMap = new Map(serverMedia.map((m) => [m.id, m]));
    const localMediaMap = new Map(data.media.map((m) => [m.id, m]));
    const orderedIds =
      activeVariant.coverAssetId && activeVariant.mediaAssetIds.includes(activeVariant.coverAssetId)
        ? [
            activeVariant.coverAssetId,
            ...activeVariant.mediaAssetIds.filter((id) => id !== activeVariant.coverAssetId),
          ]
        : activeVariant.mediaAssetIds;
    return orderedIds
      .map((id) => {
        const srv = serverMediaMap.get(id);
        if (srv && !srv.deletedAt && !srv.storageDeletedAt) {
          if (srv.externalUrl && srv.externalProvider) {
            return {
              id: srv.id,
              name: srv.originalFilename,
              mimeType: srv.mimeType,
              mediaType: srv.mediaType,
              source: 'external' as const,
              url: srv.externalUrl,
            };
          }
          return {
            id: srv.id,
            name: srv.originalFilename,
            mimeType: srv.mimeType,
            mediaType: srv.mediaType,
            source: 'asset' as const,
            url: srv.previewUrl,
          };
        }
        const loc = localMediaMap.get(id);
        if (loc && !loc.deletedAt && loc.previewUrl && loc.previewUrl.startsWith('/src/assets/images/')) {
          return {
            id: loc.id,
            name: loc.originalFilename,
            mimeType: loc.mimeType,
            mediaType: loc.mediaType,
            source: 'static' as const,
            url: loc.previewUrl,
          };
        }
        return null;
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  };

  const transferableMediaCount = activeVariant
    ? activeVariant.mediaAssetIds.filter((id) => isMediaTransferable(id)).length
    : 0;
  const transferableImageCount = activeVariant
    ? attachedMediaAssets.filter(
        (asset) => asset.mediaType === 'image' && isMediaTransferable(asset.id)
      ).length
    : 0;
  const isWechatMp = activeVariant?.platform === 'wechat_mp';
  const TITLE_REQUIRED_PLATFORMS = new Set<Platform>([
    'reddit',
    'xiaohongshu',
    'douyin',
    'bilibili',
    'wechat_mp',
  ]);
  const titleIsRequired = Boolean(
    activeVariant && TITLE_REQUIRED_PLATFORMS.has(activeVariant.platform)
  );
  const wechatTitleMissing = Boolean(isWechatMp && !activeVariant.title.trim());
  const wechatCoverMissing = Boolean(isWechatMp && transferableImageCount === 0);
  const requiresMediaForFill = Boolean(
    activeVariant &&
      (activeVariant.platform === 'instagram' ||
        activeVariant.platform === 'tiktok' ||
        activeVariant.platform === 'xiaohongshu' ||
        activeVariant.platform === 'douyin' ||
        activeVariant.platform === 'wechat_mp')
  );
  const variantTitleMissing = Boolean(titleIsRequired && !activeVariant?.title.trim());
  const variantSubredditMissing = Boolean(
    activeVariant && activeVariant.platform === 'reddit' && !activeVariant.subreddit.trim()
  );
  const variantBodyMissing = Boolean(
    activeVariant &&
      !activeVariant.body.trim() &&
      !(activeVariant.platform === 'reddit' && activeVariant.targetUrl.trim())
  );
  const variantMediaMissing = Boolean(
    activeVariant &&
      requiresMediaForFill &&
      (isWechatMp ? wechatCoverMissing : transferableMediaCount === 0)
  );
  const variantDisclosureMissing = Boolean(
    activeVariant && activeVariant.aiDisclosureRequired && !activeVariant.aiDisclosureConfirmed
  );

  const missingHandoffItems: string[] = [];
  if (variantTitleMissing) {
    missingHandoffItems.push(lang === 'zh' ? '标题' : 'title');
  }
  if (variantSubredditMissing) {
    missingHandoffItems.push(lang === 'zh' ? '子版块 (Subreddit)' : 'subreddit');
  }
  if (variantBodyMissing) {
    missingHandoffItems.push(lang === 'zh' ? '正文内容' : 'post content');
  }
  if (variantMediaMissing) {
    missingHandoffItems.push(
      isWechatMp
        ? lang === 'zh'
          ? '封面图（至少 1 张真实图片）'
          : 'cover image (at least 1 real image)'
        : lang === 'zh'
          ? '至少 1 个真实媒体文件'
          : 'at least 1 real media file'
    );
  }
  if (variantDisclosureMissing) {
    missingHandoffItems.push(lang === 'zh' ? 'AI 内容声明确认' : 'AI disclosure confirmation');
  }

  const handleOpenAndFill = async () => {
    if (!activeVariant || !spec || issuingHandoff) return;
    if (missingHandoffItems.length > 0) {
      const sep = lang === 'zh' ? '、' : ', ';
      notify(
        lang === 'zh'
          ? `创建分发前请先填写必填项：${missingHandoffItems.join(sep)}`
          : `Complete required items before creating a handoff: ${missingHandoffItems.join(sep)}.`,
        'warning'
      );
      return;
    }
    setIssuingHandoff(true);
    setActiveHandoffError(null);

    const handoffMedia = buildHandoffMedia();

    const res = await createServerHandoff({
      postId: existingPost.id,
      variantId: activeVariant.id,
      platform: activeVariant.platform,
      title: activeVariant.platform === 'x' ? '' : activeVariant.title,
      body: activeVariant.body,
      hashtags: activeVariant.hashtags,
      targetUrl: activeVariant.targetUrl,
      subreddit: activeVariant.subreddit,
      aiDisclosureRequired: activeVariant.aiDisclosureRequired,
      media: handoffMedia,
    });

    setIssuingHandoff(false);

    if (res.ok && res.handoff && res.token) {
      setActiveHandoff(res.handoff);
      setActiveRawToken(res.token);
      setFillStep('created');
      setHandoffModalOpen(true);
      addPendingCapture({
        handoffId: res.handoff.id,
        postId: existingPost.id,
        variantId: activeVariant.id,
        platform: activeVariant.platform,
        createdAt: Date.now(),
      });
      recordPublishEvent({
        postId: existingPost.id,
        variantId: activeVariant.id,
        platform: activeVariant.platform,
        actorType: 'user',
        eventType: 'fill_started',
        note: `Issued 5-min single-use handoff (${res.handoff.tokenPreview}) with ${handoffMedia.length} media.`,
        nextStatus: 'opened',
      });
      if (extVersion) {
        dispatchToExtension(res.token);
      }
      return;
    }

    // Fallback to local preview token if server is unavailable
    const fallbackToken = await createHandoffToken(activeVariant.id);
    setActiveHandoff(fallbackToken);
    setActiveRawToken(null);
    setActiveHandoffError(res.error || null);
    setFillStep('created');
    setHandoffModalOpen(true);
    recordPublishEvent({
      postId: existingPost.id,
      variantId: activeVariant.id,
      platform: activeVariant.platform,
      actorType: 'user',
      eventType: 'fill_started',
      note: `Issued preview handoff (${fallbackToken.tokenPreview}).`,
      nextStatus: 'opened',
    });
  };

  const handleMarkPublished = () => {
    if (!activeVariant || !spec) return;
    if (activeVariant.aiDisclosureRequired && !activeVariant.aiDisclosureConfirmed) {
      notify('Confirm the AI-generated disclosure checklist first', 'warning');
      return;
    }
    recordPublishEvent({
      postId: existingPost.id,
      variantId: activeVariant.id,
      platform: activeVariant.platform,
      actorType: 'user',
      eventType: 'marked_published',
      note: publishUrlInput.trim() ? `Confirmed published URL.` : `Manually confirmed published.`,
      nextStatus: 'published',
      publishedUrl: publishUrlInput.trim() || activeVariant.publishedUrl,
    });
    setPublishUrlInput('');
    notify(`Marked ${spec.name} variant as published`, 'success');
  };

  const handleMarkReady = () => {
    if (!activeVariant || !spec) return;
    if (activeVariant.status === 'published' || activeVariant.publishedUrl?.trim()) {
      updateVariant(existingPost.id, activeVariant.id, { status: 'published' });
      notify(
        lang === 'zh'
          ? `${spec.nativeName} 已发布，无需重复标记就绪`
          : `${spec.name} is already published`,
        'success'
      );
      return;
    }
    if (isWechatMp && wechatTitleMissing) {
      notify(
        lang === 'zh'
          ? '微信公众号文章需要填写标题'
          : 'WeChat MP articles require a title',
        'warning'
      );
      return;
    }
    if (isWechatMp && wechatCoverMissing) {
      notify(
        lang === 'zh'
          ? '微信公众号文章需要至少 1 张真实封面图'
          : 'WeChat MP articles require at least 1 real cover image',
        'warning'
      );
      return;
    }
    if (activeVariant.aiDisclosureRequired && !activeVariant.aiDisclosureConfirmed) {
      notify('Please confirm the mandatory AI-disclosure checklist first', 'warning');
      return;
    }
    if (titleOver || bodyOver) {
      notify('Resolve character limit overflow before marking Ready', 'warning');
      return;
    }
    updateVariant(existingPost.id, activeVariant.id, { status: 'ready' });
    notify(`${spec.name} variant marked Ready`, 'success');
  };

  const handleMasterPolish = async () => {
    if (masterAiLoading || polishAllProgress) return;
    const titleInput = existingPost.title.trim();
    const campaignInput = existingPost.campaign.trim();
    const bodyInput = existingPost.body.trim();
    const sourceContext = [
      campaignInput ? `Topic: ${campaignInput}` : '',
      existingSourceContextText,
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 12000);
    const instruction = aiInstruction.trim();

    if (!titleInput && !bodyInput) {
      notify(t.ai.needInputNotice, 'warning');
      return;
    }

    setMasterAiLoading('rewrite');
    const res = await requestAiAssist({
      action: 'rewrite',
      title: titleInput,
      body: bodyInput,
      instruction,
      platform: 'general',
      hashtags: existingPost.tags,
      sourceContext: sourceContext || undefined,
    });
    setMasterAiLoading(null);

    if (!res.ok) {
      notify(res.error, 'error');
      return;
    }

    setMasterUndo({
      title: existingPost.title,
      body: existingPost.body,
      tags: [...existingPost.tags],
    });
    const patch: { title?: string; body?: string; tags?: string[] } = {};
    if (res.title) patch.title = res.title;
    if (res.body) patch.body = res.body;
    if (res.hashtags.length > 0) patch.tags = res.hashtags;
    updatePost(existingPost.id, patch);
    notify(t.ai.applied, 'success');
  };

  const handleVariantPolish = async () => {
    if (!activeVariant || !spec || aiLoadingAction || polishAllProgress) return;
    const hasSeparateTitle = spec.titleLimit !== null || activeVariant.platform === 'linkedin';
    const titleInput = (activeVariant.title || existingPost.title).trim();
    const bodyInput = (activeVariant.body || existingPost.body).trim();
    const instruction = aiInstruction.trim();
    const sourceContext = existingSourceContextText;

    if (!bodyInput && !titleInput) {
      notify(t.ai.needInputNotice, 'warning');
      return;
    }

    setAiLoadingAction('rewrite');
    const res = await requestAiAssist({
      action: 'rewrite',
      title: hasSeparateTitle
        ? titleInput
        : !bodyInput
          ? titleInput
          : '',
      body: bodyInput,
      instruction,
      targetLanguage: getPlatformPolishLang(activeVariant.platform),
      platform: activeVariant.platform,
      titleLimit: hasSeparateTitle ? spec.titleLimit : null,
      bodyLimit: spec.bodyLimit,
      totalLimit: bodyMetrics?.includesExtras ? spec.bodyLimit : null,
      targetUrl: activeVariant.targetUrl.trim() || undefined,
      hashtags:
        activeVariant.hashtags.length > 0 ? activeVariant.hashtags : existingPost.tags,
      sourceContext: sourceContext || undefined,
    });
    setAiLoadingAction(null);

    if (!res.ok) {
      notify(res.error, 'error');
      return;
    }

    setVariantUndo({
      variantId: activeVariant.id,
      title: activeVariant.title,
      body: activeVariant.body,
      hashtags: [...activeVariant.hashtags],
    });

    const patch: { title?: string; body?: string; hashtags?: string[] } = {};
    if (res.body) {
      patch.body = res.body;
    }
    if (hasSeparateTitle) {
      if (res.title) {
        patch.title = res.title;
      }
    } else if (activeVariant.title) {
      patch.title = '';
    }
    if (activeVariant.platform !== 'reddit') {
      const nextTags = res.hashtags;
      if (nextTags.length > 0) {
        patch.hashtags = nextTags;
      } else if (activeVariant.hashtags.length > 0 && bodyMetrics?.includesExtras) {
        const wouldOverflow =
          getVariantBodyMetrics({
            platform: activeVariant.platform,
            body: res.body || activeVariant.body,
            hashtags: activeVariant.hashtags,
            targetUrl: activeVariant.targetUrl,
          }).totalCount > spec.bodyLimit;
        if (wouldOverflow) patch.hashtags = [];
      }
    }
    updateVariant(existingPost.id, activeVariant.id, patch);
    notify(t.ai.applied, 'success');
  };

  const handlePolishAllVariants = async () => {
    if (polishAllProgress || aiLoadingAction || masterAiLoading) return;
    const targets = existingPost.variants.filter(
      (v) => v.status !== 'published' && v.status !== 'skipped'
    );
    if (targets.length === 0) {
      notify(t.ai.polishAllNone, 'neutral');
      return;
    }
    const masterTitle = existingPost.title.trim();
    const masterBody = existingPost.body.trim();
    const sourceContext = existingSourceContextText;
    const hasAnyVariantText = targets.some((v) => v.title.trim() || v.body.trim());
    if (!masterTitle && !masterBody && !hasAnyVariantText) {
      notify(t.ai.needInputNotice, 'warning');
      return;
    }

    let successCount = 0;
    let failCount = 0;
    const instruction = aiInstruction.trim();

    for (let i = 0; i < targets.length; i++) {
      const v = targets[i];
      const vSpec = PLATFORM_SPECS[v.platform];
      const hasSeparateTitle = vSpec.titleLimit !== null || v.platform === 'linkedin';
      const vMetrics = getVariantBodyMetrics(v);
      const titleForPolish = masterTitle || v.title.trim();
      const bodyForPolish = masterBody || v.body.trim();
      if (!titleForPolish && !bodyForPolish) {
        failCount++;
        continue;
      }

      setPolishAllProgress({
        current: i + 1,
        total: targets.length,
        platform: v.platform,
      });

      const res = await requestAiAssist({
        action: 'rewrite',
        title: hasSeparateTitle
          ? titleForPolish
          : !bodyForPolish
            ? titleForPolish
            : '',
        body: bodyForPolish,
        instruction,
        targetLanguage: getPlatformPolishLang(v.platform),
        platform: v.platform,
        titleLimit: hasSeparateTitle ? vSpec.titleLimit : null,
        bodyLimit: vSpec.bodyLimit,
        totalLimit: vMetrics.includesExtras ? vSpec.bodyLimit : null,
        targetUrl: v.targetUrl.trim() || undefined,
        hashtags: v.hashtags.length > 0 ? v.hashtags : existingPost.tags,
        sourceContext: sourceContext || undefined,
      });

      if (!res.ok) {
        failCount++;
        continue;
      }

      const patch: { title?: string; body?: string; hashtags?: string[] } = {};
      if (res.body) patch.body = res.body;
      if (hasSeparateTitle) {
        if (res.title) patch.title = res.title;
      } else if (v.title) {
        patch.title = '';
      }
      if (v.platform !== 'reddit') {
        if (res.hashtags.length > 0) {
          patch.hashtags = res.hashtags;
        } else if (v.hashtags.length > 0 && vMetrics.includesExtras) {
          const wouldOverflow =
            getVariantBodyMetrics({
              platform: v.platform,
              body: res.body || v.body,
              hashtags: v.hashtags,
              targetUrl: v.targetUrl,
            }).totalCount > vSpec.bodyLimit;
          if (wouldOverflow) patch.hashtags = [];
        }
      }
      updateVariant(existingPost.id, v.id, patch);
      successCount++;
    }

    setPolishAllProgress(null);
    if (successCount > 0 && failCount === 0) {
      notify(`${t.ai.polishAllDone} (${successCount}/${targets.length})`, 'success');
    } else if (successCount > 0) {
      notify(
        lang === 'zh'
          ? `已润色 ${successCount}/${targets.length} 个版本，${failCount} 个失败`
          : `Polished ${successCount}/${targets.length} variants (${failCount} failed)`,
        'warning'
      );
    } else {
      notify(
        lang === 'zh' ? '批量润色失败，请检查 AI 设置。' : 'Could not polish variants. Check AI settings.',
        'error'
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/posts"
            className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-sm text-[#52525B] hover:bg-[#E6E4E0]/60 hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
            aria-label="Back to posts"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {existingPost.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              <span>{existingPost.campaign || 'General'}</span>
              <span aria-hidden="true">·</span>
              <span>{existingPost.variants.length} {t.editor.variantsCount}</span>
              {existingPost.status === 'archived' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#71717A] dark:text-[#A1A1AA]">
                    {t.common.archived}
                  </span>
                </>
              )}
              {existingPost.aiGenerated && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#B45309] dark:text-[#FBBF24]">
                    {t.editor.aiActive}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const nextArchived = existingPost.status !== 'archived';
              updatePost(existingPost.id, { status: nextArchived ? 'archived' : 'active' });
              notify(
                nextArchived
                  ? lang === 'zh'
                    ? '已归档帖子'
                    : 'Post archived'
                  : lang === 'zh'
                    ? '已恢复帖子'
                    : 'Post restored',
                'success'
              );
            }}
          >
            {existingPost.status === 'archived' ? (
              <>
                <ArchiveRestore className="h-3.5 w-3.5" />
                {t.common.unarchive}
              </>
            ) : (
              <>
                <Archive className="h-3.5 w-3.5" />
                {t.common.archive}
              </>
            )}
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setConfirmDeletePostOpen(true)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t.common.delete}
          </Button>
        </div>
      </div>

      {/* Main Split Studio */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Master Post Metadata */}
        <div className="space-y-6 xl:col-span-4">
          <Surface className="p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.editor.masterSection}
            </h2>
            <SourceContextPanel
              compact
              materials={data.materials ?? []}
              feedItems={data.feedItems ?? []}
              selectedMaterialIds={existingPost.sourceMaterialIds ?? []}
              selectedFeedIds={existingPost.sourceFeedIds ?? []}
              ideaNotes={existingPost.ideaNotes ?? ''}
              onChangeMaterialIds={(ids) =>
                updatePost(existingPost.id, { sourceMaterialIds: ids })
              }
              onChangeFeedIds={(ids) =>
                updatePost(existingPost.id, { sourceFeedIds: ids })
              }
              onChangeIdeaNotes={(val) =>
                updatePost(existingPost.id, { ideaNotes: val })
              }
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={
                  masterAiLoading !== null ||
                  polishAllProgress !== null ||
                  (!existingPost.title.trim() && !existingPost.body.trim())
                }
                onClick={() => void handleMasterPolish()}
              >
                {masterAiLoading === 'rewrite' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {masterAiLoading === 'rewrite' ? t.ai.working : t.ai.polishMaster}
              </Button>
              {masterUndo && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    updatePost(existingPost.id, {
                      title: masterUndo.title,
                      body: masterUndo.body,
                      tags: masterUndo.tags,
                    });
                    setMasterUndo(null);
                    notify(t.ai.reverted, 'neutral');
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t.ai.undo}
                </Button>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.editor.titleLabel}
              </label>
              <Input
                value={existingPost.title}
                onChange={(e) => updatePost(existingPost.id, { title: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.editor.coreCopy}
              </label>
              <Textarea
                rows={4}
                value={existingPost.body}
                onChange={(e) => updatePost(existingPost.id, { body: e.target.value })}
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <label className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t.editor.primaryUrl}
                </label>
                {existingPost.variants.some(
                  (v) =>
                    v.status !== 'published' &&
                    v.targetUrl.trim() !== existingPost.primaryUrl.trim()
                ) && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextUrl = existingPost.primaryUrl.trim();
                      for (const v of existingPost.variants) {
                        if (v.status !== 'published' && v.targetUrl.trim() !== nextUrl) {
                          updateVariant(existingPost.id, v.id, { targetUrl: nextUrl });
                        }
                      }
                      notify(t.editor.appliedLinkToChannels, 'success');
                    }}
                    className="text-[#C94B26] hover:underline cursor-pointer dark:text-[#F07C56]"
                  >
                    {t.editor.applyLinkToChannels}
                  </button>
                )}
              </div>
              <Input
                value={existingPost.primaryUrl}
                onChange={(e) => updatePost(existingPost.id, { primaryUrl: e.target.value })}
                placeholder="https://..."
              />
              <p className="mt-1 text-[12px] leading-snug text-[#71717A] dark:text-[#A1A1AA]">
                {t.editor.primaryUrlHint}
              </p>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <label className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t.editor.targetTime}
                </label>
                {existingPost.scheduledAt && (
                  <button
                    type="button"
                    onClick={() => updatePost(existingPost.id, { scheduledAt: null })}
                    className="text-[#C94B26] hover:underline cursor-pointer dark:text-[#F07C56]"
                  >
                    {t.editor.clearTime}
                  </button>
                )}
              </div>
              <DateTimePicker
                value={isoToLocalInput(existingPost.scheduledAt)}
                onChange={(raw) => {
                  const nextIso = raw ? new Date(raw).toISOString() : null;
                  updatePost(existingPost.id, { scheduledAt: nextIso });
                }}
                ariaLabel={t.editor.targetTime}
              />
              <p className="mt-1 text-[12px] leading-snug text-[#71717A] dark:text-[#A1A1AA]">
                {t.editor.targetTimeHint}
              </p>
            </div>
            <label className="flex items-start gap-2.5 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215]">
              <input
                type="checkbox"
                checked={existingPost.aiGenerated}
                onChange={(e) => updatePost(existingPost.id, { aiGenerated: e.target.checked })}
                className="mt-0.5 rounded border-[#D8D5CF] text-[#C94B26]"
              />
              <div>
                <div className="text-xs font-medium text-[#18181B] dark:text-[#F4F4F5]">
                  {t.editor.aiToggleShort}
                </div>
                <div className="text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                  {t.editor.aiToggleShortDesc}
                </div>
              </div>
            </label>
          </Surface>

          {/* Audit Trail */}
          <Surface className="p-5">
            <h2 className="mb-3 font-display text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.editor.eventLog}
            </h2>
            {variantEvents.length === 0 ? (
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                {t.editor.noEvents}
              </p>
            ) : (
              <ul className="space-y-2.5 text-xs">
                {variantEvents.map((ev) => (
                  <li key={ev.id} className="border-b border-[#E6E4E0] pb-2 last:border-0 last:pb-0 dark:border-[#27272A]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#18181B] dark:text-[#E4E4E7]">
                        {ev.eventType.replace(/_/g, ' ')}
                      </span>
                      <span className="font-mono text-[12px] tabular-nums text-[#71717A] dark:text-[#71717A]">
                        {formatDateTimeInTz(ev.createdAt, data.timezone)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[#71717A] dark:text-[#A1A1AA]">{ev.note}</p>
                  </li>
                ))}
              </ul>
            )}
          </Surface>
        </div>

        {/* Right: 9-Platform Variant Studio + 3-Tier Safe Publish */}
        <div className="space-y-4 xl:col-span-8">
          {/* Variant Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E6E4E0] pb-3 dark:border-[#27272A]">
            {existingPost.variants.map((v) => {
              const pSpec = PLATFORM_SPECS[v.platform];
              const isActive = v.platform === activePlatform;
              const needsAi = v.aiDisclosureRequired && !v.aiDisclosureConfirmed;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setActivePlatform(v.platform);
                    setShowHtmlPreview(false);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                    isActive
                      ? 'bg-[#C94B26] text-white dark:bg-[#D95833]'
                      : 'bg-white text-[#52525B] border border-[#E6E4E0] hover:bg-[#FAF9F7] dark:bg-[#161619] dark:border-[#3F3F46] dark:text-[#D4D4D8] dark:hover:bg-[#27272A]'
                  )}
                >
                  <span>{pSpec.shortName}</span>
                  {needsAi && (
                    <AlertTriangle
                      className={cn('h-3 w-3', isActive ? 'text-amber-200' : 'text-[#B45309] dark:text-[#FBBF24]')}
                      aria-label="AI disclosure required"
                    />
                  )}
                  {(v.status === 'published' || Boolean(v.publishedUrl?.trim())) && (
                    <Check
                      className={cn('h-3 w-3', isActive ? 'text-emerald-200' : 'text-[#15803D] dark:text-[#4ADE80]')}
                    />
                  )}
                </button>
              );
            })}
            {unusedPlatforms.length > 0 && (
              <button
                type="button"
                onClick={() => setAddVariantOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#D8D5CF] px-2.5 py-1.5 text-xs font-medium text-[#52525B] hover:border-[#C94B26] hover:text-[#C94B26] cursor-pointer dark:border-[#475569] dark:text-[#A1A1AA]"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.editor.addChannel}
              </button>
            )}
            {existingPost.variants.some((v) => v.status !== 'published' && v.status !== 'skipped') && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="ml-auto"
                disabled={polishAllProgress !== null || aiLoadingAction !== null || masterAiLoading !== null}
                onClick={() => void handlePolishAllVariants()}
              >
                {polishAllProgress ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {polishAllProgress
                  ? `${t.ai.polishingAll} ${polishAllProgress.current}/${polishAllProgress.total} · ${PLATFORM_SPECS[polishAllProgress.platform].shortName}`
                  : t.ai.polishAll}
              </Button>
            )}
          </div>

          {activeVariant && spec ? (
            <>
              <Surface className="p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E4E0] pb-3 dark:border-[#27272A]">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-display font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                      {lang === 'zh' ? spec.nativeName : spec.name}
                    </span>
                    <span className="text-[#D8D5CF] dark:text-[#3F3F46]" aria-hidden="true">·</span>
                    <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {t.common[spec.region]}
                    </span>
                    <span className="text-[#D8D5CF] dark:text-[#3F3F46]" aria-hidden="true">·</span>
                    <span
                      className={cn(
                        'text-xs font-medium',
                        VARIANT_STATUS_TONE[
                          activeVariant.publishedUrl?.trim() ? 'published' : activeVariant.status
                        ]
                      )}
                    >
                      {t.variantStatus[activeVariant.publishedUrl?.trim() ? 'published' : activeVariant.status]}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeVariant.status === 'published' || Boolean(activeVariant.publishedUrl?.trim()) ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#DCFCE7] px-2.5 py-1 text-xs font-medium text-[#15803D] dark:bg-[#14532D]/40 dark:text-[#4ADE80]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t.variantStatus.published}
                      </span>
                    ) : (
                      <Button variant="secondary" size="sm" onClick={handleMarkReady}>
                        {t.editor.markReady}
                      </Button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingDeleteVariantId(activeVariant.id)}
                      className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/40"
                      title={lang === 'zh' ? '移除此平台版本' : 'Remove variant'}
                      aria-label={lang === 'zh' ? '移除此平台版本' : 'Remove variant'}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Platform Caveat Notice */}
                {spec.warningNote &&
                  (activeVariant.platform !== 'instagram' ||
                    /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|org|net|io|co|dev|app|ai|edu|gov|me|info|news|tv|cn)\b)/i.test(
                      `${activeVariant.title ?? ''}\n${activeVariant.body ?? ''}`
                    )) && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E] dark:border-[#854D0E] dark:bg-[#422006]/40 dark:text-[#FCD34D]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{spec.warningNote}</span>
                    </div>
                  )}

                {/* AI Auto-Edit & Translation Bar */}
                <div className="rounded-lg border border-[#E6E4E0] bg-[#FAFAFA] p-3.5 space-y-2.5 dark:border-[#27272A] dark:bg-[#121215]/70">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Wand2 className="h-3.5 w-3.5 shrink-0 text-[#C94B26] dark:text-[#F07C56]" />
                      <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">{t.ai.title}</span>
                      <span className="text-[#71717A] dark:text-[#A1A1AA]">
                        {aiSettings.configured ? `${t.ai.subtitle} · ${aiSettings.model}` : t.ai.subtitle}
                      </span>
                      {!aiSettings.configured && (
                        <Link
                          to="/settings"
                          className="font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
                        >
                          {t.ai.configureInSettings} →
                        </Link>
                      )}
                    </div>
                    {variantUndo?.variantId === activeVariant.id && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          updateVariant(existingPost.id, activeVariant.id, {
                            title: variantUndo.title,
                            body: variantUndo.body,
                            hashtags: variantUndo.hashtags,
                          });
                          setVariantUndo(null);
                          notify(t.ai.reverted, 'neutral');
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t.ai.undo}
                      </Button>
                    )}
                  </div>
                  <Input
                    value={aiInstruction}
                    onChange={(e) => setAiInstruction(e.target.value)}
                    placeholder={t.ai.instructionPlaceholder}
                    className="text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      aria-label={t.ai.outputLangLabel}
                      value={getPlatformPolishLang(activeVariant.platform)}
                      onChange={(e) =>
                        setPlatformLangs((prev) => ({
                          ...prev,
                          [activeVariant.platform]: e.target.value,
                        }))
                      }
                      className="h-8 py-1 text-xs"
                    >
                      {TARGET_LANGUAGES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {lang === 'zh' ? opt.labelZh : opt.labelEn}
                        </option>
                      ))}
                    </Select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={
                        aiLoadingAction !== null ||
                        polishAllProgress !== null ||
                        (!activeVariant.body.trim() &&
                          !activeVariant.title.trim() &&
                          !existingPost.body.trim() &&
                          !existingPost.title.trim())
                      }
                      onClick={() => void handleVariantPolish()}
                    >
                      {aiLoadingAction === 'rewrite' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      {aiLoadingAction === 'rewrite' ? t.ai.working : t.ai.rewrite}
                    </Button>
                  </div>
                </div>

                {/* Title field (with strict limit e.g. XHS <= 20 chars) */}
                {(spec.titleLimit !== null || activeVariant.platform === 'linkedin') && (
                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <label className="inline-flex items-center gap-2 font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        <span>
                          {activeVariant.platform === 'xiaohongshu' ? t.editor.noteTitleMax : t.editor.titleLabel}
                        </span>
                        {titleIsRequired && (
                          <span
                            className={cn(
                              'text-[12px] font-medium',
                              variantTitleMissing
                                ? 'text-[#B45309] dark:text-[#FBBF24]'
                                : 'text-[#71717A] dark:text-[#A1A1AA]'
                            )}
                          >
                            {lang === 'zh' ? '必填' : 'Required'}
                          </span>
                        )}
                      </label>
                      {spec.titleLimit !== null && (
                        <span
                          className={cn(
                            'font-mono tabular-nums',
                            titleOver ? 'font-semibold text-[#B91C1C] dark:text-[#F87171]' : 'text-[#71717A] dark:text-[#71717A]'
                          )}
                        >
                          {titleLen}/{spec.titleLimit}
                        </span>
                      )}
                    </div>
                    <Input
                      value={activeVariant.title}
                      onChange={(e) =>
                        updateVariant(existingPost.id, activeVariant.id, { title: e.target.value })
                      }
                      placeholder={
                        lang === 'zh'
                          ? `输入适配 ${spec.nativeName} 的标题...`
                          : `Adapted ${spec.name} title...`
                      }
                      className={cn(
                        variantTitleMissing && 'border-[#F59E0B] focus:border-[#D97706] focus:ring-[#D97706]/20'
                      )}
                    />
                  </div>
                )}

                {/* Reddit-specific subreddit + old.reddit.com toggle */}
                {activeVariant.platform === 'reddit' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 inline-flex items-center gap-2 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        <span>{t.editor.subreddit}</span>
                        <span
                          className={cn(
                            'text-[12px] font-medium',
                            variantSubredditMissing
                              ? 'text-[#B45309] dark:text-[#FBBF24]'
                              : 'text-[#71717A] dark:text-[#A1A1AA]'
                          )}
                        >
                          {lang === 'zh' ? '必填' : 'Required'}
                        </span>
                      </label>
                      <Input
                        value={activeVariant.subreddit}
                        onChange={(e) =>
                          updateVariant(existingPost.id, activeVariant.id, { subreddit: e.target.value })
                        }
                        placeholder="e.g. SaaS, r/marketing, or u/username"
                        className={cn(
                          variantSubredditMissing && 'border-[#F59E0B] focus:border-[#D97706] focus:ring-[#D97706]/20'
                        )}
                      />
                    </div>
                    <label className="mt-5 flex items-center gap-2 text-xs font-medium text-[#3F3F46] cursor-pointer dark:text-[#D4D4D8]">
                      <input
                        type="checkbox"
                        checked={Boolean(activeVariant.useOldReddit)}
                        onChange={(e) =>
                          updateVariant(existingPost.id, activeVariant.id, { useOldReddit: e.target.checked })
                        }
                        className="rounded border-[#D8D5CF] text-[#C94B26]"
                      />
                      {t.editor.oldReddit}
                    </label>
                  </div>
                )}

                {/* Body Copy */}
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <label className="inline-flex items-center gap-2 font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      <span>{t.editor.adaptedCopy}</span>
                      {(activeVariant.platform !== 'reddit' || !activeVariant.targetUrl.trim()) && (
                        <span
                          className={cn(
                            'text-[12px] font-medium',
                            variantBodyMissing
                              ? 'text-[#B45309] dark:text-[#FBBF24]'
                              : 'text-[#71717A] dark:text-[#A1A1AA]'
                          )}
                        >
                          {lang === 'zh' ? '必填' : 'Required'}
                        </span>
                      )}
                    </label>
                    <div className="flex items-center gap-3">
                      {activeVariant.platform === 'wechat_mp' && (
                        <button
                          type="button"
                          onClick={() => setShowHtmlPreview((v) => !v)}
                          className="inline-flex items-center gap-1 text-[#C94B26] hover:underline cursor-pointer dark:text-[#F07C56]"
                        >
                          <Code2 className="h-3 w-3" />
                          {showHtmlPreview ? t.editor.editPlain : t.editor.previewHtml}
                        </button>
                      )}
                      <span
                        title={
                          bodyMetrics && (bodyMetrics.hasLinkAdded || bodyMetrics.hasHashtagsAdded)
                            ? [
                                `${t.editor.countBodyLabel} ${bodyMetrics.bodyCount}`,
                                bodyMetrics.hasLinkAdded
                                  ? `${t.editor.countLinkLabel} ${bodyMetrics.linkCount}${bodyMetrics.usesXCounting ? ' (t.co)' : ''}`
                                  : null,
                                bodyMetrics.hasHashtagsAdded
                                  ? `${t.editor.countTagsLabel} ${bodyMetrics.hashtagCount}`
                                  : null,
                                bodyMetrics.spacingCount > 0
                                  ? `${t.editor.countSpacingLabel} ${bodyMetrics.spacingCount}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' + ')
                            : undefined
                        }
                        className={cn(
                          'inline-flex items-center gap-1.5 font-mono tabular-nums',
                          bodyOver ? 'font-semibold text-[#B91C1C] dark:text-[#F87171]' : 'text-[#71717A] dark:text-[#71717A]'
                        )}
                      >
                        {bodyMetrics && (bodyMetrics.hasLinkAdded || bodyMetrics.hasHashtagsAdded) && (
                          <span className="font-sans text-[12px] font-normal text-[#A1A1AA] dark:text-[#71717A]">
                            {bodyMetrics.hasLinkAdded && bodyMetrics.hasHashtagsAdded
                              ? t.editor.countInclLinkTags
                              : bodyMetrics.hasLinkAdded
                                ? t.editor.countInclLink
                                : t.editor.countInclTags}
                          </span>
                        )}
                        <span>
                          {bodyLen}/{spec.bodyLimit}
                        </span>
                      </span>
                    </div>
                  </div>
                  {showHtmlPreview && activeVariant.platform === 'wechat_mp' ? (
                    <pre className="max-h-60 overflow-auto rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 font-mono text-xs text-[#3F3F46] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]">
                      {formatWeChatHtml(activeVariant)}
                    </pre>
                  ) : (
                    <Textarea
                      rows={6}
                      value={activeVariant.body}
                      onChange={(e) =>
                        updateVariant(existingPost.id, activeVariant.id, { body: e.target.value })
                      }
                    />
                  )}
                </div>

                {/* Hashtags & URL */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      {t.editor.hashtags}
                    </label>
                    <Input
                      value={activeVariant.hashtags.join(', ')}
                      onChange={(e) =>
                        updateVariant(existingPost.id, activeVariant.id, {
                          hashtags: e.target.value
                            .split(',')
                            .map((t) => t.trim().replace(/^#/, ''))
                            .filter(Boolean),
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                      {t.editor.targetUrl}
                    </label>
                    <Input
                      value={activeVariant.targetUrl}
                      onChange={(e) =>
                        updateVariant(existingPost.id, activeVariant.id, { targetUrl: e.target.value })
                      }
                      placeholder="https://..."
                    />
                  </div>
                </div>

                {/* Variant Scheduled Time & Published Date */}
                {(() => {
                  const effectiveSchedule = getEffectiveVariantSchedule(activeVariant, existingPost);
                  const isUsingDefault =
                    Boolean(existingPost.scheduledAt) &&
                    (!activeVariant.scheduledAt ||
                      activeVariant.scheduledAt === existingPost.scheduledAt);
                  return (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                          <label className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                            {t.editor.variantSchedule}
                          </label>
                          <div className="flex items-center gap-2.5">
                            {existingPost.scheduledAt && !isUsingDefault && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateVariant(existingPost.id, activeVariant.id, {
                                    scheduledAt: existingPost.scheduledAt,
                                  })
                                }
                                className="text-[#C94B26] hover:underline cursor-pointer dark:text-[#F07C56]"
                              >
                                {t.editor.syncDefaultTime}
                              </button>
                            )}
                            {!existingPost.scheduledAt && activeVariant.scheduledAt && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateVariant(existingPost.id, activeVariant.id, { scheduledAt: null })
                                }
                                className="text-[#C94B26] hover:underline cursor-pointer dark:text-[#F07C56]"
                              >
                                {t.editor.clearTime}
                              </button>
                            )}
                          </div>
                        </div>
                        <DateTimePicker
                          value={isoToLocalInput(effectiveSchedule)}
                          onChange={(raw) => {
                            const nextIso = raw
                              ? new Date(raw).toISOString()
                              : existingPost.scheduledAt ?? null;
                            updateVariant(existingPost.id, activeVariant.id, { scheduledAt: nextIso });
                          }}
                          allowClear={!existingPost.scheduledAt}
                          ariaLabel={t.editor.targetTime}
                        />
                        {existingPost.scheduledAt && (
                          <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                            {isUsingDefault
                              ? t.editor.variantScheduleDefault
                              : t.editor.variantScheduleCustom}
                          </p>
                        )}
                      </div>
                      {activeVariant.publishedAt && (
                        <div className="flex flex-col justify-end pb-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                          <span>{t.editor.publishedDate}</span>
                          <span className="mt-0.5 font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                            {formatDateTimeInTz(activeVariant.publishedAt, data.timezone)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Attached Media (selected items only + Picker Modal) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                        {t.editor.mediaAttachments} ({attachedMediaAssets.length} {t.editor.selected})
                      </span>
                      {requiresMediaForFill &&
                        (isWechatMp ? wechatCoverMissing : transferableMediaCount === 0) && (
                          <span className="text-[12px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                            {isWechatMp
                              ? lang === 'zh'
                                ? '需要至少 1 张真实图片作为封面图'
                                : 'Requires at least 1 real image as cover image'
                              : activeVariant.platform === 'tiktok'
                                ? lang === 'zh'
                                  ? '需要至少 1 个真实视频或图片文件'
                                  : 'Requires at least 1 real video or photo file'
                                : lang === 'zh'
                                  ? `${spec.nativeName} 需要至少 1 张真实图片或视频`
                                  : `${spec.name} requires at least 1 real photo or video file`}
                          </span>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {externalVideoAssets.length > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setMediaPickerType('video');
                            setMediaPickerOpen(true);
                          }}
                        >
                          <Video className="h-3.5 w-3.5" />
                          {lang === 'zh' ? '插入长视频链接' : 'Video Links'}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={uploadingMedia}
                        onClick={() => mediaUploadInputRef.current?.click()}
                      >
                        {uploadingMedia ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        {lang === 'zh' ? '上传文件' : 'Upload'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setMediaPickerType('all');
                          setMediaPickerOpen(true);
                        }}
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {lang === 'zh' ? '选择素材' : 'Choose Media'}
                      </Button>
                    </div>
                  </div>

                  <input
                    ref={mediaUploadInputRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadAndAttach(e.target.files);
                      e.target.value = '';
                    }}
                  />

                  {attachedMediaAssets.length === 0 ? (
                    <div
                      role="button"
                      tabIndex={uploadingMedia ? -1 : 0}
                      aria-disabled={uploadingMedia}
                      onClick={() => {
                        if (!uploadingMedia) mediaUploadInputRef.current?.click();
                      }}
                      onKeyDown={(e) => {
                        if (uploadingMedia) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          mediaUploadInputRef.current?.click();
                        }
                      }}
                      onDragEnter={handleMediaDragEnter}
                      onDragOver={handleMediaDragOver}
                      onDragLeave={handleMediaDragLeave}
                      onDrop={handleMediaDrop}
                      className={cn(
                        'group flex flex-col items-center justify-between gap-2.5 rounded-lg border border-dashed px-4 py-4 text-center transition-colors sm:flex-row sm:text-left',
                        uploadingMedia
                          ? 'cursor-wait border-[#F6A082] bg-[#FDF1EC]/60 dark:border-[#B03E1E] dark:bg-[#431A0F]/20'
                          : isDraggingMedia
                            ? 'cursor-copy border-[#D95833] bg-[#FDF1EC] dark:border-[#F07C56] dark:bg-[#431A0F]/30'
                            : 'cursor-pointer border-[#D8D5CF] bg-[#FAFAFA] hover:border-[#C94B26] hover:bg-[#FDF1EC]/30 dark:border-[#3F3F46] dark:bg-[#121215]/60 dark:hover:border-[#F07C56] dark:hover:bg-[#27272A]/60'
                      )}
                    >
                      <div className="flex flex-col items-center gap-2.5 sm:flex-row">
                        <div
                          className={cn(
                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors',
                            uploadingMedia || isDraggingMedia
                              ? 'bg-[#FDF1EC] text-[#C94B26] dark:bg-[#431A0F]/50 dark:text-[#F6A082]'
                              : 'bg-[#F0EEEA] text-[#52525B] group-hover:bg-[#FDF1EC] group-hover:text-[#B03E1E] dark:bg-[#27272A] dark:text-[#A1A1AA] dark:group-hover:bg-[#431A0F]/40 dark:group-hover:text-[#F6A082]'
                          )}
                        >
                          {uploadingMedia ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Upload className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <div className="text-xs font-medium text-[#18181B] dark:text-[#F4F4F5]">
                            {uploadingMedia
                              ? t.media.dropzoneUploading
                              : isDraggingMedia
                                ? t.media.dropzoneActiveTitle
                                : t.media.dropzoneTitle}
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[#71717A] dark:text-[#A1A1AA]">
                            {lang === 'zh'
                              ? '支持拖拽图片或视频直接上传并关联'
                              : 'Images & videos — drop here to upload and attach'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMediaPickerType('all');
                          setMediaPickerOpen(true);
                        }}
                        className="shrink-0 text-xs font-medium text-[#C94B26] hover:underline cursor-pointer dark:text-[#F07C56]"
                      >
                        {lang === 'zh' ? '从素材库选择' : 'Browse media library'}
                      </button>
                    </div>
                  ) : (
                    <div
                      onDragEnter={handleMediaDragEnter}
                      onDragOver={handleMediaDragOver}
                      onDragLeave={handleMediaDragLeave}
                      onDrop={handleMediaDrop}
                      className={cn(
                        'relative space-y-2.5 rounded-lg transition-all',
                        isDraggingMedia &&
                          'ring-2 ring-dashed ring-[#D95833] bg-[#FDF1EC]/50 p-2 dark:ring-[#F07C56] dark:bg-[#431A0F]/20'
                      )}
                    >
                      {isDraggingMedia && (
                        <div className="pointer-events-none flex items-center justify-center gap-2 rounded-md border border-dashed border-[#D95833] bg-[#FDF1EC]/90 px-3 py-2 text-xs font-medium text-[#B03E1E] dark:border-[#F07C56] dark:bg-[#431A0F]/50 dark:text-[#F6A082]">
                          <Upload className="h-3.5 w-3.5" />
                          <span>{t.media.dropzoneActiveTitle}</span>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {attachedMediaAssets.map((asset) => {
                        const isExternal = Boolean(asset.externalUrl && asset.externalProvider);
                        const alreadyInBody = Boolean(
                          asset.externalUrl && activeVariant.body.includes(asset.externalUrl)
                        );
                        const isCoverImage =
                          (activeVariant.platform === 'reddit' || activeVariant.platform === 'wechat_mp') &&
                          (activeVariant.platform === 'wechat_mp'
                            ? asset.mediaType === 'image' && isMediaTransferable(asset.id)
                            : attachedMediaAssets.length > 1) &&
                          (activeVariant.coverAssetId
                            ? activeVariant.coverAssetId === asset.id
                            : activeVariant.platform === 'wechat_mp'
                              ? attachedMediaAssets.find(
                                  (a) => a.mediaType === 'image' && isMediaTransferable(a.id)
                                )?.id === asset.id
                              : attachedMediaAssets[0]?.id === asset.id);
                        const isVideoAttachment = isExternal || asset.mediaType === 'video';
                        return (
                          <div
                            key={asset.id}
                            className="group relative overflow-hidden rounded-lg border border-[#E6E4E0] bg-white dark:border-[#3F3F46] dark:bg-[#121215]"
                          >
                            <div className="relative h-20 w-full overflow-hidden">
                              <button
                                type="button"
                                onClick={() => setPreviewAsset(asset.previewItem)}
                                aria-label={`${t.media.preview}: ${asset.originalFilename}`}
                                className="group/thumb relative block h-full w-full overflow-hidden text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C94B26]"
                              >
                                <SafeImage
                                  src={asset.previewUrl}
                                  alt={asset.originalFilename}
                                  fallbackLabel={
                                    isExternal
                                      ? asset.externalProvider === 'youtube'
                                        ? 'YOUTUBE'
                                        : 'BILIBILI'
                                      : asset.mediaType.toUpperCase()
                                  }
                                  className="h-full w-full transition-transform duration-200 group-hover/thumb:scale-[1.03]"
                                />
                                <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover/thumb:bg-black/25">
                                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white opacity-0 shadow-sm backdrop-blur-xs transition-opacity group-hover/thumb:opacity-100">
                                    {isVideoAttachment ? <Play className="h-3.5 w-3.5 ml-0.5" /> : <Eye className="h-3.5 w-3.5" />}
                                  </span>
                                </span>
                              </button>
                              {isExternal && (
                                <span
                                  className={cn(
                                    'pointer-events-none absolute left-1 top-1 rounded px-1.5 py-0.5 text-[11.5px] font-semibold text-white',
                                    asset.externalProvider === 'youtube' ? 'bg-[#DC2626]' : 'bg-[#00A1D6]'
                                  )}
                                >
                                  {asset.externalProvider === 'youtube' ? 'YouTube' : 'Bilibili'}
                                </span>
                              )}
                              {!isExternal && !isMediaTransferable(asset.id) && (
                                <span className="pointer-events-none absolute left-1 top-1 rounded bg-[#B45309]/90 px-1.5 py-0.5 text-[11.5px] font-semibold text-white">
                                  {lang === 'zh' ? '无文件' : 'No file'}
                                </span>
                              )}
                              {isCoverImage && (
                                <span className="pointer-events-none absolute left-1 top-1 rounded bg-[#C94B26] px-1.5 py-0.5 text-[11.5px] font-semibold text-white">
                                  {activeVariant.platform === 'wechat_mp'
                                    ? lang === 'zh'
                                      ? '封面'
                                      : 'Cover'
                                    : lang === 'zh'
                                      ? '主图'
                                      : 'Main'}
                                </span>
                              )}
                              <button
                                type="button"
                                aria-label={lang === 'zh' ? '移除素材' : 'Remove attachment'}
                                title={lang === 'zh' ? '移除' : 'Remove'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const nextIds = activeVariant.mediaAssetIds.filter((id) => id !== asset.id);
                                  updateVariant(existingPost.id, activeVariant.id, {
                                    mediaAssetIds: nextIds,
                                    coverAssetId:
                                      activeVariant.coverAssetId === asset.id
                                        ? null
                                        : activeVariant.coverAssetId,
                                  });
                                }}
                                className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#121215]/75 text-white hover:bg-[#B91C1C] cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[12px] font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                              <button
                                type="button"
                                onClick={() => setPreviewAsset(asset.previewItem)}
                                title={asset.originalFilename}
                                className="truncate text-left hover:text-[#C94B26] cursor-pointer dark:hover:text-[#F6A082]"
                              >
                                {asset.originalFilename}
                              </button>
                              {isExternal && asset.externalUrl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!asset.externalUrl || alreadyInBody) return;
                                    const providerName =
                                      asset.externalProvider === 'youtube' ? 'YouTube' : 'Bilibili';
                                    const line =
                                      lang === 'zh'
                                        ? `完整视频（${providerName}）：${asset.externalUrl}`
                                        : `Watch full video (${providerName}): ${asset.externalUrl}`;
                                    const nextBody = activeVariant.body.trim()
                                      ? `${activeVariant.body.trim()}\n\n${line}`
                                      : line;
                                    updateVariant(existingPost.id, activeVariant.id, {
                                      body: nextBody,
                                      targetUrl: activeVariant.targetUrl.trim()
                                        ? activeVariant.targetUrl
                                        : asset.externalUrl,
                                    });
                                    notify(t.editor.videoLinkInserted, 'success');
                                  }}
                                  className="shrink-0 text-[11.5px] font-semibold text-[#C94B26] hover:underline cursor-pointer dark:text-[#F07C56]"
                                >
                                  {alreadyInBody
                                    ? '✓'
                                    : lang === 'zh'
                                      ? '+插链接'
                                      : '+Link'}
                                </button>
                              )}
                              {((activeVariant.platform === 'reddit' && attachedMediaAssets.length > 1) ||
                                (activeVariant.platform === 'wechat_mp' &&
                                  asset.mediaType === 'image' &&
                                  isMediaTransferable(asset.id) &&
                                  transferableImageCount > 1)) &&
                                !isCoverImage && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateVariant(existingPost.id, activeVariant.id, {
                                        coverAssetId: asset.id,
                                      })
                                    }
                                    className="shrink-0 text-[11.5px] font-semibold text-[#C94B26] hover:underline cursor-pointer dark:text-[#F07C56]"
                                  >
                                    {activeVariant.platform === 'wechat_mp'
                                      ? lang === 'zh'
                                        ? '设封面'
                                        : 'Set cover'
                                      : lang === 'zh'
                                        ? '设主图'
                                        : 'Set main'}
                                  </button>
                                )}
                            </div>
                          </div>
                        );
                      })}
                      </div>
                      <button
                        type="button"
                        disabled={uploadingMedia}
                        onClick={() => mediaUploadInputRef.current?.click()}
                        className={cn(
                          'flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-2 text-xs transition-colors',
                          uploadingMedia
                            ? 'cursor-wait border-[#F6A082] bg-[#FDF1EC]/50 text-[#B03E1E] dark:border-[#B03E1E] dark:bg-[#431A0F]/20 dark:text-[#F6A082]'
                            : 'cursor-pointer border-[#D8D5CF] bg-[#FAFAFA] text-[#71717A] hover:border-[#C94B26] hover:bg-[#FDF1EC]/30 hover:text-[#18181B] dark:border-[#3F3F46] dark:bg-[#121215]/50 dark:text-[#A1A1AA] dark:hover:border-[#F07C56] dark:hover:text-[#F4F4F5]'
                        )}
                      >
                        {uploadingMedia ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {uploadingMedia
                            ? t.media.dropzoneUploading
                            : lang === 'zh'
                              ? '拖拽更多图片/视频到此处，或点击上传'
                              : 'Drag & drop more images or videos here, or click to upload'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Mandatory China 2026 AI Disclosure Checklist */}
                {activeVariant.aiDisclosureRequired && (
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-4 dark:border-[#854D0E] dark:bg-[#422006]/30">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#92400E] dark:text-[#FCD34D]">
                      <AlertTriangle className="h-4 w-4" />
                      {t.editor.aiChecklistTitle} ({spec.nativeName})
                    </div>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[#92400E] dark:text-[#FDE68A]">
                      {spec.aiChecklist.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    <label className="mt-3 flex items-center gap-2 text-xs font-medium text-[#78350F] cursor-pointer dark:text-[#FEF08A]">
                      <input
                        type="checkbox"
                        checked={activeVariant.aiDisclosureConfirmed}
                        onChange={(e) =>
                          updateVariant(existingPost.id, activeVariant.id, {
                            aiDisclosureConfirmed: e.target.checked,
                          })
                        }
                        className="rounded border-[#D97706] text-[#B45309]"
                      />
                      {t.editor.aiConfirmCheck}
                    </label>
                  </div>
                )}
              </Surface>

              {/* Safe Publish Assist (Browser Extension Only) */}
              <Surface className="p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                      {t.editor.safeAssistTitle}
                    </h2>
                    <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {spec.extensionFillNote}
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    className="shrink-0"
                    onClick={handleOpenAndFill}
                    disabled={issuingHandoff || missingHandoffItems.length > 0}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {issuingHandoff
                      ? lang === 'zh'
                        ? '正在创建令牌...'
                        : 'Creating handoff...'
                      : extVersion
                        ? lang === 'zh'
                          ? '打开并自动填充'
                          : 'Open & Fill Now'
                        : t.editor.createHandoff}
                  </Button>
                </div>

                {missingHandoffItems.length > 0 && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E] dark:border-[#854D0E] dark:bg-[#422006]/30 dark:text-[#FDE68A]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {lang === 'zh'
                        ? `完成以下必填项后才能创建分发：${missingHandoffItems.join('、')}。`
                        : `Complete required items to enable handoff: ${missingHandoffItems.join(', ')}.`}
                    </span>
                  </div>
                )}

                {/* Mark Published Confirmation Row */}
                <div className="mt-4 flex flex-col gap-2 border-t border-[#E6E4E0] pt-4 sm:flex-row sm:items-center dark:border-[#27272A]">
                  <Input
                    value={publishUrlInput}
                    onChange={(e) => setPublishUrlInput(e.target.value)}
                    placeholder={t.editor.publishUrlPlaceholder}
                    className="flex-1 py-1.5 text-xs"
                  />
                  <Button variant="secondary" size="sm" onClick={handleMarkPublished}>
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D] dark:text-[#4ADE80]" />
                    {t.editor.markPublished}
                  </Button>
                </div>
                {!activeVariant.publishedUrl &&
                  (activeVariant.platform === 'xiaohongshu' ||
                    activeVariant.platform === 'douyin' ||
                    activeVariant.platform === 'wechat_mp') && (
                    <p className="mt-1.5 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                      {t.editor.reviewLinkHint}
                    </p>
                  )}
                {(activeVariant.publishedUrl || activeVariant.publishedAt) && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#15803D] dark:text-[#4ADE80]">
                    {activeVariant.publishedAt && (
                      <span className="font-mono tabular-nums">
                        {t.editor.publishedDate} {formatDateTimeInTz(activeVariant.publishedAt, data.timezone)}
                      </span>
                    )}
                    {activeVariant.publishedUrl && (
                      <span>
                        {t.editor.liveUrl}{' '}
                        <a
                          href={activeVariant.publishedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                        >
                          {activeVariant.publishedUrl}
                        </a>
                      </span>
                    )}
                  </div>
                )}
              </Surface>
            </>
          ) : null}
        </div>
      </div>

      {/* Media Library Picker Modal */}
      <Modal
        open={mediaPickerOpen}
        onClose={() => {
          pickerDragDepthRef.current = 0;
          setIsDraggingPickerMedia(false);
          setMediaPickerOpen(false);
        }}
        title={lang === 'zh' ? '选择关联素材' : 'Choose Media Attachments'}
        description={
          lang === 'zh'
            ? '从素材库勾选或上传要附加到当前平台版本的图片与视频。'
            : 'Select or upload images and videos to attach to this platform variant.'
        }
        wide
      >
        {activeVariant && (
          <div
            className="space-y-4"
            onDragEnter={handlePickerDragEnter}
            onDragOver={handlePickerDragOver}
            onDragLeave={handlePickerDragLeave}
            onDrop={handlePickerDrop}
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A] dark:text-[#71717A]" />
                <Input
                  value={mediaPickerSearch}
                  onChange={(e) => setMediaPickerSearch(e.target.value)}
                  placeholder={lang === 'zh' ? '搜索文件名...' : 'Search filename...'}
                  className="pl-9 pr-8"
                />
                {mediaPickerSearch && (
                  <button
                    type="button"
                    onClick={() => setMediaPickerSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B] cursor-pointer dark:text-[#71717A] dark:hover:text-[#F4F4F5]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#F0EEEA] p-0.5 dark:bg-[#27272A]">
                  {(['all', 'image', 'video'] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setMediaPickerType(kind)}
                      className={cn(
                        'rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors',
                        mediaPickerType === kind
                          ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                          : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                      )}
                    >
                      {kind === 'all'
                        ? lang === 'zh'
                          ? '全部'
                          : 'All'
                        : kind === 'image'
                          ? lang === 'zh'
                            ? '图片'
                            : 'Images'
                          : lang === 'zh'
                            ? '视频'
                            : 'Videos'}
                    </button>
                  ))}
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={uploadingMedia}
                  onClick={() => mediaUploadInputRef.current?.click()}
                >
                  {uploadingMedia ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  {lang === 'zh' ? '上传' : 'Upload'}
                </Button>
              </div>
            </div>

            <div
              role="button"
              tabIndex={uploadingMedia ? -1 : 0}
              aria-disabled={uploadingMedia}
              onClick={() => {
                if (!uploadingMedia) mediaUploadInputRef.current?.click();
              }}
              onKeyDown={(e) => {
                if (uploadingMedia) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  mediaUploadInputRef.current?.click();
                }
              }}
              className={cn(
                'group flex items-center justify-center gap-3 rounded-lg border border-dashed px-4 py-3 text-center transition-colors',
                uploadingMedia
                  ? 'cursor-wait border-[#F6A082] bg-[#FDF1EC]/60 dark:border-[#B03E1E] dark:bg-[#431A0F]/20'
                  : isDraggingPickerMedia
                    ? 'cursor-copy border-[#D95833] bg-[#FDF1EC] dark:border-[#F07C56] dark:bg-[#431A0F]/30'
                    : 'cursor-pointer border-[#D8D5CF] bg-[#FAFAFA] hover:border-[#C94B26] hover:bg-[#FDF1EC]/30 dark:border-[#3F3F46] dark:bg-[#121215]/60 dark:hover:border-[#F07C56] dark:hover:bg-[#27272A]/60'
              )}
            >
              <div
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
                  uploadingMedia || isDraggingPickerMedia
                    ? 'bg-[#FDF1EC] text-[#C94B26] dark:bg-[#431A0F]/50 dark:text-[#F6A082]'
                    : 'bg-[#F0EEEA] text-[#52525B] group-hover:bg-[#FDF1EC] group-hover:text-[#B03E1E] dark:bg-[#27272A] dark:text-[#A1A1AA] dark:group-hover:bg-[#431A0F]/40 dark:group-hover:text-[#F6A082]'
                )}
              >
                {uploadingMedia ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
              </div>
              <div className="text-left">
                <div className="text-xs font-medium text-[#18181B] dark:text-[#F4F4F5]">
                  {uploadingMedia
                    ? t.media.dropzoneUploading
                    : isDraggingPickerMedia
                      ? t.media.dropzoneActiveTitle
                      : t.media.dropzoneTitle}
                </div>
                <div className="text-[11.5px] text-[#71717A] dark:text-[#A1A1AA]">
                  {lang === 'zh'
                    ? '支持图片和视频文件，松开后自动上传并关联到当前版本'
                    : 'Images and videos — dropped files upload and attach to this variant'}
                </div>
              </div>
            </div>

            {filteredPickerMedia.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#D8D5CF] px-4 py-8 text-center text-xs text-[#71717A] dark:border-[#3F3F46] dark:text-[#A1A1AA]">
                {activeMediaLibrary.length === 0 ? (
                  <div className="space-y-2">
                    <p>{lang === 'zh' ? '素材库暂无可用文件。' : 'No media files in your library yet.'}</p>
                    <Link
                      to="/media"
                      onClick={() => setMediaPickerOpen(false)}
                      className="inline-flex items-center gap-1 font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '前往素材库管理' : 'Open Media Library'}
                    </Link>
                  </div>
                ) : (
                  <span>{lang === 'zh' ? '没有匹配的素材文件。' : 'No matching media files.'}</span>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                  {pagedPickerMedia.map((asset) => {
                    const selected = activeVariant.mediaAssetIds.includes(asset.id);
                    const isExternal = Boolean(asset.externalUrl && asset.externalProvider);
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => {
                          const next = selected
                            ? activeVariant.mediaAssetIds.filter((id) => id !== asset.id)
                            : [...activeVariant.mediaAssetIds, asset.id];
                          updateVariant(existingPost.id, activeVariant.id, {
                            mediaAssetIds: next,
                            coverAssetId:
                              selected && activeVariant.coverAssetId === asset.id
                                ? null
                                : activeVariant.coverAssetId,
                          });
                        }}
                        className={cn(
                          'group relative overflow-hidden rounded-lg border text-left transition-all cursor-pointer',
                          selected
                            ? 'border-[#C94B26] ring-2 ring-[#C94B26]/20 dark:border-[#F07C56]'
                            : 'border-[#E6E4E0] hover:border-[#A1A1AA] dark:border-[#3F3F46]'
                        )}
                      >
                        <div className="relative h-24 w-full overflow-hidden">
                          <SafeImage
                            src={asset.previewUrl}
                            alt={asset.originalFilename}
                            fallbackLabel={
                              isExternal
                                ? asset.externalProvider === 'youtube'
                                  ? 'YOUTUBE'
                                  : 'BILIBILI'
                                : asset.mediaType.toUpperCase()
                            }
                            className="h-full w-full"
                          />
                          {isExternal && (
                            <span
                              className={cn(
                                'absolute left-1 top-1 rounded px-1.5 py-0.5 text-[11.5px] font-semibold text-white',
                                asset.externalProvider === 'youtube' ? 'bg-[#DC2626]' : 'bg-[#00A1D6]'
                              )}
                            >
                              {asset.externalProvider === 'youtube' ? 'YouTube' : 'Bilibili'}
                            </span>
                          )}
                          {!isExternal && !isMediaTransferable(asset.id) && (
                            <span className="absolute left-1 top-1 rounded bg-[#B45309]/90 px-1.5 py-0.5 text-[11.5px] font-semibold text-white">
                              {lang === 'zh' ? '无文件' : 'No file'}
                            </span>
                          )}
                        </div>
                        <div className="px-2 py-1.5 text-[12px] font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                          <div className="truncate">{asset.originalFilename}</div>
                        </div>
                        {selected && (
                          <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#C94B26] text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {filteredPickerMedia.length > mediaPickerPagination.pageSize && (
                  <Pagination
                    page={mediaPickerPagination.page}
                    pageSize={mediaPickerPagination.pageSize}
                    totalItems={filteredPickerMedia.length}
                    pageSizeOptions={[12, 24, 48]}
                    onPageChange={mediaPickerPagination.setPage}
                    onPageSizeChange={mediaPickerPagination.setPageSize}
                  />
                )}
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
              <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                {activeVariant.mediaAssetIds.length} {t.editor.selected}
              </span>
              <div className="flex items-center gap-2">
                {existingPost.variants.length > 1 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      for (const v of existingPost.variants) {
                        if (v.id !== activeVariant.id) {
                          updateVariant(existingPost.id, v.id, {
                            mediaAssetIds: [...activeVariant.mediaAssetIds],
                            coverAssetId: activeVariant.coverAssetId,
                          });
                        }
                      }
                      notify(
                        lang === 'zh'
                          ? '已同步已选素材到所有平台版本'
                          : 'Applied selected media to all platform variants',
                        'success'
                      );
                    }}
                  >
                    {lang === 'zh' ? '应用到全部平台' : 'Apply to all channels'}
                  </Button>
                )}
                <Button type="button" variant="primary" size="sm" onClick={() => setMediaPickerOpen(false)}>
                  {lang === 'zh' ? '完成' : 'Done'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Variant Modal */}
      <Modal
        open={addVariantOpen}
        onClose={() => setAddVariantOpen(false)}
        title={t.editor.addVariantModal}
        description={t.editor.addVariantDesc}
      >
        <div className="grid grid-cols-2 gap-2">
          {unusedPlatforms.map((platform) => {
            const pSpec = PLATFORM_SPECS[platform];
            return (
              <button
                key={platform}
                type="button"
                onClick={() => {
                  addVariant(existingPost.id, platform);
                  setActivePlatform(platform);
                  setAddVariantOpen(false);
                }}
                className="flex items-center justify-between rounded-lg border border-[#E6E4E0] px-3 py-2.5 text-left text-sm font-medium text-[#18181B] hover:border-[#C94B26] hover:bg-[#FDF1EC] cursor-pointer dark:border-[#3F3F46] dark:text-[#F4F4F5] dark:hover:bg-[#431A0F]/30"
              >
                <span>{lang === 'zh' ? pSpec.nativeName : pSpec.name}</span>
                <span className="text-xs text-[#71717A]">{t.common[pSpec.region]}</span>
              </button>
            );
          })}
        </div>
      </Modal>

      {/* Extension Handoff Preview Modal */}
      <Modal
        open={handoffModalOpen}
        onClose={() => setHandoffModalOpen(false)}
        title={t.editor.handoffTitle}
        description={t.editor.handoffDesc}
        wide
      >
        {activeHandoff && activeVariant && spec && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 text-xs sm:grid-cols-3 dark:border-[#3F3F46] dark:bg-[#121215]">
              <div>
                <div className="text-[#71717A]">{lang === 'zh' ? '令牌预览' : 'Token Preview'}</div>
                <div className="mt-0.5 font-mono text-[#18181B] dark:text-[#F4F4F5]">
                  {activeHandoff.tokenPreview}
                </div>
              </div>
              <div>
                <div className="text-[#71717A]">{lang === 'zh' ? '过期时间' : 'Expires'}</div>
                <div className="mt-0.5 font-mono tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
                  {formatDateTimeInTz(activeHandoff.expiresAt, data.timezone)}
                </div>
              </div>
              <div>
                <div className="text-[#71717A]">{lang === 'zh' ? 'SHA-256 前缀' : 'SHA-256 Prefix'}</div>
                <div className="mt-0.5 font-mono text-[#18181B] dark:text-[#F4F4F5]">
                  {activeHandoff.tokenHash.slice(0, 14)}...
                </div>
              </div>
            </div>

            {extVersion ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#14532D] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#86EFAC]">
                <span>
                  {lang === 'zh'
                    ? `已检测到 Chrome 扩展 v${extVersion}`
                    : `Chrome extension v${extVersion} connected`}
                  {fillStep === 'sending'
                    ? lang === 'zh'
                      ? ' · 正在下载素材并打开目标页面...'
                      : ' · Downloading media & opening composer...'
                    : fillStep === 'sent'
                      ? lang === 'zh'
                        ? ' · 已打开目标页面，等待扩展填充回执...'
                        : ' · Tab opened, waiting for fill confirmation...'
                      : ''}
                </span>
                {activeRawToken && (fillStep === 'created' || fillStep === 'sent') && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => dispatchToExtension(activeRawToken)}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '发送到扩展' : 'Send to Extension'}
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E6E4E0] bg-[#FAFAFA] p-3 text-xs text-[#3F3F46] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]">
                <div>
                  <div className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                    {lang === 'zh'
                      ? '安装 Chrome 扩展即可自动上传真实图片/视频'
                      : 'Install the Chrome extension to auto-attach real images & videos'}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                    {lang === 'zh'
                      ? '解压后在 chrome://extensions 开启开发者模式 → 加载已解压扩展。'
                      : 'Unzip, open chrome://extensions, enable Developer mode, and click Load unpacked.'}
                  </div>
                </div>
                <a
                  href="/api/extension/download"
                  download="postrouter-extension.zip"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#C94B26] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#B03E1E]"
                >
                  <Download className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '下载扩展' : 'Download .zip'}
                </a>
              </div>
            )}

            {activeRawToken && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2 text-xs dark:border-[#3F3F46] dark:bg-[#121215]">
                <div className="min-w-0">
                  <div className="text-[12px] text-[#71717A]">
                    {lang === 'zh' ? '一次性交接令牌（手动粘贴至扩展弹窗备用）' : 'One-time token (optional manual paste into extension popup)'}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[12px] text-[#18181B] dark:text-[#F4F4F5]">
                    {activeRawToken}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    await copyToClipboard(activeRawToken);
                    notify(lang === 'zh' ? '已复制一次性令牌' : 'Copied one-time token', 'success');
                  }}
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  {t.common.copy}
                </Button>
              </div>
            )}

            {activeHandoffError && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
                {activeHandoffError}
              </div>
            )}

            <div>
              <div className="mb-1.5 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {lang === 'zh'
                  ? '发送至扩展的 FillPayload（声明式，零 Cookie）'
                  : 'FillPayload Sent to Extension (Declarative, Zero Cookies)'}
              </div>
              <pre className="max-h-48 overflow-auto rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 font-mono text-xs text-[#3F3F46] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]">
                {JSON.stringify(
                  {
                    variantId: activeVariant.id,
                    platform: activeVariant.platform,
                    title: activeVariant.title || undefined,
                    bodyLength: bodyMetrics ? bodyMetrics.totalCount : countChars(activeVariant.body),
                    hashtags: activeVariant.hashtags,
                    mediaCount: transferableMediaCount,
                    selectedMediaIds: activeVariant.mediaAssetIds.length,
                    aiDisclosureRequired: activeVariant.aiDisclosureRequired,
                    composerUrl: spec.composerUrl,
                    autoClickPublish: false,
                  },
                  null,
                  2
                )}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
              <div className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                {fillStep === 'filled'
                  ? lang === 'zh'
                    ? '扩展已返回填充成功状态。'
                    : 'Extension confirmed the draft was filled.'
                  : fillStep === 'fallback'
                    ? lang === 'zh'
                      ? '扩展已提示手动粘贴，可使用文案包复制。'
                      : 'Extension requested manual paste — Copy Pack is ready.'
                    : lang === 'zh'
                      ? '扩展完成后会自动更新此状态，不会自动点击发布。'
                      : 'Status updates automatically when the extension finishes. Never clicks Publish.'}
                {autoCloseSec !== null && (
                  <span className="ml-1.5 font-mono text-[#15803D] dark:text-[#4ADE80]">
                    {lang === 'zh' ? `· ${autoCloseSec}秒后自动关闭` : `· Closing in ${autoCloseSec}s`}
                  </span>
                )}
              </div>
              <Button variant="secondary" size="sm" onClick={() => setHandoffModalOpen(false)}>
                {autoCloseSec !== null
                  ? lang === 'zh'
                    ? `关闭 (${autoCloseSec}s)`
                    : `Close (${autoCloseSec}s)`
                  : lang === 'zh'
                    ? '关闭'
                    : 'Close'}
              </Button>
            </div>

            {fillStep === 'filled' && (
              <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#14532D] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#86EFAC]">
                {lang === 'zh'
                  ? '已通过 ClipboardEvent / DataTransfer 填入草稿，发布按钮保留给人工审阅后点击。'
                  : 'Draft populated via ClipboardEvent/DataTransfer. Publish button left enabled for manual human review.'}
              </div>
            )}
            {fillStep === 'fallback' && (
              <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E] dark:border-[#854D0E] dark:bg-[#422006]/40 dark:text-[#FCD34D]">
                {lang === 'zh'
                  ? '已弹出降级复制浮层：请点击平台输入框后按 Ctrl/Cmd+V 粘贴。事件已记录用于声明式选择器热更新。'
                  : 'Fallback overlay shown: click the platform editor and press Ctrl/Cmd+V. Event logged so selector configs can be hotfixed declaratively.'}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={confirmDeletePostOpen}
        onClose={() => setConfirmDeletePostOpen(false)}
        onConfirm={() => {
          deletePost(existingPost.id);
          setConfirmDeletePostOpen(false);
          navigate({ to: '/posts' });
        }}
        title={lang === 'zh' ? '确认删除这篇帖子？' : 'Delete this post?'}
        description={
          lang === 'zh'
            ? `将永久删除“${existingPost.title}”及其全部 ${existingPost.variants.length} 个平台版本。若只想暂时收起，建议使用“归档”。`
            : `This will permanently delete "${existingPost.title}" and all ${existingPost.variants.length} platform variant${existingPost.variants.length === 1 ? '' : 's'}. Use Archive if you may need it later.`
        }
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
      />

      <ConfirmModal
        open={Boolean(pendingDeleteVariantId)}
        onClose={() => setPendingDeleteVariantId(null)}
        onConfirm={() => {
          if (pendingDeleteVariantId) {
            deleteVariant(existingPost.id, pendingDeleteVariantId);
          }
          setPendingDeleteVariantId(null);
        }}
        title={lang === 'zh' ? '确认移除该平台版本？' : 'Remove platform variant?'}
        description={
          lang === 'zh'
            ? '此平台版本的文案、媒体关联与独立排期会被移除，无法撤销。'
            : 'This platform variant’s copy, attached media, and schedule override will be removed.'
        }
        confirmLabel={lang === 'zh' ? '移除版本' : 'Remove Variant'}
        cancelLabel={t.common.cancel}
      />

      <MediaPreviewModal
        asset={previewAsset}
        assets={attachedMediaAssets.map((item) => item.previewItem)}
        onSelect={setPreviewAsset}
        onClose={() => setPreviewAsset(null)}
        onNotify={notify}
      />
    </div>
  );
}
