import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { useI18n } from '@/src/lib/i18n';
import {
  REDDIT_PROMO_POLICIES,
  REDDIT_SEARCH_PROVIDERS,
  REDDIT_SEARCH_PROVIDER_META,
  REDDIT_TIME_RANGES,
  analyzeRedditOpportunity,
  buildCampaignSearchQueries,
  buildGoogleRedditSearchUrls,
  buildRedditDmUrl,
  clipRedditOpportunity,
  createRedditCampaign,
  createRedditDraft,
  deleteRedditCampaign,
  deleteRedditOpportunity,
  deleteRedditSearchKey,
  draftRedditReply,
  fetchRedditOverview,
  fillRedditDraftViaExtension,
  importRedditSearchResults,
  patchRedditDraft,
  patchRedditLead,
  patchRedditOpportunity,
  readRedditThreadViaExtension,
  runRedditCampaignSearch,
  saveRedditOpportunitySnapshot,
  saveRedditSearchKey,
  scoreRedditMetadata,
  searchRedditViaGoogleExtension,
  testRedditSearchKey,
  updateRedditCampaign,
  type RedditCampaign,
  type RedditCommentItem,
  type RedditLead,
  type RedditLeadStatus,
  type RedditOpportunity,
  type RedditOpportunityStatus,
  type RedditOverviewResponse,
  type RedditPromoPolicy,
  type RedditReplyDraft,
  type RedditReplyTone,
  type RedditSearchProvider,
  type RedditSearchProviderDiagnostic,
  type RedditSubredditConfig,
  type RedditTimeRange,
} from '@/src/lib/redditApi';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn } from '@/src/lib/utils';

type WorkspaceTab = 'threads' | 'comments' | 'leads' | 'queue';

function promoLabel(policy: RedditPromoPolicy, lang: 'en' | 'zh'): string {
  const map: Record<RedditPromoPolicy, [string, string]> = {
    promo_friendly: ['Promo OK', '允许推广'],
    moderate: ['Moderate', '谨慎推广'],
    strict: ['Strict · No links', '严格禁止链接'],
    unknown: ['Rules unknown', '版规未知'],
  };
  return map[policy][lang === 'zh' ? 1 : 0];
}

function statusLabel(status: RedditOpportunityStatus, lang: 'en' | 'zh'): string {
  const map: Record<RedditOpportunityStatus, [string, string]> = {
    new: ['New', '待初筛'],
    shortlisted: ['Shortlisted', '已初筛'],
    deep_read: ['Deep-read', '已精读'],
    drafted: ['Drafted', '已起草'],
    filled: ['Filled', '已预填'],
    published: ['Published', '已发布'],
    skipped: ['Skipped', '已跳过'],
  };
  return map[status][lang === 'zh' ? 1 : 0];
}

function leadStatusLabel(status: RedditLeadStatus, lang: 'en' | 'zh'): string {
  const map: Record<RedditLeadStatus, [string, string]> = {
    discovered: ['Discovered', '已发现'],
    queued: ['Queued', '待跟进'],
    contacted: ['Contacted', '已联系'],
    replied: ['Replied', '已回复'],
    ignored: ['Ignored', '已忽略'],
  };
  return map[status][lang === 'zh' ? 1 : 0];
}

