/**
 * Minimal element interface required to inspect and strip native HTML/SVG tooltips.
 * Allows unit testing without a full DOM environment.
 */
export interface TooltipTargetElement {
  tagName?: string;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  querySelectorAll?(selector: string): ArrayLike<TooltipTargetElement>;
  closest?(selector: string): TooltipTargetElement | null;
  remove?(): void;
}

/**
 * Strips native `title` tooltips from an element while preserving accessibility
 * by migrating non-empty titles into `aria-label` when absent. Also removes
 * descendant or self `<title>` elements inside SVGs.
 */
export function stripElementNativeTooltip(el: TooltipTargetElement): void {
  if (el.hasAttribute('title')) {
    const raw = el.getAttribute('title');
    const trimmed = raw ? raw.trim() : '';
    if (trimmed && !el.hasAttribute('aria-label')) {
      el.setAttribute('aria-label', trimmed);
    }
    el.removeAttribute('title');
  }

  const tag = el.tagName?.toLowerCase();
  const isSvgOrInsideSvg = tag === 'svg' || Boolean(el.closest?.('svg'));
  if (isSvgOrInsideSvg && el.querySelectorAll) {
    const svgTitles = el.querySelectorAll('title');
    for (let i = svgTitles.length - 1; i >= 0; i--) {
      svgTitles[i]?.remove?.();
    }
  }
}

/**
 * Installs a defense-in-depth blocker on `document.body` that prevents the
 * browser/OS from rendering native `title` tooltips anywhere in the app.
 */
export function installNativeTooltipBlocker(
  doc: Document | undefined = typeof document !== 'undefined'
    ? document
    : undefined,
): () => void {
  if (!doc || !doc.body) return () => {};

  const body = doc.body;

  const sweepRoot = (root: Element) => {
    stripElementNativeTooltip(root);
    const titled = root.querySelectorAll('[title]');
    for (let i = 0; i < titled.length; i++) {
      stripElementNativeTooltip(titled[i]);
    }
    const svgTitles = root.querySelectorAll('svg title');
    for (let i = svgTitles.length - 1; i >= 0; i--) {
      svgTitles[i].remove();
    }
  };

  sweepRoot(body);

  const handleOver = (event: Event) => {
    let cur = event.target as Node | null;
    while (cur && cur !== body) {
      if (cur.nodeType === 1) {
        stripElementNativeTooltip(cur as Element);
      }
      cur = cur.parentNode;
    }
  };

  body.addEventListener('mouseover', handleOver, true);
  body.addEventListener('pointerover', handleOver, true);

  let observer: MutationObserver | null = null;
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes' && m.target.nodeType === 1) {
          stripElementNativeTooltip(m.target as Element);
        } else if (m.type === 'childList') {
          for (let i = 0; i < m.addedNodes.length; i++) {
            const node = m.addedNodes[i];
            if (node.nodeType === 1) {
              const el = node as Element;
              if (el.tagName.toLowerCase() === 'title' && el.closest('svg')) {
                el.remove();
              } else {
                sweepRoot(el);
              }
            }
          }
        }
      }
    });

    observer.observe(body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['title'],
    });
  }

  return () => {
    body.removeEventListener('mouseover', handleOver, true);
    body.removeEventListener('pointerover', handleOver, true);
    observer?.disconnect();
  };
}
