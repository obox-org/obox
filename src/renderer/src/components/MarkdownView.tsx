import { Fragment, type ReactNode } from 'react';

export interface MarkdownViewProps {
  content: string;
  onOpenLink?: (url: string) => void;
  className?: string;
}

function sanitizeSafeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function renderInline(
  text: string,
  onOpenLink?: (url: string) => void,
  keyPrefix = 'in',
): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Tokenize inline code, images, links, bold, italic, strikethrough in a single left-to-right scan
  const tokenRegex =
    /(`[^`\n]+`)|(!\[([^\]]*)\]\(([^)\s]+)\))|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*|__([^_\n]+)__)|(~~([^~\n]+)~~)|(\*([^*\n]+)\*)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let seq = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const key = `${keyPrefix}-${seq++}`;

    if (match[1]) {
      // Inline code
      const code = match[1].slice(1, -1);
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-[var(--wb-input-bg)] border border-[var(--wb-border)] font-mono text-[11px] text-[var(--wb-text)]"
        >
          {code}
        </code>,
      );
    } else if (match[2]) {
      // Image ![alt](url)
      const alt = match[3] || '';
      const safeSrc = sanitizeSafeUrl(match[4] || '');
      if (safeSrc) {
        nodes.push(
          <img
            key={key}
            src={safeSrc}
            alt={alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="max-w-full rounded-md border border-[var(--wb-border)] my-2 inline-block"
          />,
        );
      } else if (alt) {
        nodes.push(<span key={key}>{alt}</span>);
      }
    } else if (match[5]) {
      // Link [label](url)
      const label = match[6] || '';
      const safeHref = sanitizeSafeUrl(match[7] || '');
      if (safeHref) {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => onOpenLink?.(safeHref)}
            title={safeHref}
            className="text-[var(--wb-accent)] hover:underline cursor-pointer inline font-normal p-0 border-0 bg-transparent text-left break-all"
          >
            {renderInline(label, onOpenLink, `${key}-l`)}
          </button>,
        );
      } else {
        nodes.push(<span key={key}>{label}</span>);
      }
    } else if (match[8]) {
      // Bold
      const inner = match[9] ?? match[10] ?? '';
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--wb-text)]">
          {renderInline(inner, onOpenLink, `${key}-b`)}
        </strong>,
      );
    } else if (match[11]) {
      // Strikethrough
      const inner = match[12] ?? '';
      nodes.push(
        <del key={key} className="line-through text-[var(--wb-text-muted)]">
          {renderInline(inner, onOpenLink, `${key}-s`)}
        </del>,
      );
    } else if (match[13]) {
      // Italic
      const inner = match[14] ?? '';
      nodes.push(
        <em key={key} className="italic">
          {renderInline(inner, onOpenLink, `${key}-i`)}
        </em>,
      );
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

type MdBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'code'; lang: string; code: string }
  | { type: 'hr' }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: { text: string; checked?: boolean }[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; text: string };

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseMarkdownBlocks(raw: string): MdBlock[] {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = /^(`{3,}|~{3,})\s*([\w.+-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const lang = fenceMatch[2] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length) {
        const closeLine = lines[i].trim();
        if (
          closeLine.startsWith(fenceChar.repeat(fenceLen)) &&
          closeLine.replace(new RegExp(`^${fenceChar}+`), '').trim() === ''
        ) {
          i++;
          break;
        }
        codeLines.push(lines[i]);
        i++;
      }
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
      });
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered or ordered list
    const ulMatch = /^\s*[-*+]\s+(.*)$/.exec(line);
    const olMatch = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: { text: string; checked?: boolean }[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        const m = ordered ? /^\s*\d+[.)]\s+(.*)$/.exec(cur) : /^\s*[-*+]\s+(.*)$/.exec(cur);
        if (!m) break;
        const itemRaw = m[1];
        const taskMatch = /^\[( |x|X)\]\s+(.*)$/.exec(itemRaw);
        if (taskMatch) {
          items.push({
            checked: taskMatch[1].toLowerCase() === 'x',
            text: taskMatch[2],
          });
        } else {
          items.push({ text: itemRaw });
        }
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Paragraph (coalesce consecutive non-block lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrimmed = next.trim();
      if (
        !nextTrimmed ||
        /^(#{1,6})\s+/.test(nextTrimmed) ||
        /^(`{3,}|~{3,})/.test(nextTrimmed) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed) ||
        /^\s*>\s?/.test(next) ||
        /^\s*[-*+]\s+/.test(next) ||
        /^\s*\d+[.)]\s+/.test(next) ||
        (next.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

/**
 * XSS-safe, zero-dependency Markdown renderer for extension READMEs and release notes.
 * Never uses dangerouslySetInnerHTML; strictly restricts links and images to http(s) URLs.
 */
export function MarkdownView({ content, onOpenLink, className = '' }: MarkdownViewProps) {
  const blocks = parseMarkdownBlocks(content || '');

  return (
    <div
      className={`text-xs text-[var(--wb-text-secondary)] leading-relaxed flex flex-col gap-3 select-text ${className}`}
    >
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const cls =
              block.level === 1
                ? 'text-lg font-semibold text-[var(--wb-text)] pb-2 border-b border-[var(--wb-border)] mt-2 first:mt-0'
                : block.level === 2
                  ? 'text-base font-semibold text-[var(--wb-text)] pb-1.5 border-b border-[var(--wb-border)] mt-2 first:mt-0'
                  : block.level === 3
                    ? 'text-sm font-semibold text-[var(--wb-text)] mt-1.5'
                    : 'text-xs font-semibold text-[var(--wb-text)] mt-1';
            return (
              <div key={idx} role="heading" aria-level={block.level} className={cls}>
                {renderInline(block.text, onOpenLink, `h-${idx}`)}
              </div>
            );
          }

          case 'code':
            return (
              <div
                key={idx}
                className="rounded-lg border border-[var(--wb-border)] bg-[var(--wb-input-bg)] overflow-hidden"
              >
                {block.lang && (
                  <div className="px-3 py-1 border-b border-[var(--wb-border)] text-[10px] font-mono text-[var(--wb-text-muted)] uppercase tracking-wider">
                    {block.lang}
                  </div>
                )}
                <pre className="p-3 font-mono text-[11px] leading-5 text-[var(--wb-text)] overflow-auto m-0">
                  <code>{block.code}</code>
                </pre>
              </div>
            );

          case 'hr':
            return <hr key={idx} className="border-0 border-t border-[var(--wb-border)] my-1" />;

          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="border-l-2 border-[var(--wb-accent)] bg-[var(--wb-surface)] pl-3.5 pr-3 py-2 rounded-r-md m-0 flex flex-col gap-1 text-[var(--wb-text-secondary)]"
              >
                {block.lines.map((ln, li) => (
                  <p key={li} className="m-0">
                    {renderInline(ln, onOpenLink, `bq-${idx}-${li}`)}
                  </p>
                ))}
              </blockquote>
            );

          case 'list': {
            const ListTag = block.ordered ? 'ol' : 'ul';
            return (
              <ListTag
                key={idx}
                className={`m-0 pl-5 flex flex-col gap-1.5 ${
                  block.ordered ? 'list-decimal' : 'list-disc'
                }`}
              >
                {block.items.map((item, li) => (
                  <li key={li} className={item.checked !== undefined ? 'list-none -ml-4 flex items-start gap-2' : ''}>
                    {item.checked !== undefined && (
                      <input
                        type="checkbox"
                        checked={item.checked}
                        readOnly
                        tabIndex={-1}
                        className="mt-0.5 accent-[var(--wb-accent)] pointer-events-none"
                      />
                    )}
                    <span>{renderInline(item.text, onOpenLink, `li-${idx}-${li}`)}</span>
                  </li>
                ))}
              </ListTag>
            );
          }

          case 'table':
            return (
              <div
                key={idx}
                className="overflow-auto rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]"
              >
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--wb-border)] bg-[var(--wb-surface-elevated)]">
                      {block.headers.map((header, hi) => (
                        <th
                          key={hi}
                          className="text-left font-semibold text-[var(--wb-text)] px-3 py-2 whitespace-nowrap"
                        >
                          {renderInline(header, onOpenLink, `th-${idx}-${hi}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--wb-border)]">
                    {block.rows.map((row, ri) => (
                      <tr key={ri}>
                        {block.headers.map((_, ci) => (
                          <td key={ci} className="px-3 py-2 text-[var(--wb-text-secondary)]">
                            {renderInline(row[ci] ?? '', onOpenLink, `td-${idx}-${ri}-${ci}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'paragraph':
          default:
            return (
              <p key={idx} className="m-0 leading-relaxed">
                <Fragment>{renderInline(block.text, onOpenLink, `p-${idx}`)}</Fragment>
              </p>
            );
        }
      })}
    </div>
  );
}
