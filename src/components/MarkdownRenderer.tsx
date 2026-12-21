import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Info,
  Lightbulb,
  Sparkles,
  WrapText,
} from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
  streaming?: boolean;
}

const CODE_KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
  'def', 'default', 'elif', 'else', 'enum', 'except', 'export', 'extends',
  'false', 'finally', 'fn', 'for', 'from', 'function', 'if', 'implements',
  'import', 'in', 'interface', 'is', 'lambda', 'let', 'match', 'new', 'none',
  'None', 'not', 'null', 'or', 'pass', 'private', 'public', 'raise', 'readonly',
  'return', 'self', 'static', 'struct', 'super', 'switch', 'this', 'throw',
  'true', 'True', 'False', 'try', 'type', 'typeof', 'undefined', 'var', 'void',
  'while', 'with', 'yield', 'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES',
  'UPDATE', 'DELETE', 'CREATE', 'TABLE', 'INDEX', 'JOIN', 'LEFT', 'RIGHT', 'ON',
  'ORDER', 'BY', 'GROUP', 'LIMIT', 'AS', 'AND', 'OR', 'NOT', 'RUN', 'COPY', 'CMD',
  'WORKDIR', 'EXPOSE', 'ENV', 'ARG', 'ENTRYPOINT',
]);

function highlightLine(line: string, lang: string): React.ReactNode[] {
  if (!line) return [' '];
  const lowerLang = lang.toLowerCase();
  const isShell = lowerLang === 'bash' || lowerLang === 'sh' || lowerLang === 'shell' || lowerLang === 'zsh';

  // Full-line comment
  const trimmed = line.trimStart();
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('--') ||
    (trimmed.startsWith('#') && !trimmed.startsWith('#!'))
  ) {
    return [<span key="c" className="text-zinc-500 italic">{line}</span>];
  }

  const parts: React.ReactNode[] = [];
  const tokenRegex =
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/.*$|#.*$|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      parts.push(line.slice(lastIdx, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('//') || (tok.startsWith('#') && (isShell || lowerLang === 'python' || lowerLang === 'py' || lowerLang === 'yaml' || lowerLang === 'yml' || lowerLang === 'dockerfile'))) {
      parts.push(
        <span key={k++} className="text-zinc-500 italic">
          {tok}
        </span>
      );
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      parts.push(
        <span key={k++} className="text-emerald-300">
          {tok}
        </span>
      );
    } else if (/^\d/.test(tok)) {
      parts.push(
        <span key={k++} className="text-amber-300">
          {tok}
        </span>
      );
    } else if (CODE_KEYWORDS.has(tok)) {
      parts.push(
        <span key={k++} className="font-medium text-sky-300">
          {tok}
        </span>
      );
    } else if (/^[A-Z][A-Za-z0-9_]+$/.test(tok)) {
      parts.push(
        <span key={k++} className="text-violet-300">
          {tok}
        </span>
      );
    } else {
      const nextChar = line[match.index + tok.length];
      if (nextChar === '(') {
        parts.push(
          <span key={k++} className="text-blue-200">
            {tok}
          </span>
        );
      } else {
        parts.push(tok);
      }
    }
    lastIdx = match.index + tok.length;
  }

  if (lastIdx < line.length) {
    parts.push(line.slice(lastIdx));
  }
  return parts;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const raw = match[0];

    if (raw.startsWith('[') && raw.includes('](') && raw.endsWith(')')) {
      const splitIdx = raw.indexOf('](');
      const label = raw.slice(1, splitIdx);
      const href = raw.slice(splitIdx + 2, -1).trim();
      if (isSafeHttpUrl(href)) {
        tokens.push(
          <a
            key={key++}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-blue-600 underline decoration-blue-200 underline-offset-2 transition-colors hover:text-blue-800 hover:decoration-blue-500"
          >
            <span>{label}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        );
      } else {
        tokens.push(label);
      }
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-zinc-950">
          {raw.slice(2, -2)}
        </strong>
      );
    } else if (raw.startsWith('~~') && raw.endsWith('~~')) {
      tokens.push(
        <del key={key++} className="text-zinc-400 line-through">
          {raw.slice(2, -2)}
        </del>
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="rounded-md border border-zinc-200/80 bg-zinc-100/90 px-1.5 py-0.5 font-mono text-[0.84em] font-medium text-zinc-900"
        >
          {raw.slice(1, -1)}
        </code>
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(
        <em key={key++} className="italic text-zinc-800">
          {raw.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

function getFileExt(lang: string): string {
  const map: Record<string, string> = {
    python: 'py',
    py: 'py',
    typescript: 'ts',
    ts: 'ts',
    tsx: 'tsx',
    javascript: 'js',
    js: 'js',
    jsx: 'jsx',
    html: 'html',
    svg: 'svg',
    css: 'css',
    json: 'json',
    bash: 'sh',
    sh: 'sh',
    sql: 'sql',
    yaml: 'yml',
    yml: 'yml',
    dockerfile: 'Dockerfile',
    markdown: 'md',
    md: 'md',
  };
  return map[lang.toLowerCase()] || 'txt';
}

function CodeBlock({
  lang,
  code,
  streaming,
}: {
  lang: string;
  code: string;
  streaming?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  const normalizedLang = lang.toLowerCase();
  const canPreview =
    !streaming &&
    (normalizedLang === 'html' || normalizedLang === 'svg') &&
    code.trim().length > 12;

  const lines = useMemo(() => code.split('\n'), [code]);

  const previewDoc = useMemo(() => {
    if (!canPreview) return '';
    if (normalizedLang === 'svg') {
      return `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f8fafc;font-family:system-ui,sans-serif;">${code}</body></html>`;
    }
    return code;
  }, [canPreview, code, normalizedLang]);

  const handleCopy = () => {
    navigator.clipboard.writeText(code).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const ext = getFileExt(lang);
    const filename = ext === 'Dockerfile' ? 'Dockerfile' : `wqsw-snippet.${ext}`;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="wqsw-reveal my-4 overflow-hidden rounded-2xl border border-zinc-800 bg-[#0d1017] text-zinc-100 shadow-xs">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-900/90 px-4 py-2 text-xs text-zinc-400">
        <div className="flex items-center gap-2 font-mono">
          <Code2 className="h-3.5 w-3.5 text-zinc-500" />
          <span className="font-medium text-zinc-200">{lang || 'code'}</span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span className="tabular-nums text-zinc-500">{lines.length} lines</span>
        </div>

        <div className="flex items-center gap-1.5">
          {canPreview && (
            <button
              type="button"
              onClick={() => setPreviewMode((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                previewMode
                  ? 'bg-blue-600 text-white'
                  : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{previewMode ? 'Code' : 'Preview'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setWrap((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors whitespace-nowrap shrink-0 ${
              wrap
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
            title="Toggle line wrap"
          >
            <WrapText className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200 whitespace-nowrap shrink-0"
            title="Download file"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700 hover:text-white whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {previewMode && canPreview ? (
        <div className="bg-white p-3">
          <iframe
            title="Interactive code preview"
            sandbox=""
            srcDoc={previewDoc}
            className="h-72 w-full rounded-xl border border-zinc-200 bg-white"
          />
        </div>
      ) : (
        <div className="overflow-x-auto py-3.5">
          <table className="w-full border-collapse font-mono text-[13px] leading-relaxed">
            <tbody>
              {lines.map((ln, idx) => (
                <tr key={idx} className="hover:bg-white/[0.03]">
                  <td className="w-10 select-none pr-3 pl-4 text-right align-top text-xs text-zinc-600 tabular-nums">
                    {idx + 1}
                  </td>
                  <td
                    className={`pr-4 text-zinc-100 ${
                      wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                    }`}
                  >
                    {highlightLine(ln, lang)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DataTableBlock({ headers, rows }: { headers: string[]; rows: string[][] }) {
  const [copied, setCopied] = useState(false);

  const isNumericCol = (colIdx: number) => {
    const sample = rows.map((r) => (r[colIdx] ?? '').trim()).filter(Boolean);
    if (sample.length === 0) return false;
    return sample.every((val) => /^[-+]?[\d\s.,%$€₽]+(?:[a-zA-Zа-яА-Я/]{0,4})?$/.test(val));
  };

  const numericCols = headers.map((_, idx) => isNumericCol(idx));

  const handleCopyTsv = () => {
    const tsv = [headers.join('\t'), ...rows.map((r) => headers.map((_, idx) => r[idx] ?? '').join('\t'))].join('\n');
    navigator.clipboard.writeText(tsv).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="wqsw-reveal my-4 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50/80 px-4 py-2 text-xs text-zinc-500">
        <span className="font-mono tabular-nums">
          Table · {rows.length} rows · {headers.length} columns
        </span>
        <button
          type="button"
          onClick={handleCopyTsv}
          className="inline-flex items-center gap-1.5 font-medium text-zinc-600 transition-colors hover:text-zinc-950 whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy table'}</span>
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50/40 text-xs font-semibold text-zinc-600">
            <tr>
              {headers.map((h, idx) => (
                <th
                  key={idx}
                  className={`px-4 py-2.5 whitespace-nowrap ${
                    numericCols[idx] ? 'text-right' : 'text-left'
                  }`}
                >
                  {renderInline(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 bg-white text-zinc-800">
            {rows.map((r, rIdx) => (
              <tr key={rIdx} className="transition-colors hover:bg-zinc-50/80">
                {headers.map((_, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-4 py-2.5 leading-relaxed ${
                      numericCols[cIdx] ? 'text-right font-mono text-[13px] tabular-nums text-zinc-700' : ''
                    } ${cIdx === 0 ? 'font-medium text-zinc-950' : ''}`}
                  >
                    {renderInline(r[cIdx] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CalloutBlock({ lines }: { lines: string[] }) {
  const first = lines[0]?.trim() || '';
  const tagMatch = /^\[!(TIP|IMPORTANT|WARNING|NOTE)\]\s*(.*)$/i.exec(first);

  let variant: 'tip' | 'important' | 'warning' | 'note' | 'default' = 'default';
  let bodyLines = lines;

  if (tagMatch) {
    variant = tagMatch[1].toLowerCase() as 'tip' | 'important' | 'warning' | 'note';
    const restFirst = tagMatch[2]?.trim();
    bodyLines = restFirst ? [restFirst, ...lines.slice(1)] : lines.slice(1);
  } else if (/^\*\*(Key Takeaway|Summary|Bottom Line|Главный вывод|Итог)/i.test(first)) {
    variant = 'important';
  }

  const styles = {
    tip: {
      box: 'border-emerald-200/90 bg-emerald-50/55 text-emerald-950',
      label: 'Tip',
      icon: <Lightbulb className="h-4 w-4 text-emerald-600 shrink-0" />,
      titleCls: 'text-emerald-800',
    },
    important: {
      box: 'border-blue-200/90 bg-blue-50/55 text-zinc-900',
      label: 'Key Insight',
      icon: <Sparkles className="h-4 w-4 text-blue-600 shrink-0" />,
      titleCls: 'text-blue-800',
    },
    warning: {
      box: 'border-amber-200/90 bg-amber-50/60 text-amber-950',
      label: 'Important',
      icon: <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />,
      titleCls: 'text-amber-800',
    },
    note: {
      box: 'border-zinc-200 bg-zinc-50/90 text-zinc-800',
      label: 'Note',
      icon: <Info className="h-4 w-4 text-zinc-600 shrink-0" />,
      titleCls: 'text-zinc-700',
    },
    default: {
      box: 'border-zinc-200 bg-zinc-50/80 text-zinc-800',
      label: '',
      icon: null,
      titleCls: 'text-zinc-700',
    },
  }[variant];

  return (
    <blockquote
      className={`wqsw-reveal my-4 rounded-2xl border px-4 py-3.5 text-[14.5px] leading-relaxed ${styles.box}`}
    >
      {styles.label && (
        <div className={`mb-1.5 flex items-center gap-2 text-xs font-semibold ${styles.titleCls}`}>
          {styles.icon}
          <span>{styles.label}</span>
        </div>
      )}
      <div className="space-y-1">
        {bodyLines.map((ln, idx) => (
          <p key={idx}>{renderInline(ln)}</p>
        ))}
      </div>
    </blockquote>
  );
}

export function MarkdownRenderer({ content, streaming }: MarkdownRendererProps) {
  const blocks: React.ReactNode[] = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      let closed = false;
      i += 1;
      while (i < lines.length) {
        if (lines[i].trim().startsWith('```')) {
          closed = true;
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push(
        <CodeBlock
          key={blockKey++}
          lang={lang}
          code={codeLines.join('\n')}
          streaming={streaming && !closed}
        />
      );
      continue;
    }

    // Markdown table
    if (
      line.trim().startsWith('|') &&
      i + 1 < lines.length &&
      /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      blocks.push(<DataTableBlock key={blockKey++} headers={headers} rows={rows} />);
      continue;
    }

    // Blockquote / Callout
    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(<CalloutBlock key={blockKey++} lines={quoteLines} />);
      continue;
    }

    // Horizontal divider
    if (/^---+$/.test(line.trim())) {
      blocks.push(<hr key={blockKey++} className="my-6 border-zinc-200/80" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      if (level === 1) {
        blocks.push(
          <h2
            key={blockKey++}
            className="wqsw-reveal mt-6 mb-3 text-[21px] font-bold tracking-tight text-zinc-950 [text-wrap:balance]"
          >
            {renderInline(text)}
          </h2>
        );
      } else if (level === 2) {
        blocks.push(
          <h3
            key={blockKey++}
            className="wqsw-reveal mt-6 mb-2.5 border-b border-zinc-100 pb-1.5 text-[17px] font-semibold tracking-tight text-zinc-950"
          >
            {renderInline(text)}
          </h3>
        );
      } else {
        blocks.push(
          <h4
            key={blockKey++}
            className="wqsw-reveal mt-4 mb-1.5 text-[15px] font-semibold text-zinc-900"
          >
            {renderInline(text)}
          </h4>
        );
      }
      i += 1;
      continue;
    }

    // Checklist (- [x] / - [ ])
    if (/^\s*[-*]\s+\[[ xX]\]\s+/.test(line)) {
      const tasks: Array<{ done: boolean; text: string }> = [];
      while (i < lines.length && /^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i])) {
        const m = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]);
        if (m) {
          tasks.push({ done: m[1].toLowerCase() === 'x', text: m[2] });
        }
        i += 1;
      }
      blocks.push(
        <ul key={blockKey++} className="wqsw-reveal my-3.5 space-y-2 text-[15px] leading-[1.65] text-zinc-800">
          {tasks.map((task, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span
                className={`mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${
                  task.done
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-300 bg-white text-transparent'
                }`}
                aria-hidden="true"
              >
                <Check className="h-3 w-3" />
              </span>
              <span className={task.done ? 'text-zinc-600' : 'text-zinc-900'}>
                {renderInline(task.text)}
              </span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={blockKey++} className="wqsw-reveal my-3 space-y-2 text-[15px] leading-[1.7] text-zinc-800">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-3">
              <span
                className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400"
                aria-hidden="true"
              />
              <span className="flex-1">{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (editorial numbered steps)
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={blockKey++} className="wqsw-reveal my-3.5 space-y-2.5 text-[15px] leading-[1.7] text-zinc-800">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 font-mono text-[11px] font-semibold text-zinc-600 tabular-nums">
                {String(idx + 1).padStart(2, '0')}
              </span>
              <span className="flex-1 pt-0.5">{renderInline(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('|') &&
      !lines[i].trim().startsWith('>') &&
      !/^---+$/.test(lines[i].trim()) &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    const isLastBlock = i >= lines.length;
    blocks.push(
      <p key={blockKey++} className="wqsw-reveal my-2.5 text-[15.5px] leading-[1.75] text-zinc-800">
        {renderInline(paraLines.join(' '))}
        {streaming && isLastBlock && (
          <span
            aria-hidden="true"
            className="wqsw-caret ml-1 inline-block h-[1.05em] w-[3px] translate-y-[2px] rounded-xs bg-blue-600 align-baseline"
          />
        )}
      </p>
    );
  }

  return (
    <div className="space-y-0.5">
      {blocks}
      {streaming && blocks.length === 0 && (
        <span
          aria-hidden="true"
          className="wqsw-caret inline-block h-4 w-[3px] rounded-xs bg-blue-600 align-middle"
        />
      )}
    </div>
  );
}
