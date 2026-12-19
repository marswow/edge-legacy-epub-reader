const path = require('path');
const AdmZip = require('adm-zip');

/**
 * Lightweight, resilient XML/XHTML helpers designed specifically for EPUB 2 & EPUB 3
 * container.xml, OPF, NAV XHTML, and NCX files (no heavy native dependencies).
 */
function decodeXmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(parseInt(dec, 10)); } catch { return ''; }
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function stripTags(html) {
  return decodeXmlEntities((html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function parseAttributes(attrStr) {
  const attrs = {};
  if (!attrStr) return attrs;
  const re = /([a-zA-Z0-9_:\-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    attrs[m[1].toLowerCase()] = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
  }
  return attrs;
}

function normalizePosixPath(p) {
  if (!p) return '';
  const cleaned = p.replace(/\\/g, '/').replace(/^\/+/, '');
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

function resolveHref(baseDir, href) {
  if (!href) return '';
  const hashIdx = href.indexOf('#');
  const rawPath = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
  const hash = hashIdx >= 0 ? href.slice(hashIdx) : '';
  let decodedPath = rawPath;
  try { decodedPath = decodeURIComponent(rawPath); } catch {}
  const joined = baseDir ? `${baseDir}/${decodedPath}` : decodedPath;
  return normalizePosixPath(joined) + hash;
}

function encodeHrefPath(relPath) {
  const hashIdx = relPath.indexOf('#');
  const p = hashIdx >= 0 ? relPath.slice(0, hashIdx) : relPath;
  const h = hashIdx >= 0 ? relPath.slice(hashIdx) : '';
  return p.split('/').map(seg => encodeURIComponent(seg)).join('/') + h;
}

function findZipEntry(zip, targetPath) {
  const norm = normalizePosixPath(targetPath);
  let entry = zip.getEntry(norm);
  if (entry) return entry;
  // Try decoded / case-insensitive fallback
  let decoded = norm;
  try { decoded = normalizePosixPath(decodeURIComponent(norm)); } catch {}
  entry = zip.getEntry(decoded);
  if (entry) return entry;
  const lower = decoded.toLowerCase();
  for (const e of zip.getEntries()) {
    if (normalizePosixPath(e.entryName).toLowerCase() === lower) {
      return e;
    }
  }
  return null;
}

function readZipText(zip, targetPath) {
  const entry = findZipEntry(zip, targetPath);
  if (!entry) return null;
  return entry.getData().toString('utf8').replace(/^\uFEFF/, '');
}

function extractFirstTagText(xml, tagPattern) {
  const re = new RegExp(`<${tagPattern}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagPattern}>`, 'i');
  const m = xml.match(re);
  return m ? stripTags(m[1]) : '';
}

function parseNavOl(olHtml, navBaseDir, level, outList) {
  // Walk nested <li> ... <ol> ... </ol> ... </li> preserving hierarchy levels
  let pos = 0;
  while (pos < olHtml.length) {
    const liOpen = olHtml.slice(pos).search(/<li\b[^>]*>/i);
    if (liOpen < 0) break;
    const liStart = pos + liOpen;
    const liTagEnd = olHtml.indexOf('>', liStart);
    if (liTagEnd < 0) break;

    // Find matching </li> accounting for nested <li>
    let depth = 1;
    let scan = liTagEnd + 1;
    const tagRe = /<\/?li\b[^>]*>/gi;
    tagRe.lastIndex = scan;
    let liEnd = olHtml.length;
    let tm;
    while ((tm = tagRe.exec(olHtml)) !== null) {
      if (tm[0].startsWith('</')) {
        depth--;
        if (depth === 0) {
          liEnd = tm.index;
          pos = tagRe.lastIndex;
          break;
        }
      } else if (!tm[0].endsWith('/>')) {
        depth++;
      }
    }
    if (depth !== 0) {
      pos = olHtml.length;
    }

    const liInner = olHtml.slice(liTagEnd + 1, liEnd);

    // Split before first nested <ol> to inspect this item's label/link
    const subOlIdx = liInner.search(/<ol\b[^>]*>/i);
    const headPart = subOlIdx >= 0 ? liInner.slice(0, subOlIdx) : liInner;

    const aMatch = headPart.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
    let title = '';
    let link = undefined;
    let epubType = '';

    if (aMatch) {
      const attrs = parseAttributes(aMatch[1]);
      title = stripTags(aMatch[2]);
      if (attrs.href) {
        link = resolveHref(navBaseDir, attrs.href);
      }
      epubType = attrs['epub:type'] || '';
    } else {
      const spanMatch = headPart.match(/<span\b[^>]*>([\s\S]*?)<\/span>/i);
      title = spanMatch ? stripTags(spanMatch[1]) : stripTags(headPart);
    }

    if (title) {
      const item = { title, level };
      if (link) item.link = link;
      if (epubType) item._epubType = epubType;
      outList.push(item);
    }

    if (subOlIdx >= 0) {
      const subOlTagEnd = liInner.indexOf('>', subOlIdx);
      const subOlClose = liInner.lastIndexOf('</ol>');
      const subInner = subOlClose > subOlTagEnd
        ? liInner.slice(subOlTagEnd + 1, subOlClose)
        : liInner.slice(subOlTagEnd + 1);
      parseNavOl(subInner, navBaseDir, level + 1, outList);
    }
  }
}

function parseNavXhtml(navXml, navPath) {
  const navBaseDir = path.posix.dirname(navPath) === '.' ? '' : path.posix.dirname(navPath);
  const toc = [];
  const pageList = [];
  let startReadingLandmarkPath = null;

  const navRe = /<nav\b([^>]*)>([\s\S]*?)<\/nav>/gi;
  let m;
  while ((m = navRe.exec(navXml)) !== null) {
    const attrs = parseAttributes(m[1]);
    const epubType = (attrs['epub:type'] || attrs.role || attrs.id || '').toLowerCase();
    const inner = m[2];
    const olStart = inner.search(/<ol\b[^>]*>/i);
    if (olStart < 0) continue;
    const olTagEnd = inner.indexOf('>', olStart);
    const olClose = inner.lastIndexOf('</ol>');
    const olInner = olClose > olTagEnd ? inner.slice(olTagEnd + 1, olClose) : inner.slice(olTagEnd + 1);

    if (epubType.includes('toc') && toc.length === 0) {
      parseNavOl(olInner, navBaseDir, 0, toc);
    } else if (epubType.includes('page-list') && pageList.length === 0) {
      parseNavOl(olInner, navBaseDir, 0, pageList);
    } else if (epubType.includes('landmarks')) {
      const landmarks = [];
      parseNavOl(olInner, navBaseDir, 0, landmarks);
      const body = landmarks.find(x =>
        (x._epubType || '').toLowerCase().split(/\s+/).includes('bodymatter')
      );
      if (body && body.link) {
        startReadingLandmarkPath = body.link;
      }
    }
  }

  return {
    toc: toc.map(({ _epubType, ...rest }) => rest),
    pageList: pageList.map(({ _epubType, ...rest }) => rest),
    startReadingLandmarkPath,
  };
}

function parseNcxNavPoints(xml, ncxBaseDir, level, outList) {
  let pos = 0;
  while (pos < xml.length) {
    const openIdx = xml.slice(pos).search(/<navPoint\b[^>]*>/i);
    if (openIdx < 0) break;
    const start = pos + openIdx;
    const tagEnd = xml.indexOf('>', start);
    if (tagEnd < 0) break;

    let depth = 1;
    const tagRe = /<\/?navPoint\b[^>]*>/gi;
    tagRe.lastIndex = tagEnd + 1;
    let endIdx = xml.length;
    let tm;
    while ((tm = tagRe.exec(xml)) !== null) {
      if (tm[0].startsWith('</')) {
        depth--;
        if (depth === 0) {
          endIdx = tm.index;
          pos = tagRe.lastIndex;
          break;
        }
      } else if (!tm[0].endsWith('/>')) {
        depth++;
      }
    }
    if (depth !== 0) pos = xml.length;

    const inner = xml.slice(tagEnd + 1, endIdx);
    const subIdx = inner.search(/<navPoint\b[^>]*>/i);
    const headPart = subIdx >= 0 ? inner.slice(0, subIdx) : inner;

    const textMatch = headPart.match(/<text\b[^>]*>([\s\S]*?)<\/text>/i);
    const contentMatch = headPart.match(/<content\b([^>]*)\/?>/i);
    const title = textMatch ? stripTags(textMatch[1]) : '';
    const src = contentMatch ? parseAttributes(contentMatch[1]).src : '';
    const link = src ? resolveHref(ncxBaseDir, src) : undefined;

    if (title) {
      const item = { title, level };
      if (link) item.link = link;
      outList.push(item);
    }

    if (subIdx >= 0) {
      parseNcxNavPoints(inner.slice(subIdx), ncxBaseDir, level + 1, outList);
    }
  }
}

function parseNcx(ncxXml, ncxPath) {
  const ncxBaseDir = path.posix.dirname(ncxPath) === '.' ? '' : path.posix.dirname(ncxPath);
  const toc = [];
  const pageList = [];

  const navMapMatch = ncxXml.match(/<navMap\b[^>]*>([\s\S]*?)<\/navMap>/i);
  if (navMapMatch) {
    parseNcxNavPoints(navMapMatch[1], ncxBaseDir, 0, toc);
  }

  const pageListMatch = ncxXml.match(/<pageList\b[^>]*>([\s\S]*?)<\/pageList>/i);
  if (pageListMatch) {
    const ptRe = /<pageTarget\b[^>]*>([\s\S]*?)<\/pageTarget>/gi;
    let pm;
    while ((pm = ptRe.exec(pageListMatch[1])) !== null) {
      const textMatch = pm[1].match(/<text\b[^>]*>([\s\S]*?)<\/text>/i);
      const contentMatch = pm[1].match(/<content\b([^>]*)\/?>/i);
      const title = textMatch ? stripTags(textMatch[1]) : '';
      const src = contentMatch ? parseAttributes(contentMatch[1]).src : '';
      if (title && src) {
        pageList.push({ title, link: resolveHref(ncxBaseDir, src), level: 0 });
      }
    }
  }

  return { toc, pageList };
}

/**
 * Parses an EPUB 2 or EPUB 3 file into the exact JSON payload contract
 * required by Microsoft Edge Legacy's BookViewer (BookDataModel / Rendition).
 */
function parseEpubFile(epubFilePath) {
  const zip = new AdmZip(epubFilePath);

  // 1. META-INF/container.xml -> rootfile OPF path
  const containerXml = readZipText(zip, 'META-INF/container.xml');
  if (!containerXml) {
    throw new Error('Invalid EPUB: missing META-INF/container.xml');
  }
  const rootfileMatch = containerXml.match(/<rootfile\b([^>]*)\/?>/i);
  if (!rootfileMatch) {
    throw new Error('Invalid EPUB: missing <rootfile> in container.xml');
  }
  const opfPath = normalizePosixPath(parseAttributes(rootfileMatch[1])['full-path']);
  if (!opfPath) {
    throw new Error('Invalid EPUB: empty rootfile full-path');
  }

  const opfXml = readZipText(zip, opfPath);
  if (!opfXml) {
    throw new Error(`Invalid EPUB: missing OPF at ${opfPath}`);
  }
  const opfBaseDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath);

  // 2. Metadata
  const metadataSection = (opfXml.match(/<metadata\b[^>]*>([\s\S]*?)<\/metadata>/i) || ['', opfXml])[1];
  const title = extractFirstTagText(metadataSection, '(?:dc:)?title') || path.basename(epubFilePath, '.epub');
  const author = extractFirstTagText(metadataSection, '(?:dc:)?creator') || '';
  const publisher = extractFirstTagText(metadataSection, '(?:dc:)?publisher') || '';
  const language = extractFirstTagText(metadataSection, '(?:dc:)?language') || 'zh-CN';
  const identifier = extractFirstTagText(metadataSection, '(?:dc:)?identifier') || '';

  // Parse <meta> properties (EPUB 3 rendition:*, media:*, and EPUB 2 cover meta)
  let isPrepaginated = false;
  let spread = 'auto';
  let mediaOverlaysActiveClass = null;
  let mediaOverlaysPlaybackActiveClass = null;
  let epub2CoverId = null;

  const metaTagRe = /<meta\b([^>]*)(?:\/>|>([\s\S]*?)<\/meta>)/gi;
  let mm;
  while ((mm = metaTagRe.exec(metadataSection)) !== null) {
    const attrs = parseAttributes(mm[1]);
    const val = stripTags(mm[2] || '');
    const prop = (attrs.property || '').toLowerCase();
    const name = (attrs.name || '').toLowerCase();
    const content = attrs.content || '';

    if (prop === 'rendition:layout' && val.toLowerCase() === 'pre-paginated') {
      isPrepaginated = true;
    } else if (prop === 'rendition:spread' && val) {
      spread = val.toLowerCase();
    } else if (prop === 'media:active-class' && val) {
      mediaOverlaysActiveClass = val;
    } else if (prop === 'media:playback-active-class' && val) {
      mediaOverlaysPlaybackActiveClass = val;
    } else if (name === 'cover' && content) {
      epub2CoverId = content;
    } else if (name === 'fixed-layout' && content.toLowerCase() === 'true') {
      isPrepaginated = true;
    }
  }

  // 3. Manifest
  const manifestSection = (opfXml.match(/<manifest\b[^>]*>([\s\S]*?)<\/manifest>/i) || ['', ''])[1];
  const manifestById = new Map();
  let navItem = null;
  let ncxItem = null;
  let coverItem = null;

  const itemRe = /<item\b([^>]*)\/?>/gi;
  let im;
  while ((im = itemRe.exec(manifestSection)) !== null) {
    const attrs = parseAttributes(im[1]);
    if (!attrs.id || !attrs.href) continue;
    const resolvedHref = resolveHref(opfBaseDir, attrs.href);
    const props = (attrs.properties || '').toLowerCase().split(/\s+/).filter(Boolean);
    const mediaType = (attrs['media-type'] || '').toLowerCase();
    const entry = findZipEntry(zip, resolvedHref);
    const fileSize = entry ? Math.max(1, entry.header.size || entry.getData().length) : 1024;

    const itemObj = {
      id: attrs.id,
      href: resolvedHref,
      mediaType,
      properties: props,
      mediaOverlayId: attrs['media-overlay'] || null,
      fileSize,
    };
    manifestById.set(attrs.id, itemObj);

    if (props.includes('nav')) navItem = itemObj;
    if (mediaType === 'application/x-dtbncx+xml') ncxItem = itemObj;
    if (props.includes('cover-image')) coverItem = itemObj;
  }

  if (!coverItem && epub2CoverId && manifestById.has(epub2CoverId)) {
    const candidate = manifestById.get(epub2CoverId);
    if (candidate.mediaType.startsWith('image/')) {
      coverItem = candidate;
    }
  }
  if (!coverItem) {
    for (const item of manifestById.values()) {
      if (item.mediaType.startsWith('image/') && /cover/i.test(item.id + ' ' + item.href)) {
        coverItem = item;
        break;
      }
    }
  }

  // 4. Spine
  const spineMatch = opfXml.match(/<spine\b([^>]*)>([\s\S]*?)<\/spine>/i);
  if (!spineMatch) {
    throw new Error('Invalid EPUB: missing <spine> in OPF');
  }
  const spineAttrs = parseAttributes(spineMatch[1]);
  const spineInner = spineMatch[2];
  const isPageProgressionDirectionRightToLeft = (spineAttrs['page-progression-direction'] || '').toLowerCase() === 'rtl';

  if (!ncxItem && spineAttrs.toc && manifestById.has(spineAttrs.toc)) {
    ncxItem = manifestById.get(spineAttrs.toc);
  }

  const spines = [];
  let containsScripts = false;
  const itemrefRe = /<itemref\b([^>]*)\/?>/gi;
  let ir;
  while ((ir = itemrefRe.exec(spineInner)) !== null) {
    const attrs = parseAttributes(ir[1]);
    const item = manifestById.get(attrs.idref);
    if (!item) continue;

    const props = (attrs.properties || '').toLowerCase().split(/\s+/).filter(Boolean);
    let itemPrepaginated = null;
    if (props.includes('rendition:layout-pre-paginated')) itemPrepaginated = true;
    else if (props.includes('rendition:layout-reflowable')) itemPrepaginated = false;

    let pageSpreadPosition = null;
    if (props.includes('page-spread-left') || props.includes('rendition:page-spread-left')) {
      pageSpreadPosition = 'Left';
    } else if (props.includes('page-spread-right') || props.includes('rendition:page-spread-right')) {
      pageSpreadPosition = 'Right';
    } else if (props.includes('rendition:page-spread-center')) {
      pageSpreadPosition = 'Center';
    }

    if (item.properties.includes('scripted')) {
      containsScripts = true;
    }

    // BookViewer's DocumentMediaTypeParser expects "application/xhtml+xml" for HTML/XHTML
    let normalizedMediaType = item.mediaType;
    if (normalizedMediaType === 'text/html' || normalizedMediaType === 'application/html+xml') {
      normalizedMediaType = 'application/xhtml+xml';
    }

    let mediaOverlaysHref = null;
    if (item.mediaOverlayId && manifestById.has(item.mediaOverlayId)) {
      mediaOverlaysHref = manifestById.get(item.mediaOverlayId).href;
    }

    spines.push({
      id: item.id,
      href: item.href,
      mediaType: normalizedMediaType,
      nonLinear: (attrs.linear || '').toLowerCase() === 'no',
      fileSize: item.fileSize,
      isPrepaginated: itemPrepaginated,
      pageSpreadPosition,
      mediaOverlaysHref,
    });
  }

  if (spines.length === 0) {
    throw new Error('Invalid EPUB: empty spine');
  }

  // 5. Table of Contents, PageList, Landmarks (EPUB 3 NAV -> EPUB 2 NCX -> OPF Guide)
  let toc = [];
  let pageList = [];
  let startReadingLandmarkPath = null;

  if (navItem) {
    const navXml = readZipText(zip, navItem.href);
    if (navXml) {
      const parsedNav = parseNavXhtml(navXml, navItem.href);
      toc = parsedNav.toc;
      pageList = parsedNav.pageList;
      startReadingLandmarkPath = parsedNav.startReadingLandmarkPath;
    }
  }

  if ((toc.length === 0 || pageList.length === 0) && ncxItem) {
    const ncxXml = readZipText(zip, ncxItem.href);
    if (ncxXml) {
      const parsedNcx = parseNcx(ncxXml, ncxItem.href);
      if (toc.length === 0) toc = parsedNcx.toc;
      if (pageList.length === 0) pageList = parsedNcx.pageList;
    }
  }

  // OPF <guide> fallback for startReadingLandmarkPath (EPUB 2)
  if (!startReadingLandmarkPath) {
    const guideMatch = opfXml.match(/<guide\b[^>]*>([\s\S]*?)<\/guide>/i);
    if (guideMatch) {
      const refRe = /<reference\b([^>]*)\/?>/gi;
      let rm;
      while ((rm = refRe.exec(guideMatch[1])) !== null) {
        const attrs = parseAttributes(rm[1]);
        if ((attrs.type || '').toLowerCase() === 'text' && attrs.href) {
          startReadingLandmarkPath = resolveHref(opfBaseDir, attrs.href);
          break;
        }
      }
    }
  }

  // Fallback TOC from linear spine items if book has no TOC at all
  if (toc.length === 0) {
    spines.filter(s => !s.nonLinear).forEach((s, idx) => {
      toc.push({
        title: `Section ${idx + 1}`,
        link: s.href,
        level: 0,
      });
    });
  }

  const rendition = {
    productVersion: '1.0',
    language,
    isTitleTextDirectionRightToLeft: false,
    isPrepaginated,
    spread,
    isPageProgressionDirectionRightToLeft,
    containsScripts,
    startReadingLandmarkPath,
    mediaOverlaysActiveClass,
    mediaOverlaysPlaybackActiveClass,
    rightsRestrictions: {
      isDrmProtected: false,
      textToSpeechDisabled: false,
      maxWordCopyCount: null,
    },
    spines,
  };

  return {
    title,
    author,
    publisher,
    language,
    identifier,
    coverHref: coverItem ? coverItem.href : null,
    coverMediaType: coverItem ? coverItem.mediaType : null,
    rendition,
    toc,
    pageList,
  };
}

module.exports = {
  parseEpubFile,
  findZipEntry,
  normalizePosixPath,
  encodeHrefPath,
};
