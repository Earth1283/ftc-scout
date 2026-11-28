export type TableAlign = 'left' | 'center' | 'right' | null;

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; children: InlineToken[] }
  | { type: 'em'; children: InlineToken[] }
  | { type: 'del'; children: InlineToken[] }
  | { type: 'link'; label: InlineToken[]; href: string }
  | { type: 'team'; teamNumber: number; raw: string }
  | { type: 'br' };

export interface ListItem {
  content: InlineToken[];
  checked?: boolean;
  children: MarkdownBlock[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: InlineToken[] }
  | { type: 'paragraph'; children: InlineToken[] }
  | { type: 'code'; lang: string; value: string }
  | { type: 'blockquote'; children: MarkdownBlock[] }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | {
      type: 'table';
      headers: InlineToken[][];
      alignments: TableAlign[];
      rows: InlineToken[][][];
    }
  | { type: 'hr' };

const MAX_INLINE_DEPTH = 6;
const SAFE_URL_SCHEME_RE = /^(https?:|mailto:)/i;

/**
 * Checks whether a Markdown link target uses a safe external or mailto scheme.
 * Blocks `javascript:`, `data:`, `vbscript:`, etc.
 */
export function isSafeMarkdownUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return SAFE_URL_SCHEME_RE.test(trimmed);
}

function pushTextWithTeamsAndBreaks(
  out: InlineToken[],
  segment: string,
): void {
  if (!segment) return;

  const lines = segment.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) {
      out.push({ type: 'br' });
    }
    const line = lines[i];
    if (!line) continue;

    let last = 0;
    const teamRe = /#(\d{3,6})\b/g;
    let m: RegExpExecArray | null;
    while ((m = teamRe.exec(line)) !== null) {
      if (m.index > last) {
        out.push({ type: 'text', value: line.slice(last, m.index) });
      }
      out.push({
        type: 'team',
        teamNumber: Number(m[1]),
        raw: m[0],
      });
      last = m.index + m[0].length;
    }
    if (last < line.length) {
      out.push({ type: 'text', value: line.slice(last) });
    }
  }
}

function findClosingDelimiter(
  text: string,
  from: number,
  delimiter: string,
): number {
  let i = from;
  while (i <= text.length - delimiter.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text.startsWith(delimiter, i)) {
      if (delimiter === '_' || delimiter === '__') {
        const after = text[i + delimiter.length];
        if (delimiter === '_' && after && /[A-Za-z0-9]/.test(after)) {
          i += 1;
          continue;
        }
      }
      const inner = text.slice(from, i);
      if (inner.length > 0 && !inner.startsWith(' ') && !inner.endsWith(' ')) {
        return i;
      }
      if (delimiter.length >= 2 && inner.trim().length > 0) {
        return i;
      }
    }
    i += 1;
  }
  return -1;
}

/**
 * Parses Markdown inline formatting (code spans, links, bold/italic/strikethrough,
 * escaped chars, line breaks, and clickable FTC team citations like `#11115`).
 */
