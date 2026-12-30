import { Fragment, type ReactNode } from 'react';
import { cn } from '@/src/lib/utils';

function safeLinkUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function renderInlineTokens(text: string, keyPrefix: string): ReactNode[] {
  const tokenRegex =
    /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|`[^`\n]+?`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+|#[A-Za-z0-9_\u4e00-\u9fa5]{2,30})/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-[#E6E4E0]/70 px-1.5 py-0.5 font-mono text-[0.85em] text-[#18181B] dark:bg-[#27272A] dark:text-[#FAFAFA]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      const href = linkMatch ? safeLinkUrl(linkMatch[2]) : null;
      if (linkMatch && href) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#C94B26] underline underline-offset-2 hover:text-[#B03E1E] dark:text-[#F07C56] dark:hover:text-[#F6A082]"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      const cleaned = token.replace(/[.,;:!?)]+$/, '');
      const suffix = token.slice(cleaned.length);
      const href = safeLinkUrl(cleaned);
      if (href) {
        nodes.push(
          <Fragment key={key}>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-[#C94B26] underline underline-offset-2 hover:text-[#B03E1E] dark:text-[#F07C56] dark:hover:text-[#F6A082]"
            >
              {cleaned}
            </a>
            {suffix}
          </Fragment>
        );
      } else {
        nodes.push(token);
      }
    } else if (
      token.startsWith('#') &&
      !/^#\d+$/.test(token) &&
      /[A-Za-z\u4e00-\u9fa5]/.test(token.slice(1))
    ) {
      nodes.push(
        <span key={key} className="font-medium text-[#C94B26] dark:text-[#F07C56]">
          {token}
        </span>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function renderMultilineInline(lines: string[], keyPrefix: string): ReactNode {
  return lines.map((line, i) => (
    <Fragment key={`${keyPrefix}-l-${i}`}>
      {i > 0 && <br />}
      {renderInlineTokens(line, `${keyPrefix}-l-${i}`)}
    </Fragment>
  ));
}

interface ListEntry {
  indent: number;
  ordered: boolean;
  text: string;
}

export function FormattedMaterialPreview({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  if (!text.trim()) return null;

  const cleanedLines = text
    .replace(/\r\n?/g, '\n')
    .replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code: string) => code.trim())
    .split('\n')
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s?/, '“')
        .replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s)]+\)/g, '$1')
        .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
        .replace(/\*([^*\n]+?)\*/g, '$1')
        .replace(/`([^`\n]+?)`/g, '$1')
        .trimEnd()
    );

  const compact = cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return (
    <p
      className={cn(
        'line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-[#52525B] dark:text-[#D4D4D8]',
        className
      )}
    >
      {compact}
    </p>
  );
}

export function FormattedMaterialContent({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <div
          key={`code-${i}`}
          className="overflow-hidden rounded-lg border border-[#E6E4E0] bg-[#18181B] dark:border-[#3F3F46] dark:bg-[#020617]"
        >
          {lang && (
            <div className="border-b border-[#27272A] px-3 py-1 font-mono text-[12px] text-[#A1A1AA]">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto px-3.5 py-2.5 font-mono text-xs leading-relaxed text-[#FAFAFA]">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    // 2. Horizontal rule
    if (/^-{3,}$|^\*{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-1 border-[#E6E4E0] dark:border-[#3F3F46]" />);
      i += 1;
      continue;
    }

    // 3. Heading
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const body = headingMatch[2];
      const cls =
        level === 1
          ? 'text-base font-bold text-[#18181B] dark:text-[#FAFAFA]'
          : level === 2
            ? 'text-[15px] font-semibold text-[#18181B] dark:text-[#FAFAFA]'
            : 'text-sm font-semibold text-[#18181B] dark:text-[#F4F4F5]';
      blocks.push(
        <h4 key={`h-${i}`} className={cn('font-display leading-snug', cls)}>
          {renderInlineTokens(body, `h-${i}`)}
        </h4>
      );
      i += 1;
      continue;
    }

    // 4. Blockquote group
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      const start = i;
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${start}`}
          className="rounded-lg border border-[#E6E4E0] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#3F3F46] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]"
        >
          {renderMultilineInline(quoteLines, `bq-${start}`)}
        </blockquote>
      );
      continue;
    }

    // 5. List block (ordered or unordered)
    const listLineRe = /^(\s*)(?:([-*])\s+|(\d+)\.\s+)(.+)$/;
    if (listLineRe.test(line)) {
      const items: ListEntry[] = [];
      const start = i;
      while (i < lines.length) {
        const m = listLineRe.exec(lines[i]);
        if (!m) break;
        items.push({
          indent: m[1].length,
          ordered: Boolean(m[3]),
          text: m[4],
        });
        i += 1;
      }
      const isOrdered = items[0]?.ordered ?? false;
      const ListTag = isOrdered ? 'ol' : 'ul';
      blocks.push(
        <ListTag
          key={`list-${start}`}
          className={cn(
            'space-y-1.5 pl-5 text-sm leading-relaxed text-[#3F3F46] dark:text-[#E4E4E7]',
            isOrdered ? 'list-decimal tabular-nums' : 'list-disc'
          )}
        >
          {items.map((item, idx) => (
            <li
              key={`li-${start}-${idx}`}
              className={item.indent >= 2 ? 'ml-4 list-[circle]' : undefined}
            >
              {renderInlineTokens(item.text, `li-${start}-${idx}`)}
            </li>
          ))}
        </ListTag>
      );
      continue;
    }

    // 6. Pipe-delimited table
    if (line.includes(' | ') && i + 1 < lines.length && lines[i + 1].includes(' | ')) {
      const tableRows: string[][] = [];
      const start = i;
      while (i < lines.length && lines[i].includes(' | ')) {
        const rowCells = lines[i].split(' | ').map((c) => c.trim());
        const isDivider = rowCells.every((c) => /^-{2,}$/.test(c));
        if (!isDivider) {
          tableRows.push(rowCells);
        }
        i += 1;
      }
      if (tableRows.length >= 2) {
        const [headerRow, ...bodyRows] = tableRows;
        blocks.push(
          <div
            key={`tbl-${start}`}
            className="overflow-x-auto rounded-lg border border-[#E6E4E0] bg-white dark:border-[#3F3F46] dark:bg-[#121215]"
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E6E4E0] bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#27272A]">
                  {headerRow.map((cell, cIdx) => (
                    <th key={cIdx} className="px-3 py-2 font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                      {renderInlineTokens(cell, `th-${start}-${cIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
                {bodyRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2 text-[#3F3F46] dark:text-[#D4D4D8]">
                        {renderInlineTokens(cell, `td-${start}-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }
    }

    // 7. Standard paragraph (preserving single line breaks inside paragraph)
    const paraLines: string[] = [];
    const start = i;
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        curTrim.startsWith('```') ||
        /^#{1,4}\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^-{3,}$|^\*{3,}$/.test(curTrim) ||
        listLineRe.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }

    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p-${start}`} className="text-sm leading-relaxed text-[#3F3F46] dark:text-[#E4E4E7]">
          {renderMultilineInline(paraLines, `p-${start}`)}
        </p>
      );
    } else {
      i += 1;
    }
  }

  return <div className={cn('space-y-3', className)}>{blocks}</div>;
}
