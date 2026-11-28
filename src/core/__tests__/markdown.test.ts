import { describe, expect, it } from 'vitest';
import {
  isSafeMarkdownUrl,
  parseInlineTokens,
  parseMarkdownBlocks,
} from '../markdown';

describe('isSafeMarkdownUrl', () => {
  it('allows http, https, and mailto URLs', () => {
    expect(isSafeMarkdownUrl('https://ftcscout.org/teams/11115')).toBe(true);
    expect(isSafeMarkdownUrl('HTTP://example.com')).toBe(true);
    expect(isSafeMarkdownUrl('mailto:scout@team.org')).toBe(true);
  });

  it('blocks javascript, data, vbscript, and empty URLs', () => {
    expect(isSafeMarkdownUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeMarkdownUrl('  JaVaScRiPt:alert(1)')).toBe(false);
    expect(isSafeMarkdownUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeMarkdownUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeMarkdownUrl('')).toBe(false);
  });
});

describe('parseInlineTokens', () => {
  it('parses bold, italic, strikethrough, inline code, and #team citations', () => {
    const tokens = parseInlineTokens(
      '**#11115** is _strong_ with ~~old~~ and `#99999` literal',
    );
    expect(tokens).toEqual([
      {
        type: 'strong',
        children: [{ type: 'team', teamNumber: 11115, raw: '#11115' }],
      },
      { type: 'text', value: ' is ' },
      { type: 'em', children: [{ type: 'text', value: 'strong' }] },
      { type: 'text', value: ' with ' },
      { type: 'del', children: [{ type: 'text', value: 'old' }] },
      { type: 'text', value: ' and ' },
      { type: 'code', value: '#99999' },
      { type: 'text', value: ' literal' },
    ]);
  });

  it('does not italicize snake_case identifiers', () => {
    const tokens = parseInlineTokens('field_median_opr and teleop_avg');
    expect(tokens).toEqual([
      { type: 'text', value: 'field_median_opr and teleop_avg' },
    ]);
  });

  it('strips unsafe link targets while preserving safe links', () => {
    const safe = parseInlineTokens('[FTCScout](https://ftcscout.org)');
    expect(safe).toEqual([
      {
        type: 'link',
        label: [{ type: 'text', value: 'FTCScout' }],
        href: 'https://ftcscout.org',
      },
    ]);

    const unsafe = parseInlineTokens('[Click](javascript:alert(1))');
    expect(unsafe).toEqual([{ type: 'text', value: 'Click' }]);
  });
});

describe('parseMarkdownBlocks', () => {
  it('parses headings, paragraphs, hr, and blockquotes', () => {
    const blocks = parseMarkdownBlocks(
      [
        '# Alliance Strategy',
        '',
        'Prioritize #11115 for Hive Tips.',
        '',
        '---',
        '',
        '> Watch #25884 autonomous lane.',
      ].join('\n'),
    );

    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'hr',
      'blockquote',
    ]);

    expect(blocks[0]).toMatchObject({ type: 'heading', level: 1 });
    const quote = blocks[3];
    expect(quote.type).toBe('blockquote');
    if (quote.type === 'blockquote') {
      expect(quote.children[0].type).toBe('paragraph');
    }
  });

  it('parses ordered, unordered, task, and nested lists', () => {
    const blocks = parseMarkdownBlocks(
      [
        '- [x] Confirm #11115 Hive Tips',
        '- [ ] Check #25884 drivetrain',
        '  1. Inspect swerve modules',
        '  2. Verify battery straps',
      ].join('\n'),
    );

    expect(blocks).toHaveLength(1);
    const list = blocks[0];
    expect(list.type).toBe('list');
    if (list.type === 'list') {
      expect(list.ordered).toBe(false);
      expect(list.items).toHaveLength(2);
      expect(list.items[0].checked).toBe(true);
      expect(list.items[1].checked).toBe(false);
      expect(list.items[1].children).toHaveLength(1);
      expect(list.items[1].children[0]).toMatchObject({
        type: 'list',
        ordered: true,
        start: 1,
      });
    }
  });

  it('parses GFM tables with column alignments and inline team citations', () => {
    const blocks = parseMarkdownBlocks(
      [
        '| Team | OPR | Role |',
        '| :--- | :---: | ---: |',
        '| **#11115** | 142.5 | Scorer |',
        '| #25884 | 98.0 | Support |',
      ].join('\n'),
    );

    expect(blocks).toHaveLength(1);
    const tbl = blocks[0];
    expect(tbl.type).toBe('table');
    if (tbl.type === 'table') {
      expect(tbl.alignments).toEqual(['left', 'center', 'right']);
      expect(tbl.rows).toHaveLength(2);
      expect(tbl.rows[0][0]).toEqual([
        {
          type: 'strong',
          children: [{ type: 'team', teamNumber: 11115, raw: '#11115' }],
        },
      ]);
    }
  });

  it('parses closed and unclosed fenced code blocks literally', () => {
    const blocks = parseMarkdownBlocks(
      ['```json', '{"opr": 142, "team": "#11115"}', '```', '', '```', 'open'].join(
        '\n',
      ),
    );
    expect(blocks).toEqual([
      {
        type: 'code',
        lang: 'json',
        value: '{"opr": 142, "team": "#11115"}',
      },
      {
        type: 'code',
        lang: '',
        value: 'open',
      },
    ]);
  });
});
