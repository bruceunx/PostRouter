import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Download, KeyRound, Plus, Shield, ShieldCheck } from 'lucide-react';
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
  const [extVersion, setExtVersion] = useState<string | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data;
      if (msg && typeof msg === 'object' && msg.type === 'POSTROUTER_EXTENSION_READY') {
        setExtVersion(typeof msg.version === 'string' ? msg.version : '1.0.0');
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'POSTROUTER_PING' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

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
        description={
          lang === 'zh'
            ? '下载并安装 Chrome 伴随扩展（MV3），在自己的浏览器会话中自动填充文案与真实图片/视频文件，发布前停止。'
            : 'Download and install the Chrome companion extension (MV3) to auto-fill copy and attach real image/video files inside your own session, stopping before Publish.'
        }
      />

      {/* Companion Extension Download & Install (visible to all signed-in users) */}
      <Surface className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
                {lang === 'zh' ? 'PostRouter Open & Fill 浏览器扩展（MV3）' : 'PostRouter Open & Fill Extension (MV3)'}
              </h2>
              {extVersion ? (
                <span className="inline-flex items-center gap-1 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-[11px] font-medium text-[#15803D] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#4ADE80]">
                  <CheckCircle2 className="h-3 w-3" />
                  {lang === 'zh' ? `已连接 v${extVersion}` : `Connected v${extVersion}`}
                </span>
              ) : (
                <span className="text-xs text-[#667085] dark:text-[#94A3B8]">
                  {lang === 'zh' ? '当前浏览器未检测到扩展' : 'Not detected in this browser'}
                </span>
              )}
            </div>
            <p className="max-w-2xl text-xs text-[#667085] dark:text-[#94A3B8]">
              {lang === 'zh'
                ? '扩展使用一次性 5 分钟令牌拉取单篇草稿及真实图片/视频文件（通过 DataTransfer / 文件输入注入，而非文本链接），零 Cookie 存储，绝不自动点击发布。'
                : 'Uses a single-use 5-minute handoff token to fetch one draft and its real image/video files (attached via DataTransfer / file input rather than text links). Stores zero cookies and never auto-clicks Publish.'}
            </p>
          </div>
          <a
            href="/api/extension/download"
            download="postrouter-extension.zip"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8]"
          >
            <Download className="h-3.5 w-3.5" />
            {lang === 'zh' ? '下载扩展 (.zip)' : 'Download Extension (.zip)'}
          </a>
        </div>

        <ol className="mt-4 grid grid-cols-1 gap-3 border-t border-[#E4E7EC] pt-4 text-xs text-[#344054] sm:grid-cols-4 dark:border-[#1E293B] dark:text-[#CBD5E1]">
          <li className="rounded-lg bg-[#F8FAFC] p-3 dark:bg-[#0F172A]">
            <div className="font-semibold text-[#101828] dark:text-[#F1F5F9]">
              {lang === 'zh' ? '1. 解压压缩包' : '1. Unzip the bundle'}
            </div>
            <p className="mt-1 text-[#667085] dark:text-[#94A3B8]">
              {lang === 'zh'
                ? '解压下载的 postrouter-extension.zip 到本地固定目录。'
                : 'Extract postrouter-extension.zip to a local folder.'}
            </p>
          </li>
          <li className="rounded-lg bg-[#F8FAFC] p-3 dark:bg-[#0F172A]">
            <div className="font-semibold text-[#101828] dark:text-[#F1F5F9]">
              {lang === 'zh' ? '2. 开启开发者模式' : '2. Open Extensions'}
            </div>
            <p className="mt-1 text-[#667085] dark:text-[#94A3B8]">
              {lang === 'zh'
                ? '访问 chrome://extensions 并开启右上角“开发者模式”。'
                : 'Go to chrome://extensions and turn on Developer mode.'}
            </p>
          </li>
          <li className="rounded-lg bg-[#F8FAFC] p-3 dark:bg-[#0F172A]">
            <div className="font-semibold text-[#101828] dark:text-[#F1F5F9]">
              {lang === 'zh' ? '3. 加载已解压扩展' : '3. Load unpacked'}
            </div>
            <p className="mt-1 text-[#667085] dark:text-[#94A3B8]">
              {lang === 'zh'
                ? '点击“加载已解压的扩展程序”，选择 postrouter-extension 文件夹。'
                : 'Click Load unpacked and select the postrouter-extension folder.'}
            </p>
          </li>
          <li className="rounded-lg bg-[#F8FAFC] p-3 dark:bg-[#0F172A]">
            <div className="font-semibold text-[#101828] dark:text-[#F1F5F9]">
              {lang === 'zh' ? '4. 刷新并使用' : '4. Refresh & fill'}
            </div>
            <p className="mt-1 text-[#667085] dark:text-[#94A3B8]">
              {lang === 'zh'
                ? '刷新本页后，在帖子编辑器的“2. 扩展打开并预填”一键启动。'
                : 'Refresh PostRouter and click Tier 2 Open & Fill in any post editor.'}
            </p>
          </li>
        </ol>
      </Surface>

      {!isAdmin ? (
        <Surface className="flex flex-col items-center justify-center p-10 text-center">
          <Shield className="mb-2.5 h-6 w-6 text-[#667085] dark:text-[#94A3B8]" />
          <h2 className="font-display text-sm font-semibold text-[#101828] dark:text-[#F8FAFC]">
            {t.settings.adminOnlyTitle}
          </h2>
          <p className="mt-1 max-w-sm text-xs text-[#667085] dark:text-[#94A3B8]">
            {t.settings.adminOnlyDesc}
          </p>
        </Surface>
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}