function relativeTime(iso: string | null): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  const diffMin = Math.round((Date.now() - ts) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

function scoreColorClass(score: number | null): string {
  if (score === null) return 'text-[#71717A] dark:text-[#A1A1AA]';
  if (score >= 75) return 'text-[#C94B26] dark:text-[#EA7A58]';
  if (score >= 55) return 'text-[#18181B] dark:text-[#F4F4F5]';
  return 'text-[#71717A] dark:text-[#A1A1AA]';
}

function safeListSplit(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface CampaignFormState {
  id: string | null;
  name: string;
  projectId: string;
  productUrl: string;
  productSummary: string;
  targetAudience: string;
  keywordsText: string;
  competitorsText: string;
  subreddits: RedditSubredditConfig[];
  newSubName: string;
  newSubPolicy: RedditPromoPolicy;
  timeRange: RedditTimeRange;
  minMetaScore: number;
}

function emptyCampaignForm(): CampaignFormState {
  return {
    id: null,
    name: '',
    projectId: '',
    productUrl: '',
    productSummary: '',
    targetAudience: '',
    keywordsText: '',
    competitorsText: '',
    subreddits: [],
    newSubName: '',
    newSubPolicy: 'moderate',
    timeRange: 'month',
    minMetaScore: 60,
  };
}

function campaignToForm(c: RedditCampaign): CampaignFormState {
  return {
    id: c.id,
    name: c.name,
    projectId: c.projectId || '',
    productUrl: c.productUrl,
    productSummary: c.productSummary,
    targetAudience: c.targetAudience,
    keywordsText: c.keywords.join(', '),
    competitorsText: c.competitors.join(', '),
    subreddits: c.subreddits,
    newSubName: '',
    newSubPolicy: 'moderate',
    timeRange: c.timeRange,
    minMetaScore: c.minMetaScore,
  };
}

export function RedditCampaignsPage() {
  const { lang, t } = useI18n();
  const r = t.reddit;
  const { data: wsData, addMaterial, notify, extVersion } = useWorkspace();

  const [overview, setOverview] = useState<RedditOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('threads');
  const [searchQuery, setSearchQuery] = useState('');
  const [campaignFilter, setCampaignFilter] = useState<string>('all');
  const [engineFilter, setEngineFilter] = useState<'all' | RedditSearchProvider | 'google' | 'manual'>('all');
  const [policyFilter, setPolicyFilter] = useState<'all' | RedditPromoPolicy>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RedditOpportunityStatus>('all');
  const [minScoreFilter, setMinScoreFilter] = useState<number>(0);

  const [selectedOppId, setSelectedOppId] = useState<string | null>(null);
  const [selectedComment, setSelectedComment] = useState<RedditCommentItem | null>(null);

  // Busy flags
  const [searching, setSearching] = useState(false);
  const [searchingGoogle, setSearchingGoogle] = useState(false);
  const [lastDiagnostics, setLastDiagnostics] = useState<RedditSearchProviderDiagnostic[]>([]);
  const [scoringMeta, setScoringMeta] = useState(false);
  const [readingThread, setReadingThread] = useState(false);
  const [analyzingThread, setAnalyzingThread] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [fillingDraft, setFillingDraft] = useState(false);

  // Drawer draft state
  const [tone, setTone] = useState<RedditReplyTone>('helpful_peer');
  const [draftText, setDraftText] = useState('');
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [showManualPaste, setShowManualPaste] = useState(false);
  const [manualBody, setManualBody] = useState('');
  const [manualRules, setManualRules] = useState('');

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [clipOpen, setClipOpen] = useState(false);
  const [clipUrl, setClipUrl] = useState('');
  const [clipTitle, setClipTitle] = useState('');
  const [clipSnippet, setClipSnippet] = useState('');
  const [clipPolicy, setClipPolicy] = useState<RedditPromoPolicy>('unknown');
  const [clipSaving, setClipSaving] = useState(false);

  // Settings modal key inputs & campaign form
  const [keyDrafts, setKeyDrafts] = useState<Record<RedditSearchProvider, string>>({
    tavily: '',
    exa: '',
  });
  const [keyBusy, setKeyBusy] = useState<Record<RedditSearchProvider, boolean>>({
    tavily: false,
    exa: false,
  });
  const [campaignForm, setCampaignForm] = useState<CampaignFormState>(emptyCampaignForm);
  const [campaignSaving, setCampaignSaving] = useState(false);

  // Ping extension on mount
  useEffect(() => {
    try {
      window.postMessage({ type: 'POSTROUTER_PING' }, window.location.origin);
    } catch {
      // ignore
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchRedditOverview();
      setOverview(res);
      if (res.campaigns.length > 0) {
        setCampaignFilter((prev) => (prev === 'all' ? prev : res.campaigns.some((c) => c.id === prev) ? prev : 'all'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Reddit campaigns.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const campaigns = overview?.campaigns ?? [];
  const searchKeys = overview?.searchKeys ?? [];
  const opportunities = overview?.opportunities ?? [];
  const comments = overview?.comments ?? [];
  const leads = overview?.leads ?? [];
  const drafts = overview?.drafts ?? [];
  const pacing = overview?.pacing ?? {
    replies24h: 0,
    filled24h: 0,
    perSubreddit24h: {},
    dailySoftLimit: 3,
    subredditSoftLimit: 1,
  };

  const hasAnySearchKey = searchKeys.some((k) => k.hasApiKey);
  const activeCampaign = useMemo(() => {
    if (campaignFilter !== 'all') return campaigns.find((c) => c.id === campaignFilter) ?? campaigns[0] ?? null;
    return campaigns[0] ?? null;
  }, [campaignFilter, campaigns]);

  const selectedOpp = useMemo(
    () => opportunities.find((o) => o.id === selectedOppId) ?? null,
    [opportunities, selectedOppId]
  );

  const selectedOppComments = useMemo(
    () => (selectedOpp ? comments.filter((c) => c.opportunityId === selectedOpp.id) : []),
    [comments, selectedOpp]
  );

  // Sync draft editor when selecting a new thread or comment
  useEffect(() => {
    if (!selectedOpp) {
      setDraftText('');
      setActiveDraftId(null);
      setSelectedComment(null);
      setShowManualPaste(false);
      setManualBody('');
      setManualRules('');
      return;
    }
    const existing = drafts.find((d) => d.opportunityId === selectedOpp.id && !d.publishedAt);
    setDraftText(existing?.body ?? '');
    setActiveDraftId(existing?.id ?? null);
    setManualBody(selectedOpp.deepBody || '');
    setManualRules(selectedOpp.subredditRules || '');
    setSelectedComment(null);
  }, [selectedOpp?.id]);

  const filteredOpps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return opportunities
      .filter((o) => {
        if (campaignFilter !== 'all' && o.campaignId !== campaignFilter) return false;
        if (engineFilter !== 'all' && o.sourceEngine !== engineFilter) return false;
        if (policyFilter !== 'all' && o.promoPolicy !== policyFilter) return false;
        if (statusFilter !== 'all' && o.status !== statusFilter) return false;
        const bestScore = o.deepScore ?? o.metaScore ?? -1;
        if (minScoreFilter > 0 && bestScore < minScoreFilter) return false;
        if (q) {
          const hay = `${o.title} ${o.snippet} ${o.subreddit} ${o.authorHandle} ${o.metaReason}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const sa = a.deepScore ?? a.metaScore ?? -1;
        const sb = b.deepScore ?? b.metaScore ?? -1;
        if (sb !== sa) return sb - sa;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });
  }, [opportunities, searchQuery, campaignFilter, engineFilter, policyFilter, statusFilter, minScoreFilter]);

  const kpis = useMemo(() => {
    const shortlisted = opportunities.filter((o) => o.status === 'shortlisted' || o.metaVerdict === 'keep').length;
    const deepRead = opportunities.filter((o) => Boolean(o.deepFetchedAt)).length;
    const highIntent = opportunities.filter((o) => (o.deepScore ?? o.metaScore ?? 0) >= 75).length;
    return { shortlisted, deepRead, highIntent };
  }, [opportunities]);

  const oppMap = useMemo(() => new Map(opportunities.map((o) => [o.id, o])), [opportunities]);

  const filteredComments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return comments.filter((c) => {
      if (!q) return true;
      const opp = oppMap.get(c.opportunityId);
      return `${c.body} ${c.authorHandle} ${opp?.subreddit || ''} ${c.intentReason}`.toLowerCase().includes(q);
    });
  }, [comments, searchQuery, oppMap]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads.filter((l) => {
      if (!q) return true;
      return `${l.authorHandle} ${l.painSummary} ${l.notes}`.toLowerCase().includes(q);
    });
  }, [leads, searchQuery]);

  const openSettingsForCampaign = (camp?: RedditCampaign | null) => {
    setCampaignForm(camp ? campaignToForm(camp) : emptyCampaignForm());
    setSettingsOpen(true);
  };

  const handleRunSearch = async () => {
    if (!activeCampaign) {
      openSettingsForCampaign(null);
      return;
    }
    if (!hasAnySearchKey) {
      openSettingsForCampaign(activeCampaign);
      return;
    }
    setSearching(true);
    try {
      const res = await runRedditCampaignSearch(activeCampaign.id);
      setLastDiagnostics(Array.isArray(res.diagnostics) ? res.diagnostics : []);
      setOverview((prev) =>
        prev
          ? { ...prev, searchKeys: res.searchKeys, opportunities: res.opportunities }
          : prev
      );
      if (res.errors.length > 0) {
        notify(res.errors.join(' · '), 'error');
      } else {
        notify(
          lang === 'zh'
            ? `搜索完成：新增 ${res.addedCount} 条，去重 ${res.duplicateCount} 条`
            : `Search complete: ${res.addedCount} new threads (${res.duplicateCount} duplicates skipped)`,
          'success'
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Search failed.', 'error');
    } finally {
      setSearching(false);
    }
  };

  const isExtVersionAtLeast = (ver: string, minParts: [number, number, number]) => {
    const parts = ver.split('.').map((p) => Number.parseInt(p, 10) || 0);
    for (let i = 0; i < 3; i += 1) {
      if ((parts[i] || 0) > minParts[i]) return true;
      if ((parts[i] || 0) < minParts[i]) return false;
    }
    return true;
  };

  const handleRunGoogleSearch = async () => {
    if (!activeCampaign) {
      openSettingsForCampaign(null);
      return;
    }
    const specs = buildGoogleRedditSearchUrls(activeCampaign);
    if (specs.length === 0) {
      openSettingsForCampaign(activeCampaign);
      return;
    }
    if (!extVersion || !isExtVersionAtLeast(extVersion, [1, 0, 69])) {
      notify(
        lang === 'zh'
          ? '请先将浏览器扩展更新/重新加载至 v1.0.69+，即可直接通过扩展抓取 Google site:reddit.com 帖子。'
          : 'Reload the PostRouter Open & Fill extension to v1.0.69+ to collect Google site:reddit.com results automatically.',
        'warning'
      );
      return;
    }
    setSearchingGoogle(true);
    try {
      const extRes = await searchRedditViaGoogleExtension(specs.map((s) => s.url));
      if (!extRes.ok) {
        setLastDiagnostics([
          {
            provider: 'google',
            timeRange: activeCampaign.timeRange,
            queriesRun: 1,
            rawCount: 0,
            keptCount: 0,
            droppedCount: 0,
            duplicateCount: 0,
            addedCount: 0,
            usedQuery: specs[0].query,
            sampleDroppedUrls: [],
            notes: [extRes.captcha ? 'Google verification/consent required in opened tab' : 'extension error'],
            error: extRes.error,
          },
        ]);
        notify(extRes.error, extRes.captcha ? 'warning' : 'error');
        return;
      }
      const imported = await importRedditSearchResults(activeCampaign.id, {
        sourceEngine: 'google',
        query: specs.map((s) => s.query).join(' | '),
        queriesRun: extRes.queriesRun,
        rawCount: extRes.rawCount,
        items: extRes.results,
      });
      setLastDiagnostics(Array.isArray(imported.diagnostics) ? imported.diagnostics : []);
      if (imported.addedCount > 0) {
        setEngineFilter((prev) =>
          prev === 'tavily' || prev === 'exa' || prev === 'manual' ? 'google' : prev
        );
      }
      setOverview((prev) =>
        prev ? { ...prev, opportunities: imported.opportunities } : prev
      );
      notify(
        lang === 'zh'
          ? `Google 抓取完成：新增 ${imported.addedCount} 条，去重 ${imported.duplicateCount} 条`
          : `Google discovery complete: ${imported.addedCount} new threads (${imported.duplicateCount} duplicates skipped)`,
        imported.addedCount > 0 ? 'success' : 'neutral'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google discovery failed.', 'error');
    } finally {
      setSearchingGoogle(false);
    }
  };

  const handleScoreMetadata = async () => {
    setScoringMeta(true);
    try {
      const res = await scoreRedditMetadata({
        campaignId: activeCampaign?.id ?? null,
      });
      if (res.scoredCount === 0) {
        notify(
          lang === 'zh' ? '当前没有待初筛的新帖子。' : 'All discovered threads already have Stage 1 scores.',
          'neutral'
        );
      } else {
        setOverview((prev) =>
          prev ? { ...prev, opportunities: res.opportunities } : prev
        );
        notify(
          lang === 'zh'
            ? `已完成 ${res.scoredCount} 条元数据初筛`
            : `Scored ${res.scoredCount} threads using metadata`,
          'success'
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI metadata scoring failed.', 'error');
    } finally {
      setScoringMeta(false);
    }
  };

  const handleReadThread = async (opp: RedditOpportunity) => {
    setReadingThread(true);
    try {
      const extRes = await readRedditThreadViaExtension(opp.url);
      if (!extRes.ok) {
        notify(extRes.error, 'error');
        setShowManualPaste(true);
        return;
      }
      const saved = await saveRedditOpportunitySnapshot(opp.id, extRes.snapshot);
      setOverview((prev) => {
        if (!prev) return prev;
        const otherComments = prev.comments.filter((c) => c.opportunityId !== opp.id);
        return {
          ...prev,
          opportunities: prev.opportunities.map((o) => (o.id === opp.id ? saved.opportunity : o)),
          comments: [...saved.comments, ...otherComments],
          leads: saved.leads,
        };
      });
      setManualBody(saved.opportunity.deepBody);
      setManualRules(saved.opportunity.subredditRules);
      notify(
        lang === 'zh'
          ? `已读取正文与 ${saved.comments.length} 条评论`
          : `Captured thread body and ${saved.comments.length} comments`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save thread snapshot.', 'error');
    } finally {
      setReadingThread(false);
    }
  };

  const handleSaveManualSnapshot = async (opp: RedditOpportunity) => {
    if (!manualBody.trim()) return;
    setReadingThread(true);
    try {
      const saved = await saveRedditOpportunitySnapshot(opp.id, {
        body: manualBody.trim(),
        subredditRules: manualRules.trim(),
      });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              opportunities: prev.opportunities.map((o) => (o.id === opp.id ? saved.opportunity : o)),
            }
          : prev
      );
      setShowManualPaste(false);
      notify(lang === 'zh' ? '已保存手动粘贴内容' : 'Manual thread text saved', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save text.', 'error');
    } finally {
      setReadingThread(false);
    }
  };

  const handleAnalyzeThread = async (opp: RedditOpportunity) => {
    setAnalyzingThread(true);
    try {
      const res = await analyzeRedditOpportunity(opp.id);
      setOverview((prev) => {
        if (!prev) return prev;
        const otherComments = prev.comments.filter((c) => c.opportunityId !== opp.id);
        return {
          ...prev,
          opportunities: prev.opportunities.map((o) => (o.id === opp.id ? res.opportunity : o)),
          comments: [...res.comments, ...otherComments],
          leads: res.leads,
        };
      });
      notify(
        lang === 'zh'
          ? `深度分析完成：评分 ${res.opportunity.deepScore ?? '—'}`
          : `Deep analysis complete: score ${res.opportunity.deepScore ?? '—'}`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Deep AI analysis failed.', 'error');
    } finally {
      setAnalyzingThread(false);
    }
  };

  const handleGenerateDraft = async (opp: RedditOpportunity, surface: 'comment' | 'dm') => {
    setDrafting(true);
    try {
      const res = await draftRedditReply(opp.id, {
        surface,
        tone,
        language: lang,
        commentId: selectedComment?.commentId ?? null,
      });
      setDraftText(res.draft.body);
      setActiveDraftId(res.draft.id);
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              drafts: [res.draft, ...prev.drafts.filter((d) => d.id !== res.draft.id)],
              opportunities: prev.opportunities.map((o) => (o.id === opp.id ? res.opportunity : o)),
            }
          : prev
      );
      notify(
        surface === 'dm'
          ? lang === 'zh'
            ? '已生成私信草稿'
            : 'DM draft ready for review'
          : lang === 'zh'
            ? '已生成回复草稿'
            : 'Reply draft ready for review',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to generate draft.', 'error');
    } finally {
      setDrafting(false);
    }
  };

  const ensureSavedDraft = async (opp: RedditOpportunity, surface: 'comment' | 'dm'): Promise<RedditReplyDraft | null> => {
    const body = draftText.trim();
    if (!body) return null;
    if (activeDraftId) {
      const updated = await patchRedditDraft(activeDraftId, { body });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              pacing: updated.pacing,
              drafts: prev.drafts.map((d) => (d.id === updated.draft.id ? updated.draft : d)),
            }
          : prev
      );
      return updated.draft;
    }
    const created = await createRedditDraft({
      opportunityId: opp.id,
      commentId: selectedComment?.commentId ?? null,
      leadHandle: selectedComment?.authorHandle || opp.authorHandle,
      surface,
      tone,
      body,
      targetUrl:
        surface === 'dm'
          ? buildRedditDmUrl(selectedComment?.authorHandle || opp.authorHandle, body)
          : selectedComment?.permalink || opp.url,
      subreddit: opp.subreddit,
    });
    setActiveDraftId(created.id);
    setOverview((prev) => (prev ? { ...prev, drafts: [created, ...prev.drafts] } : prev));
    return created;
  };

  const handleOpenAndFill = async (opp: RedditOpportunity, surface: 'comment' | 'dm') => {
    if (!draftText.trim()) {
      notify(lang === 'zh' ? '请先生成或填写回复草稿。' : 'Write or generate a draft first.', 'error');
      return;
    }
    setFillingDraft(true);
    try {
      const savedDraft = await ensureSavedDraft(opp, surface);
      const targetHandle = selectedComment?.authorHandle || opp.authorHandle;
      const targetUrl =
        surface === 'dm'
          ? buildRedditDmUrl(targetHandle, draftText.trim())
          : selectedComment?.permalink || opp.url;
      const subCount = pacing.perSubreddit24h[opp.subreddit.toLowerCase()] || 0;
      const pacingNote = `24h replies: ${pacing.replies24h}/${pacing.dailySoftLimit} · r/${opp.subreddit}: ${subCount}/${pacing.subredditSoftLimit}`;

      const fillRes = await fillRedditDraftViaExtension({
        url: targetUrl,
        mode: surface,
        draft: draftText.trim(),
        targetCommentId: selectedComment?.commentId || opp.targetCommentId || '',
        promoPolicy: opp.promoPolicy,
        pacingNote,
      });

      if (savedDraft) {
        const patched = await patchRedditDraft(savedDraft.id, {
          body: draftText.trim(),
          markFilled: true,
        });
        setOverview((prev) =>
          prev
            ? {
                ...prev,
                pacing: patched.pacing,
                drafts: prev.drafts.map((d) => (d.id === patched.draft.id ? patched.draft : d)),
                opportunities: prev.opportunities.map((o) =>
                  o.id === opp.id ? { ...o, status: o.status === 'published' ? 'published' : 'filled' } : o
                ),
              }
            : prev
        );
      }

      if (fillRes.ok) {
        notify(r.filledNotice, 'success');
      } else {
        await navigator.clipboard.writeText(draftText.trim()).catch(() => {});
        notify(`${fillRes.error} (${r.copiedNotice})`, 'neutral');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Auto-fill failed.', 'error');
    } finally {
      setFillingDraft(false);
    }
  };

  const handleCopyPack = async (opp: RedditOpportunity) => {
    const pack = [
      opp.url,
      `r/${opp.subreddit} · ${promoLabel(opp.promoPolicy, lang)}`,
      '',
      draftText.trim() || opp.recommendedAngle || opp.title,
    ].join('\n');
    await navigator.clipboard.writeText(pack).catch(() => {});
    notify(r.copiedNotice, 'success');
  };

  const handleSaveMaterial = (opp: RedditOpportunity) => {
    addMaterial({
      title: opp.title.slice(0, 200),
      content: [opp.deepBody || opp.snippet, draftText.trim() ? `\n---\nDraft reply:\n${draftText.trim()}` : '']
        .filter(Boolean)
        .join('\n')
        .slice(0, 30000),
      excerpt: (opp.deepSummary || opp.metaReason || opp.snippet).slice(0, 1000),
      sourceUrl: opp.url,
      sourceType: 'platform',
      platform: 'reddit',
      siteName: `r/${opp.subreddit}`,
      author: opp.authorHandle ? `u/${opp.authorHandle}` : '',
      tags: ['reddit', opp.subreddit, ...opp.intentTags].slice(0, 12),
      notes: opp.recommendedAngle || opp.metaReason || '',
      projectId: activeCampaign?.projectId || null,
    });
    notify(r.savedMaterialNotice, 'success');
  };

  const handleMarkPublished = async (opp: RedditOpportunity) => {
    try {
      const savedDraft = draftText.trim() ? await ensureSavedDraft(opp, 'comment') : null;
      if (savedDraft) {
        const patched = await patchRedditDraft(savedDraft.id, { markPublished: true });
        setOverview((prev) =>
          prev
            ? {
                ...prev,
                pacing: patched.pacing,
                drafts: prev.drafts.map((d) => (d.id === patched.draft.id ? patched.draft : d)),
                opportunities: prev.opportunities.map((o) =>
                  o.id === opp.id ? { ...o, status: 'published' } : o
                ),
              }
            : prev
        );
      } else {
        const updated = await patchRedditOpportunity(opp.id, { status: 'published' });
        setOverview((prev) =>
          prev
            ? { ...prev, opportunities: prev.opportunities.map((o) => (o.id === opp.id ? updated : o)) }
            : prev
        );
      }
      notify(r.markedPublishedNotice, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    }
  };

  const handleStatusChange = async (opp: RedditOpportunity, status: RedditOpportunityStatus) => {
    try {
      const updated = await patchRedditOpportunity(opp.id, { status });
      setOverview((prev) =>
        prev
          ? { ...prev, opportunities: prev.opportunities.map((o) => (o.id === opp.id ? updated : o)) }
          : prev
      );
      if (status === 'skipped' && selectedOppId === opp.id) {
        setSelectedOppId(null);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const handleSaveKey = async (provider: RedditSearchProvider) => {
    const val = keyDrafts[provider].trim();
    if (!val) return;
    setKeyBusy((p) => ({ ...p, [provider]: true }));
    try {
      const keys = await saveRedditSearchKey(provider, val, true);
      setOverview((prev) => (prev ? { ...prev, searchKeys: keys } : prev));
      setKeyDrafts((p) => ({ ...p, [provider]: '' }));
      notify(
        `${REDDIT_SEARCH_PROVIDER_META[provider].name} ${lang === 'zh' ? '密钥已验证并加密保存' : 'key verified & encrypted'}`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Key validation failed.', 'error');
    } finally {
      setKeyBusy((p) => ({ ...p, [provider]: false }));
    }
  };

  const handleTestKey = async (provider: RedditSearchProvider) => {
    setKeyBusy((p) => ({ ...p, [provider]: true }));
    try {
      const res = await testRedditSearchKey(provider);
      setOverview((prev) => (prev ? { ...prev, searchKeys: res.searchKeys } : prev));
      notify(`${REDDIT_SEARCH_PROVIDER_META[provider].name} OK`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Key test failed.', 'error');
    } finally {
      setKeyBusy((p) => ({ ...p, [provider]: false }));
    }
  };

  const handleRemoveKey = async (provider: RedditSearchProvider) => {
    setKeyBusy((p) => ({ ...p, [provider]: true }));
    try {
      const keys = await deleteRedditSearchKey(provider);
      setOverview((prev) => (prev ? { ...prev, searchKeys: keys } : prev));
      notify(`${REDDIT_SEARCH_PROVIDER_META[provider].name} removed`, 'neutral');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove key.', 'error');
    } finally {
      setKeyBusy((p) => ({ ...p, [provider]: false }));
    }
  };

  const handleSaveCampaign = async () => {
    if (!campaignForm.name.trim()) {
      notify(lang === 'zh' ? '请填写活动名称。' : 'Campaign name is required.', 'error');
      return;
    }
    setCampaignSaving(true);
    try {
      const payload = {
        name: campaignForm.name.trim(),
        projectId: campaignForm.projectId || null,
        productUrl: campaignForm.productUrl.trim(),
        productSummary: campaignForm.productSummary.trim(),
        targetAudience: campaignForm.targetAudience.trim(),
        keywords: safeListSplit(campaignForm.keywordsText),
        competitors: safeListSplit(campaignForm.competitorsText),
        subreddits: campaignForm.subreddits,
        timeRange: campaignForm.timeRange,
        minMetaScore: campaignForm.minMetaScore,
      };
      const saved = campaignForm.id
        ? await updateRedditCampaign(campaignForm.id, payload)
        : await createRedditCampaign(payload);
      setOverview((prev) => {
        if (!prev) return prev;
        const exists = prev.campaigns.some((c) => c.id === saved.id);
        return {
          ...prev,
          campaigns: exists
            ? prev.campaigns.map((c) => (c.id === saved.id ? saved : c))
            : [saved, ...prev.campaigns],
        };
      });
      setCampaignForm(campaignToForm(saved));
      notify(lang === 'zh' ? '活动配置已保存' : 'Campaign saved', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save campaign.', 'error');
    } finally {
      setCampaignSaving(false);
    }
  };

  const handleDeleteCampaign = async (id: string) => {
    try {
      await deleteRedditCampaign(id);
      setOverview((prev) =>
        prev ? { ...prev, campaigns: prev.campaigns.filter((c) => c.id !== id) } : prev
      );
      setCampaignForm(emptyCampaignForm());
      notify(lang === 'zh' ? '已删除活动' : 'Campaign deleted', 'neutral');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete campaign.', 'error');
    }
  };

  const handleClipSubmit = async () => {
    if (!clipUrl.trim()) return;
    setClipSaving(true);
    try {
      const res = await clipRedditOpportunity({
        url: clipUrl.trim(),
        title: clipTitle.trim() || undefined,
        snippet: clipSnippet.trim() || undefined,
        campaignId: activeCampaign?.id ?? null,
        promoPolicy: clipPolicy,
      });
      setOverview((prev) => {
        if (!prev) return prev;
        const exists = prev.opportunities.some((o) => o.id === res.opportunity.id);
        return {
          ...prev,
          opportunities: exists ? prev.opportunities : [res.opportunity, ...prev.opportunities],
        };
      });
      setSelectedOppId(res.opportunity.id);
      setClipOpen(false);
      setClipUrl('');
      setClipTitle('');
      setClipSnippet('');
      notify(
        res.duplicate
          ? lang === 'zh'
            ? '该帖子已在列表中'
            : 'Thread already exists in your list'
          : lang === 'zh'
            ? '已添加 Reddit 帖子'
            : 'Reddit thread added',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Invalid Reddit URL.', 'error');
    } finally {
      setClipSaving(false);
    }
  };

  const queryPreview = useMemo(
    () =>
      buildCampaignSearchQueries({
        keywords: safeListSplit(campaignForm.keywordsText),
        competitors: safeListSplit(campaignForm.competitorsText),
        subreddits: campaignForm.subreddits,
      }),
    [campaignForm.keywordsText, campaignForm.competitorsText, campaignForm.subreddits]
  );

  const dailyOver = pacing.replies24h >= pacing.dailySoftLimit;
  const subCountForSelected = selectedOpp
    ? pacing.perSubreddit24h[selectedOpp.subreddit.toLowerCase()] || 0
    : 0;
  const subOverForSelected = subCountForSelected >= pacing.subredditSoftLimit;

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E6E4E0] pb-4 dark:border-[#27272A]">
        <div className="min-w-0 max-w-2xl">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F4F4F5]">
            {r.pageTitle}
          </h1>
          <p className="mt-1 text-sm text-[#71717A] dark:text-[#A1A1AA]">
            {r.pageSubtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setClipOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs font-medium text-[#27272A] transition-colors hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F23]"
          >
            <Link2 className="h-3.5 w-3.5" />
            {r.pasteUrl}
          </button>
          <button
            type="button"
            onClick={() => openSettingsForCampaign(activeCampaign)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs font-medium text-[#27272A] transition-colors hover:bg-[#FAF9F7] cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F23]"
          >
            <Settings2 className="h-3.5 w-3.5" />
            {r.campaignSettings}
          </button>
          <button
            type="button"
            disabled={searching || searchingGoogle}
            onClick={handleRunSearch}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs font-medium text-[#27272A] transition-colors hover:bg-[#FAF9F7] disabled:opacity-60 cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F23]"
          >
            {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            {searching ? r.searching : lang === 'zh' ? 'API 搜索' : 'API Search'}
          </button>
          <button
            type="button"
            disabled={searchingGoogle || searching}
            onClick={handleRunGoogleSearch}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#C94B26] px-4 text-xs font-medium text-white transition-colors hover:bg-[#B03E1E] disabled:opacity-60 cursor-pointer dark:bg-[#D95833] dark:hover:bg-[#C94B26]"
          >
            {searchingGoogle ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            {searchingGoogle
              ? lang === 'zh'
                ? 'Google 抓取中...'
                : 'Searching Google...'
              : lang === 'zh'
                ? 'Google 搜帖 (扩展)'
                : 'Search Google (Ext)'}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: r.statShortlisted, value: kpis.shortlisted },
          { label: r.statDeepRead, value: kpis.deepRead },
          { label: r.statHighIntent, value: kpis.highIntent, accent: kpis.highIntent > 0 },
          {
            label: r.statReplies24h,
            value: `${pacing.replies24h} / ${pacing.dailySoftLimit}`,
            warn: dailyOver,
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-[#E6E4E0] bg-white px-4 py-3 dark:border-[#27272A] dark:bg-[#121215]"
          >
            <div className="text-[11px] font-medium uppercase tracking-wide text-[#71717A] dark:text-[#A1A1AA]">
              {stat.label}
            </div>
            <div
              className={cn(
                'mt-1 font-mono text-xl font-semibold tabular-nums',
                stat.warn
                  ? 'text-[#B91C1C] dark:text-[#F87171]'
                  : stat.accent
                    ? 'text-[#C94B26] dark:text-[#EA7A58]'
                    : 'text-[#18181B] dark:text-[#F4F4F5]'
              )}
            >
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Quiet Search Engine & Extension Status Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {REDDIT_SEARCH_PROVIDERS.map((provider) => {
            const keyInfo = searchKeys.find((k) => k.provider === provider);
            const meta = REDDIT_SEARCH_PROVIDER_META[provider];
            return (
              <span key={provider} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <span className="font-sans font-medium text-[#18181B] dark:text-[#E4E4E7]">
                  {meta.name}
                </span>
                <span>·</span>
                {keyInfo?.hasApiKey ? (
                  <span>
                    {r.engineConfigured} ({keyInfo.monthlySearchesUsed} / {meta.monthlySoftQuota})
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => openSettingsForCampaign(activeCampaign)}
                    className="underline decoration-dotted hover:text-[#C94B26] cursor-pointer"
                  >
                    {r.engineNotConfigured}
                  </button>
                )}
              </span>
            );
          })}
        </div>
        <div className="font-mono text-[11px]">
          {extVersion ? `${r.extConnected} (v${extVersion})` : r.extMissing}
        </div>
      </div>

      {/* Inline Search Diagnostics / Provider Errors */}
      {(lastDiagnostics.length > 0 || searchKeys.some((k) => k.lastError)) && (
        <div className="space-y-1.5 rounded-lg border border-[#E6E4E0] bg-white px-3.5 py-2.5 text-[11px] text-[#52525B] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[#18181B] dark:text-[#E4E4E7]">
              {lang === 'zh' ? '最近搜索明细' : 'Last search diagnostics'}
            </span>
            {lastDiagnostics.length > 0 && (
              <button
                type="button"
                onClick={() => setLastDiagnostics([])}
                className="text-[#71717A] hover:text-[#18181B] cursor-pointer dark:hover:text-[#F4F4F5]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {lastDiagnostics.map((d) => (
            <div key={d.provider} className="space-y-0.5 font-mono leading-relaxed tabular-nums">
              <div>
                <strong className="uppercase text-[#18181B] dark:text-[#E4E4E7]">{d.provider}</strong>
                {d.error ? (
                  <span className="text-[#B91C1C] dark:text-[#F87171]"> · {d.error}</span>
                ) : (
                  <>
                    {' '}
                    · {d.queriesRun}q{d.timeRange ? ` (${d.timeRange})` : ''} · {d.rawCount} raw · {d.keptCount} thread · {d.addedCount} added · {d.duplicateCount} dup
                    {d.droppedCount > 0 ? ` · ${d.droppedCount} non-thread dropped` : ''}
                    {d.usedQuery ? ` · "${d.usedQuery}"` : ''}
                    {d.sampleDroppedUrls.length > 0 ? ` · e.g. ${d.sampleDroppedUrls[0]}` : ''}
                  </>
                )}
              </div>
              {Array.isArray(d.notes) && d.notes.length > 0 && (
                <div className="pl-2 text-[10px] text-[#71717A] dark:text-[#8E8E98]">
                  {d.notes.join(' | ')}
                </div>
              )}
            </div>
          ))}
          {lastDiagnostics.some((d) => d.keptCount === 0) && activeCampaign && (() => {
            const kw = activeCampaign.keywords[0] || activeCampaign.competitors[0] || '';
            const sub = activeCampaign.subreddits[0]?.name || '';
            const gQuery = [sub ? `site:reddit.com/r/${sub}` : 'site:reddit.com', kw]
              .filter(Boolean)
              .join(' ')
              .trim();
            const gUrl = `https://www.google.com/search?q=${encodeURIComponent(gQuery)}`;
            return (
              <div className="flex flex-wrap items-center gap-2 border-t border-[#E6E4E0] pt-1.5 text-[11px] text-[#52525B] dark:border-[#27272A] dark:text-[#A1A1AA]">
                <span>
                  {lang === 'zh'
                    ? '若引擎探测显示非 Reddit 网页有结果但 Reddit 为 0，说明 Reddit 屏蔽了该引擎爬虫。可先用 Google 打开搜索并粘贴帖子链接：'
                    : 'If the web probe finds non-Reddit pages but 0 Reddit threads, Reddit is blocking that crawler. You can open Google search and paste thread URLs:'}
                </span>
                <a
                  href={gUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#C2410C] hover:underline dark:text-[#FB923C]"
                >
                  Google {sub ? `r/${sub}` : 'Reddit'} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            );
          })()}
          {lastDiagnostics.length === 0 &&
            searchKeys
              .filter((k) => k.lastError)
              .map((k) => (
                <div key={k.provider} className="font-mono text-[#B91C1C] dark:text-[#F87171]">
                  {k.provider.toUpperCase()}: {k.lastError}
                </div>
              ))}
        </div>
      )}

      {/* Tabs + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E4E0] pb-3 dark:border-[#27272A]">
        <div className="flex items-center gap-1 rounded-lg border border-[#E6E4E0] bg-white p-0.5 dark:border-[#27272A] dark:bg-[#121215]">
          {(
            [
              ['threads', `${r.tabThreads} (${filteredOpps.length})`],
              ['comments', `${r.tabComments} (${filteredComments.length})`],
              ['leads', `${r.tabLeads} (${filteredLeads.length})`],
              ['queue', `${r.tabQueue} (${drafts.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer tabular-nums',
                activeTab === key
                  ? 'bg-[#FDF1EC] text-[#C94B26] dark:bg-[#431A0F]/60 dark:text-[#F09275]'
                  : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={r.searchPlaceholder}
              className="h-8 w-52 rounded-lg border border-[#E6E4E0] bg-white pl-8 pr-2.5 text-xs text-[#18181B] placeholder:text-[#A1A1AA] focus:border-[#C94B26] focus:outline-none dark:border-[#27272A] dark:bg-[#121215] dark:text-[#F4F4F5]"
            />
          </div>
          {campaigns.length > 0 && (
            <select
              value={campaignFilter}
              onChange={(e) => setCampaignFilter(e.target.value)}
              className="h-8 rounded-lg border border-[#E6E4E0] bg-white px-2 text-xs text-[#27272A] focus:border-[#C94B26] focus:outline-none dark:border-[#27272A] dark:bg-[#121215] dark:text-[#E4E4E7]"
            >
              <option value="all">{r.allCampaigns}</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {activeTab === 'threads' && (
            <>
              <select
                value={engineFilter}
                onChange={(e) => setEngineFilter(e.target.value as typeof engineFilter)}
                className="h-8 rounded-lg border border-[#E6E4E0] bg-white px-2 text-xs text-[#27272A] focus:border-[#C94B26] focus:outline-none dark:border-[#27272A] dark:bg-[#121215] dark:text-[#E4E4E7]"
              >
                <option value="all">{r.allEngines}</option>
                <option value="google">Google (Ext)</option>
                <option value="tavily">Tavily</option>
                <option value="exa">Exa AI</option>
                <option value="manual">Manual</option>
              </select>
              <select
                value={policyFilter}
                onChange={(e) => setPolicyFilter(e.target.value as typeof policyFilter)}
                className="h-8 rounded-lg border border-[#E6E4E0] bg-white px-2 text-xs text-[#27272A] focus:border-[#C94B26] focus:outline-none dark:border-[#27272A] dark:bg-[#121215] dark:text-[#E4E4E7]"
              >
                <option value="all">{r.allPolicies}</option>
                {REDDIT_PROMO_POLICIES.map((p) => (
                  <option key={p} value={p}>
                    {promoLabel(p, lang)}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="h-8 rounded-lg border border-[#E6E4E0] bg-white px-2 text-xs text-[#27272A] focus:border-[#C94B26] focus:outline-none dark:border-[#27272A] dark:bg-[#121215] dark:text-[#E4E4E7]"
              >
                <option value="all">{r.allStatuses}</option>
                {(['new', 'shortlisted', 'deep_read', 'drafted', 'filled', 'published', 'skipped'] as const).map(
                  (st) => (
                    <option key={st} value={st}>
                      {statusLabel(st, lang)}
                    </option>
                  )
                )}
              </select>
              <button
                type="button"
                disabled={scoringMeta || opportunities.length === 0}
                onClick={handleScoreMetadata}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#27272A] transition-colors hover:bg-[#FAF9F7] disabled:opacity-50 cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7]"
              >
                {scoringMeta ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#C94B26]" />
                )}
                {scoringMeta ? r.scoringMeta : r.scoreMetaBtn}
              </button>
              <button
                type="button"
                onClick={() => void loadOverview()}
                title="Refresh"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E4E0] bg-white text-[#52525B] hover:text-[#18181B] cursor-pointer dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-[#E6E4E0] bg-white py-20 text-sm text-[#71717A] dark:border-[#27272A] dark:bg-[#121215]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading…
        </div>
      ) : activeTab === 'threads' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Left list */}
          <div className="xl:col-span-7 space-y-2.5">
            {campaigns.length === 0 && opportunities.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D8D5CF] bg-white px-6 py-12 text-center dark:border-[#3F3F46] dark:bg-[#121215]">
                <MessageSquare className="mx-auto h-7 w-7 text-[#C94B26]" />
                <h2 className="mt-3 font-display text-base font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                  {r.emptyNoCampaignTitle}
                </h2>
                <p className="mx-auto mt-1 max-w-md text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {r.emptyNoCampaignDesc}
                </p>
                <button
                  type="button"
                  onClick={() => openSettingsForCampaign(null)}
                  className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#C94B26] px-4 text-xs font-medium text-white hover:bg-[#B03E1E] cursor-pointer"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  {r.campaignSettings}
                </button>
              </div>
            ) : filteredOpps.length === 0 ? (
              <div className="rounded-xl border border-[#E6E4E0] bg-white px-6 py-12 text-center dark:border-[#27272A] dark:bg-[#121215]">
                <h2 className="font-display text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                  {r.emptyNoThreadsTitle}
                </h2>
                <p className="mt-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {r.emptyNoThreadsDesc}
                </p>
                {minScoreFilter > 0 && (
                  <button
                    type="button"
                    onClick={() => setMinScoreFilter(0)}
                    className="mt-3 text-xs font-medium text-[#C94B26] underline cursor-pointer"
                  >
                    Reset min score
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-[#E6E4E0] bg-white dark:border-[#27272A] dark:bg-[#121215]">
                <div className="flex items-center justify-between border-b border-[#ECEAE5] px-4 py-2 text-[11px] text-[#71717A] dark:border-[#27272A] dark:text-[#A1A1AA]">
                  <span className="tabular-nums">{filteredOpps.length} threads</span>
                  <label className="inline-flex items-center gap-1.5">
                    <span>{r.minScoreLabel}</span>
                    <select
                      value={minScoreFilter}
                      onChange={(e) => setMinScoreFilter(Number(e.target.value))}
                      className="rounded border border-[#E6E4E0] bg-transparent px-1.5 py-0.5 font-mono text-[11px] dark:border-[#3F3F46]"
                    >
                      <option value={0}>0+</option>
                      <option value={40}>40+</option>
                      <option value={60}>60+</option>
                      <option value={75}>75+</option>
                    </select>
                  </label>
                </div>
                <ul className="divide-y divide-[#ECEAE5] dark:divide-[#27272A]">
                  {filteredOpps.map((opp) => {
                    const selected = opp.id === selectedOppId;
                    const primaryScore = opp.deepScore ?? opp.metaScore;
                    return (
                      <li key={opp.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedOppId(opp.id)}
                          className={cn(
                            'w-full px-4 py-3.5 text-left transition-colors cursor-pointer',
                            selected
                              ? 'bg-[#FDF1EC]/70 dark:bg-[#431A0F]/25'
                              : 'hover:bg-[#FAF9F7] dark:hover:bg-[#18181B]'
                          )}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                                <span className="font-mono font-medium text-[#18181B] dark:text-[#E4E4E7]">
                                  r/{opp.subreddit}
                                </span>
                                <span>·</span>
                                <span>{promoLabel(opp.promoPolicy, lang)}</span>
                                <span>·</span>
                                <span className="uppercase">{opp.sourceEngine}</span>
                                <span>·</span>
                                <span>{statusLabel(opp.status, lang)}</span>
                                <span>·</span>
                                <span className="tabular-nums">
                                  {relativeTime(opp.publishedAt || opp.createdAt)}
                                </span>
                              </div>
                              <div className="mt-1 line-clamp-2 text-sm font-medium text-[#18181B] dark:text-[#F4F4F5]">
                                {opp.title}
                              </div>
                              {(opp.deepSummary || opp.metaReason || opp.snippet) && (
                                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                                  {opp.deepSummary || opp.metaReason || opp.snippet}
                                </p>
                              )}
                            </div>
                            <div className="shrink-0 text-right">
                              <div
                                className={cn(
                                  'font-mono text-base font-semibold tabular-nums',
                                  scoreColorClass(primaryScore)
                                )}
                              >
                                {primaryScore ?? '—'}
                              </div>
                              <div className="text-[10px] text-[#71717A] dark:text-[#A1A1AA]">
                                {opp.deepScore !== null
                                  ? lang === 'zh'
                                    ? '精读'
                                    : 'deep'
                                  : opp.metaScore !== null
                                    ? lang === 'zh'
                                      ? '初筛'
                                      : 'meta'
                                    : lang === 'zh'
                                      ? '未评'
                                      : 'unscored'}
                              </div>
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          {/* Right Triage & Draft Drawer */}
          <div className="xl:col-span-5">
            <div className="sticky top-4 rounded-xl border border-[#E6E4E0] bg-white dark:border-[#27272A] dark:bg-[#121215]">
              {!selectedOpp ? (
                <div className="px-6 py-16 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {r.selectThreadHint}
                </div>
              ) : (
                <div className="divide-y divide-[#ECEAE5] dark:divide-[#27272A]">
                  {/* Thread header */}
                  <div className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        <span className="font-mono font-medium text-[#18181B] dark:text-[#E4E4E7]">
                          r/{selectedOpp.subreddit}
                        </span>
                        <span>·</span>
                        <span>{promoLabel(selectedOpp.promoPolicy, lang)}</span>
                        {selectedOpp.authorHandle && (
                          <>
                            <span>·</span>
                            <span className="font-mono">u/{selectedOpp.authorHandle}</span>
                          </>
                        )}
                      </div>
                      <a
                        href={selectedOpp.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#C94B26] hover:underline"
                      >
                        Reddit
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <h2 className="font-display text-base font-semibold leading-snug text-[#18181B] dark:text-[#F4F4F5]">
                      {selectedOpp.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                      <span>
                        {r.metaScoreLabel}:{' '}
                        <strong className={scoreColorClass(selectedOpp.metaScore)}>
                          {selectedOpp.metaScore ?? '—'}
                        </strong>
                      </span>
                      <span>
                        {r.deepScoreLabel}:{' '}
                        <strong className={scoreColorClass(selectedOpp.deepScore)}>
                          {selectedOpp.deepScore ?? '—'}
                        </strong>
                      </span>
                      {selectedOpp.upvotes !== null && <span>↑ {selectedOpp.upvotes}</span>}
                      {selectedOpp.commentCount !== null && <span>{selectedOpp.commentCount} replies</span>}
                    </div>

                    {(selectedOpp.isLocked || selectedOpp.isArchived) && (
                      <div className="flex items-start gap-2 rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E] dark:border-[#92400E] dark:bg-[#451A03]/40 dark:text-[#FCD34D]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{r.lockedWarning}</span>
                      </div>
                    )}
                    {selectedOpp.promoWarning && (
                      <div className="rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2 text-xs text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#D4D4D8]">
                        {selectedOpp.promoWarning}
                      </div>
                    )}
                  </div>

                  {/* Read & Analyze Controls */}
                  <div className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={readingThread}
                        onClick={() => void handleReadThread(selectedOpp)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs font-medium text-[#18181B] hover:bg-[#FAF9F7] disabled:opacity-60 cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                      >
                        {readingThread ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        {readingThread ? r.readingThread : r.readThreadBtn}
                      </button>
                      <button
                        type="button"
                        disabled={analyzingThread}
                        onClick={() => void handleAnalyzeThread(selectedOpp)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs font-medium text-[#18181B] hover:bg-[#FAF9F7] disabled:opacity-60 cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                      >
                        {analyzingThread ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-[#C94B26]" />
                        )}
                        {analyzingThread ? r.analyzingThread : r.analyzeThreadBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowManualPaste((v) => !v)}
                        className="text-xs text-[#71717A] underline hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA]"
                      >
                        {r.manualPasteToggle}
                      </button>
                    </div>

                    {showManualPaste && (
                      <div className="space-y-2 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 dark:border-[#27272A] dark:bg-[#18181B]">
                        <textarea
                          rows={4}
                          value={manualBody}
                          onChange={(e) => setManualBody(e.target.value)}
                          placeholder={r.manualPastePlaceholder}
                          className="w-full rounded-lg border border-[#D8D5CF] bg-white p-2 text-xs text-[#18181B] focus:border-[#C94B26] focus:outline-none dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#F4F4F5]"
                        />
                        <input
                          type="text"
                          value={manualRules}
                          onChange={(e) => setManualRules(e.target.value)}
                          placeholder={r.promoRulesLabel}
                          className="h-8 w-full rounded-lg border border-[#D8D5CF] bg-white px-2 text-xs text-[#18181B] focus:border-[#C94B26] focus:outline-none dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#F4F4F5]"
                        />
                        <button
                          type="button"
                          disabled={readingThread || !manualBody.trim()}
                          onClick={() => void handleSaveManualSnapshot(selectedOpp)}
                          className="inline-flex h-7 items-center rounded-md bg-[#18181B] px-3 text-xs font-medium text-white disabled:opacity-50 cursor-pointer dark:bg-[#E4E4E7] dark:text-[#18181B]"
                        >
                          {r.saveManualSnapshot}
                        </button>
                      </div>
                    )}

                    {(selectedOpp.deepSummary || selectedOpp.recommendedAngle || selectedOpp.deepBody || selectedOpp.snippet) && (
                      <div className="space-y-1.5 text-xs leading-relaxed text-[#3F3F46] dark:text-[#D4D4D8]">
                        {selectedOpp.deepSummary && (
                          <p>
                            <strong className="text-[#18181B] dark:text-[#F4F4F5]">Summary: </strong>
                            {selectedOpp.deepSummary}
                          </p>
                        )}
                        {selectedOpp.recommendedAngle && (
                          <p>
                            <strong className="text-[#18181B] dark:text-[#F4F4F5]">Angle: </strong>
                            {selectedOpp.recommendedAngle}
                          </p>
                        )}
                        <p className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#FAF9F7] p-2.5 text-[11px] text-[#52525B] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                          {selectedOpp.deepBody || selectedOpp.snippet}
                        </p>
                      </div>
                    )}

                    {selectedOppComments.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium uppercase tracking-wide text-[#71717A] dark:text-[#A1A1AA]">
                          {r.tabComments} ({selectedOppComments.length})
                        </div>
                        <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                          {selectedOppComments.slice(0, 12).map((cm) => {
                            const isTarget = selectedComment?.id === cm.id;
                            return (
                              <button
                                key={cm.id}
                                type="button"
                                onClick={() => setSelectedComment(isTarget ? null : cm)}
                                className={cn(
                                  'w-full rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors cursor-pointer',
                                  isTarget
                                    ? 'border-[#C94B26] bg-[#FDF1EC]/70 dark:bg-[#431A0F]/30'
                                    : cm.isHighlighted
                                      ? 'border-[#E6C5BA] bg-[#FDF8F5] dark:border-[#7C2D12] dark:bg-[#431A0F]/15'
                                      : 'border-[#ECEAE5] bg-[#FAF9F7] dark:border-[#27272A] dark:bg-[#18181B]'
                                )}
                              >
                                <div className="flex items-center justify-between gap-2 text-[#71717A] dark:text-[#A1A1AA]">
                                  <span className="font-mono">u/{cm.authorHandle || 'anon'}</span>
                                  <span className={cn('font-mono tabular-nums', scoreColorClass(cm.intentScore))}>
                                    {cm.intentScore !== null ? `intent ${cm.intentScore}` : cm.score !== null ? `↑ ${cm.score}` : ''}
                                  </span>
                                </div>
                                <div className="mt-0.5 line-clamp-2 text-[#27272A] dark:text-[#E4E4E7]">
                                  {cm.body}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Draft & Auto-Fill */}
                  <div className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <select
                        value={tone}
                        onChange={(e) => setTone(e.target.value as RedditReplyTone)}
                        className="h-8 rounded-lg border border-[#E6E4E0] bg-white px-2 text-xs text-[#27272A] focus:border-[#C94B26] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#E4E4E7]"
                      >
                        <option value="helpful_peer">{r.tonePeer}</option>
                        <option value="transparent_founder">{r.toneFounder}</option>
                        <option value="technical_answer">{r.toneTechnical}</option>
                      </select>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={drafting}
                          onClick={() => void handleGenerateDraft(selectedOpp, 'comment')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#18181B] hover:bg-[#FAF9F7] disabled:opacity-50 cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                        >
                          {drafting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3 text-[#C94B26]" />}
                          {r.draftReplyBtn}
                        </button>
                        <button
                          type="button"
                          disabled={drafting || !(selectedComment?.authorHandle || selectedOpp.authorHandle)}
                          onClick={() => void handleGenerateDraft(selectedOpp, 'dm')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#18181B] hover:bg-[#FAF9F7] disabled:opacity-50 cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                        >
                          {r.draftDmBtn}
                        </button>
                      </div>
                    </div>

                    {selectedComment && (
                      <div className="text-[11px] text-[#C94B26] dark:text-[#EA7A58]">
                        Replying directly to u/{selectedComment.authorHandle || 'commenter'} ·{' '}
                        <button
                          type="button"
                          onClick={() => setSelectedComment(null)}
                          className="underline cursor-pointer"
                        >
                          clear
                        </button>
                      </div>
                    )}

                    <textarea
                      rows={5}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder={r.draftPlaceholder}
                      className="w-full rounded-lg border border-[#D8D5CF] bg-white p-3 text-xs leading-relaxed text-[#18181B] focus:border-[#C94B26] focus:outline-none dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                    />

                    {(dailyOver || subOverForSelected) && (
                      <div className="flex items-start gap-2 rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#92400E] dark:border-[#92400E] dark:bg-[#451A03]/40 dark:text-[#FCD34D]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{dailyOver ? r.pacingWarnDaily : r.pacingWarnSub}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={fillingDraft || !draftText.trim() || selectedOpp.isLocked || selectedOpp.isArchived}
                        onClick={() => void handleOpenAndFill(selectedOpp, 'comment')}
                        className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#C94B26] px-4 text-xs font-medium text-white transition-colors hover:bg-[#B03E1E] disabled:opacity-50 cursor-pointer dark:bg-[#D95833] dark:hover:bg-[#C94B26]"
                      >
                        {fillingDraft ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {r.openAndFillBtn}
                      </button>
                      {(selectedComment?.authorHandle || selectedOpp.authorHandle) && (
                        <button
                          type="button"
                          disabled={fillingDraft || !draftText.trim()}
                          onClick={() => void handleOpenAndFill(selectedOpp, 'dm')}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs font-medium text-[#18181B] hover:bg-[#FAF9F7] disabled:opacity-50 cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                        >
                          {r.prefillDmBtn}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyPack(selectedOpp)}
                          className="inline-flex items-center gap-1 text-[#52525B] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          {r.copyPackBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveMaterial(selectedOpp)}
                          className="inline-flex items-center gap-1 text-[#52525B] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" />
                          {r.saveMaterialBtn}
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleMarkPublished(selectedOpp)}
                          className="inline-flex items-center gap-1 font-medium text-[#15803D] hover:underline cursor-pointer dark:text-[#4ADE80]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {r.markPublishedBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(selectedOpp, 'skipped')}
                          className="text-[#71717A] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA]"
                        >
                          {r.skipBtn}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteRedditOpportunity(selectedOpp.id);
                            setOverview((prev) =>
                              prev
                                ? { ...prev, opportunities: prev.opportunities.filter((o) => o.id !== selectedOpp.id) }
                                : prev
                            );
                            setSelectedOppId(null);
                          }}
                          title="Delete"
                          className="text-[#A1A1AA] hover:text-[#B91C1C] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : activeTab === 'comments' ? (
        <div className="overflow-hidden rounded-xl border border-[#E6E4E0] bg-white dark:border-[#27272A] dark:bg-[#121215]">
          {filteredComments.length === 0 ? (
            <div className="px-6 py-14 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {r.emptyNoComments}
            </div>
          ) : (
            <ul className="divide-y divide-[#ECEAE5] dark:divide-[#27272A]">
              {filteredComments.map((cm) => {
                const opp = oppMap.get(cm.opportunityId);
                return (
                  <li key={cm.id} className="flex items-start justify-between gap-4 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        <span className="font-mono font-medium text-[#18181B] dark:text-[#E4E4E7]">
                          u/{cm.authorHandle || 'anon'}
                        </span>
                        {opp && (
                          <>
                            <span>·</span>
                            <span className="font-mono">r/{opp.subreddit}</span>
                          </>
                        )}
                        {cm.score !== null && (
                          <>
                            <span>·</span>
                            <span className="font-mono tabular-nums">↑ {cm.score}</span>
                          </>
                        )}
                        {cm.isHighlighted && (
                          <>
                            <span>·</span>
                            <span className="font-medium text-[#C94B26]">High intent</span>
                          </>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#27272A] dark:text-[#E4E4E7]">
                        {cm.body}
                      </p>
                      {cm.intentReason && (
                        <p className="mt-1 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                          {cm.intentReason}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className={cn('font-mono text-sm font-semibold tabular-nums', scoreColorClass(cm.intentScore))}>
                        {cm.intentScore ?? '—'}
                      </span>
                      {opp && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('threads');
                            setSelectedOppId(opp.id);
                          }}
                          className="text-xs font-medium text-[#C94B26] hover:underline cursor-pointer"
                        >
                          Open
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : activeTab === 'leads' ? (
        <div className="overflow-hidden rounded-xl border border-[#E6E4E0] bg-white dark:border-[#27272A] dark:bg-[#121215]">
          {filteredLeads.length === 0 ? (
            <div className="px-6 py-14 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {r.emptyNoLeads}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#ECEAE5] bg-[#FAF9F7] text-[11px] uppercase tracking-wide text-[#71717A] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                  <tr>
                    <th className="px-4 py-2.5">Redditor</th>
                    <th className="px-4 py-2.5">Seen</th>
                    <th className="px-4 py-2.5">Top Intent</th>
                    <th className="px-4 py-2.5">Pain Summary</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE5] dark:divide-[#27272A]">
                  {filteredLeads.map((lead) => (
                    <tr key={lead.id}>
                      <td className="px-4 py-3 font-mono font-medium text-[#18181B] dark:text-[#F4F4F5]">
                        <span className="inline-flex items-center gap-1.5">
                          <UserRound className="h-3.5 w-3.5 text-[#71717A]" />
                          u/{lead.authorHandle}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                        {lead.seenCount}
                      </td>
                      <td className={cn('px-4 py-3 font-mono font-semibold tabular-nums', scoreColorClass(lead.topIntentScore))}>
                        {lead.topIntentScore ?? '—'}
                      </td>
                      <td className="max-w-sm px-4 py-3 text-[#52525B] dark:text-[#A1A1AA]">
                        {lead.painSummary || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={lead.status}
                          onChange={async (e) => {
                            const updated = await patchRedditLead(lead.id, {
                              status: e.target.value as RedditLeadStatus,
                            });
                            setOverview((prev) =>
                              prev
                                ? { ...prev, leads: prev.leads.map((l) => (l.id === updated.id ? updated : l)) }
                                : prev
                            );
                          }}
                          className="rounded border border-[#E6E4E0] bg-white px-2 py-1 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                        >
                          {(['discovered', 'queued', 'contacted', 'replied', 'ignored'] as const).map((s) => (
                            <option key={s} value={s}>
                              {leadStatusLabel(s, lang)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <a
                          href={buildRedditDmUrl(lead.authorHandle)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#C94B26] hover:underline"
                        >
                          DM
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E6E4E0] bg-white dark:border-[#27272A] dark:bg-[#121215]">
          {drafts.length === 0 ? (
            <div className="px-6 py-14 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {r.emptyNoDrafts}
            </div>
          ) : (
            <ul className="divide-y divide-[#ECEAE5] dark:divide-[#27272A]">
              {drafts.map((d) => (
                <li key={d.id} className="space-y-2 px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="font-mono font-medium uppercase text-[#18181B] dark:text-[#E4E4E7]">
                        {d.surface}
                      </span>
                      {d.subreddit && (
                        <>
                          <span>·</span>
                          <span className="font-mono">r/{d.subreddit}</span>
                        </>
                      )}
                      {d.leadHandle && (
                        <>
                          <span>·</span>
                          <span className="font-mono">u/{d.leadHandle}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>
                        {d.publishedAt
                          ? `Published ${relativeTime(d.publishedAt)}`
                          : d.filledAt
                            ? `Filled ${relativeTime(d.filledAt)}`
                            : `Drafted ${relativeTime(d.updatedAt)}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {!d.publishedAt && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await patchRedditDraft(d.id, { markPublished: true });
                            setOverview((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    pacing: res.pacing,
                                    drafts: prev.drafts.map((x) => (x.id === d.id ? res.draft : x)),
                                  }
                                : prev
                            );
                            notify(r.markedPublishedNotice, 'success');
                          }}
                          className="font-medium text-[#15803D] hover:underline cursor-pointer dark:text-[#4ADE80]"
                        >
                          {r.markPublishedBtn}
                        </button>
                      )}
                      {d.targetUrl && (
                        <a
                          href={d.targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#C94B26] hover:underline"
                        >
                          Open
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#27272A] dark:text-[#E4E4E7]">
                    {d.body}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Campaign Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#E6E4E0] bg-white p-6 shadow-xl dark:border-[#27272A] dark:bg-[#121215]">
            <div className="flex items-center justify-between border-b border-[#ECEAE5] pb-3 dark:border-[#27272A]">
              <h2 className="font-display text-lg font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                {r.settingsTitle}
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1 text-[#71717A] hover:bg-[#FAF9F7] cursor-pointer dark:hover:bg-[#27272A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search API Keys */}
            <div className="mt-5 space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#C94B26]" />
                <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                  {r.searchKeysSection}
                </h3>
              </div>
              <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {r.searchKeysNote}
              </p>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {REDDIT_SEARCH_PROVIDERS.map((provider) => {
                  const meta = REDDIT_SEARCH_PROVIDER_META[provider];
                  const saved = searchKeys.find((k) => k.provider === provider);
                  return (
                    <div
                      key={provider}
                      className="space-y-2 rounded-xl border border-[#E6E4E0] bg-[#FAF9F7] p-3.5 dark:border-[#27272A] dark:bg-[#18181B]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                          {meta.name}
                        </span>
                        <a
                          href={meta.signupUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#C94B26] hover:underline"
                        >
                          {r.getFreeKey}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                        {lang === 'zh' ? meta.freeTierNoteZh : meta.freeTierNoteEn}
                      </p>
                      {saved?.hasApiKey && (
                        <div className="font-mono text-[11px] text-[#52525B] dark:text-[#D4D4D8]">
                          {saved.apiKeyMasked} · {saved.monthlySearchesUsed}/{meta.monthlySoftQuota}
                        </div>
                      )}
                      {saved?.lastError && (
                        <div className="text-[11px] text-[#B91C1C] dark:text-[#F87171]">
                          {saved.lastError}
                        </div>
                      )}
                      <input
                        type="password"
                        value={keyDrafts[provider]}
                        onChange={(e) => setKeyDrafts((p) => ({ ...p, [provider]: e.target.value }))}
                        placeholder={meta.keyPlaceholder}
                        className="h-8 w-full rounded-lg border border-[#D8D5CF] bg-white px-2.5 font-mono text-xs text-[#18181B] focus:border-[#C94B26] focus:outline-none dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#F4F4F5]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={keyBusy[provider] || !keyDrafts[provider].trim()}
                          onClick={() => void handleSaveKey(provider)}
                          className="inline-flex h-7 items-center rounded-md bg-[#18181B] px-3 text-[11px] font-medium text-white disabled:opacity-50 cursor-pointer dark:bg-[#E4E4E7] dark:text-[#18181B]"
                        >
                          {r.saveKeyBtn}
                        </button>
                        {saved?.hasApiKey && (
                          <>
                            <button
                              type="button"
                              disabled={keyBusy[provider]}
                              onClick={() => void handleTestKey(provider)}
                              className="inline-flex h-7 items-center rounded-md border border-[#D8D5CF] bg-white px-2.5 text-[11px] font-medium text-[#27272A] cursor-pointer dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7]"
                            >
                              {r.testKeyBtn}
                            </button>
                            <button
                              type="button"
                              disabled={keyBusy[provider]}
                              onClick={() => void handleRemoveKey(provider)}
                              className="text-[11px] text-[#B91C1C] hover:underline cursor-pointer dark:text-[#F87171]"
                            >
                              {r.removeKeyBtn}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Campaign Editor */}
            <div className="mt-6 space-y-4 border-t border-[#ECEAE5] pt-5 dark:border-[#27272A]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                  {r.campaignsSection}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {campaigns.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCampaignForm(campaignToForm(c))}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-xs cursor-pointer',
                        campaignForm.id === c.id
                          ? 'border-[#C94B26] bg-[#FDF1EC] text-[#C94B26] dark:bg-[#431A0F]/40'
                          : 'border-[#E6E4E0] text-[#52525B] dark:border-[#3F3F46] dark:text-[#A1A1AA]'
                      )}
                    >
                      {c.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCampaignForm(emptyCampaignForm())}
                    className="inline-flex items-center gap-1 rounded-md border border-dashed border-[#D8D5CF] px-2.5 py-1 text-xs text-[#27272A] cursor-pointer dark:border-[#3F3F46] dark:text-[#E4E4E7]"
                  >
                    <Plus className="h-3 w-3" />
                    {r.newCampaignBtn}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.campaignName}</span>
                  <input
                    type="text"
                    value={campaignForm.name}
                    onChange={(e) => setCampaignForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. PostRouter SaaS Launch"
                    className="h-9 w-full rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.linkedProject}</span>
                  <select
                    value={campaignForm.projectId}
                    onChange={(e) => setCampaignForm((p) => ({ ...p, projectId: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  >
                    <option value="">—</option>
                    {(wsData.projects ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.productUrl}</span>
                  <input
                    type="url"
                    value={campaignForm.productUrl}
                    onChange={(e) => setCampaignForm((p) => ({ ...p, productUrl: e.target.value }))}
                    placeholder="https://..."
                    className="h-9 w-full rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.targetAudience}</span>
                  <input
                    type="text"
                    value={campaignForm.targetAudience}
                    onChange={(e) => setCampaignForm((p) => ({ ...p, targetAudience: e.target.value }))}
                    placeholder="Indie hackers, solo founders..."
                    className="h-9 w-full rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.productSummary}</span>
                <textarea
                  rows={2}
                  value={campaignForm.productSummary}
                  onChange={(e) => setCampaignForm((p) => ({ ...p, productSummary: e.target.value }))}
                  className="w-full rounded-lg border border-[#D8D5CF] bg-white p-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.keywordsLabel}</span>
                  <textarea
                    rows={2}
                    value={campaignForm.keywordsText}
                    onChange={(e) => setCampaignForm((p) => ({ ...p, keywordsText: e.target.value }))}
                    placeholder="social media scheduler, cross-posting tool"
                    className="w-full rounded-lg border border-[#D8D5CF] bg-white p-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.competitorsLabel}</span>
                  <textarea
                    rows={2}
                    value={campaignForm.competitorsText}
                    onChange={(e) => setCampaignForm((p) => ({ ...p, competitorsText: e.target.value }))}
                    placeholder="Buffer, Typefully, Hypefury"
                    className="w-full rounded-lg border border-[#D8D5CF] bg-white p-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  />
                </label>
              </div>

              {/* Subreddits list */}
              <div className="space-y-2 text-xs">
                <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.subredditsLabel}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={campaignForm.newSubName}
                    onChange={(e) => setCampaignForm((p) => ({ ...p, newSubName: e.target.value }))}
                    placeholder="SaaS"
                    className="h-8 w-40 rounded-lg border border-[#D8D5CF] bg-white px-2.5 font-mono text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  />
                  <select
                    value={campaignForm.newSubPolicy}
                    onChange={(e) =>
                      setCampaignForm((p) => ({ ...p, newSubPolicy: e.target.value as RedditPromoPolicy }))
                    }
                    className="h-8 rounded-lg border border-[#D8D5CF] bg-white px-2 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  >
                    {REDDIT_PROMO_POLICIES.map((pol) => (
                      <option key={pol} value={pol}>
                        {promoLabel(pol, lang)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const clean = campaignForm.newSubName
                        .replace(/^\/?r\//i, '')
                        .replace(/[^A-Za-z0-9_]/g, '');
                      if (!clean) return;
                      if (campaignForm.subreddits.some((s) => s.name.toLowerCase() === clean.toLowerCase())) {
                        return;
                      }
                      setCampaignForm((p) => ({
                        ...p,
                        newSubName: '',
                        subreddits: [...p.subreddits, { name: clean, promoPolicy: p.newSubPolicy }],
                      }));
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs font-medium cursor-pointer dark:border-[#3F3F46] dark:bg-[#18181B]"
                  >
                    <Plus className="h-3 w-3" />
                    {r.addSubredditBtn}
                  </button>
                </div>
                {campaignForm.subreddits.length > 0 && (
                  <div className="divide-y divide-[#ECEAE5] rounded-lg border border-[#E6E4E0] dark:divide-[#27272A] dark:border-[#27272A]">
                    {campaignForm.subreddits.map((s) => (
                      <div key={s.name} className="flex items-center justify-between px-3 py-1.5 text-xs">
                        <span className="font-mono">
                          r/{s.name} · <span className="font-sans text-[#71717A]">{promoLabel(s.promoPolicy, lang)}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCampaignForm((p) => ({
                              ...p,
                              subreddits: p.subreddits.filter((x) => x.name !== s.name),
                            }))
                          }
                          className="text-[#A1A1AA] hover:text-[#B91C1C] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.timeRangeLabel}</span>
                  <select
                    value={campaignForm.timeRange}
                    onChange={(e) =>
                      setCampaignForm((p) => ({ ...p, timeRange: e.target.value as RedditTimeRange }))
                    }
                    className="h-9 w-full rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                  >
                    {REDDIT_TIME_RANGES.map((tr) => (
                      <option key={tr} value={tr}>
                        {tr}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                    {r.minMetaScoreLabel}: <span className="font-mono tabular-nums">{campaignForm.minMetaScore}</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={95}
                    step={5}
                    value={campaignForm.minMetaScore}
                    onChange={(e) => setCampaignForm((p) => ({ ...p, minMetaScore: Number(e.target.value) }))}
                    className="mt-2 w-full accent-[#C94B26]"
                  />
                </label>
              </div>

              {queryPreview.length > 0 && (
                <div className="rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 dark:border-[#27272A] dark:bg-[#18181B]">
                  <div className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                    {r.queryPreviewLabel}
                  </div>
                  <ul className="mt-1 space-y-1 font-mono text-[11px] text-[#3F3F46] dark:text-[#D4D4D8]">
                    {queryPreview.map((q) => (
                      <li key={q.query}>{q.query}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                {campaignForm.id ? (
                  <button
                    type="button"
                    onClick={() => void handleDeleteCampaign(campaignForm.id!)}
                    className="text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer dark:text-[#F87171]"
                  >
                    {r.deleteCampaignBtn}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  disabled={campaignSaving}
                  onClick={() => void handleSaveCampaign()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#C94B26] px-5 text-xs font-medium text-white hover:bg-[#B03E1E] disabled:opacity-50 cursor-pointer"
                >
                  {campaignSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {r.saveCampaignBtn}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Clip URL Modal */}
      {clipOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-[#E6E4E0] bg-white p-5 shadow-xl dark:border-[#27272A] dark:bg-[#121215]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                {r.clipModalTitle}
              </h2>
              <button
                type="button"
                onClick={() => setClipOpen(false)}
                className="rounded p-1 text-[#71717A] hover:bg-[#FAF9F7] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.clipUrlLabel}</span>
              <input
                type="url"
                value={clipUrl}
                onChange={(e) => setClipUrl(e.target.value)}
                placeholder="https://www.reddit.com/r/SaaS/comments/..."
                className="h-9 w-full rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.clipTitleLabel}</span>
              <input
                type="text"
                value={clipTitle}
                onChange={(e) => setClipTitle(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#D8D5CF] bg-white px-3 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{r.clipSnippetLabel}</span>
              <textarea
                rows={3}
                value={clipSnippet}
                onChange={(e) => setClipSnippet(e.target.value)}
                className="w-full rounded-lg border border-[#D8D5CF] bg-white p-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
              />
            </label>
            <select
              value={clipPolicy}
              onChange={(e) => setClipPolicy(e.target.value as RedditPromoPolicy)}
              className="h-9 w-full rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
            >
              {REDDIT_PROMO_POLICIES.map((p) => (
                <option key={p} value={p}>
                  {promoLabel(p, lang)}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setClipOpen(false)}
                className="h-8 rounded-lg border border-[#D8D5CF] px-3 text-xs cursor-pointer dark:border-[#3F3F46]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clipSaving || !clipUrl.trim()}
                onClick={() => void handleClipSubmit()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#C94B26] px-4 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
              >
                {clipSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {r.clipSaveBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
