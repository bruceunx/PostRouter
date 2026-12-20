import { useState } from 'react';
import { CHINA_PLATFORMS, GLOBAL_PLATFORMS, PLATFORM_SPECS } from '@/src/lib/schemas';
import { cn } from '@/src/lib/utils';
import { PageHeader, Surface } from '@/src/components/ui';

export function PlatformsPage() {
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
        title="Platform Capability Matrix"
        description="Late 2026 publishing tiers, official API boundaries, character limits, and China AI labeling obligations."
      />

      <div className="flex items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 w-fit dark:bg-[#1E293B]">
        {(['all', 'global', 'china'] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRegion(r)}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium capitalize cursor-pointer transition-colors',
              region === r
                ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
            )}
          >
            {r === 'all' ? 'All 9 Platforms' : r}
          </button>
        ))}
      </div>

      <Surface className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                <th className="px-4 py-3">Platform</th>
                <th className="px-4 py-3">Limits</th>
                <th className="px-4 py-3">Tier 1: Direct URL</th>
                <th className="px-4 py-3">Tier 2: Open & Fill</th>
                <th className="px-4 py-3">Official Read API</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
              {platforms.map((key) => {
                const spec = PLATFORM_SPECS[key];
                return (
                  <tr key={key} className="hover:bg-[#F9FAFB] align-top dark:hover:bg-[#1E293B]/40">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-[#101828] dark:text-[#F1F5F9]">
                        {spec.name}
                      </div>
                      <div className="text-xs text-[#667085] dark:text-[#64748B] capitalize">
                        {spec.region} · {spec.nativeName}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#475467] dark:text-[#CBD5E1] whitespace-nowrap">
                      {spec.titleLimit ? `Title <= ${spec.titleLimit}` : 'No title'}
                      <div className="text-[#667085] dark:text-[#64748B]">
                        Body {spec.bodyLimit.toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#475467] dark:text-[#CBD5E1] max-w-[240px]">
                      {spec.supportsDirectUrl ? spec.directUrlNote : 'None'}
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
          v1 Compliance & Non-Goal Guardrails
        </h2>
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
      </Surface>
    </div>
  );
}
