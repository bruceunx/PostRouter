import { useState } from 'react';
import { CHINA_PLATFORMS, GLOBAL_PLATFORMS, PLATFORM_SPECS } from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';
import { PageHeader, Surface } from '@/src/components/ui';

export function PlatformsPage() {
  const { lang, t } = useI18n();
  const [region, setRegion] = useState<'all' | 'global' | 'china'>('all');
  const platforms =
    region === 'global'
      ? GLOBAL_PLATFORMS
      : region === 'china'
        ? CHINA_PLATFORMS
        : [...GLOBAL_PLATFORMS, ...CHINA_PLATFORMS];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.platforms.title}
        description={t.platforms.desc}
      />

      <div className="flex items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 w-fit dark:bg-[#1E293B]">
        {(['all', 'global', 'china'] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRegion(r)}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
              region === r
                ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
            )}
          >
            {r === 'all' ? t.platforms.allNine : t.common[r]}
          </button>
        ))}
      </div>

      <Surface className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                <th className="px-4 py-3">{t.platforms.colPlatform}</th>
                <th className="px-4 py-3">{t.platforms.colLimits}</th>
                <th className="px-4 py-3">{t.platforms.colTier1}</th>
                <th className="px-4 py-3">{t.platforms.colTier2}</th>
                <th className="px-4 py-3">{t.platforms.colApi}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
              {platforms.map((key) => {
                const spec = PLATFORM_SPECS[key];
                return (
                  <tr key={key} className="hover:bg-[#F9FAFB] align-top dark:hover:bg-[#1E293B]/40">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-[#101828] dark:text-[#F1F5F9]">
                        {lang === 'zh' ? spec.nativeName : spec.name}
                      </div>
                      <div className="text-xs text-[#667085] dark:text-[#64748B]">
                        {t.common[spec.region]} · {lang === 'zh' ? spec.name : spec.nativeName}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#475467] dark:text-[#CBD5E1] whitespace-nowrap">
                      {spec.titleLimit ? `${t.platforms.titleMax} ${spec.titleLimit}` : t.platforms.noTitle}
                      <div className="text-[#667085] dark:text-[#64748B]">
                        {t.platforms.body} {spec.bodyLimit.toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#475467] dark:text-[#CBD5E1] max-w-[240px]">
                      {spec.supportsDirectUrl ? spec.directUrlNote : t.common.none}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#475467] dark:text-[#CBD5E1] max-w-[260px]">
                      {spec.extensionFillNote}
                    </td>
                    <td className="px-4 py-3 text-xs max-w-[240px]">
                      <div className="font-medium text-[#101828] dark:text-[#F1F5F9]">
                        {spec.officialApiStatus}
                      </div>
                      {spec.officialApiCostNote && (
                        <div className="mt-0.5 text-[#667085] dark:text-[#94A3B8]">
                          {spec.officialApiCostNote}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Surface>

      {/* Compliance Guardrails */}
      <Surface className="p-5">
        <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
          {t.platforms.guardrailsTitle}
        </h2>
        {lang === 'zh' ? (
          <div className="mt-3 grid grid-cols-1 gap-4 text-sm text-[#475467] md:grid-cols-2 dark:text-[#CBD5E1]">
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>扩展与后端均不自动点击「发布」或「发送」按钮。</li>
              <li>不提供自动点赞、自动关注、自动私信或 AI 自动评论。</li>
              <li>不使用机房 IP 运行云端无头浏览器。</li>
              <li>不在服务端存储任何用户明文浏览器 Cookie。</li>
            </ul>
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>Manifest V3 扩展不执行远程 JS 代码，仅热更新声明式 JSON 选择器。</li>
              <li>页面同步严格限定为用户主动触发、单页且只读。</li>
              <li>对小红书、抖音、B站与微信公众号启用 2026 AI 标识合规清单。</li>
              <li>计费权益仅由 Cloudflare D1 服务端写入。</li>
            </ul>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-4 text-sm text-[#475467] md:grid-cols-2 dark:text-[#CBD5E1]">
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>No automatic clicking of Publish or Post buttons inside extension or backend.</li>
              <li>No auto-like, auto-follow, auto-save, auto-DM, or AI auto-comment automation.</li>
              <li>No headless cloud browsers running on datacenter IP addresses.</li>
              <li>No storing customer plaintext browser cookies on server storage.</li>
            </ul>
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>No remote executable JavaScript inside Manifest V3 extension — declarative JSON selectors only.</li>
              <li>Page sync is strictly user-triggered, single-page, and read-only.</li>
              <li>China 2026 AI labeling checklists enforced on Xiaohongshu, Douyin, Bilibili, and WeChat MP.</li>
              <li>Billing entitlements kept server-write-only in Cloudflare D1.</li>
            </ul>
          </div>
        )}
      </Surface>
    </div>
  );
}
