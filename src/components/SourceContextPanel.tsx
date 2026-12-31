import { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  ExternalLink,
  Lightbulb,
  Newspaper,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { FeedArticleItem, SavedMaterial } from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';
import { Button, Input, Modal, Textarea } from '@/src/components/ui';

function safeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function buildSourceContextText(
  materials: SavedMaterial[],
  feedItems: FeedArticleItem[],
  ideaNotes: string,
  maxChars = 12000
): string {
  const sections: string[] = [];
  const totalSources = materials.length + feedItems.length;
  const perSourceBudget =
    totalSources > 0 ? Math.max(600, Math.floor(8500 / totalSources)) : 2000;

  if (ideaNotes.trim()) {
    sections.push(`Ideas / Angle:\n${ideaNotes.trim().slice(0, 2500)}`);
  }

  for (const m of materials) {
    const lines: string[] = [`[Material] ${m.title}`];
    if (m.siteName) lines.push(`Source: ${m.siteName}`);
    const safeUrl = safeExternalUrl(m.sourceUrl);
    if (safeUrl) lines.push(`URL: ${safeUrl}`);
    if (m.notes?.trim()) {
      lines.push(`Notes: ${m.notes.trim().slice(0, 600)}`);
    }
    const detail = (m.content || m.excerpt || '').trim();
    if (detail) {
      lines.push(detail.slice(0, perSourceBudget));
    }
    sections.push(lines.join('\n'));
  }

  for (const f of feedItems) {
    const lines: string[] = [`[Feed] ${f.title}`];
    if (f.sourceName) lines.push(`Source: ${f.sourceName}`);
    const safeUrl = safeExternalUrl(f.url);
    if (safeUrl) lines.push(`URL: ${safeUrl}`);
    const summary = (f.aiSummary || f.summary || '').trim();
    if (summary) {
      lines.push(`Summary: ${summary.slice(0, perSourceBudget)}`);
    }
    if (f.whyNow?.trim()) {
      lines.push(`Why now: ${f.whyNow.trim().slice(0, 400)}`);
    }
    if (f.contentAngle?.trim()) {
      lines.push(`Angle: ${f.contentAngle.trim().slice(0, 400)}`);
    }
    sections.push(lines.join('\n'));
  }

  return sections.join('\n\n---\n\n').slice(0, maxChars).trim();
}

export function SourceContextPanel({
  materials,
  feedItems,
  selectedMaterialIds,
  selectedFeedIds,
  ideaNotes,
  onChangeMaterialIds,
  onChangeFeedIds,
  onChangeIdeaNotes,
  compact = false,
}: {
  materials: SavedMaterial[];
  feedItems: FeedArticleItem[];
  selectedMaterialIds: string[];
  selectedFeedIds: string[];
  ideaNotes: string;
  onChangeMaterialIds: (ids: string[]) => void;
  onChangeFeedIds: (ids: string[]) => void;
  onChangeIdeaNotes: (value: string) => void;
  compact?: boolean;
}) {
  const { lang, t } = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<'materials' | 'feed'>('materials');
  const [search, setSearch] = useState('');

  const selectedMaterials = useMemo(() => {
    const idSet = new Set(selectedMaterialIds);
    return materials.filter((m) => idSet.has(m.id));
  }, [materials, selectedMaterialIds]);

  const selectedFeed = useMemo(() => {
    const idSet = new Set(selectedFeedIds);
    return feedItems.filter((f) => idSet.has(f.id));
  }, [feedItems, selectedFeedIds]);

  const attachedCount = selectedMaterials.length + selectedFeed.length;

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...materials].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
    if (!q) return sorted.slice(0, 60);
    return sorted
      .filter((m) => {
        const hay = `${m.title} ${m.siteName} ${m.notes} ${m.excerpt} ${m.tags.join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 60);
  }, [materials, search]);

  const filteredFeed = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...feedItems].sort(
      (a, b) => Date.parse(b.publishedAt || b.fetchedAt) - Date.parse(a.publishedAt || a.fetchedAt)
    );
    if (!q) return sorted.slice(0, 60);
    return sorted
      .filter((f) => {
        const hay = `${f.title} ${f.sourceName} ${f.subscriptionLabel} ${f.aiSummary ?? ''} ${f.summary}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 60);
  }, [feedItems, search]);

  const toggleMaterial = (id: string) => {
    if (selectedMaterialIds.includes(id)) {
      onChangeMaterialIds(selectedMaterialIds.filter((x) => x !== id));
    } else {
      onChangeMaterialIds([...selectedMaterialIds, id]);
    }
  };

  const toggleFeed = (id: string) => {
    if (selectedFeedIds.includes(id)) {
      onChangeFeedIds(selectedFeedIds.filter((x) => x !== id));
    } else {
      onChangeFeedIds([...selectedFeedIds, id]);
    }
  };

  return (
    <>
      <div
        className={cn(
          'rounded-lg border border-[#E6E4E0] bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#121215]/70',
          compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs">
            <Lightbulb className="h-3.5 w-3.5 shrink-0 text-[#C94B26] dark:text-[#F07C56]" />
            <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.ai.sourcesTitle}
            </span>
            {attachedCount > 0 && (
              <span className="rounded bg-[#E6E4E0]/80 px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#3F3F46] dark:bg-[#27272A] dark:text-[#D4D4D8]">
                {attachedCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {attachedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChangeMaterialIds([]);
                  onChangeFeedIds([]);
                }}
                className="text-[11.5px] font-medium text-[#71717A] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:text-[#F87171]"
              >
                {t.ai.clearSources}
              </button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                if (materials.length === 0 && feedItems.length > 0) {
                  setPickerTab('feed');
                }
                setPickerOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              {t.ai.addSources}
            </Button>
          </div>
        </div>

        {!compact && attachedCount === 0 && (
          <p className="text-[12px] text-[#71717A] dark:text-[#A1A1AA]">{t.ai.sourcesHint}</p>
        )}

        {attachedCount > 0 && (
          <ul className="space-y-1.5">
            {selectedMaterials.map((m) => {
              const url = safeExternalUrl(m.sourceUrl);
              return (
                <li
                  key={`mat_${m.id}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-[#E6E4E0] bg-white px-2.5 py-1.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#C94B26] dark:text-[#F07C56]" />
                    <span className="truncate font-medium text-[#18181B] dark:text-[#F4F4F5]">
                      {m.title}
                    </span>
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 text-[#71717A] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
                        aria-label={m.title}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleMaterial(m.id)}
                    aria-label={lang === 'zh' ? '移除素材' : 'Remove material'}
                    className="shrink-0 rounded p-0.5 text-[#71717A] hover:bg-[#FEE2E2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/50"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              );
            })}
            {selectedFeed.map((f) => {
              const url = safeExternalUrl(f.url);
              return (
                <li
                  key={`feed_${f.id}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-[#E6E4E0] bg-white px-2.5 py-1.5 text-xs dark:border-[#3F3F46] dark:bg-[#18181B]"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Newspaper className="h-3.5 w-3.5 shrink-0 text-[#0284C7] dark:text-[#38BDF8]" />
                    <span className="truncate font-medium text-[#18181B] dark:text-[#F4F4F5]">
                      {f.title}
                    </span>
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 text-[#71717A] hover:text-[#18181B] dark:hover:text-[#F4F4F5]"
                        aria-label={f.title}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFeed(f.id)}
                    aria-label={lang === 'zh' ? '移除资讯' : 'Remove feed item'}
                    className="shrink-0 rounded p-0.5 text-[#71717A] hover:bg-[#FEE2E2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/50"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div>
          <label className="mb-1 block text-[11.5px] font-medium text-[#52525B] dark:text-[#A1A1AA]">
            {t.ai.ideaNotesLabel}
          </label>
          <Textarea
            rows={compact ? 2 : 3}
            value={ideaNotes}
            onChange={(e) => onChangeIdeaNotes(e.target.value)}
            placeholder={t.ai.ideaNotesPlaceholder}
            className="text-xs"
          />
        </div>
      </div>

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={t.ai.sourcesTitle}
        description={t.ai.sourcesHint}
        wide
      >
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#F0EEEA] p-0.5 dark:bg-[#27272A]">
              <button
                type="button"
                onClick={() => setPickerTab('materials')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
                  pickerTab === 'materials'
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                )}
              >
                <Bookmark className="h-3.5 w-3.5" />
                {t.ai.materialsTab} ({selectedMaterials.length}/{materials.length})
              </button>
              <button
                type="button"
                onClick={() => setPickerTab('feed')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
                  pickerTab === 'feed'
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                    : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                )}
              >
                <Newspaper className="h-3.5 w-3.5" />
                {t.ai.feedTab} ({selectedFeed.length}/{feedItems.length})
              </button>
            </div>
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.ai.pickerSearchPlaceholder}
                className="pl-9 pr-8 text-xs"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B] cursor-pointer dark:hover:text-[#F4F4F5]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {pickerTab === 'materials' ? (
              filteredMaterials.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#D8D5CF] px-4 py-8 text-center text-xs text-[#71717A] dark:border-[#3F3F46] dark:text-[#A1A1AA]">
                  {t.ai.noMatchingMaterials}
                </div>
              ) : (
                filteredMaterials.map((m) => {
                  const isSelected = selectedMaterialIds.includes(m.id);
                  const preview = (m.notes || m.excerpt || m.content || '').trim();
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleMaterial(m.id)}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer',
                        isSelected
                          ? 'border-[#C94B26] bg-[#FDF1EC]/70 dark:border-[#F07C56] dark:bg-[#431A0F]/25'
                          : 'border-[#E6E4E0] bg-white hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:hover:bg-[#1E1E22]'
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                          isSelected
                            ? 'border-[#C94B26] bg-[#C94B26] text-white dark:border-[#F07C56] dark:bg-[#F07C56]'
                            : 'border-[#D8D5CF] dark:border-[#52525B]'
                        )}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-xs font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                            {m.title}
                          </span>
                          {m.siteName && (
                            <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                              {m.siteName}
                            </span>
                          )}
                        </div>
                        {preview && (
                          <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                            {preview}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })
              )
            ) : filteredFeed.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#D8D5CF] px-4 py-8 text-center text-xs text-[#71717A] dark:border-[#3F3F46] dark:text-[#A1A1AA]">
                {t.ai.noMatchingFeed}
              </div>
            ) : (
              filteredFeed.map((f) => {
                const isSelected = selectedFeedIds.includes(f.id);
                const preview = (f.aiSummary || f.summary || f.whyNow || '').trim();
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => toggleFeed(f.id)}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer',
                      isSelected
                        ? 'border-[#C94B26] bg-[#FDF1EC]/70 dark:border-[#F07C56] dark:bg-[#431A0F]/25'
                        : 'border-[#E6E4E0] bg-white hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:hover:bg-[#1E1E22]'
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                        isSelected
                          ? 'border-[#C94B26] bg-[#C94B26] text-white dark:border-[#F07C56] dark:bg-[#F07C56]'
                          : 'border-[#D8D5CF] dark:border-[#52525B]'
                      )}
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-xs font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                          {f.title}
                        </span>
                        <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                          {f.sourceName || f.subscriptionLabel}
                        </span>
                      </div>
                      {preview && (
                        <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                          {preview}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {attachedCount} {t.editor.selected}
            </span>
            <Button type="button" variant="primary" size="sm" onClick={() => setPickerOpen(false)}>
              {lang === 'zh' ? '完成' : 'Done'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
