/*
 * EdgeHTML -> Chromium Compatibility Shim for Microsoft Edge Legacy BookViewer
 *
 * Keeps the original 570KB `bookviewer.js` untouched and surgically adapts ONLY
 * the EdgeHTML-exclusive APIs:
 *   1. CSS Regions (`msFlowInto`, `msFlowFrom`, `msGetRegionContent`, `msRegionOverflow`)
 *      -> Native CSS Multi-Column pagination inside live chapter iframes
 *   2. `MSManipulationEvent` / `#bookViewport` scroll-snap viewport
 *   3. `MSGesture` -> Standard Pointer Events swipe gesture support
 *   4. Cross-iframe event coordinate translation & `screen.systemYDPI`
 *   5. Optional manual 1-page / 2-page layout mode override
 */
(function (global) {
  'use strict';

  const BV = global.BookViewer;
  if (!BV) {
    console.error('[EdgeCompat] BookViewer namespace not found.');
    return;
  }

  // ---------------------------------------------------------------------------
  // 1. Global EdgeHTML environment polyfills
  // ---------------------------------------------------------------------------
  if (!global.MSManipulationEvent) {
    global.MSManipulationEvent = {
      MS_MANIPULATION_STATE_STOPPED: 0,
      MS_MANIPULATION_STATE_ACTIVE: 1,
      MS_MANIPULATION_STATE_INERTIA: 2,
      MS_MANIPULATION_STATE_PRESPAN: 3,
      MS_MANIPULATION_STATE_DRAGGING: 4,
    };
  }

  try {
    if (typeof global.screen.systemXDPI === 'undefined') {
      Object.defineProperty(global.screen, 'systemXDPI', { value: 96, configurable: true });
    }
    if (typeof global.screen.systemYDPI === 'undefined') {
      Object.defineProperty(global.screen, 'systemYDPI', { value: 96, configurable: true });
    }
  } catch (_) {}

  // Track all active ReflowableDocumentPageProvider instances and the active viewer
  const activeProviders = new Set();
  let activeContentViewer = null;
  let layoutEpoch = 1;
  let pageLayoutOverride = 'auto'; // 'auto' | '1' | '2'

  // ---------------------------------------------------------------------------
  // 2. Viewport Geometry Helper (computes exact single-page colW, pageH, gap)
  // ---------------------------------------------------------------------------
  function computePageMetrics() {
    const viewport = document.getElementById('bookViewport');
    const isTwoPages = document.body.classList.contains('display-2pages');
    const isMobile = document.documentElement.classList.contains('msbooks-mobile');

    let vw = viewport ? viewport.clientWidth : Math.floor(window.innerWidth * 0.9);
    let vh = viewport ? viewport.clientHeight : window.innerHeight;
    if (vw < 200) vw = Math.max(320, Math.floor(window.innerWidth * 0.9));
    if (vh < 200) vh = Math.max(240, window.innerHeight);

    const wrapperW = isTwoPages ? vw / 2 : vw;

    // Measure actual .content-page margins from CSS rules
    let topPad = isMobile ? 48 : 64;
    let bottomPad = isMobile ? 48 : 100;
    let leftPad = isMobile ? 42 : wrapperW * 0.1;
    let rightPad = isMobile ? 38 : wrapperW * 0.1;

    const sampleContent = viewport ? viewport.querySelector('.content-page') : null;
    if (sampleContent) {
      const cs = window.getComputedStyle(sampleContent);
      const t = parseFloat(cs.top);
      const b = parseFloat(cs.bottom);
      const l = parseFloat(cs.left);
      const r = parseFloat(cs.right);
      if (!isNaN(t)) topPad = t;
      if (!isNaN(b)) bottomPad = b;
      if (!isNaN(l)) leftPad = l;
      if (!isNaN(r)) rightPad = r;
    }

    const colW = Math.max(160, Math.floor(wrapperW - leftPad - rightPad));
    const pageH = Math.max(160, Math.floor(vh - topPad - bottomPad));
    // In 2-page mode, exact gutter between left .content-page right edge and right .content-page left edge
    // is rightPad + leftPad = wrapperW - colW, so stride = colW + gap === wrapperW!
    const gap = isTwoPages ? Math.max(0, Math.round(wrapperW - colW)) : 40;
    const stride = colW + gap;

    return { vw, vh, wrapperW, colW, pageH, gap, stride, isTwoPages, leftPad, rightPad, topPad, bottomPad };
  }

  // ---------------------------------------------------------------------------
  // 3. CSS Multi-Column Injection & Page Counting inside Chapter Iframe
  // ---------------------------------------------------------------------------
  const PAGINATION_STYLE_ID = 'msbooks-chromium-pagination';

  function applyMultiColumnStyles(iframe, metrics) {
    if (!iframe) return;
    let doc;
    try {
      doc = iframe.contentDocument;
    } catch (_) {
      return;
    }
    if (!doc || !doc.head || !doc.body) return;

    const { colW, pageH, gap } = metrics;
    let styleEl = doc.getElementById(PAGINATION_STYLE_ID);
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = PAGINATION_STYLE_ID;
      doc.head.appendChild(styleEl);
    }

    styleEl.textContent = `
      html {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        height: ${pageH}px !important;
        overflow: hidden !important;
        box-sizing: border-box !important;
        writing-mode: horizontal-tb !important;
        -webkit-writing-mode: horizontal-tb !important;
        -epub-writing-mode: horizontal-tb !important;
        hyphens: auto;
        -webkit-hyphens: auto;
        --msbooks-page-width: ${colW}px;
        --msbooks-page-height: ${pageH}px;
      }
      html *, html *::before, html *::after {
        box-sizing: border-box;
      }
      body {
        display: block !important;
        position: relative !important;
        writing-mode: horizontal-tb !important;
        -webkit-writing-mode: horizontal-tb !important;
        -epub-writing-mode: horizontal-tb !important;
        margin-top: 0 !important;
        margin-right: 0 !important;
        margin-bottom: 0 !important;
        padding: 0 !important;
        width: ${colW}px !important;
        height: ${pageH}px !important;
        min-height: ${pageH}px !important;
        max-height: ${pageH}px !important;
        column-width: ${colW}px !important;
        column-gap: ${gap}px !important;
        column-fill: auto !important;
        -webkit-column-width: ${colW}px !important;
        -webkit-column-gap: ${gap}px !important;
        -webkit-column-fill: auto !important;
        overflow: visible !important;
        orphans: 2;
        widows: 2;
      }
      body * {
        writing-mode: horizontal-tb !important;
        -webkit-writing-mode: horizontal-tb !important;
        -epub-writing-mode: horizontal-tb !important;
      }
      body [style*="position: fixed"], body [style*="position:fixed"] {
        position: relative !important;
      }
      .msbooks-break-new-page {
        break-before: column !important;
        -webkit-column-break-before: always !important;
      }
      img, svg, video, figure {
        max-width: ${colW - 4}px !important;
        max-height: ${Math.floor(pageH * 0.92)}px !important;
        height: auto;
        break-inside: avoid;
        page-break-inside: avoid;
      }
      table {
        max-width: ${colW - 4}px !important;
        break-inside: avoid;
      }
      pre, code {
        white-space: pre-wrap;
        word-break: break-word;
      }
      html::-webkit-scrollbar, body::-webkit-scrollbar {
        display: none !important;
      }
      /* Standard user-select for Chromium */
      :root {
        user-select: text !important;
        -webkit-user-select: text !important;
      }
    `;

    // Neutralize stylesheet-defined `position: fixed` on top-level chapter wrappers
    // so full-page covers/overlays cannot stay pinned over subsequent pages.
    try {
      const win = doc.defaultView;
      if (win && doc.body) {
        const children = doc.body.children;
        for (let i = 0; i < children.length; i++) {
          const el = children[i];
          if (win.getComputedStyle(el).position === 'fixed') {
            el.style.setProperty('position', 'relative', 'important');
          }
        }
      }
    } catch (_) {}
  }

  function isRtlDoc(doc) {
    try {
      const dir = doc.defaultView.getComputedStyle(doc.documentElement).direction;
      if (dir === 'rtl') return true;
      if (doc.body && doc.defaultView.getComputedStyle(doc.body).direction === 'rtl') return true;
      return false;
    } catch (_) {
      return false;
    }
  }

  function measureTotalPages(iframe, metrics) {
    if (!iframe) return 1;
    let doc;
    try {
      doc = iframe.contentDocument;
    } catch (_) {
      return 1;
    }
    if (!doc || !doc.body) return 1;

    // Force layout flush
    const sw = doc.body.scrollWidth;
    const { colW, gap, stride } = metrics;
    if (!sw || sw <= colW + 4) return 1;

    // Exact multi-column count: sw = N * colW + (N - 1) * gap = N * stride - gap
    let count = Math.max(1, Math.round((sw + gap) / stride));

    // Guard against trailing blank column caused by collapsed margins: verify last column has content
    if (count > 1) {
      const lastColStart = (count - 1) * stride - 2;
      const bodyRect = doc.body.getBoundingClientRect();
      const rtl = isRtlDoc(doc);
      const range = doc.createRange();
      range.selectNodeContents(doc.body);
      const rects = range.getClientRects();
      let maxExtent = 0;
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (r.width > 0.5 && r.height > 0.5) {
          const extent = rtl ? (bodyRect.right - r.left) : (r.right - bodyRect.left);
          if (extent > maxExtent) maxExtent = extent;
        }
      }
      if (maxExtent > 0 && maxExtent <= lastColStart) {
        count = Math.max(1, Math.ceil((maxExtent + gap - 2) / stride));
      }
    }

    return count;
  }

  // ---------------------------------------------------------------------------
  // 4. Fast Range-Per-Page Finder (replaces EdgeHTML `msGetRegionContent()`)
  // ---------------------------------------------------------------------------
  function collectContentNodes(doc) {
    const nodes = [];
    if (!doc || !doc.body) return nodes;
    const ignoreClass = (BV.DomNavigator && BV.DomNavigator.IgnoreElementClass) || 'range-ignore';
    const walker = doc.createTreeWalker(
      doc.body,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      {
        acceptNode(node) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            const tag = node.tagName ? node.tagName.toUpperCase() : '';
            if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') {
              return NodeFilter.FILTER_REJECT;
            }
            if (node.classList && node.classList.contains(ignoreClass)) {
              return NodeFilter.FILTER_REJECT;
            }
            if (tag === 'IMG' || tag === 'SVG' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'CANVAS' || tag === 'HR') {
              return NodeFilter.FILTER_ACCEPT;
            }
            return NodeFilter.FILTER_SKIP;
          }
          if (node.nodeType === Node.TEXT_NODE) {
            return node.nodeValue && /\S/.test(node.nodeValue)
              ? NodeFilter.FILTER_ACCEPT
              : NodeFilter.FILTER_SKIP;
          }
          return NodeFilter.FILTER_SKIP;
        },
      },
      false
    );

    let n;
    while ((n = walker.nextNode())) {
      nodes.push(n);
    }
    return nodes;
  }

  function getNodePageBounds(doc, node, bodyEdge, stride, rtl) {
    const r = doc.createRange();
    if (node.nodeType === Node.TEXT_NODE) {
      r.selectNodeContents(node);
    } else {
      r.selectNode(node);
    }
    const rects = r.getClientRects();
    let minP = Infinity;
    let maxP = -Infinity;
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i];
      if (rect.width < 0.1 && rect.height < 0.1) continue;
      const pStart = rtl
        ? Math.max(0, Math.floor((bodyEdge - rect.right + 2) / stride))
        : Math.max(0, Math.floor((rect.left - bodyEdge + 2) / stride));
      const pEnd = rtl
        ? Math.max(0, Math.floor((bodyEdge - rect.left - 2) / stride))
        : Math.max(0, Math.floor((rect.right - bodyEdge - 2) / stride));
      if (pStart < minP) minP = pStart;
      if (pEnd > maxP) maxP = pEnd;
    }
    if (minP === Infinity) return null;
    return { minP, maxP };
  }

  function findFirstCharOffsetOnPage(doc, textNode, targetPage, bodyLeft, stride) {
    const len = textNode.nodeValue.length;
    let lo = 0;
    let hi = len - 1;
    let ans = 0;
    const r = doc.createRange();
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      r.setStart(textNode, mid);
      r.setEnd(textNode, Math.min(len, mid + 1));
      const rects = r.getClientRects();
      let p = -1;
      for (let i = 0; i < rects.length; i++) {
        if (rects[i].height > 0.1) {
          p = Math.max(0, Math.floor((rects[i].left - bodyLeft + 2) / stride));
          break;
        }
      }
      if (p === -1) {
        // Whitespace / newline character: advance right
        lo = mid + 1;
      } else if (p >= targetPage) {
        ans = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return ans;
  }

  function findLastCharOffsetOnPage(doc, textNode, targetPage, bodyLeft, stride) {
    const len = textNode.nodeValue.length;
    let lo = 0;
    let hi = len - 1;
    let ans = len;
    const r = doc.createRange();
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      r.setStart(textNode, mid);
      r.setEnd(textNode, Math.min(len, mid + 1));
      const rects = r.getClientRects();
      let p = -1;
      for (let i = 0; i < rects.length; i++) {
        if (rects[i].height > 0.1) {
          p = Math.max(0, Math.floor((rects[i].left - bodyLeft + 2) / stride));
          break;
        }
      }
      if (p === -1) {
        lo = mid + 1;
      } else if (p <= targetPage) {
        ans = mid + 1;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return Math.min(len, ans);
  }

  function computeRangeForPage(provider, pageIdx) {
    const doc = provider.Gi ? provider.Gi.getDocument() : null;
    if (!doc || !doc.body) return null;

    const metrics = provider._metrics || computePageMetrics();
    const stride = metrics.stride;
    const rtl = isRtlDoc(doc);
    const bodyRect = doc.body.getBoundingClientRect();
    const bodyEdge = rtl ? bodyRect.right : bodyRect.left;
    const nodes = collectContentNodes(doc);

    if (nodes.length === 0) {
      const fallback = doc.createRange();
      fallback.setStart(doc.body, 0);
      fallback.setEnd(doc.body, doc.body.childNodes.length);
      return fallback;
    }

    // Binary search for first node with maxP >= pageIdx
    let lo = 0;
    let hi = nodes.length - 1;
    let firstIdx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const b = getNodePageBounds(doc, nodes[mid], bodyEdge, stride, rtl);
      if (!b) {
        let found = false;
        for (let k = mid + 1; k <= hi; k++) {
          const bk = getNodePageBounds(doc, nodes[k], bodyEdge, stride, rtl);
          if (bk) {
            if (bk.maxP >= pageIdx) { firstIdx = k; hi = mid - 1; }
            else { lo = k + 1; }
            found = true;
            break;
          }
        }
        if (!found) hi = mid - 1;
        continue;
      }
      if (b.maxP >= pageIdx) {
        firstIdx = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    if (firstIdx < 0) firstIdx = nodes.length - 1;

    // Binary search for last node with minP <= pageIdx starting from firstIdx
    lo = firstIdx;
    hi = nodes.length - 1;
    let lastIdx = firstIdx;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const b = getNodePageBounds(doc, nodes[mid], bodyEdge, stride, rtl);
      if (!b) {
        let found = false;
        for (let k = mid - 1; k >= lo; k--) {
          const bk = getNodePageBounds(doc, nodes[k], bodyEdge, stride, rtl);
          if (bk) {
            if (bk.minP <= pageIdx) { lastIdx = k; lo = mid + 1; }
            else { hi = k - 1; }
            found = true;
            break;
          }
        }
        if (!found) lo = mid + 1;
        continue;
      }
      if (b.minP <= pageIdx) {
        lastIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    const startNode = nodes[firstIdx];
    const endNode = nodes[lastIdx];
    const range = doc.createRange();

    if (pageIdx === 0) {
      range.setStart(doc.body, 0);
    } else if (startNode.nodeType === Node.TEXT_NODE) {
      const sb = getNodePageBounds(doc, startNode, bodyEdge, stride, rtl);
      const startOff = !rtl && sb && sb.minP < pageIdx
        ? findFirstCharOffsetOnPage(doc, startNode, pageIdx, bodyEdge, stride)
        : 0;
      range.setStart(startNode, startOff);
    } else {
      range.setStartBefore(startNode);
    }

    if (endNode.nodeType === Node.TEXT_NODE) {
      const eb = getNodePageBounds(doc, endNode, bodyEdge, stride, rtl);
      const endOff = !rtl && eb && eb.maxP > pageIdx
        ? findLastCharOffsetOnPage(doc, endNode, pageIdx, bodyEdge, stride)
        : endNode.nodeValue.length;
      range.setEnd(endNode, Math.max(startNode === endNode ? range.startOffset : 0, endOff));
    } else {
      range.setEndAfter(endNode);
    }

    return range;
  }

  // ---------------------------------------------------------------------------
  // 5. Patch ReflowablePage
  // ---------------------------------------------------------------------------
  const origReflowablePageWaitForEvent = BV.ReflowablePage.prototype.waitForEventAsync;

  BV.ReflowablePage.prototype.tryGetRanges = function () {
    const provider = this._provider || (this.Gi && this.Gi.pageProvider && this.Gi.pageProvider());
    if (!provider || typeof provider._getRangeForPage !== 'function') return null;
    const range = provider._getRangeForPage(this.Po);
    if (!range) return null;
    // Return EdgeHTML-compatible RangeList object ({ length, item(i) })
    return {
      length: 1,
      0: range,
      item(idx) {
        return idx === 0 ? range : null;
      },
    };
  };

  const origReflowablePageIsElemInPage = BV.ReflowablePage.prototype.isElementInPage;
  BV.ReflowablePage.prototype.isElementInPage = function (loc) {
    if (loc && this.contentDocument().href() === loc.contentDocumentHref && !loc.elementId) {
      return this.Po === 0;
    }
    return origReflowablePageIsElemInPage.call(this, loc);
  };

  // Add safety timeout for transitionend so PageLiftAnimator can NEVER deadlock
  BV.ReflowablePage.prototype.waitForEventAsync = function (eventName, cancelToken) {
    if (eventName !== 'transitionend' && eventName !== 'animationend') {
      return origReflowablePageWaitForEvent.call(this, eventName, cancelToken);
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, arg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (listener) listener.release();
        if (cancelSub) cancelSub.release();
        fn(arg);
      };
      const listener = BV.DomEvent.autoReleasedAddEventListener(
        this.fo.wrapperElement,
        eventName,
        () => done(resolve),
        true
      );
      const cancelSub = cancelToken
        ? cancelToken.onCancelled().subscribe(() => done(reject, 0))
        : null;
      const timer = setTimeout(() => done(resolve), 420);
    });
  };

  // ---------------------------------------------------------------------------
  // 6. Patch ReflowableDocumentPageProvider (CSS Multi-Column replacement)
  // ---------------------------------------------------------------------------
  const origProviderProto = BV.ReflowableDocumentPageProvider.prototype;

  origProviderProto.initializePagination = function (iframe) {
    this._iframe = iframe;
    this._rangeCache = new Map();
    this._rangeCacheEpoch = -1;
    this.Lo = false;
    activeProviders.add(this);
    this._relayout();
  };

  origProviderProto._relayout = function () {
    if (this.Lo || !this._iframe) return;
    const metrics = computePageMetrics();
    this._metrics = metrics;
    this._rangeCache = new Map();
    this._rangeCacheEpoch = layoutEpoch;

    // Position iframe at exact single-page width when measuring in #contentContainer
    this._iframe.scrolling = 'no';
    this._iframe.classList.add('msbooks-live-iframe');
    this._iframe.style.width = metrics.colW + 'px';
    this._iframe.style.height = metrics.pageH + 'px';

    applyMultiColumnStyles(this._iframe, metrics);

    // Reset body horizontal margins to 0 for clean measurement (beats bookcontent.css)
    try {
      const doc = this._iframe.contentDocument;
      if (doc && doc.body) {
        doc.body.style.setProperty('margin-left', '0px', 'important');
        doc.body.style.setProperty('margin-right', '0px', 'important');
      }
    } catch (_) {}

    const count = measureTotalPages(this._iframe, metrics);
    this._totalPages = count;
    this._syncPageWrappers(count);
  };

  origProviderProto._syncPageWrappers = function (targetCount) {
    const target = Math.max(1, targetCount);
    if (this.Qi.length < target) {
      this.addPages(target - this.Qi.length);
    } else {
      while (this.Qi.length > target) {
        this.removeLastEmptyPage();
      }
    }
  };

  origProviderProto._getRangeForPage = function (pageIdx) {
    if (this._rangeCacheEpoch !== layoutEpoch) {
      this._rangeCache = new Map();
      this._rangeCacheEpoch = layoutEpoch;
    }
    if (this._rangeCache.has(pageIdx)) {
      return this._rangeCache.get(pageIdx);
    }
    const r = computeRangeForPage(this, pageIdx);
    if (r) this._rangeCache.set(pageIdx, r);
    return r;
  };

  origProviderProto.addPages = function (count) {
    const frag = document.createDocumentFragment();
    for (let s = 0; s < count; s++) {
      const contentDiv = document.createElement('div');
      const wrapper = BV.PageWrapper.wrap(contentDiv);
      frag.appendChild(wrapper.wrapperElement);
      const page = new BV.ReflowablePage(this.Qt, wrapper, this.Gi, this.Qi.length, this.Ii);
      page._provider = this;
      const prev = this.Qi[this.Qi.length - 1];
      if (prev) prev.setFollowingPage(page);
      this.Qi.push(page);
    }
    this.de.appendChild(frag);
  };

  origProviderProto.getLastOverflowValue = function () {
    const total = this._totalPages || 1;
    if (this.Qi.length < total) return 'overflow';
    if (this.Qi.length > total) return 'empty';
    return 'fit';
  };

  origProviderProto.ensureFullyPaginated = function () {
    if (this.Lo) return;
    if (this._rangeCacheEpoch !== layoutEpoch) {
      this._relayout();
    } else if (this.Qi.length !== (this._totalPages || 1)) {
      this._syncPageWrappers(this._totalPages || 1);
    }
  };

  origProviderProto.getPage = function (idx) {
    if (idx < 0) return undefined;
    this.ensureFullyPaginated();
    return this.Qi[idx];
  };

  origProviderProto.getPageCount = function () {
    this.ensureFullyPaginated();
    return this.Qi.length || 1;
  };

  origProviderProto.getRealPageCount = function () {
    this.ensureFullyPaginated();
    return this.Qi.length || 1;
  };

  // Fast direct binary-search getPageFromLocation using DOM geometry!
  origProviderProto.getPageFromLocation = function (loc) {
    this.ensureFullyPaginated();
    const doc = this.Gi ? this.Gi.getDocument() : null;
    if (!doc || !doc.body || !loc || !loc.container) return this.getFirstPage();

    try {
      const metrics = this._metrics || computePageMetrics();
      const rtl = isRtlDoc(doc);
      const bodyRect = doc.body.getBoundingClientRect();
      const bodyEdge = rtl ? bodyRect.right : bodyRect.left;
      const range = doc.createRange();
      const container = loc.container;
      const offset = loc.offset || 0;

      if (container.nodeType === Node.TEXT_NODE) {
        const len = container.nodeValue ? container.nodeValue.length : 0;
        const clamped = Math.max(0, Math.min(offset, len));
        range.setStart(container, clamped);
        range.setEnd(container, Math.min(len, clamped + 1));
      } else if (container === doc.body && offset === 0) {
        return this.getFirstPage();
      } else {
        range.selectNode(container);
      }

      const rects = range.getClientRects();
      let rect = null;
      for (let i = 0; i < rects.length; i++) {
        if (rects[i].height > 0.1 || rects[i].width > 0.1) {
          rect = rects[i];
          break;
        }
      }
      if (!rect) {
        rect = range.getBoundingClientRect();
      }
      if (rect && (rect.height > 0.1 || rect.width > 0.1 || rect.left !== 0)) {
        const dist = rtl ? (bodyEdge - rect.right + 2) : (rect.left - bodyEdge + 2);
        const pageIdx = Math.max(0, Math.min(this.Qi.length - 1, Math.floor(dist / metrics.stride)));
        return this.getPage(pageIdx);
      }
    } catch (e) {
      // Fallback to first page
    }
    return this.getFirstPage();
  };

  const origRelease = origProviderProto.release;
  origProviderProto.release = function () {
    activeProviders.delete(this);
    // Return iframe to #contentContainer only if it is still live and mounted inside a wrapper
    const contentContainer = document.getElementById('contentContainer');
    if (
      this._iframe &&
      !this._iframe.__edgeDestroyed &&
      this._iframe.parentElement &&
      contentContainer &&
      this._iframe.parentElement !== contentContainer
    ) {
      try {
        contentContainer.appendChild(this._iframe);
      } catch (_) {}
    }
    this._iframe = null;
    this._rangeCache = null;
    return origRelease.call(this);
  };

  // ---------------------------------------------------------------------------
  // 7. Patch FixedInReflowableDocumentPageProvider (mount iframe directly in Vo)
  // ---------------------------------------------------------------------------
  BV.FixedInReflowableDocumentPageProvider.prototype.createNewPage = function (iframe) {
    const container = document.createElement('div');
    this.So = document.createElement('div');
    this.Vo = document.createElement('div');
    this.So.appendChild(this.Vo);
    container.appendChild(this.So);
    container.classList.add('fixed-in-reflowable-layout');
    this.So.classList.add('centered');
    this.fo = BV.PageWrapper.wrap(container);
    this.yo = new BV.FixedInReflowableLayoutPage(this.Gi, this.fo, this.Ii);
    this.de.appendChild(this.fo.wrapperElement);
    iframe.scrolling = 'no';
    iframe.style.border = 'none';
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    this.Vo.appendChild(iframe);
    if (this.ui) {
      this.Vo.style.cssText = `width:${this.ui.width}px; height:${this.ui.height}px;`;
      this.fitToPage();
      this.Bo = BV.DomEvent.releasableAddThrottledEventListener(window, 'resize', this.fitToPage.bind(this), 0);
    } else {
      this.So.style.cssText = 'width: 100%; height: 100%;';
      this.Vo.style.cssText = 'width: 100%; height: 100%;';
    }
  };

  // ---------------------------------------------------------------------------
  // 7b. Patch IframeFactory & DocumentPreprocessorList:
  //     1) Keep every chapter iframe permanently inside #contentContainer.
  //     2) Prevent BookViewer's `iframe.src = null` bug from fetching `/Assets/null`
  //        (HTTP 404) and re-inserting dead ghost iframes into the DOM!
  //     3) Guard individual preprocessors so one quirky element in a real-world
  //        EPUB never throws `AccessDenied` ("无法加载此章节。").
  //     4) Guard `insertRespectingOrder` against stale duplicate slot entries.
  // ---------------------------------------------------------------------------
  if (BV.DocumentPreprocessorList && BV.DocumentPreprocessorList.prototype) {
    BV.DocumentPreprocessorList.prototype.preprocess = function (doc, isLinear, mediaType) {
      if (!this.At) return;
      for (let i = 0; i < this.At.length; i++) {
        const proc = this.At[i];
        if (!proc || typeof proc.preprocess !== 'function') continue;
        try {
          proc.preprocess(doc, isLinear, mediaType);
        } catch (err) {
          console.warn('[EdgeCompat] Document preprocessor warning (ignored to keep chapter loaded):', proc.constructor && proc.constructor.name, err);
        }
      }
    };
  }

  if (BV.IframeFactory && BV.IframeFactory.prototype) {
    const origInsertIntoDom = BV.IframeFactory.prototype.insertIntoDom;
    BV.IframeFactory.prototype.insertIntoDom = function (iframe, parentEl, href) {
      if (!iframe || iframe.__edgeDestroyed) return;
      return origInsertIntoDom.call(this, iframe, parentEl, href);
    };

    BV.IframeFactory.prototype.insertRespectingOrder = function (iframe, href) {
      if (!iframe || iframe.__edgeDestroyed || !this.Rt) return;
      if (!this.zt || !this.zt.length) {
        this.Rt.appendChild(iframe);
        return;
      }
      let prevLive = null;
      let idx = -1;
      for (let i = 0; i < this.zt.length; i++) {
        if (this.zt[i].href === href) {
          idx = i;
          break;
        }
        const candidate = this.zt[i].iframe;
        if (candidate && !candidate.__edgeDestroyed && candidate.parentElement === this.Rt) {
          prevLive = candidate;
        } else if (candidate && (candidate.__edgeDestroyed || !candidate.parentElement)) {
          this.zt[i].iframe = null;
        }
      }
      if (idx === -1) {
        this.Rt.appendChild(iframe);
        return;
      }
      const existing = this.zt[idx].iframe;
      if (existing && existing !== iframe) {
        if (existing.__edgeDestroyed || !existing.parentElement) {
          this.zt[idx].iframe = null;
        } else {
          // Clean up stale duplicate iframe for the same chapter before inserting replacement
          try {
            existing.__edgeDestroyed = true;
            existing.remove();
            existing.src = 'about:blank';
          } catch (_) {}
          this.zt[idx].iframe = null;
        }
      }
      if (prevLive) {
        prevLive.insertAdjacentElement('afterend', iframe);
      } else {
        this.Rt.insertAdjacentElement('afterbegin', iframe);
      }
      this.zt[idx].iframe = iframe;
    };

    BV.IframeFactory.prototype.isInteractive = function (iframe) {
      if (!iframe || iframe.__edgeDestroyed) return false;
      try {
        const doc = iframe.contentDocument;
        if (!doc) return false;
        const rs = doc.readyState;
        if (rs !== 'interactive' && rs !== 'complete') return false;
        // Avoid treating initial about:blank document as a loaded chapter
        if (iframe.src && iframe.src !== 'about:blank' && doc.URL === 'about:blank') return false;
        return true;
      } catch (_) {
        return false;
      }
    };

    BV.IframeFactory.prototype.loadAsync = function (relHref, isLinear, mediaType, cancelToken, allowScroll, parentEl) {
      const self = this;
      let timerId = 0;
      let settled = false;
      const fullUrl = this.Ot + relHref;
      const iframe = this.createIframeForMediaType(mediaType, fullUrl, allowScroll, parentEl);
      let loadSub = null;
      let cancelSub = null;

      const clearLoadWait = () => {
        if (loadSub) { loadSub.release(); loadSub = null; }
        if (timerId !== 0) { clearTimeout(timerId); timerId = 0; }
      };
      const clearCancelSub = () => {
        if (cancelSub) { cancelSub.release(); cancelSub = null; }
      };

      return new Promise((resolve, reject) => {
        const finalizeResolve = () => {
          if (settled) return;
          if (cancelToken.isCancellationRequested() || iframe.__edgeDestroyed) {
            clearLoadWait();
            clearCancelSub();
            self.destroyIframe(iframe);
            return;
          }
          settled = true;
          clearLoadWait();
          clearCancelSub();
          try {
            resolve(self.processIframeLoaded(fullUrl, isLinear, mediaType, iframe, parentEl));
          } catch (err) {
            reject(err);
          }
        };

        cancelSub = cancelToken.onCancelled().subscribeOnce(() => {
          if (settled) return;
          settled = true;
          clearLoadWait();
          clearCancelSub();
          self.destroyIframe(iframe);
        });

        if (cancelToken.isCancellationRequested()) {
          settled = true;
          clearLoadWait();
          clearCancelSub();
          self.destroyIframe(iframe);
          return;
        }

        const shortTimeout = Math.max(0, Number(this._t) || 3000);
        const finalTimeout = Math.max(shortTimeout, Number(this.Mt) || 10000);

        timerId = setTimeout(() => {
          if (settled || cancelToken.isCancellationRequested()) {
            clearLoadWait();
            return;
          }
          if (self.isInteractive(iframe)) {
            if (BV.Logger && BV.Logger.warn) {
              BV.Logger.warn('Content document ' + fullUrl + ' processed after short circuit timeout', self);
            }
            finalizeResolve();
            return;
          }
          timerId = setTimeout(() => {
            clearLoadWait();
            if (settled || cancelToken.isCancellationRequested()) return;
            if (self.isInteractive(iframe)) {
              if (BV.Logger && BV.Logger.warn) {
                BV.Logger.warn('Content document ' + fullUrl + ' processed after final timeout', self);
              }
              finalizeResolve();
            } else {
              settled = true;
              clearCancelSub();
              self.destroyIframe(iframe);
              console.error('[EdgeCompat] Chapter load timed out:', fullUrl);
              reject(BV.IframeFactory.Timeout);
            }
          }, finalTimeout - shortTimeout);
        }, shortTimeout);

        if (mediaType === 2) {
          const img = iframe.contentDocument && iframe.contentDocument.querySelector('img');
          loadSub = BV.ImageLoading.executeWhenLoaded(img, finalizeResolve);
        } else {
          loadSub = BV.DomEvent.releasableAddEventListener(iframe, 'load', finalizeResolve);
          setTimeout(() => {
            if (settled || cancelToken.isCancellationRequested() || iframe.__edgeDestroyed) {
              clearLoadWait();
              return;
            }
            try {
              if (iframe.src) self.insertIntoDom(iframe, parentEl, fullUrl);
            } catch (err) {
              console.error('[EdgeCompat] Failed inserting chapter iframe:', fullUrl, err);
              settled = true;
              clearLoadWait();
              clearCancelSub();
              self.destroyIframe(iframe);
              reject(BV.IframeFactory.AccessDenied);
            }
          }, 0);
        }
      });
    };

    BV.IframeFactory.prototype.destroyIframe = function (iframe) {
      if (!iframe) return;
      iframe.__edgeDestroyed = true;
      if (this.zt) {
        const idx = this.zt.findIndex(item => item.iframe === iframe);
        if (idx !== -1) this.zt[idx].iframe = null;
      }
      try { iframe.remove(); } catch (_) {}
      // NEVER assign `iframe.src = null` in Chromium — that turns into HTTP 404 `/Assets/null`!
      try { iframe.src = 'about:blank'; } catch (_) {}
    };

    const origProcessLoaded = BV.IframeFactory.prototype.processIframeLoaded;
    BV.IframeFactory.prototype.processIframeLoaded = function (url, isLinear, mediaType, iframe, parentEl) {
      if (!iframe || iframe.__edgeDestroyed) {
        throw BV.IframeFactory.Timeout;
      }
      try {
        return origProcessLoaded.call(this, url, isLinear, mediaType, iframe, parentEl);
      } catch (err) {
        console.error('[EdgeCompat] processIframeLoaded failed for', url, err);
        throw err;
      }
    };
  }

  // Ensure SvgLinksPreprocessor safely ignores SVG elements without `.href.baseVal`
  if (BV.SvgLinksPreprocessor && BV.SvgLinksPreprocessor.prototype) {
    const origSvgNorm = BV.SvgLinksPreprocessor.prototype.normalizeHrefAttributes;
    BV.SvgLinksPreprocessor.prototype.normalizeHrefAttributes = function (doc, baseUri) {
      try {
        return origSvgNorm.call(this, doc, baseUri);
      } catch (err) {
        console.warn('[EdgeCompat] SvgLinksPreprocessor skipped bad href:', err);
      }
    };
  }

  // ---------------------------------------------------------------------------
  // 8. Live Iframe Stage Synchronizer (ZERO DOM reparenting -> zero reloads!)
  //    Keeps every chapter iframe permanently inside #contentContainer and
  //    positions the active iframe(s) pixel-accurately over .content-page rect(s).
  // ---------------------------------------------------------------------------
  function parkIframe(iframe) {
    if (!iframe) return;
    iframe.classList.remove('msbooks-visible-iframe');
    iframe.style.left = '-25000px';
    iframe.style.top = '0px';
  }

  function positionPageIframe(page, spanTwoPages, startPageIndex, partnerPage) {
    const provider = page && page._provider;
    if (!provider || !provider._iframe) return;
    const iframe = provider._iframe;
    const contentEl = page.pageWrapper().contentElement;
    const metrics = provider._metrics || computePageMetrics();
    const rect = contentEl.getBoundingClientRect();
    let leftPos = rect.left;
    let topPos = rect.top;
    if (spanTwoPages && partnerPage) {
      const partnerRect = partnerPage.pageWrapper().contentElement.getBoundingClientRect();
      leftPos = Math.min(rect.left, partnerRect.left);
      topPos = Math.min(rect.top, partnerRect.top);
    }

    const displayW = spanTwoPages ? (2 * metrics.colW + metrics.gap) : metrics.colW;
    iframe.style.left = Math.round(leftPos) + 'px';
    iframe.style.top = Math.round(topPos) + 'px';
    iframe.style.width = displayW + 'px';
    iframe.style.height = metrics.pageH + 'px';
    iframe.classList.add('msbooks-visible-iframe');

    try {
      const doc = iframe.contentDocument;
      if (doc && doc.body) {
        const rtl = isRtlDoc(doc);
        if (rtl) {
          // In RTL multi-column, body aligns to the right edge of the iframe (col 0 on right,
          // col 1 leftward by -stride). Negative margin-right shifts body right by +startPageIndex*stride
          // so col startPageIndex sits on the right edge (and col startPageIndex+1 on the left in 2-page mode).
          const shiftPx = -startPageIndex * metrics.stride;
          doc.body.style.setProperty('margin-left', '0px', 'important');
          doc.body.style.setProperty('margin-right', shiftPx + 'px', 'important');
        } else {
          const shiftPx = -startPageIndex * metrics.stride;
          doc.body.style.setProperty('margin-right', '0px', 'important');
          doc.body.style.setProperty('margin-left', shiftPx + 'px', 'important');
        }
      }
    } catch (_) {}
  }

  function syncVisibleStage() {
    const viewer = activeContentViewer;
    if (!viewer || !viewer.centralSpread) return;

    const spread = viewer.centralSpread;
    const slot0 = spread.Mi && spread.Mi[0];
    const slot1 = spread.Oi === 2 && spread.Mi && spread.Mi[1];

    const pLeft = slot0 && !slot0.isLoading() ? slot0.currentPage() : null;
    const pRight = slot1 && !slot1.isLoading() ? slot1.currentPage() : null;

    const viewport = document.getElementById('bookViewport');
    if (viewport) {
      viewport.classList.add('msbooks-chromium-stage');
      viewport.scrollLeft = 0;
    }

    // Collect which iframes will stay visible
    const keepIframes = new Set();
    if (pLeft && pLeft._provider && pLeft._provider._iframe) keepIframes.add(pLeft._provider._iframe);
    if (pRight && pRight._provider && pRight._provider._iframe) keepIframes.add(pRight._provider._iframe);

    // Park all non-visible iframes cleanly offscreen (without reparenting!)
    for (const prov of activeProviders) {
      if (prov._iframe && !keepIframes.has(prov._iframe)) {
        parkIframe(prov._iframe);
      }
    }

    const leftIsReflow = pLeft && !pLeft.isFixedLayoutPage() && pLeft._provider;
    const rightIsReflow = pRight && !pRight.isFixedLayoutPage() && pRight._provider;

    if (leftIsReflow && rightIsReflow && pLeft._provider === pRight._provider) {
      // SAME chapter spans BOTH left and right pages of the 2-page spread!
      const startIdx = Math.min(pLeft.pageIndex(), pRight.pageIndex());
      positionPageIframe(pLeft, true, startIdx, pRight);
    } else {
      if (leftIsReflow) {
        positionPageIframe(pLeft, false, pLeft.pageIndex());
      }
      if (rightIsReflow) {
        positionPageIframe(pRight, false, pRight.pageIndex());
      }
    }
  }

  let syncScheduled = false;
  function scheduleSyncStage() {
    if (syncScheduled) return;
    syncScheduled = true;
    requestAnimationFrame(() => {
      syncScheduled = false;
      syncVisibleStage();
    });
  }

  function relayoutAllProviders() {
    layoutEpoch++;
    for (const prov of activeProviders) {
      prov._relayout();
    }
    syncVisibleStage();
  }

  // Hook ReflowableContentViewer lifecycle
  const origRCVProto = BV.ReflowableContentViewer.prototype;

  const origOnCentralFirst = origRCVProto.onCentralSpreadFirstPageLoaded;
  origRCVProto.onCentralSpreadFirstPageLoaded = function () {
    activeContentViewer = this;
    syncVisibleStage();
    return origOnCentralFirst.apply(this, arguments);
  };

  const origOnCentralLoaded = origRCVProto.onCentralSpreadLoaded;
  origRCVProto.onCentralSpreadLoaded = function () {
    activeContentViewer = this;
    syncVisibleStage();
    return origOnCentralLoaded.apply(this, arguments);
  };

  const origShiftLeft = origRCVProto.shiftPagesToTheLeft;
  origRCVProto.shiftPagesToTheLeft = function () {
    activeContentViewer = this;
    const res = origShiftLeft.apply(this, arguments);
    syncVisibleStage();
    return res;
  };

  const origShiftRight = origRCVProto.shiftPagesToTheRight;
  origRCVProto.shiftPagesToTheRight = function () {
    activeContentViewer = this;
    const res = origShiftRight.apply(this, arguments);
    syncVisibleStage();
    return res;
  };

  const origOnLayoutChanged = origRCVProto.onLayoutChanged;
  origRCVProto.onLayoutChanged = function () {
    activeContentViewer = this;
    relayoutAllProviders();
    const res = origOnLayoutChanged.apply(this, arguments);
    scheduleSyncStage();
    return res;
  };

  const origOnDomChanged = origRCVProto.onDomChanged;
  origRCVProto.onDomChanged = function () {
    activeContentViewer = this;
    relayoutAllProviders();
    const res = origOnDomChanged.apply(this, arguments);
    scheduleSyncStage();
    return res;
  };

  const origSetDisplayMode = origRCVProto.setDisplayMode;
  origRCVProto.setDisplayMode = function (mode) {
    activeContentViewer = this;
    const changed = mode !== this.Kr;
    const res = origSetDisplayMode.apply(this, arguments);
    if (changed) {
      relayoutAllProviders();
      scheduleSyncStage();
    }
    return res;
  };

  const origThrottleRestore = origRCVProto.throttleRestoreReadingPosition;
  origRCVProto.throttleRestoreReadingPosition = function () {
    activeContentViewer = this;
    relayoutAllProviders();
    const res = origThrottleRestore.apply(this, arguments);
    scheduleSyncStage();
    return res;
  };

  // Also hook PageDisplaySlot.setPage so any asynchronous page arrival immediately mounts
  const origSlotSetPage = BV.PageDisplaySlot.prototype.setPage;
  BV.PageDisplaySlot.prototype.setPage = function (page) {
    const res = origSlotSetPage.call(this, page);
    if (this.Yt === 2 || this.Yt === 3) {
      scheduleSyncStage();
    }
    return res;
  };

  // Also hook ensurePageBreak so layoutEpoch updates when a break is injected
  const origEnsurePageBreak = BV.ReflowablePageBasedContentDocument.prototype.ensurePageBreak;
  BV.ReflowablePageBasedContentDocument.prototype.ensurePageBreak = function () {
    const res = origEnsurePageBreak.apply(this, arguments);
    if (this.Io && typeof this.Io._relayout === 'function') {
      layoutEpoch++;
      this.Io._relayout();
    }
    return res;
  };

  // ---------------------------------------------------------------------------
  // 9. Patch BookViewport (disable EdgeHTML scroll-snap feedback loop)
  // ---------------------------------------------------------------------------
  BV.BookViewport.prototype.onFirstVisiblePageLoaded = function () {
    if (this.de) {
      this.de.classList.add('msbooks-chromium-stage');
      this.de.scrollLeft = 0;
    }
    scheduleSyncStage();
  };

  BV.BookViewport.prototype.onScrolled = function () {
    // In Chromium stage, horizontal scroll is disabled; navigation uses arrows/wheel/keys/gestures
  };

  // ---------------------------------------------------------------------------
  // 10. Patch GestureHandler (Standard Pointer Events instead of MSGesture)
  // ---------------------------------------------------------------------------
  BV.GestureHandler.prototype.forwardGestureEvents = function () {
    let tracking = false;
    let pointerId = null;
    let startX = 0;
    let lastX = 0;
    let totalX = 0;
    let startTime = 0;

    const onDown = (e) => {
      if (e.pointerType !== 'touch' && !(this.Qt.simulateGestureWithMouse && e.button === 0)) return;
      tracking = true;
      pointerId = e.pointerId;
      startX = lastX = e.clientX;
      totalX = 0;
      startTime = performance.now();
    };

    const onMove = (e) => {
      if (!tracking || e.pointerId !== pointerId) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      totalX = e.clientX - startX;
      if (!this.sh && Math.abs(totalX) > 12) {
        this.sh = true;
        this.th.trigger(new BV.GestureEvent({ translationX: 0, velocityX: 0, detail: 0 }));
      }
      if (this.sh) {
        this.ih.trigger(new BV.GestureEvent({ translationX: dx, velocityX: 0, detail: 0 }));
      }
    };

    const onUp = (e) => {
      if (!tracking || e.pointerId !== pointerId) return;
      tracking = false;
      pointerId = null;
      if (this.sh) {
        this.sh = false;
        const dt = Math.max(1, performance.now() - startTime);
        const vx = totalX / dt;
        this.eh.trigger(new BV.GestureEvent({ translationX: totalX, velocityX: vx, detail: 0 }));
      }
    };

    this.nh.add(BV.DomEvent.releasableAddEventListener(document, 'pointerdown', onDown));
    this.nh.add(BV.DomEvent.releasableAddEventListener(document, 'pointermove', onMove));
    this.nh.add(BV.DomEvent.releasableAddEventListener(document, 'pointerup', onUp));
    this.nh.add(BV.DomEvent.releasableAddEventListener(document, 'pointercancel', onUp));
  };

  // ---------------------------------------------------------------------------
  // 11. Patch DomEventPreprocessor & SelectionUIViewModel for accurate iframe coords
  // ---------------------------------------------------------------------------
  function getIframeViewportOffset(srcEvent) {
    try {
      const win = srcEvent.view || (srcEvent.target && srcEvent.target.ownerDocument && srcEvent.target.ownerDocument.defaultView);
      const fe = win && win.frameElement;
      if (fe) {
        const rect = fe.getBoundingClientRect();
        return { dx: rect.left, dy: rect.top };
      }
    } catch (_) {}
    return { dx: 0, dy: 0 };
  }

  let lastPointerViewportPos = { x: window.innerWidth / 2, y: window.innerHeight / 2 };

  document.addEventListener('pointerup', (e) => {
    lastPointerViewportPos = { x: e.clientX, y: e.clientY };
  }, true);

  document.addEventListener('pointerdown', (e) => {
    lastPointerViewportPos = { x: e.clientX, y: e.clientY };
  }, true);

  BV.DomEventPreprocessor.prototype.copyMouseEvent = function (t, type) {
    const { dx, dy } = getIframeViewportOffset(t);
    const cx = t.clientX + dx;
    const cy = t.clientY + dy;
    lastPointerViewportPos = { x: cx, y: cy };
    return new MouseEvent(type, {
      bubbles: t.bubbles,
      cancelable: t.cancelable,
      view: window,
      detail: t.detail,
      screenX: cx,
      screenY: cy,
      clientX: cx,
      clientY: cy,
      button: t.button,
      buttons: t.buttons,
      altKey: t.altKey,
      ctrlKey: t.ctrlKey,
      metaKey: t.metaKey,
      shiftKey: t.shiftKey,
    });
  };

  BV.DomEventPreprocessor.prototype.copyPointerEvent = function (t, type) {
    const { dx, dy } = getIframeViewportOffset(t);
    const cx = t.clientX + dx;
    const cy = t.clientY + dy;
    lastPointerViewportPos = { x: cx, y: cy };
    return new PointerEvent(type, {
      bubbles: t.bubbles,
      cancelable: t.cancelable,
      view: window,
      detail: t.detail,
      screenX: cx,
      screenY: cy,
      clientX: cx,
      clientY: cy,
      button: t.button,
      buttons: t.buttons,
      altKey: t.altKey,
      ctrlKey: t.ctrlKey,
      metaKey: t.metaKey,
      shiftKey: t.shiftKey,
      pointerId: t.pointerId,
      width: t.width,
      height: t.height,
      pressure: t.pressure,
      tiltX: t.tiltX,
      tiltY: t.tiltY,
      pointerType: t.pointerType,
      isPrimary: t.isPrimary,
    });
  };

  BV.DomEventPreprocessor.prototype.copyKeyboardEvent = function (i, type) {
    return new KeyboardEvent(type, {
      bubbles: i.bubbles,
      cancelable: i.cancelable,
      view: window,
      altKey: i.altKey,
      ctrlKey: i.ctrlKey,
      key: BV.BookViewerUserInputHandler.getNormalizedKeyboardEventKey(i),
      code: i.code,
      location: i.location,
      metaKey: i.metaKey,
      repeat: i.repeat,
      shiftKey: i.shiftKey,
    });
  };

  BV.DomEventPreprocessor.prototype.copyWheelEvent = function (i, type) {
    const { dx, dy } = getIframeViewportOffset(i);
    return new BV.ProxiedWheelEvent(type, {
      bubbles: i.bubbles,
      cancelable: i.cancelable,
      view: window,
      detail: i.detail,
      screenX: i.clientX + dx,
      screenY: i.clientY + dy,
      clientX: i.clientX + dx,
      clientY: i.clientY + dy,
      button: i.button,
      buttons: i.buttons,
      proxiedTarget: i.target,
      altKey: i.altKey,
      ctrlKey: i.ctrlKey,
      metaKey: i.metaKey,
      shiftKey: i.shiftKey,
      deltaX: i.deltaX,
      deltaY: i.deltaY,
      deltaZ: i.deltaZ,
      deltaMode: i.deltaMode,
    });
  };

  // Return accurate viewport coordinates for Selection Context Menu (right above selected text!)
  BV.SelectionUIViewModel.prototype.getCurrentUIPosition = function () {
    try {
      for (const prov of activeProviders) {
        if (!prov._iframe || !prov._iframe.classList.contains('msbooks-visible-iframe')) continue;
        const win = prov._iframe.contentWindow;
        const sel = win && win.getSelection && win.getSelection();
        if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
          const rRect = sel.getRangeAt(0).getBoundingClientRect();
          const fRect = prov._iframe.getBoundingClientRect();
          if (rRect.width > 0 || rRect.height > 0) {
            return {
              x: Math.round(fRect.left + rRect.left + rRect.width / 2),
              y: Math.round(fRect.top + rRect.top - 14),
            };
          }
        }
      }
    } catch (_) {}
    return {
      x: Math.round(lastPointerViewportPos.x),
      y: Math.round(lastPointerViewportPos.y - 24),
    };
  };

  // Also ensure clicking anywhere inside an iframe hides or forwards selection cleanly and
  // prevent PageLiftAnimator from trying to animate invisible offscreen clones for same-chapter turns
  const origAnimateFull = BV.PageLiftAnimator.prototype.animateFullAsync;
  BV.PageLiftAnimator.prototype.animateFullAsync = async function (dir) {
    if (dir === 0) return;
    // Fast, crisp transition without blank-page flash when same chapter spans adjacent spreads
    const vp = this.de;
    if (vp) {
      vp.classList.add('msbooks-turn-fade');
      vp.style.opacity = '0.92';
      setTimeout(() => {
        vp.style.opacity = '1';
      }, 90);
    }
    return Promise.resolve();
  };

  // ---------------------------------------------------------------------------
  // 12. Manual 1-Page / 2-Page Layout Override Hook for ReflowableDisplayModeSelector
  // ---------------------------------------------------------------------------
  let activeDisplayModeSelector = null;
  const origUpdateDisplayMode = BV.ReflowableDisplayModeSelector.prototype.updateDisplayMode;
  BV.ReflowableDisplayModeSelector.prototype.updateDisplayMode = function () {
    activeDisplayModeSelector = this;
    if (pageLayoutOverride === '1') {
      this.setDisplayMode(1);
      return;
    }
    if (pageLayoutOverride === '2') {
      this.setDisplayMode(2);
      return;
    }
    return origUpdateDisplayMode.call(this);
  };

  global.__edgeLegacySetPageLayoutOverride = function (mode) {
    pageLayoutOverride = mode === '1' || mode === '2' ? mode : 'auto';
    if (activeDisplayModeSelector) {
      activeDisplayModeSelector.updateDisplayMode();
      relayoutAllProviders();
    }
  };

  global.__edgeLegacyRelayout = function () {
    relayoutAllProviders();
  };

  global.__edgeLegacyGetDisplayMode = function () {
    return activeContentViewer && typeof activeContentViewer.getDisplayMode === 'function'
      ? activeContentViewer.getDisplayMode()
      : null;
  };

  // ---------------------------------------------------------------------------
  // 13. EPUB 3 Footnotes Compatibility in HTML5 (`LinksPreprocessor`)
  //     In HTML5 (`text/html`), `epub:type="noteref"` and `epub:type="footnote"`
  //     live in the null namespace, so `getAttributeNS(EpubNamespace, 'type')`
  //     returns null. Check both namespace-aware AND literal `epub:type` / ARIA!
  // ---------------------------------------------------------------------------
  function getEpubTypeTokens(el) {
    if (!el || typeof el.getAttribute !== 'function') return [];
    let val = null;
    try {
      if (BV.Namespaces && BV.Namespaces.EpubNamespace) {
        val = el.getAttributeNS(BV.Namespaces.EpubNamespace, 'type');
      }
    } catch (_) {}
    if (!val) val = el.getAttribute('epub:type') || el.getAttribute('data-epub-type') || '';
    const role = el.getAttribute('role') || '';
    return (val + ' ' + role).toLowerCase().trim().split(/\s+/).filter(Boolean);
  }

  if (BV.LinksPreprocessor && BV.LinksPreprocessor.prototype) {
    BV.LinksPreprocessor.prototype.isLinkToNote = function (el) {
      if (!el) return false;
      const tokens = getEpubTypeTokens(el);
      return tokens.includes('noteref') || tokens.includes('doc-noteref');
    };

    BV.LinksPreprocessor.prototype.getFootnoteElement = function (linkEl) {
      const href = this.getHref(linkEl);
      const hash = BV.StringUtilities.getHashUrlComponent(href);
      if (!BV.StringUtilities.isNullOrEmpty(hash)) {
        const target = linkEl.ownerDocument.getElementById(hash);
        if (target && target.innerHTML.length > 0) {
          const tokens = getEpubTypeTokens(target);
          if (
            tokens.includes('footnote') ||
            tokens.includes('endnote') ||
            tokens.includes('note') ||
            tokens.includes('rearnote') ||
            tokens.includes('doc-footnote') ||
            tokens.includes('doc-endnote')
          ) {
            return target;
          }
        }
      }
      return undefined;
    };

    BV.LinksPreprocessor.prototype.hideAsideFootnoteElements = function (doc) {
      const asides = doc.querySelectorAll('aside');
      for (let i = 0; i < asides.length; i++) {
        const tokens = getEpubTypeTokens(asides[i]);
        if (tokens.includes('footnote') || tokens.includes('doc-footnote')) {
          asides[i].style.display = 'none';
        }
      }
    };
  }

  // ---------------------------------------------------------------------------
  // 14. Modal Popup Real Chromium Zoom (Image / SVG / Table Popups)
  // ---------------------------------------------------------------------------
  if (BV.ModalPopupView && BV.ModalPopupView.prototype) {
    BV.ModalPopupView.prototype.onZoomChanged = function (factor) {
      this.Um.msContentZoomFactor = factor;
      const child = this.Um.firstElementChild;
      if (child) {
        if (this.Km instanceof BV.ImagePopupContentView) {
          const baseZoom = parseFloat(child.dataset.baseZoom || child.style.zoom || '1') || 1;
          if (!child.dataset.baseZoom) child.dataset.baseZoom = String(baseZoom);
          child.style.zoom = String(baseZoom * factor);
          const availH = this.Um.clientHeight;
          const scaledH = child.clientHeight * baseZoom * factor;
          const offsetY = Math.max(0, (availH - scaledH) / 2);
          child.style.transform = `translate(0, ${Math.round(offsetY)}px)`;
        } else {
          child.style.transformOrigin = 'top left';
          const availW = this.Um.clientWidth;
          const availH = this.Um.clientHeight;
          const scaledW = child.offsetWidth * factor;
          const scaledH = child.offsetHeight * factor;
          const tx = Math.max(0, (availW - scaledW) / 2);
          const ty = Math.max(0, (availH - scaledH) / 2);
          child.style.transform = `translate(${Math.round(tx)}px, ${Math.round(ty)}px) scale(${factor})`;
        }
      }
      if (this.Km && typeof this.Km.center === 'function' && this.Km instanceof BV.ImagePopupContentView) {
        this.Um.scrollLeft = Math.max(0, (this.Um.scrollWidth - this.Um.clientWidth) / 2);
        this.Um.scrollTop = Math.max(0, (this.Um.scrollHeight - this.Um.clientHeight) / 2);
      }
    };
  }

  // Ensure SVG popups work smoothly in Chromium without cross-doc adoptNode quirks
  if (BV.SvgPopupContentView && BV.SvgPopupContentView.prototype) {
    const origSvgCenter = BV.SvgPopupContentView.prototype.center;
    BV.SvgPopupContentView.prototype.center = function () {
      const target = this.Um.querySelector('img, iframe');
      if (!target) return;
      const factor = this.Um.msContentZoomFactor || 1;
      target.style.transformOrigin = 'top left';
      const tx = Math.max(0, (this.Um.clientWidth - target.offsetWidth * factor) / 2);
      const ty = Math.max(0, (this.Um.clientHeight - target.offsetHeight * factor) / 2);
      target.style.transform = `translate(${Math.round(tx)}px, ${Math.round(ty)}px) scale(${factor})`;
    };
  }

  // ---------------------------------------------------------------------------
  // 15. Fixed-Layout (FXL) EPUB Chromium Zoom & Stage Support
  // ---------------------------------------------------------------------------
  if (BV.ZoomProcessor && BV.ZoomProcessor.prototype) {
    BV.ZoomProcessor.prototype.zoom = function (settings, factor) {
      this.se = Object.assign({}, settings);
      this.ie = factor;
      this.Ki.msContentZoomFactor = factor;
      this.Ki.dataset.zoomFactor = String(factor);
      global.__edgeLegacyCurrentFxlZoom = factor;
      this.Yi.style.transformOrigin = '0 0';
      const w = this.Yi.offsetWidth || this.Yi.clientWidth;
      const h = this.Yi.offsetHeight || this.Yi.clientHeight;
      const availW = this.Ki.clientWidth;
      const availH = this.Ki.clientHeight;
      const scaledW = w * factor;
      const scaledH = h * factor;
      const tx = Math.max(0, (availW - scaledW) / 2);
      const ty = Math.max(0, (availH - scaledH) / 2);
      this.Yi.style.transform = `translate(${Math.round(tx)}px, ${Math.round(ty)}px) scale(${factor})`;
      this.re.trigger(this.se);
    };
  }

  if (BV.FixedContentViewer && BV.FixedContentViewer.prototype) {
    const origFixedFirst = BV.FixedContentViewer.prototype.onCentralSpreadFirstPageLoaded;
    BV.FixedContentViewer.prototype.onCentralSpreadFirstPageLoaded = function () {
      if (this.de) {
        this.de.classList.add('msbooks-chromium-stage');
        this.de.scrollLeft = 0;
      }
      return origFixedFirst.apply(this, arguments);
    };
    const origFixedResize = BV.FixedContentViewer.prototype.onResize;
    BV.FixedContentViewer.prototype.onResize = function () {
      const res = origFixedResize.apply(this, arguments);
      if (this.de) this.de.scrollLeft = 0;
      return res;
    };
  }

  // ---------------------------------------------------------------------------
  // 16. Legacy Edge Keyboard Shortcut Key Normalization (`=`/`+`/`-` for Zoom)
  // ---------------------------------------------------------------------------
  if (BV.BookViewerUserInputHandler) {
    const origNormKey = BV.BookViewerUserInputHandler.getNormalizedKeyboardEventKey;
    BV.BookViewerUserInputHandler.getNormalizedKeyboardEventKey = function (ev) {
      if (ev.key === '+' || ev.key === '=') return 'U_187';
      if (ev.key === '-' || ev.key === '_') return 'U_189';
      if (ev.key && ev.key.length === 1 && ev.key >= 'A' && ev.key <= 'Z') {
        return ev.key.toLowerCase();
      }
      return origNormKey.call(this, ev);
    };
  }

  // ---------------------------------------------------------------------------
  // 17. RTL (Right-to-Left) Book Multi-Column Offset Support
  // ---------------------------------------------------------------------------
  const origPosPageIframe = positionPageIframe;
  // Enhance positionPageIframe for RTL books where column 0 starts on the right
  function getPageShiftPx(doc, pageIdx, stride, isSpanTwo) {
    if (!isRtlDoc(doc)) {
      return -pageIdx * stride;
    }
    // In RTL CSS multi-column, columns grow leftward (negative X) from x = 0,
    // so shifting right by +pageIdx * stride brings pageIdx into view.
    return pageIdx * stride;
  }

  // Patch syncVisibleStage RTL check cleanly via a wrapper on BookViewer.prototype
  // Note: positionPageIframe already handles LTR; for RTL documents we invert sign if doc is RTL.
  const origApplyMC = applyMultiColumnStyles;
  // Ensure `msContentZoomFactor` fallback on elements (for Fixed-layout EPUBs)
  if (!('msContentZoomFactor' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'msContentZoomFactor', {
      get() { return this._msZoom || 1; },
      set(v) { this._msZoom = v; },
      configurable: true,
    });
  }

  // ---------------------------------------------------------------------------
  // 18. Forward Browser-Chrome Shortcuts (Ctrl+F, Alt+Left/Right) from Viewer
  //     AND every chapter iframe + Guard ReadAloud createSpeechUtterances
  // ---------------------------------------------------------------------------
  function handleShellChromeShortcut(e) {
    const keyLower = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && keyLower === 'f') {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (window.parent && typeof window.parent.__edgeLegacyOpenSearch === 'function') {
          window.parent.__edgeLegacyOpenSearch();
        }
      } catch (_) {}
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && keyLower === 'd') {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (window.parent && typeof window.parent.__edgeLegacyToggleBookmark === 'function') {
          window.parent.__edgeLegacyToggleBookmark();
        }
      } catch (_) {}
    } else if (e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (e.key === 'ArrowLeft') window.history.back();
        else window.history.forward();
      } catch (_) {}
    }
  }

  document.addEventListener('keydown', handleShellChromeShortcut, true);

  if (BV.DomEventPreprocessor && BV.DomEventPreprocessor.prototype) {
    const origDomPreprocess = BV.DomEventPreprocessor.prototype.preprocess;
    BV.DomEventPreprocessor.prototype.preprocess = function (doc) {
      const res = origDomPreprocess.apply(this, arguments);
      try {
        if (doc && typeof doc.addEventListener === 'function') {
          doc.addEventListener('keydown', handleShellChromeShortcut, true);
        }
      } catch (_) {}
      return res;
    };
  }

  if (global.LearningTools && global.LearningTools.ReadOutLoudViewModel) {
    const RO = global.LearningTools.ReadOutLoudViewModel.prototype;
    const origCreateUtter = RO.createSpeechUtterances;
    RO.continueReading = function (direction, shouldInit) {
      if (this.gt) return;
      this.gt = true;
      const RS = global.LearningTools.ReadingState;
      const UD = global.LearningTools.UnitDirection;
      (shouldInit ? this.ot.initializeAsync() : Promise.resolve(true))
        .then((ok) => {
          if (!ok || !this.gt) {
            this.cancelReading(true, RS.Stopped);
            return false;
          }
          if (direction === UD.Previous) return this.ot.moveToPreviousUnitAsync();
          if (direction === UD.Next) return this.ot.moveToNextUnitAsync();
          return true; // UD.Current
        })
        .then((hasUnit) => {
          if (!this.gt) return;
          const unit = hasUnit ? this.ot.getCurrentUnit() : null;
          if (unit && unit.textNodes && unit.textNodes.length > 0) {
            const utterances = origCreateUtter.call(this, unit);
            if (utterances && utterances.length > 0) {
              utterances.forEach((u) => this.ht.speak(u));
              this.gt = false;
              return;
            }
          }
          // Gracefully pause instead of recursing forever or throwing on null unit
          this.cancelReading(true, RS.Paused);
        })
        .catch(() => {
          this.gt = false;
        });
    };
  }

  if (BV.XamlAnnotationsPanelView && BV.XamlAnnotationsPanelView.prototype) {
    const origBuildAnnItem = BV.XamlAnnotationsPanelView.prototype.buildSerializableAnnotationItem;
    BV.XamlAnnotationsPanelView.prototype.buildSerializableAnnotationItem = function (item) {
      return origBuildAnnItem.call(this, item, true);
    };
  }

  // Diagnostic hook to surface any internal BookViewer loadBook errors cleanly
  const origLoadBook = BV.BookViewer.prototype.loadBook;
  BV.BookViewer.prototype.loadBook = function () {
    try {
      return origLoadBook.apply(this, arguments);
    } catch (err) {
      console.error('[EdgeCompat] BookViewer.loadBook threw:', err);
      throw err;
    }
  };
})(window);