export function parseInlineTokens(text: string, depth = 0): InlineToken[] {
  if (!text) return [];
  if (depth >= MAX_INLINE_DEPTH) {
    const out: InlineToken[] = [];
    pushTextWithTeamsAndBreaks(out, text);
    return out;
  }

  const tokens: InlineToken[] = [];
  let buffer = '';
  let i = 0;

  const flushBuffer = () => {
    if (buffer) {
      pushTextWithTeamsAndBreaks(tokens, buffer);
      buffer = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Escaped punctuation
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~|]/.test(text[i + 1])) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }

    // Inline code span (`...` or ``...``)
    if (ch === '`') {
      let tickCount = 1;
      while (text[i + tickCount] === '`') tickCount++;
      const fence = '`'.repeat(tickCount);
      const closeIdx = text.indexOf(fence, i + tickCount);
      if (closeIdx !== -1) {
        flushBuffer();
        let codeVal = text.slice(i + tickCount, closeIdx);
        if (codeVal.length >= 2 && codeVal.startsWith(' ') && codeVal.endsWith(' ')) {
          codeVal = codeVal.slice(1, -1);
        }
        tokens.push({ type: 'code', value: codeVal });
        i = closeIdx + tickCount;
        continue;
      }
    }

    // Markdown link [label](href) with balanced parentheses inside href
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        let depthParen = 1;
        let p = closeBracket + 2;
        while (p < text.length && depthParen > 0) {
          if (text[p] === '\\') {
            p += 2;
            continue;
          }
          if (text[p] === '(') depthParen += 1;
          else if (text[p] === ')') depthParen -= 1;
          p += 1;
        }
        if (depthParen === 0) {
          const closeParen = p - 1;
          const rawLabel = text.slice(i + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen).trim();
          flushBuffer();
          const parsedLabel = parseInlineTokens(rawLabel, depth + 1);
          if (isSafeMarkdownUrl(rawHref)) {
            tokens.push({
              type: 'link',
              label: parsedLabel,
              href: rawHref,
            });
          } else {
            tokens.push(...parsedLabel);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold + Italic (*** or ___)
    if (text.startsWith('***', i) || text.startsWith('___', i)) {
      const delim = text.slice(i, i + 3);
      const closeIdx = findClosingDelimiter(text, i + 3, delim);
      if (closeIdx !== -1) {
        flushBuffer();
        tokens.push({
          type: 'strong',
          children: [
            {
              type: 'em',
              children: parseInlineTokens(text.slice(i + 3, closeIdx), depth + 1),
            },
          ],
        });
        i = closeIdx + 3;
        continue;
      }
    }

    // Bold (** or __)
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      const delim = text.slice(i, i + 2);
      const closeIdx = findClosingDelimiter(text, i + 2, delim);
      if (closeIdx !== -1) {
        flushBuffer();
        tokens.push({
          type: 'strong',
          children: parseInlineTokens(text.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough (~~)
    if (text.startsWith('~~', i)) {
      const closeIdx = findClosingDelimiter(text, i + 2, '~~');
      if (closeIdx !== -1) {
        flushBuffer();
        tokens.push({
          type: 'del',
          children: parseInlineTokens(text.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic (* or _ with underscore word-boundary guard)
    if (ch === '*' || ch === '_') {
      const prev = i > 0 ? text[i - 1] : '';
      const next = i + 1 < text.length ? text[i + 1] : '';
      const canOpenUnderscore =
        ch !== '_' || ((!prev || !/[A-Za-z0-9]/.test(prev)) && Boolean(next && next !== ' '));
      const canOpenAsterisk = ch !== '*' || Boolean(next && next !== ' ');

      if (canOpenUnderscore && canOpenAsterisk) {
        const closeIdx = findClosingDelimiter(text, i + 1, ch);
        if (closeIdx !== -1) {
          flushBuffer();
          tokens.push({
            type: 'em',
            children: parseInlineTokens(text.slice(i + 1, closeIdx), depth + 1),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    buffer += ch;
    i += 1;
  }

  flushBuffer();
  return tokens;
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_RE = /^```([A-Za-z0-9_+-]*)\s*$/;
const HR_RE = /^(\s*[-*_]\s*){3,}$/;
const BLOCKQUOTE_RE = /^>\s?(.*)$/;
const LIST_ITEM_RE = /^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/;
const TASK_PREFIX_RE = /^\[( |x|X)\]\s+(.*)$/;
const TABLE_SEP_RE = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableAlignments(sepLine: string): TableAlign[] {
  return splitTableRow(sepLine).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

function isTableStart(lines: string[], idx: number): boolean {
  if (idx + 1 >= lines.length) return false;
  const header = lines[idx];
  const sep = lines[idx + 1];
  if (!header.includes('|')) return false;
  if (!TABLE_SEP_RE.test(sep.trim())) return false;
  const headerCells = splitTableRow(header);
  const sepCells = splitTableRow(sep);
  return headerCells.length >= 2 && headerCells.length === sepCells.length;
}

function stripIndent(line: string, indentLen: number): string {
  let removed = 0;
  while (removed < indentLen && removed < line.length && line[removed] === ' ') {
    removed += 1;
  }
  return line.slice(removed);
}

function parseListBlock(
  lines: string[],
  startIdx: number,
  depth: number,
): { block: MarkdownBlock; nextIdx: number } {
  const firstMatch = LIST_ITEM_RE.exec(lines[startIdx])!;
  const baseIndent = firstMatch[1].length;
  const ordered = Boolean(firstMatch[3]);
  const startNum = firstMatch[3] ? Number(firstMatch[3]) : 1;
  const items: ListItem[] = [];

  let i = startIdx;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // Single blank line inside list ends list if next non-blank is not a list continuation
      const next = lines[i + 1];
      const nextMatch = next ? LIST_ITEM_RE.exec(next) : null;
      if (
        nextMatch &&
        nextMatch[1].length === baseIndent &&
        Boolean(nextMatch[3]) === ordered
      ) {
        i += 1;
        continue;
      }
      break;
    }

    const itemMatch = LIST_ITEM_RE.exec(line);
    if (
      !itemMatch ||
      itemMatch[1].length !== baseIndent ||
      Boolean(itemMatch[3]) !== ordered
    ) {
      break;
    }

    let rawText = itemMatch[4];
    let checked: boolean | undefined;
    const taskMatch = TASK_PREFIX_RE.exec(rawText);
    if (taskMatch) {
      checked = taskMatch[1].toLowerCase() === 'x';
      rawText = taskMatch[2];
    }

    i += 1;
    const extraLines: string[] = [];
    const nestedLines: string[] = [];

    while (i < lines.length) {
      const subLine = lines[i];
      if (!subLine.trim()) break;
      const subMatch = LIST_ITEM_RE.exec(subLine);
      if (subMatch) {
        if (subMatch[1].length > baseIndent) {
          nestedLines.push(stripIndent(subLine, baseIndent + 2));
          i += 1;
          continue;
        }
        break;
      }
      const leadingSpaces = subLine.length - subLine.trimStart().length;
      if (leadingSpaces > baseIndent) {
        if (nestedLines.length > 0) {
          nestedLines.push(stripIndent(subLine, baseIndent + 2));
        } else {
          extraLines.push(subLine.trim());
        }
        i += 1;
        continue;
      }
      break;
    }

    const fullText = [rawText, ...extraLines].join('\n');
    const children =
      nestedLines.length > 0 && depth < MAX_INLINE_DEPTH
        ? parseMarkdownBlocks(nestedLines.join('\n'), depth + 1)
        : [];

    items.push({
      content: parseInlineTokens(fullText),
      ...(checked !== undefined ? { checked } : {}),
      children,
    });
  }

  return {
    block: {
      type: 'list',
      ordered,
      start: startNum,
      items,
    },
    nextIdx: i,
  };
}

/**
 * Parses Markdown text into a structured block AST for safe React rendering.
 */
export function parseMarkdownBlocks(source: string, depth = 0): MarkdownBlock[] {
  if (!source) return [];
  const normalized = source.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced code block
    const fenceMatch = FENCE_RE.exec(trimmed);
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? '';
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i += 1;
      }
      blocks.push({
        type: 'code',
        lang,
        value: codeLines.join('\n'),
      });
      continue;
    }

    // 2. ATX Heading
    const headingMatch = HEADING_RE.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({
        type: 'heading',
        level,
        children: parseInlineTokens(headingMatch[2]),
      });
      i += 1;
      continue;
    }

    // 3. GFM Table
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(lines[i]).map((cell) =>
        parseInlineTokens(cell),
      );
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const rows: InlineToken[][][] = [];
      while (i < lines.length) {
        const rowLine = lines[i];
        if (!rowLine.trim() || !rowLine.includes('|')) break;
        if (FENCE_RE.test(rowLine.trim()) || HEADING_RE.test(rowLine.trim())) break;
        const cells = splitTableRow(rowLine);
        while (cells.length < headers.length) cells.push('');
        rows.push(
          cells.slice(0, headers.length).map((cell) => parseInlineTokens(cell)),
        );
        i += 1;
      }
      blocks.push({
        type: 'table',
        headers,
        alignments,
        rows,
      });
      continue;
    }

    // 4. List block (checked before HR so `- item` isn't confused)
    if (LIST_ITEM_RE.test(line)) {
      const { block, nextIdx } = parseListBlock(lines, i, depth);
      blocks.push(block);
      i = nextIdx;
      continue;
    }

    // 5. Horizontal rule
    if (HR_RE.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // 6. Blockquote
    if (BLOCKQUOTE_RE.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const qm = BLOCKQUOTE_RE.exec(lines[i].trimStart());
        if (!qm) break;
        quoteLines.push(qm[1]);
        i += 1;
      }
      blocks.push({
        type: 'blockquote',
        children:
          depth < MAX_INLINE_DEPTH
            ? parseMarkdownBlocks(quoteLines.join('\n'), depth + 1)
            : [],
      });
      continue;
    }

    // 7. Paragraph (collect until blank line or next block opener)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (
        paraLines.length > 0 &&
        (FENCE_RE.test(curTrim) ||
          HEADING_RE.test(curTrim) ||
          HR_RE.test(curTrim) ||
          BLOCKQUOTE_RE.test(curTrim) ||
          LIST_ITEM_RE.test(cur) ||
          isTableStart(lines, i))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }

    blocks.push({
      type: 'paragraph',
      children: parseInlineTokens(paraLines.join('\n')),
    });
  }

  return blocks;
}
