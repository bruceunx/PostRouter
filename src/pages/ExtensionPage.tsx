import { useState } from 'react';
import { Copy, KeyRound, Plus, Shield, ShieldCheck } from 'lucide-react';
import {
  DeclarativeSelectorConfigSchema,
  PLATFORM_SPECS,
  type SelectorConfigRecord,
} from '@/src/lib/schemas';
import { useAuth } from '@/src/lib/auth';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { copyToClipboard, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, Input, Modal, PageHeader, Surface, Textarea } from '@/src/components/ui';

export function ExtensionPage() {
  const { lang, t } = useI18n();
  const { isAdmin } = useAuth();
  const { data, createApiKey, revokeApiKey, upsertSelectorConfig, notify } = useWorkspace();
  const [newKeyName, setNewKeyName] = useState('Chrome Extension — Desktop');
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [editing, setEditing] = useState<SelectorConfigRecord | null>(null);
  const [jsonDraft, setJsonDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title={t.extension.title} description={t.settings.adminOnlyDesc} />
        <Surface className="flex flex-col items-center justify-center p-12 text-center">
          <Shield className="mb-3 h-7 w-7 text-[#667085] dark:text-[#94A3B8]" />
          <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
            {t.settings.adminOnlyTitle}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-[#667085] dark:text-[#94A3B8]">
            {t.settings.adminOnlyDesc}
          </p>
        </Surface>
      </div>
    );
  }

  const handleIssueKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const { rawToken } = await createApiKey(newKeyName);
    setIssuedToken(rawToken);
    setNewKeyName('Chrome Extension — Desktop');
  };

  const openEditor = (record: SelectorConfigRecord) => {
    setEditing(record);
    setJsonDraft(JSON.stringify(record.config, null, 2));
    setNotesDraft(record.notes);
    setValidationError(null);
  };

  const handleSaveSelector = () => {
    try {
      const parsed = JSON.parse(jsonDraft);
      const result = DeclarativeSelectorConfigSchema.safeParse(parsed);
      if (!result.success) {
        setValidationError(
          result.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`).join(' · ')
        );
        return;
      }
      upsertSelectorConfig(result.data, notesDraft.trim());
      setEditing(null);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Invalid JSON syntax');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.extension.title}
        description={t.extension.desc}
      />

      {/* API Key Pairing */}
      <Surface className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[#E4E7EC] pb-4 dark:border-[#1E293B]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {t.extension.pairingTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
              {t.extension.pairingDesc}
            </p>
          </div>
          <form onSubmit={handleIssueKey} className="flex items-center gap-2">
            <Input
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder={t.extension.devicePlaceholder}
              className="w-52 py-1.5 text-xs"
            />
            <Button type="submit" variant="primary" size="sm">
              <Plus className="h-3.5 w-3.5" />
              {t.extension.issueKey}
            </Button>
          </form>
        </div>

        {issuedToken && (
          <div className="mt-4 flex flex-col gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-[#166534] dark:bg-[#052E16]/35">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#14532D] dark:text-[#86EFAC]">
                {t.extension.copyOnce}
              </div>
              <code className="mt-0.5 block truncate font-mono text-xs text-[#166534] dark:text-[#BBF7D0]">
                {issuedToken}
              </code>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await copyToClipboard(issuedToken);
                  notify(lang === 'zh' ? '已复制配对令牌' : 'Bearer token copied', 'success');
                }}
              >
                <Copy className="h-3.5 w-3.5" />
                {t.common.copy}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setIssuedToken(null)}>
                {t.common.dismiss}
              </Button>
            </div>
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:text-[#94A3B8]">
                <th className="py-2 pr-4">{t.extension.colLabel}</th>
                <th className="py-2 px-4">{t.extension.colPrefix}</th>
                <th className="py-2 px-4">{t.extension.colHash}</th>
                <th className="py-2 px-4">{t.extension.colLastUsed}</th>
                <th className="py-2 pl-4 text-right">{t.extension.colStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
              {data.apiKeys.map((key) => (
                <tr key={key.id}>
                  <td className="py-3 pr-4 font-medium text-[#101828] dark:text-[#F1F5F9]">
                    <span className="inline-flex items-center gap-2">
                      <KeyRound className="h-3.5 w-3.5 text-[#667085]" />
                      {key.name}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-[#475467] dark:text-[#CBD5E1]">
                    {key.prefix}...
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-[#667085] dark:text-[#64748B]">
                    {key.keyHash.slice(0, 16)}...
                  </td>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#667085] dark:text-[#94A3B8]">
                    {key.lastUsedAt ? formatDateTimeInTz(key.lastUsedAt, data.timezone) : t.common.never}
                  </td>
                  <td className="py-3 pl-4 text-right">
                    {key.revokedAt ? (
                      <span className="text-xs text-[#667085]">{t.extension.revoked}</span>
                    ) : (
                      <Button variant="danger" size="sm" onClick={() => revokeApiKey(key.id)}>
                        {t.extension.revoke}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Surface>

      {/* Declarative Remote Selector Configs */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {t.extension.selectorsTitle}
            </h2>
            <p className="text-xs text-[#667085] dark:text-[#94A3B8]">
              {t.extension.selectorsDesc}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">
            <ShieldCheck className="h-4 w-4" />
            {t.extension.mv3Safe}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.selectorConfigs.map((rec) => (
            <Surface key={rec.id} className="p-4 flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[#101828] dark:text-[#F1F5F9]">
                    {lang === 'zh' ? PLATFORM_SPECS[rec.platform].nativeName : PLATFORM_SPECS[rec.platform].name} — {rec.surface}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-[#667085] dark:text-[#94A3B8]">
                    v{rec.version} · {rec.config.matchHosts.join(', ')}
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => openEditor(rec)}>
                  {t.common.editJson}
                </Button>
              </div>
              <p className="mt-2 text-xs text-[#475467] dark:text-[#CBD5E1]">{rec.notes}</p>
              <div className="mt-3 rounded-lg bg-[#F9FAFB] p-2.5 font-mono text-[11px] text-[#475467] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                {t.extension.fields} {Object.keys(rec.config.fields).join(', ')}
              </div>
            </Surface>
          ))}
        </div>
      </div>

      {/* Selector Editor Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={
          editing
            ? lang === 'zh'
              ? `编辑声明式选择器 — ${PLATFORM_SPECS[editing.platform].nativeName}`
              : `Edit Declarative Selectors — ${PLATFORM_SPECS[editing.platform].name}`
            : ''
        }
        description={
          lang === 'zh'
            ? 'Zod 强制校验 CSS 选择器与域名白名单，拦截任何 JS/脚本模式。'
            : 'Zod enforces strict CSS selector & host allowlists. Any JS/script pattern is rejected.'
        }
        wide
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.tasks.notes}
            </label>
            <Input value={notesDraft} onChange={(e) => setNotesDraft(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              config_json
            </label>
            <Textarea
              rows={14}
              value={jsonDraft}
              onChange={(e) => {
                setJsonDraft(e.target.value);
                setValidationError(null);
              }}
              className="font-mono text-xs"
            />
          </div>
          {validationError && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]">
              {lang === 'zh' ? '校验失败：' : 'Validation failed: '}
              {validationError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>{t.common.cancel}</Button>
            <Button variant="primary" onClick={handleSaveSelector}>{t.common.validateSave}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
