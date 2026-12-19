/**
 * Edge Legacy EPUB Reader - Dual-Mode Extension Reader
 *
 *  - Mode 1 (Full Parity): If the local Edge Legacy server (`127.0.0.1:18420`)
 *    is reachable and mode is 'auto' or 'server', uploads/opens the EPUB in the
 *    100% authentic Legacy Edge BookViewer engine.
 *  - Mode 2 (Zero-Backend Offline): When the local server is not running (or
 *    mode is 'offline'), unpacks and renders the EPUB entirely inside the
 *    browser using native DecompressionStream + CSS Multi-Column pagination.
 */
(function () {
  'use strict';

  const { BrowserZip } = window.EdgeLegacyBrowserZip;
  const { parseEpubZip, resolveHref, dirnamePosix, guessMime } = window.EdgeLegacyBrowserEpubParser;

  const DEFAULT_SETTINGS = {
    openMode: 'auto',
    serverUrl: 'http://127.0.0.1:18420',
    interceptFileUrls: true,
    interceptWebUrls: false,
  };

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    serverOnline: false,
    sourceUrl: null,
    sourceFile: null,
    rawBytes: null,
    zip: null,
    meta: null,
    chapterIdx: 0,
    pageIdx: 0,
    totalPages: 1,
    blobUrls: new Map(),
    prefs: {
      fontSize: 18,
      cols: 2,
      theme: 'Light',
      lineHeight: 1.75,
    },
    bookmarks: [],
  };

  const $ = id => document.getElementById(id);

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function setLoading(show, text) {
    $('loadingOverlay').classList.toggle('hidden', !show);
    if (text) $('loadingText').textContent = text;
  }

  async function loadSettings() {
    try {
      const s = await chrome.storage.sync.get(DEFAULT_SETTINGS);
      state.settings = { ...DEFAULT_SETTINGS, ...s };
    } catch {
      state.settings = { ...DEFAULT_SETTINGS };
    }
    try {
      const p = await chrome.storage.local.get(['offlinePrefs']);
      if (p.offlinePrefs) state.prefs = { ...state.prefs, ...p.offlinePrefs };
    } catch {}
  }

  async function savePrefs() {
    try {
      await chrome.storage.local.set({ offlinePrefs: state.prefs });
    } catch {}
  }

  async function checkServerHealth() {
    const base = state.settings.serverUrl.replace(/\/+$/, '');
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 900);
      const r = await fetch(`${base}/api/health`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) return false;
      const d = await r.json();
      return Boolean(d && d.app === 'edge-legacy-epub-reader');
    } catch {
      return false;
    }
  }

  async function openInLocalServer(sourceUrl, rawBytes, filename) {
    const base = state.settings.serverUrl.replace(/\/+$/, '');
    if (sourceUrl && sourceUrl.startsWith('file://')) {
      const r = await fetch(`${base}/api/books/open-local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: sourceUrl }),
      });
      if (r.ok) {
        const d = await r.json();
        if (d.book && d.book.id) {
          window.location.replace(`${base}/?book=${d.book.id}`);
          return true;
        }
      }
    }

    let bytes = rawBytes;
    if (!bytes && sourceUrl) {
      const fetched = await fetch(sourceUrl);
      if (!fetched.ok) throw new Error(`下载 EPUB 失败 (HTTP ${fetched.status})`);
      bytes = new Uint8Array(await fetched.arrayBuffer());
    }
    if (!bytes) return false;

    const r = await fetch(`${base}/api/books/import`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/epub+zip',
        'X-File-Name': encodeURIComponent(filename || 'book.epub'),
      },
      body: bytes,
    });
    if (!r.ok) throw new Error(`本机服务导入失败 (HTTP ${r.status})`);
    const d = await r.json();
    if (d.book && d.book.id) {
      window.location.replace(`${base}/?book=${d.book.id}`);
      return true;
    }
    return false;
  }

  function guessFilenameFromUrl(rawUrl) {
    try {
      const u = new URL(rawUrl);
      const seg = decodeURIComponent(u.pathname.split('/').pop() || 'book.epub');
      return seg.toLowerCase().endsWith('.epub') ? seg : seg + '.epub';
    } catch {
      return 'book.epub';
    }
  }

  // ---------------------------------------------------------------------------
  // Offline Reader Engine (zero backend required!)
  // ---------------------------------------------------------------------------
  function clearBlobUrls() {
    for (const url of state.blobUrls.values()) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    state.blobUrls.clear();
  }

  async function getBlobUrl(zipPath, mimeHint) {
    if (state.blobUrls.has(zipPath)) return state.blobUrls.get(zipPath);
    const bytes = await state.zip.readBytes(zipPath);
    if (!bytes) return null;
    const blob = new Blob([bytes], { type: mimeHint || guessMime(zipPath) });
    const url = URL.createObjectURL(blob);
    state.blobUrls.set(zipPath, url);
    return url;
  }

  function applyThemeToShell() {
    document.body.className = `theme-${state.prefs.theme}`;
    document.querySelectorAll('[data-theme]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === state.prefs.theme);
    });
    document.querySelectorAll('[data-cols]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.cols) === Number(state.prefs.cols));
    });
    document.querySelectorAll('[data-lh]').forEach(btn => {
      btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.lh) - state.prefs.lineHeight) < 0.05);
    });
    $('fontSizeVal').textContent = `${state.prefs.fontSize}px`;
  }

  async function inlineChapterResources(htmlText, chapterHref) {
    const baseDir = dirnamePosix(chapterHref);
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlText.replace(/^\s*<\?xml[\s\S]*?\?>\s*/i, ''), 'text/html');

    // Strip scripts for safety
    doc.querySelectorAll('script').forEach(s => s.remove());

    // Inline stylesheet links as <style> tags (rewriting relative url(...))
    for (const link of Array.from(doc.querySelectorAll('link[rel~="stylesheet"][href]'))) {
      const target = resolveHref(baseDir, link.getAttribute('href')).split('#')[0];
      let css = await state.zip.readText(target);
      if (css !== null) {
        const cssDir = dirnamePosix(target);
        const matches = Array.from(css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi));
        for (const m of matches) {
          const ref = m[1].trim();
          if (/^(data:|https?:|blob:|#)/i.test(ref)) continue;
          const resPath = resolveHref(cssDir, ref).split('#')[0];
          const blobUrl = await getBlobUrl(resPath);
          if (blobUrl) css = css.split(m[0]).join(`url("${blobUrl}")`);
        }
        const styleEl = doc.createElement('style');
        styleEl.textContent = css;
        link.replaceWith(styleEl);
      }
    }

    // Rewrite <img>, <image>, <source> src/href to Blob URLs
    for (const el of Array.from(doc.querySelectorAll('img[src], source[src]'))) {
      const raw = el.getAttribute('src');
      if (!raw || /^(data:|https?:|blob:)/i.test(raw)) continue;
      const target = resolveHref(baseDir, raw).split('#')[0];
      const bUrl = await getBlobUrl(target);
      if (bUrl) el.setAttribute('src', bUrl);
    }

    return doc;
  }

  function applyPaginationStylesToFrame() {
    const frame = $('chapterFrame');
    const doc = frame.contentDocument;
    if (!doc || !doc.head || !doc.body) return;

    const vw = frame.clientWidth || window.innerWidth - 108;
    const vh = frame.clientHeight || window.innerHeight - 134;

    let styleEl = doc.getElementById('ext-offline-style');
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = 'ext-offline-style';
      doc.head.appendChild(styleEl);
    }

    // Fixed-Layout (pre-paginated) EPUBs: preserve exact author design & scale to fit cleanly!
    if (state.meta && state.meta.isFixedLayout) {
      const vpMeta = doc.querySelector('meta[name="viewport"]');
      let fw = 800, fh = 1000;
      if (vpMeta && vpMeta.content) {
        const mw = vpMeta.content.match(/width\s*=\s*(\d+)/i);
        const mh = vpMeta.content.match(/height\s*=\s*(\d+)/i);
        if (mw) fw = parseInt(mw[1], 10) || 800;
        if (mh) fh = parseInt(mh[1], 10) || 1000;
      }
      const scale = Math.min(vw / fw, vh / fh, 2.0);
      const tx = Math.max(0, (vw - fw * scale) / 2);
      const ty = Math.max(0, (vh - fh * scale) / 2);
      const fxlBackdrop = state.prefs.theme === 'Black' ? '#1e1e1e' : '#f2f4f7';
      styleEl.textContent = `
        html {
          margin: 0 !important;
          padding: 0 !important;
          width: ${vw}px !important;
          height: ${vh}px !important;
          overflow: hidden !important;
          background: ${fxlBackdrop} !important;
        }
        body {
          margin: 0 !important;
          padding: 0 !important;
          width: ${fw}px !important;
          height: ${fh}px !important;
          transform-origin: 0 0 !important;
          transform: translate(${Math.round(tx)}px, ${Math.round(ty)}px) scale(${scale.toFixed(4)}) !important;
          overflow: hidden !important;
          box-shadow: 0 8px 28px rgba(0,0,0,0.18);
        }
      `;
      state.totalPages = 1;
      state.pageIdx = 0;
      updateProgressUI();
      return;
    }

    const cols = Number(state.prefs.cols) === 1 || vw < 760 ? 1 : 2;
    const gap = cols === 2 ? 56 : 40;
    const colW = Math.max(200, Math.floor((vw - (cols === 2 ? gap : 0)) / cols));

    const themeColors = {
      Light: { bg: '#ffffff', fg: '#1a1a1a', quoteBg: 'rgba(0,120,215,0.06)', codeBg: 'rgba(0,0,0,0.05)' },
      Sepia: { bg: '#f9f5e8', fg: '#3b3222', quoteBg: 'rgba(130,90,20,0.08)', codeBg: 'rgba(80,60,20,0.07)' },
      Gray: { bg: '#e6e6e6', fg: '#1f1f1f', quoteBg: 'rgba(0,0,0,0.06)', codeBg: 'rgba(0,0,0,0.08)' },
      Black: { bg: '#1e1e1e', fg: '#e6e6e6', quoteBg: 'rgba(80,160,255,0.12)', codeBg: 'rgba(255,255,255,0.1)' },
    };
    const pal = themeColors[state.prefs.theme] || themeColors.Light;

    const dir = state.meta && state.meta.isRtl ? 'rtl' : 'ltr';
    styleEl.textContent = `
      html {
        margin: 0 !important;
        padding: 0 !important;
        width: ${vw}px !important;
        height: ${vh}px !important;
        overflow: hidden !important;
        writing-mode: horizontal-tb !important;
        -webkit-writing-mode: horizontal-tb !important;
        -epub-writing-mode: horizontal-tb !important;
        background: ${pal.bg} !important;
        color: ${pal.fg} !important;
        direction: ${dir};
      }
      body {
        display: block !important;
        position: relative !important;
        writing-mode: horizontal-tb !important;
        -webkit-writing-mode: horizontal-tb !important;
        -epub-writing-mode: horizontal-tb !important;
        margin: 0 !important;
        padding: 0 !important;
        width: ${vw}px !important;
        height: ${vh}px !important;
        column-width: ${colW}px !important;
        column-count: ${cols} !important;
        column-gap: ${gap}px !important;
        column-fill: auto !important;
        font-size: ${state.prefs.fontSize}px !important;
        line-height: ${state.prefs.lineHeight} !important;
        color: ${pal.fg} !important;
        background: ${pal.bg} !important;
        overflow: visible !important;
        transform: translateX(0px);
      }
      body * {
        writing-mode: horizontal-tb !important;
        -webkit-writing-mode: horizontal-tb !important;
        -epub-writing-mode: horizontal-tb !important;
      }
      body [style*="position: fixed"], body [style*="position:fixed"] {
        position: relative !important;
      }
      p, li, div, span, td, th, h1, h2, h3, h4, h5, h6 { color: inherit; }
      blockquote { background: ${pal.quoteBg} !important; color: inherit !important; }
      code, pre { background: ${pal.codeBg}; border-radius: 3px; padding: 0 3px; }
      img, svg { max-width: 100% !important; max-height: ${Math.floor(vh * 0.9)}px !important; height: auto; break-inside: avoid; }
      a { color: ${state.prefs.theme === 'Black' ? '#70b8ff' : '#0066b8'}; }
      aside[epub\\:type="footnote"], aside[role="doc-footnote"] { display: none !important; }
      mark.ext-search-hit { background: #ffe066; color: #111; border-radius: 2px; padding: 0 1px; }
    `;

    // Measure pages accurately for both LTR and RTL
    const stride = vw + gap;
    const isRtl = Boolean(state.meta && state.meta.isRtl);
    const sw = doc.body.scrollWidth;
    state.totalPages = Math.max(1, Math.ceil((sw - 4) / (colW + gap)) / cols);
    state.totalPages = Math.max(1, Math.ceil(state.totalPages));
    if (state.pageIdx >= state.totalPages) state.pageIdx = state.totalPages - 1;
    if (state.pageIdx < 0) state.pageIdx = 0;

    const shift = isRtl ? state.pageIdx * stride : -state.pageIdx * stride;
    doc.body.style.transform = `translateX(${shift}px)`;

    updateProgressUI();
  }

  function updateProgressUI() {
    const chCount = state.meta ? state.meta.spine.length : 1;
    const chLabel = (state.meta && state.meta.toc.find(t => t.link.split('#')[0] === state.meta.spine[state.chapterIdx].href)?.title) ||
      `第 ${state.chapterIdx + 1} / ${chCount} 节`;
    $('chapterLabel').textContent = chLabel;
    $('pageInfo').textContent = `${state.pageIdx + 1} / ${state.totalPages}`;
    const frac = (state.chapterIdx + (state.pageIdx / Math.max(1, state.totalPages))) / Math.max(1, chCount);
    $('progressSlider').value = String(Math.round(frac * 1000) / 10);

    const bmKey = `${state.chapterIdx}:${state.pageIdx}`;
    const isBm = state.bookmarks.some(b => b.key === bmKey);
    const bmBtn = $('bookmarkBtn');
    bmBtn.classList.toggle('active', isBm);
    bmBtn.innerHTML = isBm
      ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2zm0 15l-5-2.18L7 18V5h10v13z"/></svg>';

    saveBookState();
  }

  async function saveBookState() {
    if (!state.meta) return;
    const key = `bookState:${state.meta.identifier}`;
    try {
      await chrome.storage.local.set({
        [key]: {
          chapterIdx: state.chapterIdx,
          pageIdx: state.pageIdx,
          bookmarks: state.bookmarks,
          updatedAt: Date.now(),
        },
      });
    } catch {}
  }

  async function loadBookState(identifier) {
    try {
      const key = `bookState:${identifier}`;
      const res = await chrome.storage.local.get(key);
      return res[key] || null;
    } catch {
      return null;
    }
  }

  async function renderChapter(idx, targetPage = 0, anchorId = '') {
    if (!state.meta || idx < 0 || idx >= state.meta.spine.length) return;
    state.chapterIdx = idx;
    state.pageIdx = targetPage === 'last' ? 9999 : Math.max(0, targetPage);

    const item = state.meta.spine[idx];
    const html = await state.zip.readText(item.href);
    if (html === null) {
      showToast(`无法读取章节：${item.href}`);
      return;
    }
    const doc = await inlineChapterResources(html, item.href);
    const frame = $('chapterFrame');
    await new Promise(resolve => {
      frame.onload = resolve;
      frame.srcdoc = '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
    });

    // Wire internal links, EPUB 3 footnote popup, and keyboard forwarding inside iframe
    const fDoc = frame.contentDocument;
    if (fDoc) {
      fDoc.querySelectorAll('a[href]').forEach(a => {
        const href = a.getAttribute('href');
        if (!href || /^(https?:|mailto:)/i.test(href)) return;
        a.addEventListener('click', (e) => {
          e.preventDefault();
          const epubType = ((a.getAttribute('epub:type') || '') + ' ' + (a.getAttribute('role') || '')).toLowerCase();
          if ((epubType.includes('noteref') || epubType.includes('doc-noteref')) && href.startsWith('#')) {
            const noteEl = fDoc.getElementById(href.slice(1));
            if (noteEl) {
              $('footnoteBody').innerHTML = noteEl.innerHTML;
              $('footnoteModal').classList.remove('hidden');
              return;
            }
          }
          const resolved = resolveHref(dirnamePosix(item.href), href);
          const [p, h] = resolved.split('#');
          if (!p || p === item.href) {
            if (h) jumpToAnchor(h);
          } else {
            const sIdx = state.meta.spine.findIndex(s => s.href === p);
            if (sIdx >= 0) renderChapter(sIdx, 0, h || '');
          }
        });
      });
      fDoc.addEventListener('keydown', handleKeyDown);
    }

    applyPaginationStylesToFrame();
    if (anchorId) jumpToAnchor(anchorId);
    renderToc();
  }

  function jumpToAnchor(id) {
    const fDoc = $('chapterFrame').contentDocument;
    const el = fDoc && fDoc.getElementById(id);
    if (!el) return;
    const vw = $('chapterFrame').clientWidth || window.innerWidth - 108;
    const cols = Number(state.prefs.cols) === 1 || vw < 760 ? 1 : 2;
    const gap = cols === 2 ? 56 : 40;
    const stride = vw + gap;
    const bRect = fDoc.body.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const relX = eRect.left - bRect.left;
    state.pageIdx = Math.max(0, Math.min(state.totalPages - 1, Math.floor(relX / stride)));
    applyPaginationStylesToFrame();
  }

  function turnPage(delta) {
    if (!state.meta) return;
    if (delta > 0) {
      if (state.pageIdx + 1 < state.totalPages) {
        state.pageIdx++;
        applyPaginationStylesToFrame();
      } else if (state.chapterIdx + 1 < state.meta.spine.length) {
        renderChapter(state.chapterIdx + 1, 0);
      }
    } else if (delta < 0) {
      if (state.pageIdx > 0) {
        state.pageIdx--;
        applyPaginationStylesToFrame();
      } else if (state.chapterIdx > 0) {
        renderChapter(state.chapterIdx - 1, 'last');
      }
    }
  }

  function renderToc() {
    if (!state.meta) return;
    const curHref = state.meta.spine[state.chapterIdx].href;
    $('tocList').innerHTML = state.meta.toc.map((item, i) => {
      const p = (item.link || '').split('#')[0];
      const active = p === curHref ? 'active' : '';
      return `<div class="list-item ${active}" data-toc-idx="${i}" style="padding-left:${14 + Math.min(4, item.level) * 14}px;">
        <span>${escapeHtml(item.title)}</span>
      </div>`;
    }).join('');
    $('tocList').querySelectorAll('[data-toc-idx]').forEach(row => {
      row.addEventListener('click', () => {
        const it = state.meta.toc[Number(row.dataset.tocIdx)];
        if (!it || !it.link) return;
        const [p, h] = it.link.split('#');
        const sIdx = state.meta.spine.findIndex(s => s.href === p);
        if (sIdx >= 0) {
          renderChapter(sIdx, 0, h || '');
          closePanels();
        }
      });
    });
  }

  function renderBookmarks() {
    if (state.bookmarks.length === 0) {
      $('bookmarksList').innerHTML = '<div style="padding:20px;text-align:center;opacity:0.65;font-size:13px;">暂无书签</div>';
      return;
    }
    $('bookmarksList').innerHTML = state.bookmarks.map((b, i) => `
      <div class="list-item" data-bm-idx="${i}">
        <span>${escapeHtml(b.label)}</span>
        <button class="close-btn" data-bm-del="${i}" type="button">✕</button>
      </div>`).join('');
    $('bookmarksList').querySelectorAll('[data-bm-idx]').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.dataset.bmDel !== undefined) return;
        const b = state.bookmarks[Number(row.dataset.bmIdx)];
        if (b) { renderChapter(b.chapterIdx, b.pageIdx); closePanels(); }
      });
    });
    $('bookmarksList').querySelectorAll('[data-bm-del]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.bookmarks.splice(Number(btn.dataset.bmDel), 1);
        renderBookmarks();
        updateProgressUI();
      });
    });
  }

  async function runSearch(query) {
    const q = query.trim().toLowerCase();
    const box = $('searchResults');
    if (!q || !state.meta) { box.innerHTML = ''; return; }
    box.innerHTML = '<div style="padding:14px;font-size:13px;opacity:0.7;">搜索中…</div>';
    const hits = [];
    for (let s = 0; s < state.meta.spine.length; s++) {
      const html = await state.zip.readText(state.meta.spine[s].href);
      if (!html) continue;
      const text = html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      let pos = 0;
      const low = text.toLowerCase();
      while ((pos = low.indexOf(q, pos)) >= 0 && hits.length < 80) {
        hits.push({
          chapterIdx: s,
          snippet: text.slice(Math.max(0, pos - 24), Math.min(text.length, pos + q.length + 34)),
        });
        pos += q.length;
      }
    }
    if (hits.length === 0) {
      box.innerHTML = '<div style="padding:16px;text-align:center;opacity:0.65;font-size:13px;">未找到匹配内容</div>';
      return;
    }
    box.innerHTML = hits.map((h, i) => `
      <div class="list-item" data-hit="${i}" style="font-size:12.5px;line-height:1.45;">
        <span>${escapeHtml(h.snippet)}</span>
      </div>`).join('');
    box.querySelectorAll('[data-hit]').forEach(row => {
      row.addEventListener('click', async () => {
        const h = hits[Number(row.dataset.hit)];
        await renderChapter(h.chapterIdx, 0);
        // Highlight first matching term and jump directly to its page!
        const fDoc = $('chapterFrame').contentDocument;
        if (fDoc && fDoc.body && !state.meta.isFixedLayout) {
          const w = fDoc.createTreeWalker(fDoc.body, NodeFilter.SHOW_TEXT);
          let n;
          while ((n = w.nextNode())) {
            const idx = n.nodeValue.toLowerCase().indexOf(q);
            if (idx >= 0) {
              const r = fDoc.createRange();
              r.setStart(n, idx);
              r.setEnd(n, idx + q.length);
              const mark = fDoc.createElement('mark');
              mark.className = 'ext-search-hit';
              mark.id = 'ext-search-hit-0';
              r.surroundContents(mark);
              jumpToAnchor('ext-search-hit-0');
              break;
            }
          }
        }
        closePanels();
      });
    });
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function closePanels() {
    $('hubPanel').classList.add('hidden');
    $('searchPanel').classList.add('hidden');
    $('customizePanel').classList.add('hidden');
  }

  function togglePanel(id) {
    const target = $(id);
    const willOpen = target.classList.contains('hidden');
    closePanels();
    if (willOpen) {
      target.classList.remove('hidden');
      if (id === 'searchPanel') setTimeout(() => $('searchInput').focus(), 40);
    }
  }

  function handleKeyDown(e) {
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') {
      if (e.key === 'Escape') closePanels();
      return;
    }
    const isRtl = state.meta && state.meta.isRtl;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
      e.preventDefault();
      turnPage(isRtl ? -1 : 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      turnPage(isRtl ? 1 : -1);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      togglePanel('searchPanel');
    } else if (e.key === 'Escape') {
      $('footnoteModal').classList.add('hidden');
      closePanels();
    }
  }

  async function openOfflineBytes(bytes, filename) {
    clearBlobUrls();
    state.rawBytes = bytes;
    state.zip = new BrowserZip(bytes);
    state.meta = await parseEpubZip(state.zip, filename);
    const saved = await loadBookState(state.meta.identifier);
    state.bookmarks = (saved && Array.isArray(saved.bookmarks)) ? saved.bookmarks : [];

    $('emptyState').classList.add('hidden');
    $('readerShell').classList.remove('hidden');
    $('bookTitle').textContent = state.meta.title;
    document.title = `${state.meta.title} - Edge Legacy EPUB Reader`;
    $('switchToServerBtn').classList.toggle('hidden', !state.serverOnline);
    applyThemeToShell();

    const startCh = saved && typeof saved.chapterIdx === 'number' ? Math.min(state.meta.spine.length - 1, saved.chapterIdx) : 0;
    const startPg = saved && typeof saved.pageIdx === 'number' ? saved.pageIdx : 0;
    await renderChapter(startCh, startPg);
    renderBookmarks();
    setLoading(false);
  }

  async function loadTarget(sourceUrl, fileObj) {
    setLoading(true, '正在打开 EPUB 电子书…');
    state.sourceUrl = sourceUrl || null;
    state.sourceFile = fileObj || null;
    state.serverOnline = await checkServerHealth();

    const filename = fileObj ? fileObj.name : guessFilenameFromUrl(sourceUrl || 'book.epub');
    const mode = state.settings.openMode || 'auto';

    let rawBytes = null;
    if (fileObj) {
      rawBytes = new Uint8Array(await fileObj.arrayBuffer());
    }

    // Mode 1: Try authentic local EdgeHTML BookViewer server first!
    if ((mode === 'auto' || mode === 'server') && state.serverOnline) {
      try {
        setLoading(true, '正在连接本机原版 BookViewer 引擎…');
        const redirected = await openInLocalServer(sourceUrl, rawBytes, filename);
        if (redirected) return;
      } catch (err) {
        if (mode === 'server') {
          setLoading(false);
          showToast('本机服务打开失败：' + err.message);
          return;
        }
      }
    }

    if (mode === 'server' && !state.serverOnline) {
      setLoading(false);
      $('emptyState').classList.remove('hidden');
      $('serverStatusBanner').textContent = '未检测到本机服务（请先双击 start.bat，或在设置中改用自动/离线模式）';
      $('serverStatusBanner').className = 'status-pill off';
      return;
    }

    // Mode 2: Built-in Zero-Backend Offline Reader
    try {
      setLoading(true, '正在本地解压并解析 EPUB…');
      if (!rawBytes && sourceUrl) {
        const res = await fetch(sourceUrl);
        if (!res.ok) throw new Error(`读取文件失败 (${res.status})。若为本地 file:// 文件，请确认已在扩展详情中开启「允许访问文件网址」。`);
        rawBytes = new Uint8Array(await res.arrayBuffer());
      }
      await openOfflineBytes(rawBytes, filename);
    } catch (err) {
      setLoading(false);
      $('emptyState').classList.remove('hidden');
      $('serverStatusBanner').textContent = err.message || '打开 EPUB 失败';
      $('serverStatusBanner').className = 'status-pill off';
    }
  }

  function bindUI() {
    $('pickFileBtn').addEventListener('click', () => $('fileInput').click());
    $('openNewBtn').addEventListener('click', () => $('fileInput').click());
    $('fileInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) loadTarget(null, f);
      e.target.value = '';
    });
    $('openServerBtn').addEventListener('click', () => {
      window.open(state.settings.serverUrl, '_blank');
    });
    $('openOptionsBtn').addEventListener('click', () => chrome.runtime.openOptionsPage());
    $('optionsIconBtn').addEventListener('click', () => chrome.runtime.openOptionsPage());

    $('switchToServerBtn').addEventListener('click', async () => {
      try {
        await openInLocalServer(state.sourceUrl, state.rawBytes, state.sourceFile ? state.sourceFile.name : guessFilenameFromUrl(state.sourceUrl));
      } catch (e) {
        showToast('切换失败：' + e.message);
      }
    });

    // Drag and drop anywhere
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      const f = e.dataTransfer && e.dataTransfer.files && Array.from(e.dataTransfer.files).find(x => /\.epub$/i.test(x.name));
      if (f) loadTarget(null, f);
    });

    $('footnoteCloseBtn').addEventListener('click', () => $('footnoteModal').classList.add('hidden'));
    $('footnoteModal').addEventListener('click', (e) => {
      if (e.target === $('footnoteModal')) $('footnoteModal').classList.add('hidden');
    });

    $('prevBtn').addEventListener('click', () => turnPage(state.meta && state.meta.isRtl ? 1 : -1));
    $('nextBtn').addEventListener('click', () => turnPage(state.meta && state.meta.isRtl ? -1 : 1));
    $('tocBtn').addEventListener('click', () => togglePanel('hubPanel'));
    $('searchBtn').addEventListener('click', () => togglePanel('searchPanel'));
    $('customizeBtn').addEventListener('click', () => togglePanel('customizePanel'));
    document.querySelectorAll('[data-close-panel]').forEach(b => b.addEventListener('click', closePanels));

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(x => x.classList.toggle('active', x === btn));
        $('tocList').classList.toggle('hidden', btn.dataset.tab !== 'toc');
        $('bookmarksList').classList.toggle('hidden', btn.dataset.tab !== 'bookmarks');
      });
    });

    $('bookmarkBtn').addEventListener('click', () => {
      if (!state.meta) return;
      const key = `${state.chapterIdx}:${state.pageIdx}`;
      const idx = state.bookmarks.findIndex(b => b.key === key);
      if (idx >= 0) {
        state.bookmarks.splice(idx, 1);
        showToast('已移除书签');
      } else {
        state.bookmarks.unshift({
          key,
          chapterIdx: state.chapterIdx,
          pageIdx: state.pageIdx,
          label: `${$('chapterLabel').textContent} · 第 ${state.pageIdx + 1} 页`,
        });
        showToast('已添加书签');
      }
      renderBookmarks();
      updateProgressUI();
    });

    $('searchGoBtn').addEventListener('click', () => runSearch($('searchInput').value));
    $('searchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') runSearch($('searchInput').value);
    });

    $('fontDecBtn').addEventListener('click', () => {
      state.prefs.fontSize = Math.max(12, state.prefs.fontSize - 2);
      applyThemeToShell(); applyPaginationStylesToFrame(); savePrefs();
    });
    $('fontIncBtn').addEventListener('click', () => {
      state.prefs.fontSize = Math.min(34, state.prefs.fontSize + 2);
      applyThemeToShell(); applyPaginationStylesToFrame(); savePrefs();
    });
    document.querySelectorAll('[data-cols]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.prefs.cols = Number(btn.dataset.cols);
        applyThemeToShell(); applyPaginationStylesToFrame(); savePrefs();
      });
    });
    document.querySelectorAll('[data-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.prefs.theme = btn.dataset.theme;
        applyThemeToShell(); applyPaginationStylesToFrame(); savePrefs();
      });
    });
    document.querySelectorAll('[data-lh]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.prefs.lineHeight = parseFloat(btn.dataset.lh);
        applyThemeToShell(); applyPaginationStylesToFrame(); savePrefs();
      });
    });

    $('progressSlider').addEventListener('change', (e) => {
      if (!state.meta) return;
      const frac = Math.max(0, Math.min(0.999, parseFloat(e.target.value) / 100));
      const ch = Math.floor(frac * state.meta.spine.length);
      renderChapter(Math.min(state.meta.spine.length - 1, ch), 0);
    });

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', () => {
      if (state.meta) applyPaginationStylesToFrame();
    });
  }

  async function init() {
    bindUI();
    await loadSettings();
    const params = new URLSearchParams(window.location.search);
    const targetUrl = params.get('url');

    if (targetUrl) {
      await loadTarget(targetUrl, null);
      return;
    }

    setLoading(false);
    $('emptyState').classList.remove('hidden');
    state.serverOnline = await checkServerHealth();
    const pill = $('serverStatusBanner');
    if (state.serverOnline) {
      pill.textContent = '已检测到本机原版 BookViewer 服务（将自动使用完整原版引擎）';
      pill.className = 'status-pill ok';
      $('openServerBtn').classList.remove('hidden');
    } else {
      pill.textContent = '本机服务未启动（将使用内置离线引擎直接阅读）';
      pill.className = 'status-pill off';
    }
  }

  init();
})();
