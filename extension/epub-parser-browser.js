/**
 * Zero-dependency browser EPUB 2 & EPUB 3 parser for the Chrome/Edge extension
 * offline reader mode. Produces metadata, ordered spine, TOC, and cover path.
 */
(function (global) {
  'use strict';

  function normalizePath(p) {
    if (!p) return '';
    const cleaned = String(p).replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = [];
    for (const seg of cleaned.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (parts.length > 0) parts.pop();
      } else {
        parts.push(seg);
      }
    }
    return parts.join('/');
  }

  function dirnamePosix(p) {
    const idx = p.lastIndexOf('/');
    return idx >= 0 ? p.slice(0, idx) : '';
  }

  function resolveHref(baseDir, href) {
    if (!href) return '';
    const hashIdx = href.indexOf('#');
    const rawPath = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
    const hash = hashIdx >= 0 ? href.slice(hashIdx) : '';
    let decoded = rawPath;
    try { decoded = decodeURIComponent(rawPath); } catch {}
    const joined = baseDir ? `${baseDir}/${decoded}` : decoded;
    return normalizePath(joined) + hash;
  }

  function parseXml(xmlText, mimeType = 'application/xml') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, mimeType);
    if (doc.querySelector('parsererror')) {
      return parser.parseFromString(xmlText, 'text/html');
    }
    return doc;
  }

  function guessMime(filePath) {
    const ext = (filePath.split('.').pop() || '').toLowerCase();
    const map = {
      xhtml: 'text/html',
      html: 'text/html',
      htm: 'text/html',
      css: 'text/css',
      svg: 'image/svg+xml',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      webp: 'image/webp',
      bmp: 'image/bmp',
      ttf: 'font/ttf',
      otf: 'font/otf',
      woff: 'font/woff',
      woff2: 'font/woff2',
    };
    return map[ext] || 'application/octet-stream';
  }

  function parseNavList(olEl, baseDir, level, out) {
    if (!olEl) return;
    for (const child of olEl.children) {
      if (child.tagName.toLowerCase() !== 'li') continue;
      const a = Array.from(child.children).find(el => el.tagName.toLowerCase() === 'a');
      const span = !a ? Array.from(child.children).find(el => el.tagName.toLowerCase() === 'span') : null;
      const label = (a || span)?.textContent?.replace(/\s+/g, ' ').trim();
      const href = a ? a.getAttribute('href') : '';
      if (label) {
        out.push({
          title: label,
          level,
          link: href ? resolveHref(baseDir, href) : '',
        });
      }
      const subOl = Array.from(child.children).find(el => el.tagName.toLowerCase() === 'ol');
      if (subOl) parseNavList(subOl, baseDir, level + 1, out);
    }
  }

  function parseNcxPoints(parentEl, baseDir, level, out) {
    if (!parentEl) return;
    for (const child of parentEl.children) {
      const tag = child.localName || child.tagName;
      if (tag !== 'navPoint') continue;
      const textEl = Array.from(child.children).find(el => (el.localName || el.tagName) === 'navLabel')?.querySelector('text');
      const contentEl = Array.from(child.children).find(el => (el.localName || el.tagName) === 'content');
      const title = textEl ? textEl.textContent.replace(/\s+/g, ' ').trim() : '';
      const src = contentEl ? contentEl.getAttribute('src') : '';
      if (title) {
        out.push({
          title,
          level,
          link: src ? resolveHref(baseDir, src) : '',
        });
      }
      parseNcxPoints(child, baseDir, level + 1, out);
    }
  }

  async function parseEpubZip(zip, fallbackName = 'book.epub') {
    const containerXml = await zip.readText('META-INF/container.xml');
    if (!containerXml) throw new Error('无效的 EPUB：缺少 META-INF/container.xml');
    const cDoc = parseXml(containerXml);
    const rootfile = cDoc.querySelector('rootfile');
    const opfPath = rootfile ? normalizePath(rootfile.getAttribute('full-path')) : '';
    if (!opfPath) throw new Error('无效的 EPUB：未找到 OPF 路径');

    const opfXml = await zip.readText(opfPath);
    if (!opfXml) throw new Error(`无效的 EPUB：无法读取 ${opfPath}`);
    const opfDoc = parseXml(opfXml);
    const opfBaseDir = dirnamePosix(opfPath);

    const getMeta = (localName) => {
      const nodes = opfDoc.getElementsByTagName('*');
      for (const n of nodes) {
        if ((n.localName || n.tagName.replace(/^.*:/, '')).toLowerCase() === localName.toLowerCase()) {
          const t = n.textContent.trim();
          if (t) return t;
        }
      }
      return '';
    };

    const title = getMeta('title') || fallbackName.replace(/\.epub$/i, '');
    const author = getMeta('creator') || '';
    const publisher = getMeta('publisher') || '';
    const language = getMeta('language') || 'zh-CN';
    const identifier = getMeta('identifier') || '';

    let isFixedLayout = false;
    let coverMetaId = '';
    for (const meta of opfDoc.getElementsByTagName('*')) {
      if ((meta.localName || '').toLowerCase() !== 'meta') continue;
      const prop = (meta.getAttribute('property') || '').toLowerCase();
      const name = (meta.getAttribute('name') || '').toLowerCase();
      const content = (meta.getAttribute('content') || '').toLowerCase();
      const val = (meta.textContent || '').trim().toLowerCase();
      if (prop === 'rendition:layout' && val === 'pre-paginated') isFixedLayout = true;
      if (name === 'fixed-layout' && content === 'true') isFixedLayout = true;
      if (name === 'cover' && meta.getAttribute('content')) coverMetaId = meta.getAttribute('content');
    }

    const manifest = new Map();
    let navItem = null;
    let ncxItem = null;
    let coverItem = null;

    for (const item of opfDoc.getElementsByTagName('*')) {
      if ((item.localName || '').toLowerCase() !== 'item') continue;
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      if (!id || !href) continue;
      const resolved = resolveHref(opfBaseDir, href);
      const props = (item.getAttribute('properties') || '').toLowerCase().split(/\s+/).filter(Boolean);
      const mediaType = (item.getAttribute('media-type') || guessMime(resolved)).toLowerCase();
      const obj = { id, href: resolved, mediaType, properties: props };
      manifest.set(id, obj);
      if (props.includes('nav')) navItem = obj;
      if (mediaType === 'application/x-dtbncx+xml') ncxItem = obj;
      if (props.includes('cover-image')) coverItem = obj;
    }
    if (!coverItem && coverMetaId && manifest.has(coverMetaId)) coverItem = manifest.get(coverMetaId);

    let spineEl = null;
    for (const el of opfDoc.getElementsByTagName('*')) {
      if ((el.localName || '').toLowerCase() === 'spine') { spineEl = el; break; }
    }
    if (!spineEl) throw new Error('无效的 EPUB：OPF 缺少 <spine>');
    const isRtl = (spineEl.getAttribute('page-progression-direction') || '').toLowerCase() === 'rtl';
    if (!ncxItem && spineEl.getAttribute('toc') && manifest.has(spineEl.getAttribute('toc'))) {
      ncxItem = manifest.get(spineEl.getAttribute('toc'));
    }

    const spine = [];
    for (const ref of spineEl.getElementsByTagName('*')) {
      if ((ref.localName || '').toLowerCase() !== 'itemref') continue;
      const item = manifest.get(ref.getAttribute('idref'));
      if (item) spine.push(item);
    }
    if (spine.length === 0) throw new Error('无效的 EPUB：空的阅读脊（spine）');

    const toc = [];
    if (navItem) {
      const navText = await zip.readText(navItem.href);
      if (navText) {
        const navDoc = parseXml(navText, 'text/html');
        const navEls = Array.from(navDoc.querySelectorAll('nav'));
        const tocNav = navEls.find(n => ((n.getAttribute('epub:type') || n.getAttribute('role') || n.id || '').toLowerCase().includes('toc'))) || navEls[0];
        if (tocNav) parseNavList(tocNav.querySelector('ol'), dirnamePosix(navItem.href), 0, toc);
      }
    }
    if (toc.length === 0 && ncxItem) {
      const ncxText = await zip.readText(ncxItem.href);
      if (ncxText) {
        const ncxDoc = parseXml(ncxText);
        const navMap = Array.from(ncxDoc.getElementsByTagName('*')).find(el => (el.localName || '').toLowerCase() === 'navmap');
        if (navMap) parseNcxPoints(navMap, dirnamePosix(ncxItem.href), 0, toc);
      }
    }
    if (toc.length === 0) {
      spine.forEach((s, i) => toc.push({ title: `第 ${i + 1} 节`, level: 0, link: s.href }));
    }

    return {
      title,
      author,
      publisher,
      language,
      identifier: identifier || `${title}|${spine.length}`,
      isFixedLayout,
      isRtl,
      coverHref: coverItem ? coverItem.href : null,
      spine,
      toc,
    };
  }

  const api = { parseEpubZip, resolveHref, dirnamePosix, guessMime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.EdgeLegacyBrowserEpubParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
