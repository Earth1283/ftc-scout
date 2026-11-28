import React from 'react';
import { CheckSquare, Square } from '@phosphor-icons/react';
import {
  parseMarkdownBlocks,
  type InlineToken,
  type MarkdownBlock,
  type TableAlign,
} from '../core/markdown';

interface MarkdownRendererProps {
  content: string;
  size?: 'xs' | 'sm';
  validTeamSet?: Set<number>;
  onSelectTeam?: (teamNumber: number) => void;
  className?: string;
}

const ALIGN_CLASS: Record<Exclude<TableAlign, null>, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  size = 'sm',
  validTeamSet,
  onSelectTeam,
  className = '',
}) => {
  const blocks = React.useMemo(() => parseMarkdownBlocks(content), [content]);

  const isXs = size === 'xs';
  const baseTextClass = isXs ? 'text-xs' : 'text-sm';

  const renderInlines = (
    tokens: InlineToken[],
    keyPrefix: string,
  ): React.ReactNode =>
    tokens.map((tok, idx) => {
      const k = `${keyPrefix}-${idx}`;
      switch (tok.type) {
        case 'text':
          return <React.Fragment key={k}>{tok.value}</React.Fragment>;
        case 'br':
          return <br key={k} />;
        case 'code':
          return (
            <code
              key={k}
              className="px-1 py-0.5 rounded-[4px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] font-mono-num text-[0.9em] text-[var(--accent-orange)]"
            >
              {tok.value}
            </code>
          );
        case 'strong':
          return (
            <strong key={k} className="font-semibold text-[var(--text-primary)]">
              {renderInlines(tok.children, k)}
            </strong>
          );
        case 'em':
          return (
            <em key={k} className="italic text-[var(--text-primary)]">
              {renderInlines(tok.children, k)}
            </em>
          );
        case 'del':
          return (
            <del key={k} className="line-through text-[var(--text-muted)]">
              {renderInlines(tok.children, k)}
            </del>
          );
        case 'link':
          return (
            <a
              key={k}
              href={tok.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--accent-orange)] underline underline-offset-2 hover:brightness-110 break-words"
            >
              {renderInlines(tok.label, k)}
            </a>
          );
        case 'team': {
          const isClickable =
            Boolean(onSelectTeam) &&
            (!validTeamSet || validTeamSet.has(tok.teamNumber));
          if (isClickable && onSelectTeam) {
            return (
              <button
                key={k}
                type="button"
                onClick={() => onSelectTeam(tok.teamNumber)}
                className="inline-flex items-center px-1.5 py-0.5 mx-0.5 font-mono-num text-[0.9em] font-semibold rounded-[4px] bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border border-[var(--accent-orange-border)] hover:bg-[var(--accent-orange)] hover:text-white transition-colors align-baseline"
              >
                {tok.raw}
              </button>
            );
          }
          return (
            <span
              key={k}
              className="font-mono-num font-semibold text-[var(--text-primary)]"
            >
              {tok.raw}
            </span>
          );
        }
      }
    });

  const renderHeading = (
    level: 1 | 2 | 3 | 4 | 5 | 6,
    children: InlineToken[],
    key: string,
  ) => {
    const sizeStyles: Record<number, string> = isXs
      ? {
          1: 'text-sm font-display font-bold pb-1 border-b border-[var(--border-hairline)] mt-2.5 first:mt-0',
          2: 'text-[13px] font-display font-bold pb-1 border-b border-[var(--border-hairline)] mt-2.5 first:mt-0',
          3: 'text-xs font-display font-bold text-[var(--accent-orange)] mt-2 first:mt-0',
          4: 'text-xs font-semibold mt-1.5 first:mt-0',
          5: 'text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)] mt-1.5 first:mt-0',
          6: 'text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mt-1.5 first:mt-0',
        }
      : {
          1: 'text-base font-display font-bold pb-1 border-b border-[var(--border-hairline)] mt-3 first:mt-0',
          2: 'text-[15px] font-display font-bold pb-1 border-b border-[var(--border-hairline)] mt-3 first:mt-0',
          3: 'text-sm font-display font-bold text-[var(--accent-orange)] mt-2.5 first:mt-0',
          4: 'text-sm font-semibold mt-2 first:mt-0',
          5: 'text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)] mt-2 first:mt-0',
          6: 'text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mt-2 first:mt-0',
        };

    const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
    return (
      <Tag key={key} className={`${sizeStyles[level]} text-[var(--text-primary)]`}>
        {renderInlines(children, key)}
      </Tag>
    );
  };

  const renderBlocks = (
    blockList: MarkdownBlock[],
    keyPrefix: string,
  ): React.ReactNode =>
    blockList.map((block, idx) => {
      const k = `${keyPrefix}-${idx}`;
      switch (block.type) {
        case 'heading':
          return renderHeading(block.level, block.children, k);

        case 'paragraph':
          return (
            <p key={k} className="leading-relaxed text-[var(--text-primary)]">
              {renderInlines(block.children, k)}
            </p>
          );

        case 'hr':
          return (
            <hr
              key={k}
              className="border-0 border-t border-[var(--border-hairline)] my-2"
            />
          );

        case 'code':
          return (
            <div
              key={k}
              className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden"
            >
              {block.lang && (
                <div className="px-2.5 py-1 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[10px] font-mono-num uppercase text-[var(--text-muted)]">
                  {block.lang}
                </div>
              )}
              <pre className="overflow-x-auto p-2.5 text-[11px] font-mono-num text-[var(--text-primary)] leading-relaxed m-0">
                <code>{block.value}</code>
              </pre>
            </div>
          );

        case 'blockquote':
          return (
            <blockquote
              key={k}
              className="border-l-2 border-[var(--accent-orange)] bg-[var(--bg-surface)]/70 px-3 py-1.5 rounded-r-[4px] text-[var(--text-secondary)] space-y-1.5"
            >
              {renderBlocks(block.children, k)}
            </blockquote>
          );

        case 'list': {
          const isTaskList = block.items.some((it) => it.checked !== undefined);
          const listClass = isTaskList
            ? 'list-none pl-1 space-y-1.5'
            : block.ordered
              ? 'list-decimal pl-5 space-y-1 marker:font-mono-num marker:text-[var(--accent-orange)]'
              : 'list-disc pl-4 space-y-1 marker:text-[var(--accent-orange)]';

          const items = block.items.map((item, itemIdx) => {
            const ik = `${k}-li-${itemIdx}`;
            return (
              <li key={ik} className="leading-relaxed text-[var(--text-primary)]">
                {item.checked !== undefined ? (
                  <div className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 shrink-0 ${
                        item.checked
                          ? 'text-[var(--ok-ink)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {item.checked ? (
                        <CheckSquare size={14} weight="fill" />
                      ) : (
                        <Square size={14} weight="bold" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div>{renderInlines(item.content, ik)}</div>
                      {item.children.length > 0 && renderBlocks(item.children, ik)}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div>{renderInlines(item.content, ik)}</div>
                    {item.children.length > 0 && renderBlocks(item.children, ik)}
                  </div>
                )}
              </li>
            );
          });

          if (block.ordered && !isTaskList) {
            return (
              <ol key={k} start={block.start} className={listClass}>
                {items}
              </ol>
            );
          }
          return (
            <ul key={k} className={listClass}>
              {items}
            </ul>
          );
        }

        case 'table':
          return (
            <div
              key={k}
              className="overflow-x-auto border border-[var(--border-hairline)] rounded-[6px] bg-[var(--bg-surface)]"
            >
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[var(--text-secondary)] font-mono-num">
                    {block.headers.map((cell, ci) => {
                      const align = block.alignments[ci];
                      const alignClass = align ? ALIGN_CLASS[align] : 'text-left';
                      return (
                        <th
                          key={`${k}-h-${ci}`}
                          className={`py-1.5 px-2.5 font-semibold whitespace-nowrap ${alignClass}`}
                        >
                          {renderInlines(cell, `${k}-h-${ci}`)}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, ri) => (
                    <tr
                      key={`${k}-r-${ri}`}
                      className="border-b border-[var(--border-hairline)] last:border-b-0"
                    >
                      {row.map((cell, ci) => {
                        const align = block.alignments[ci];
                        const alignClass = align ? ALIGN_CLASS[align] : 'text-left';
                        return (
                          <td
                            key={`${k}-r-${ri}-c-${ci}`}
                            className={`py-1.5 px-2.5 text-[var(--text-primary)] ${alignClass}`}
                          >
                            {renderInlines(cell, `${k}-r-${ri}-c-${ci}`)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
      }
    });

  return (
    <div className={`${baseTextClass} space-y-2.5 ${className}`.trim()}>
      {renderBlocks(blocks, 'md')}
    </div>
  );
};
