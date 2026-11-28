import { describe, expect, it } from 'vitest';
import {
  stripElementNativeTooltip,
  type TooltipTargetElement,
} from './suppressNativeTooltips';

function makeFakeElement(
  initialAttrs: Record<string, string> = {},
  options: {
    tagName?: string;
    insideSvg?: boolean;
    svgTitles?: TooltipTargetElement[];
  } = {},
): TooltipTargetElement & { attrs: Map<string, string>; removed: boolean } {
  const attrs = new Map(Object.entries(initialAttrs));
  const svgTitles = options.svgTitles ?? [];
  const el = {
    tagName: options.tagName ?? 'div',
    attrs,
    removed: false,
    hasAttribute(name: string) {
      return attrs.has(name);
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    removeAttribute(name: string) {
      attrs.delete(name);
    },
    closest(selector: string) {
      if (selector === 'svg' && options.insideSvg) return el;
      return null;
    },
    querySelectorAll(selector: string) {
      return selector === 'title' ? svgTitles : [];
    },
    remove() {
      el.removed = true;
    },
  };
  return el;
}

describe('stripElementNativeTooltip', () => {
  it('removes title and copies non-empty text to aria-label when absent', () => {
    const el = makeFakeElement({ title: '  Upcoming opponent  ' });
    stripElementNativeTooltip(el);

    expect(el.hasAttribute('title')).toBe(false);
    expect(el.getAttribute('aria-label')).toBe('Upcoming opponent');
  });

  it('removes title while preserving an existing aria-label', () => {
    const el = makeFakeElement({
      title: 'Native hint',
      'aria-label': 'Accessible label',
    });
    stripElementNativeTooltip(el);

    expect(el.hasAttribute('title')).toBe(false);
    expect(el.getAttribute('aria-label')).toBe('Accessible label');
  });

  it('removes empty or whitespace-only title without creating aria-label', () => {
    const el = makeFakeElement({ title: '   ' });
    stripElementNativeTooltip(el);

    expect(el.hasAttribute('title')).toBe(false);
    expect(el.hasAttribute('aria-label')).toBe(false);
  });

  it('removes descendant SVG <title> elements inside SVGs', () => {
    const svgTitle = makeFakeElement({}, { tagName: 'title' });
    const svg = makeFakeElement({}, { tagName: 'svg', svgTitles: [svgTitle] });
    stripElementNativeTooltip(svg);

    expect(svgTitle.removed).toBe(true);
  });
});
