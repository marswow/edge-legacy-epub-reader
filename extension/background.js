/**
 * Edge Legacy EPUB Reader - MV3 Background Service Worker
 *
 * Why direct `file:///*.epub` navigation otherwise triggers a download:
 *   Modern Chromium/Edge removed the built-in EPUB viewer, so `application/epub+zip`
 *   is treated as an unrenderable download and the temporary tab is auto-closed
 *   BEFORE content scripts ever run.
 *
 * Bulletproof interception strategy:
 *   1. `webNavigation.onBeforeNavigate` tries to redirect the tab in-place early.
 *   2. `downloads.onCreated` cancels & erases bogus `.epub` downloads AND checks
 *      `chrome.tabs.query` (no fragile timer race!) — if no live reader tab is
 *      already open for that URL, it opens `reader.html?url=...` immediately.
 *   3. `tabs.onUpdated` acts as a safe fallback.
 *   4. Context menu on `.epub` links.
 */

const DEFAULT_SETTINGS = {
  openMode: 'auto', // 'auto' | 'server' | 'offline'
  serverUrl: 'http://127.0.0.1:18420',
  interceptFileUrls: true,
  interceptWebUrls: false,
};

const openingUrls = new Map();

function isEpubUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (rawUrl.startsWith(chrome.runtime.getURL(''))) return false;
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) return false;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/api\/books\/[^/]+\/download/i.test(rawUrl)) {
    return false; // Never hijack explicit "Download EPUB" from our own reader
  }
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'file:' && u.protocol !== 'http:' && u.protocol !== 'https:') {
      return false;
    }
    return /\.epub$/i.test(decodeURIComponent(u.pathname));
  } catch {
    return false;
  }
}

async function getSettings() {
  try {
    const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS, ...stored };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function buildReaderUrl(targetUrl) {
  return chrome.runtime.getURL(`reader.html?url=${encodeURIComponent(targetUrl)}`);
}

async function shouldIntercept(url) {
  if (!isEpubUrl(url)) return false;
  const settings = await getSettings();
  const isFile = url.startsWith('file://');
  if (isFile && !settings.interceptFileUrls) return false;
  if (!isFile && !settings.interceptWebUrls) return false;
  return true;
}

async function ensureReaderTabOpen(targetUrl, preferTabId) {
  const readerUrl = buildReaderUrl(targetUrl);

  // Check if a live reader tab for this exact URL already exists
  try {
    const tabs = await chrome.tabs.query({});
    if (tabs.some(t => t.url === readerUrl || t.pendingUrl === readerUrl)) {
      return;
    }
  } catch {}

  // Try updating the originating tab first if provided and still alive
  if (typeof preferTabId === 'number') {
    try {
      await chrome.tabs.update(preferTabId, { url: readerUrl, active: true });
      return;
    } catch {
      // Tab was already auto-closed by Chromium when converting to a download — fall through!
    }
  }

  // Prevent concurrent duplicate tab creation within 400ms
  const now = Date.now();
  const last = openingUrls.get(targetUrl) || 0;
  if (now - last < 400) return;
  openingUrls.set(targetUrl, now);

  try {
    await chrome.tabs.create({ url: readerUrl, active: true });
  } catch {}
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(null);
  const toSet = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[k] === undefined) toSet[k] = v;
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.sync.set(toSet);
  }

  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'open-epub-link',
        title: '使用 Edge 经典 EPUB 阅读器打开',
        contexts: ['link'],
        targetUrlPatterns: ['*://*/*.epub*', 'file:///*.epub*', 'file:///*.EPUB*'],
      });
    });
  } catch {}
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'open-epub-link' && info.linkUrl) {
    const readerUrl = buildReaderUrl(info.linkUrl);
    chrome.tabs.create({ url: readerUrl, index: tab ? tab.index + 1 : undefined });
  }
});

// 1. Early top-level navigation interception (before Chromium turns it into a download)
if (chrome.webNavigation && chrome.webNavigation.onBeforeNavigate) {
  chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
    if (details.frameId !== 0 || !details.url) return;
    if (!(await shouldIntercept(details.url))) return;
    await ensureReaderTabOpen(details.url, details.tabId);
  });
}

// 2. Download interception (cancels & erases bogus file:///*.epub downloads and opens reader!)
if (chrome.downloads && chrome.downloads.onCreated) {
  chrome.downloads.onCreated.addListener(async (item) => {
    if (!item || !item.url) return;
    if (item.byExtensionId) return;
    const targetUrl = item.finalUrl || item.url;
    const isEpubMime = String(item.mime || '').toLowerCase() === 'application/epub+zip';
    const isEpubFile = /\.epub$/i.test(item.filename || '');
    if (!isEpubUrl(targetUrl) && !(targetUrl.startsWith('file://') && (isEpubMime || isEpubFile))) {
      return;
    }
    const settings = await getSettings();
    const isFile = targetUrl.startsWith('file://');
    if (isFile && !settings.interceptFileUrls) return;
    if (!isFile && !settings.interceptWebUrls) return;

    // Cancel & remove the duplicate download entry so Downloads stays completely clean
    try { await chrome.downloads.cancel(item.id); } catch {}
    try { await chrome.downloads.erase({ id: item.id }); } catch {}

    await ensureReaderTabOpen(targetUrl, null);
  });
}

// 3. Fallback tab URL listener
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const candidateUrl = changeInfo.url || (changeInfo.status === 'loading' ? tab.url : null);
  if (!candidateUrl || !(await shouldIntercept(candidateUrl))) return;
  const readerUrl = buildReaderUrl(candidateUrl);
  if (tab.url === readerUrl) return;
  await ensureReaderTabOpen(candidateUrl, tabId);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;
  if (msg.type === 'check-server') {
    const serverUrl = String(msg.serverUrl || DEFAULT_SETTINGS.serverUrl).replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);
    fetch(`${serverUrl}/api/health`, { signal: controller.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        clearTimeout(timer);
        sendResponse({ ok: Boolean(data && data.app === 'edge-legacy-epub-reader'), data });
      })
      .catch(() => {
        clearTimeout(timer);
        sendResponse({ ok: false });
      });
    return true;
  }
  return false;
});
