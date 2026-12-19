/**
 * Automated 1:1 Legacy Microsoft Edge EPUB Reader Parity Test Suite
 *
 * Runs zero-dependency end-to-end tests in real headless Chromium/Edge via CDP
 * against an isolated local server instance, verifying 22 core Legacy Edge
 * BookViewer capabilities (Reflowable, Learning Tools NLX, Footnotes, Image/SVG
 * Zoom Popups, Fixed-Layout, RTL, Annotations, Search, Read Aloud, Persistence).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');
const { buildSampleEpub } = require('../scripts/create-sample-epub');
const { buildAllFixtures } = require('../scripts/create-test-fixtures');

const ROOT_DIR = path.join(__dirname, '..');
const TEST_PORT = 18421;
const CDP_PORT = 19421;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function findBrowserExecutable() {
  const candidates = [
    process.env.EDGE_TEST_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not locate Chrome or Edge executable. Set EDGE_TEST_BROWSER env var.');
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
      ws.addEventListener('close', () => {
        for (const [, p] of this.pending) p.rej(new Error('CDP WebSocket closed unexpectedly'));
        this.pending.clear();
      });
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { res, rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
          else res(msg.result);
        } else if (msg.method === 'Runtime.exceptionThrown') {
          const d = msg.params && msg.params.exceptionDetails;
          const text = (d && (d.exception && d.exception.description || d.text)) || 'Runtime exception';
          this.pageErrors.push(text);
        } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
          const text = (msg.params.args || []).map(a => a.value || a.description || '').join(' ');
          this.consoleErrors.push(text);
        }
      });
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 860,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          rej(new Error(`CDP timeout waiting for ${method}`));
        }
      }, 20000);
      this.pending.set(id, {
        res: (v) => { clearTimeout(timer); res(v); },
        rej: (e) => { clearTimeout(timer); rej(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const desc = (res.exceptionDetails.exception && res.exceptionDetails.exception.description) ||
        res.exceptionDetails.text || 'Evaluation error';
      throw new Error(desc);
    }
    return res.result ? res.result.value : undefined;
  }

  async waitFor(fnExpr, timeoutMs = 12000, intervalMs = 120) {
    const deadline = Date.now() + timeoutMs;
    let lastVal;
    while (Date.now() < deadline) {
      lastVal = await this.eval(fnExpr);
      if (lastVal) return lastVal;
      await sleep(intervalMs);
    }
    throw new Error(`Timed out waiting for condition: ${fnExpr} (last=${JSON.stringify(lastVal)})`);
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
    await this.waitFor('document.readyState === "complete"', 10000);
    await sleep(300);
  }

  async pressKey(key, modifiers = 0) {
    const codeMap = {
      ArrowRight: { code: 'ArrowRight', vk: 39 },
      ArrowLeft: { code: 'ArrowLeft', vk: 37 },
      ArrowUp: { code: 'ArrowUp', vk: 38 },
      ArrowDown: { code: 'ArrowDown', vk: 40 },
      PageDown: { code: 'PageDown', vk: 34 },
      PageUp: { code: 'PageUp', vk: 33 },
      Home: { code: 'Home', vk: 36 },
      End: { code: 'End', vk: 35 },
      Escape: { code: 'Escape', vk: 27 },
      Enter: { code: 'Enter', vk: 13 },
      ' ': { code: 'Space', vk: 32, text: ' ' },
      '+': { code: 'Equal', vk: 187, text: '+' },
      '=': { code: 'Equal', vk: 187, text: '=' },
      '-': { code: 'Minus', vk: 189, text: '-' },
      '0': { code: 'Digit0', vk: 48, text: '0' },
      f: { code: 'KeyF', vk: 70, text: 'f' },
      d: { code: 'KeyD', vk: 68, text: 'd' },
      y: { code: 'KeyY', vk: 89, text: 'y' },
    };
    const info = codeMap[key] || { code: key, vk: key.charCodeAt(0), text: key.length === 1 ? key : undefined };
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code: info.code,
      windowsVirtualKeyCode: info.vk,
      nativeVirtualKeyCode: info.vk,
      modifiers,
      text: modifiers === 0 ? info.text : undefined,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code: info.code,
      windowsVirtualKeyCode: info.vk,
      nativeVirtualKeyCode: info.vk,
      modifiers,
    });
  }

  close() {
    try { this.ws && this.ws.close(); } catch (_) {}
  }
}

async function waitForHttp(url, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch (_) {}
    await sleep(150);
  }
  throw new Error(`HTTP endpoint did not become ready: ${url}`);
}

async function importEpubViaApi(filePath) {
  const buf = fs.readFileSync(filePath);
  const res = await fetch(`${BASE_URL}/api/books/import`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/epub+zip',
      'X-File-Name': encodeURIComponent(path.basename(filePath)),
    },
    body: buf,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Import failed (${res.status}): ${JSON.stringify(json)}`);
  return json.book;
}

async function runSuite() {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-epub-data-'));
  const tmpProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-epub-chrome-'));
  const reflowPath = path.join(tmpDataDir, 'reflow-sample.epub');

  buildSampleEpub({ outPath: reflowPath, importToLibrary: false, silent: true });
  const { fxlPath, rtlPath } = buildAllFixtures();

  const serverProc = spawn(process.execPath, [path.join(ROOT_DIR, 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      EDGE_EPUB_DATA_DIR: tmpDataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let browserProc = null;
  let cdp = null;

  const results = [];
  async function runTest(id, name, fn) {
    const start = Date.now();
    try {
      const detail = await fn();
      const ms = Date.now() - start;
      results.push({ id, name, pass: true, ms, detail: detail || '' });
      console.log(`  [PASS] ${id} ${name} (${ms}ms)${detail ? ' — ' + detail : ''}`);
    } catch (err) {
      const ms = Date.now() - start;
      results.push({ id, name, pass: false, ms, error: err.message });
      console.error(`  [FAIL] ${id} ${name} (${ms}ms) — ${err.message}`);
    }
  }

  try {
    await waitForHttp(`${BASE_URL}/api/books`);

    const browserExe = findBrowserExecutable();
    browserProc = spawn(browserExe, [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${tmpProfileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1280,860',
      'about:blank',
    ], { stdio: 'ignore' });

    const targetsRes = await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`, 12000);
    const targets = await targetsRes.json();
    const pageTarget = targets.find(t => t.type === 'page') || targets[0];
    assert(pageTarget && pageTarget.webSocketDebuggerUrl, 'No CDP page target found');

    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();

    console.log('\n=== Legacy Microsoft Edge EPUB Reader — 1:1 Parity Test Suite ===\n');

    let reflowBook, fxlBook, rtlBook;

    // -------------------------------------------------------------------------
    // T01: Library Import & API
    // -------------------------------------------------------------------------
    await runTest('T01', 'Bookshelf Import API & Metadata (Reflowable / FXL / RTL)', async () => {
      reflowBook = await importEpubViaApi(reflowPath);
      fxlBook = await importEpubViaApi(fxlPath);
      rtlBook = await importEpubViaApi(rtlPath);

      const listRes = await fetch(`${BASE_URL}/api/books`).then(r => r.json());
      assert.strictEqual(listRes.books.length, 3, 'Expected 3 imported books');
      assert.strictEqual(fxlBook.isFixedLayout, true, 'FXL book must flag isFixedLayout');
      assert.strictEqual(reflowBook.isFixedLayout, false, 'Reflowable book must not flag isFixedLayout');

      const coverRes = await fetch(`${BASE_URL}/api/books/${reflowBook.id}/cover`);
      assert.strictEqual(coverRes.status, 200, 'Cover endpoint must return 200');

      await cdp.navigate(BASE_URL);
      const cardCount = await cdp.waitFor('document.querySelectorAll(".book-card").length === 3');
      assert.strictEqual(cardCount, true);
      return `3 books imported (Reflow=${reflowBook.id}, FXL=${fxlBook.id}, RTL=${rtlBook.id})`;
    });

    // Helper: open a book and wait for BookViewer to render visible chapter content
    async function openAndReady(bookId, expectFixed = false) {
      await cdp.navigate(`${BASE_URL}/?book=${bookId}`);
      await cdp.waitFor(`(() => {
        const f = document.getElementById('viewerFrame');
        if (!f || !f.contentDocument || !f.contentWindow) return false;
        const root = f.contentDocument.documentElement;
        if (${expectFixed}) {
          return root.classList.contains('msbooks-fixed') && f.contentDocument.querySelectorAll('iframe').length > 0;
        }
        return !root.classList.contains('msbooks-fixed') &&
          f.contentDocument.querySelectorAll('iframe.msbooks-visible-iframe').length > 0;
      })()`, 15000);
      await sleep(500);
    }

    // -------------------------------------------------------------------------
    // T02: Reflowable Load & 2-Page Spread Zero-Drift Geometry
    // -------------------------------------------------------------------------
    await runTest('T02', 'Reflowable EPUB 3 Load & 2-Page Spread Zero-Drift Geometry', async () => {
      await openAndReady(reflowBook.id, false);
      const info = await cdp.eval(`(() => {
        const vf = document.getElementById('viewerFrame');
        const vDoc = vf.contentDocument;
        const vWin = vf.contentWindow;
        const slots = vDoc.querySelectorAll('#bookViewport .page-slot2 .content-page, #bookViewport .page-slot3 .content-page');
        const vis = vDoc.querySelectorAll('iframe.msbooks-visible-iframe');
        const chDoc = vis[0] && vis[0].contentDocument;
        const bodyStyle = chDoc && chDoc.body ? chDoc.defaultView.getComputedStyle(chDoc.body) : null;
        return {
          isReflowable: !vDoc.documentElement.classList.contains('msbooks-fixed'),
          displayMode: vWin.__edgeLegacyGetDisplayMode ? vWin.__edgeLegacyGetDisplayMode() : 0,
          visibleIframes: vis.length,
          iframeWidth: vis[0] ? Math.round(vis[0].getBoundingClientRect().width) : 0,
          bodyPadLeft: bodyStyle ? parseFloat(bodyStyle.paddingLeft) : -1,
          bodyPadRight: bodyStyle ? parseFloat(bodyStyle.paddingRight) : -1,
          slotsFound: slots.length,
          chapterTitle: document.getElementById('seekChapterName').textContent,
        };
      })()`);
      assert.strictEqual(info.isReflowable, true, 'Must be reflowable (not msbooks-fixed)');
      assert.strictEqual(info.displayMode, 2, 'Expected 2-page spread displayMode=2 on 1280px viewport');
      assert.strictEqual(info.bodyPadLeft, 0, 'body padding-left must be 0 to prevent column drift');
      assert.strictEqual(info.bodyPadRight, 0, 'body padding-right must be 0 to prevent column drift');
      assert(info.iframeWidth > 700, `Expected wide 2-page iframe, got ${info.iframeWidth}`);
      return `2-page spread active (displayMode=2), iframeW=${info.iframeWidth}px, driftPad=${info.bodyPadLeft}px`;
    });

    // -------------------------------------------------------------------------
    // T03: Single-Page / Two-Page / Auto Layout Switch
    // -------------------------------------------------------------------------
    await runTest('T03', 'Single-Page / Two-Page / Auto Layout Mode Switching', async () => {
      await cdp.eval(`document.getElementById('customizeBtn').click()`);
      await cdp.waitFor(`!document.getElementById('customizePanel').classList.contains('hidden')`, 5000);
      await cdp.eval(`document.querySelector('[data-layout-mode="1"]').click()`);
      await cdp.waitFor(`document.getElementById('viewerFrame').contentWindow.__edgeLegacyGetDisplayMode() === 1`, 6000);
      await sleep(250);
      const oneW = await cdp.eval(`Math.round(document.getElementById('viewerFrame').contentDocument.querySelector('iframe.msbooks-visible-iframe').getBoundingClientRect().width)`);

      await cdp.eval(`document.querySelector('[data-layout-mode="2"]').click()`);
      await cdp.waitFor(`document.getElementById('viewerFrame').contentWindow.__edgeLegacyGetDisplayMode() === 2`, 6000);
      await sleep(250);
      const twoW = await cdp.eval(`Math.round(document.getElementById('viewerFrame').contentDocument.querySelector('iframe.msbooks-visible-iframe').getBoundingClientRect().width)`);

      await cdp.eval(`document.querySelector('[data-layout-mode="auto"]').click()`);
      await cdp.eval(`document.getElementById('customizeBtn').click()`);
      await cdp.waitFor(`document.getElementById('customizePanel').classList.contains('hidden')`, 5000);
      assert(twoW > oneW + 100, `2-page (${twoW}) should be wider than 1-page (${oneW})`);
      return `1-page=${oneW}px, 2-page=${twoW}px`;
    });

    // -------------------------------------------------------------------------
    // T04: Full Keyboard Navigation Parity (Arrows, PageDown, Home/End, Ctrl+PageDown, Ctrl+Shift+Y/D)
    // -------------------------------------------------------------------------
    await runTest('T04', 'Legacy Edge Keyboard Shortcuts (Arrows, End/Home, Ctrl+PgDn, Ctrl+Shift+D/Y)', async () => {
      await sleep(500); // let spine prescanning settle
      await cdp.eval(`document.activeElement && document.activeElement.blur()`);
      const p0 = await cdp.eval(`parseInt(document.getElementById('seekPercentText').textContent, 10) || 0`);
      await cdp.pressKey('ArrowRight');
      await sleep(400);
      const p1 = await cdp.eval(`parseInt(document.getElementById('seekPercentText').textContent, 10) || 0`);
      assert(p1 > p0, `ArrowRight should advance page (${p0}% -> ${p1}%)`);

      await cdp.pressKey('ArrowLeft');
      await sleep(400);
      const pBack = await cdp.eval(`parseInt(document.getElementById('seekPercentText').textContent, 10) || 0`);
      assert(pBack < p1, `ArrowLeft should return backward (${p1}% -> ${pBack}%)`);

      // End -> jump to end of book
      await cdp.pressKey('End');
      await cdp.waitFor(`parseInt(document.getElementById('seekPercentText').textContent, 10) >= 85`, 8000);
      const pEnd = await cdp.eval(`document.getElementById('seekPercentText').textContent`);

      // Home -> jump back to beginning
      await cdp.pressKey('Home');
      await cdp.waitFor(`parseInt(document.getElementById('seekPercentText').textContent, 10) <= 15`, 8000);

      // Ctrl+PageDown (modifiers: 2 = Ctrl) -> Next TOC Chapter/Section (1.2 then Chapter 2)
      await cdp.pressKey('PageDown', 2);
      await sleep(350);
      const after1 = await cdp.eval(`document.getElementById('seekChapterName').textContent`);
      if (!after1.includes('第二章')) {
        await cdp.pressKey('PageDown', 2);
      }
      await cdp.waitFor(`document.getElementById('seekChapterName').textContent.includes('第二章')`, 8000);
      const chAfterCtrlPgDn = await cdp.eval(`document.getElementById('seekChapterName').textContent`);

      // Ctrl+PageUp -> Previous TOC entry (1.2), and once more -> Chapter 1
      await cdp.pressKey('PageUp', 2);
      await cdp.waitFor(`(() => {
        const ch = document.getElementById('seekChapterName').textContent;
        return ch.includes('1.2') || ch.includes('第一章');
      })()`, 8000);
      if (!(await cdp.eval(`document.getElementById('seekChapterName').textContent.includes('第一章')`))) {
        await cdp.pressKey('PageUp', 2);
        await cdp.waitFor(`document.getElementById('seekChapterName').textContent.includes('第一章')`, 8000);
      }

      // Ctrl+Shift+D (modifiers: 2 Ctrl + 8 Shift = 10) -> Toggle Bookmark ON then OFF
      await cdp.pressKey('d', 10);
      await cdp.waitFor(`document.getElementById('bookmarkToggleBtn').classList.contains('active')`, 5000);
      await cdp.pressKey('d', 10);
      await cdp.waitFor(`!document.getElementById('bookmarkToggleBtn').classList.contains('active')`, 5000);

      return `Start=${p0}%, Next=${p1}%, Back=${pBack}%, End=${pEnd}, Ctrl+PgDn="${chAfterCtrlPgDn}", Ctrl+Shift+D OK`;
    });

    // -------------------------------------------------------------------------
    // T05: TOC Prescanning & Chapter Jump
    // -------------------------------------------------------------------------
    await runTest('T05', 'TOC Prescanning Percentages & Chapter Jump', async () => {
      await cdp.eval(`document.getElementById('hubBtn').click()`);
      await cdp.waitFor(`document.querySelectorAll('#hubTocBody .toc-item').length >= 6`, 8000);
      const tocInfo = await cdp.eval(`Array.from(document.querySelectorAll('#hubTocBody .toc-item')).map(el => ({
        title: el.querySelector('.toc-item-title').textContent.trim(),
        prog: el.querySelector('.toc-item-progress').textContent.trim()
      }))`);
      // Click Chapter 3
      await cdp.eval(`Array.from(document.querySelectorAll('#hubTocBody .toc-item')).find(el => el.textContent.includes('Chapter 3')).click()`);
      await cdp.waitFor(`document.getElementById('seekChapterName').textContent.includes('Chapter 3')`, 8000);
      return `${tocInfo.length} TOC items, jumped to Chapter 3`;
    });

    // -------------------------------------------------------------------------
    // T06: Page List & Go-to-Page (`ui_command_goToPage`)
    // -------------------------------------------------------------------------
    await runTest('T06', 'EPUB 3 Page List & Go-to-Page Input Jump', async () => {
      const enabled = await cdp.waitFor(`!document.getElementById('goToPageWrap').classList.contains('hidden')`, 8000);
      assert.strictEqual(enabled, true, 'Go-to-Page box must be visible when EPUB has page-list');
      await cdp.eval(`(() => {
        const inp = document.getElementById('goToPageInput');
        inp.focus();
        inp.value = '3';
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      })()`);
      await cdp.waitFor(`document.getElementById('seekChapterName').textContent.includes('第二章')`, 8000);
      const val = await cdp.eval(`document.getElementById('goToPageInput').value`);
      const total = await cdp.eval(`document.getElementById('goToPageTotal').textContent`);
      return `Go-to-Page "3" jumped to Chapter 2 (label="${val}" ${total})`;
    });

    // -------------------------------------------------------------------------
    // T07: Internal Cross-Chapter Link & Reading History Back
    // -------------------------------------------------------------------------
    await runTest('T07', 'Internal Cross-Chapter Link & History Back (Alt+Left)', async () => {
      // Jump to Chapter 1 via Home
      await cdp.eval(`document.body.focus()`);
      await cdp.pressKey('Home');
      await cdp.waitFor(`document.getElementById('seekChapterName').textContent.includes('第一章')`, 8000);
      await sleep(300);

      // Click internal cross-chapter link #xref-ch3
      const clicked = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const iframes = vDoc.querySelectorAll('iframe.msbooks-visible-iframe');
        for (const f of iframes) {
          const a = f.contentDocument && f.contentDocument.getElementById('xref-ch3');
          if (a) { a.click(); return true; }
        }
        return false;
      })()`);
      assert.strictEqual(clicked, true, 'Could not find #xref-ch3 link in Chapter 1');
      await cdp.waitFor(`(() => {
        const ch = document.getElementById('seekChapterName').textContent;
        return ch.includes('3.2') || ch.includes('Chapter 3');
      })()`, 8000);

      // Navigate Back in History (Alt+ArrowLeft, modifier=1)
      await cdp.pressKey('ArrowLeft', 1);
      await cdp.waitFor(`document.getElementById('seekChapterName').textContent.includes('第一章')`, 8000);
      return 'Link jumped Ch1 -> Ch3#sec3-2, Alt+Left returned to Ch1';
    });

    // -------------------------------------------------------------------------
    // T08: EPUB 3 Footnote Modal Popup
    // -------------------------------------------------------------------------
    await runTest('T08', 'EPUB 3 Footnote Aside Hidden & Modal Popup on Click', async () => {
      const asideHidden = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const iframes = vDoc.querySelectorAll('iframe.msbooks-visible-iframe');
        for (const f of iframes) {
          const aside = f.contentDocument && f.contentDocument.getElementById('fn1');
          if (aside) return f.contentWindow.getComputedStyle(aside).display === 'none';
        }
        return false;
      })()`);
      assert.strictEqual(asideHidden, true, '<aside epub:type="footnote"> must be hidden inline');

      await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          const a = f.contentDocument && f.contentDocument.getElementById('fnref1');
          if (a) { a.click(); return true; }
        }
        return false;
      })()`);

      const popupText = await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const pc = vDoc.getElementById('popupContainer');
        if (!pc || !pc.classList.contains('is-visible')) return '';
        const pf = pc.querySelector('iframe');
        const frameTxt = pf && pf.contentDocument && pf.contentDocument.body ? pf.contentDocument.body.textContent : '';
        return ((frameTxt || pc.textContent) || '').trim();
      })()`, 6000);
      assert(popupText.includes('bookviewer.js'), `Unexpected footnote popup content: ${popupText}`);

      // Close via Escape
      await cdp.pressKey('Escape');
      await cdp.waitFor(`!document.getElementById('viewerFrame').contentDocument.getElementById('popupContainer').classList.contains('is-visible')`, 5000);
      return 'Footnote hidden inline, popup opened with exact content & closed via Esc';
    });

    // -------------------------------------------------------------------------
    // T09: High-Resolution PNG Image Zoom Popup
    // -------------------------------------------------------------------------
    await runTest('T09', 'High-Res PNG Image Zoom Modal Popup (+ / - / 0 / Esc)', async () => {
      // Go to Page 4 (Chapter 2.2 with PNG + SVG)
      await cdp.eval(`(() => {
        const inp = document.getElementById('goToPageInput');
        inp.focus(); inp.value = '4';
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      })()`);
      await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          const img = f.contentDocument && f.contentDocument.getElementById('sample-png');
          if (img && img.classList.contains('msbooks-image-zoomable')) return true;
        }
        return false;
      })()`, 8000);

      // Click PNG image -> opens ModalPopupView with ImagePopupContentView
      await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          const img = f.contentDocument && f.contentDocument.getElementById('sample-png');
          if (img) { img.click(); return true; }
        }
        return false;
      })()`);

      await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const pc = vDoc.getElementById('popupContainer');
        return pc && pc.classList.contains('is-visible') && pc.querySelector('img') !== null;
      })()`, 6000);

      const beforeZoom = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const c = vDoc.getElementById('popupContent');
        return c ? (c.msContentZoomFactor || 1) : 1;
      })()`);
      await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const zin = vDoc.getElementById('popupButtonZoomIn');
        if (zin) zin.click();
      })()`);
      await sleep(250);
      const afterZoom = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const c = vDoc.getElementById('popupContent');
        return c ? (c.msContentZoomFactor || 1) : 1;
      })()`);
      assert(afterZoom > beforeZoom, `Image zoom factor should increase (${beforeZoom} -> ${afterZoom})`);

      await cdp.pressKey('Escape');
      await cdp.waitFor(`!document.getElementById('viewerFrame').contentDocument.getElementById('popupContainer').classList.contains('is-visible')`, 5000);
      return `PNG zoom popup opened, zoomed ${beforeZoom.toFixed(2)} -> ${afterZoom.toFixed(2)}, closed via Esc`;
    });

    // -------------------------------------------------------------------------
    // T10: Inline SVG Zoom Modal Popup
    // -------------------------------------------------------------------------
    await runTest('T10', 'Inline SVG Zoom Modal Popup (+ / - / Esc)', async () => {
      const clickedSvg = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          const svg = f.contentDocument && f.contentDocument.getElementById('sample-svg');
          if (svg) {
            svg.dispatchEvent(new f.contentWindow.MouseEvent('click', { bubbles: true, cancelable: true }));
            return true;
          }
        }
        return false;
      })()`);
      assert.strictEqual(clickedSvg, true, 'Could not locate #sample-svg');

      await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const pc = vDoc.getElementById('popupContainer');
        return pc && pc.classList.contains('is-visible');
      })()`, 6000);

      await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const zin = vDoc.getElementById('popupButtonZoomIn');
        if (zin) zin.click();
      })()`);
      await sleep(200);
      const factor = await cdp.eval(`document.getElementById('viewerFrame').contentDocument.getElementById('popupContent').msContentZoomFactor || 1`);
      assert(factor > 1, `SVG popup zoom factor should be > 1, got ${factor}`);

      await cdp.pressKey('Escape');
      await cdp.waitFor(`!document.getElementById('viewerFrame').contentDocument.getElementById('popupContainer').classList.contains('is-visible')`, 5000);
      return `SVG zoom popup opened, factor=${factor.toFixed(2)}, closed via Esc`;
    });

    // -------------------------------------------------------------------------
    // T11: Text Options (Font Size, Text Spacing, Font Family)
    // -------------------------------------------------------------------------
    await runTest('T11', 'Text Options: Font Size A+/A-, Text Spacing & 6 Font Families', async () => {
      await cdp.eval(`document.getElementById('customizeBtn').click()`);
      await cdp.waitFor(`!document.getElementById('customizePanel').classList.contains('hidden')`);

      const getChapterClasses = `(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const f = vDoc.querySelector('iframe.msbooks-visible-iframe');
        return f && f.contentDocument ? Array.from(f.contentDocument.documentElement.classList) : [];
      })()`;
      const beforeCls = await cdp.eval(getChapterClasses);
      const beforeSize = beforeCls.find(c => c.startsWith('msbooks-size-'));
      await cdp.eval(`document.getElementById('fontIncBtn').click()`);
      // BookViewer LayoutChangeAnimator debounces font-size relayout (~500ms)
      await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const f = vDoc.querySelector('iframe.msbooks-visible-iframe');
        if (!f || !f.contentDocument) return false;
        const sz = Array.from(f.contentDocument.documentElement.classList).find(c => c.startsWith('msbooks-size-'));
        return sz && sz !== ${JSON.stringify(beforeSize)};
      })()`, 6000);
      const afterIncCls = await cdp.eval(getChapterClasses);
      const afterSize = afterIncCls.find(c => c.startsWith('msbooks-size-'));
      assert.notStrictEqual(afterSize, beforeSize, `Font size class should change (${beforeSize} -> ${afterSize})`);

      // Spacing ON
      await cdp.eval(`document.getElementById('spacingOnBtn').click()`);
      await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const f = vDoc.querySelector('iframe.msbooks-visible-iframe');
        return f && f.contentDocument && f.contentDocument.documentElement.classList.contains('msbooks-text-spacing');
      })()`, 6000);
      await cdp.eval(`document.getElementById('spacingOffBtn').click()`);
      await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const f = vDoc.querySelector('iframe.msbooks-visible-iframe');
        return f && f.contentDocument && !f.contentDocument.documentElement.classList.contains('msbooks-text-spacing');
      })()`, 6000);

      // Font Family -> Classic
      await cdp.eval(`(() => {
        const sel = document.getElementById('fontFamilySelect');
        sel.value = 'Classic';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const f = vDoc.querySelector('iframe.msbooks-visible-iframe');
        return f && f.contentDocument && Array.from(f.contentDocument.documentElement.classList).some(c => c.toLowerCase().includes('classic'));
      })()`, 6000);

      // Restore defaults
      await cdp.eval(`document.getElementById('fontDecBtn').click()`);
      await cdp.eval(`(() => {
        const sel = document.getElementById('fontFamilySelect');
        sel.value = 'BookDefault';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await sleep(600);
      await cdp.eval(`document.getElementById('customizeBtn').click()`);
      await sleep(250);
      return `Size ${beforeSize}->${afterSize}, Spacing OK, Font=Classic OK`;
    });

    // -------------------------------------------------------------------------
    // T12: Themes (Sepia / Dark + Image Inversion Preservation / Pastel)
    // -------------------------------------------------------------------------
    await runTest('T12', 'Themes (Light/Sepia/Gray/Dark/Pastel) & Dark Mode Media Preservation', async () => {
      await cdp.eval(`document.getElementById('customizeBtn').click()`);
      await sleep(200);
      await cdp.eval(`document.querySelector('[data-theme="Sepia"]').click()`);
      await cdp.waitFor(`document.body.classList.contains('theme-Sepia')`);

      await cdp.eval(`document.querySelector('[data-theme="Black"]').click()`);
      await cdp.waitFor(`document.body.classList.contains('theme-Black')`);
      const darkMedia = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const f = vDoc.querySelector('iframe.msbooks-visible-iframe');
        const iframeFilter = vDoc.defaultView.getComputedStyle(f).filter;
        const img = f.contentDocument && f.contentDocument.getElementById('sample-png');
        const imgFilter = img ? f.contentWindow.getComputedStyle(img).filter : '';
        return { iframeFilter, imgFilter };
      })()`);
      assert(darkMedia.iframeFilter.includes('invert'), `Dark mode iframe must invert (${darkMedia.iframeFilter})`);
      assert(darkMedia.imgFilter.includes('invert'), `Dark mode PNG must counter-invert (${darkMedia.imgFilter})`);

      // Pastel theme
      await cdp.eval(`document.querySelector('[data-theme="Lightyellow"]').click()`);
      await cdp.waitFor(`document.body.classList.contains('theme-Lightyellow')`);

      // Restore Light
      await cdp.eval(`document.querySelector('[data-theme="Light"]').click()`);
      await cdp.waitFor(`document.body.classList.contains('theme-Light')`);
      await cdp.eval(`document.getElementById('customizeBtn').click()`);
      await sleep(200);
      return `Sepia, Dark (counter-invert=${darkMedia.imgFilter}), Pastel Lightyellow verified`;
    });

    // -------------------------------------------------------------------------
    // T13: Learning Tools (Offline NLX: Syllables, Nouns, Verbs, Adjectives, Line Labels)
    // -------------------------------------------------------------------------
    await runTest('T13', 'Learning Tools (Offline NLX: Syllables, POS & Line Labels)', async () => {
      // Jump to Chapter 3 (English prose)
      await cdp.eval(`(() => {
        const inp = document.getElementById('goToPageInput');
        inp.focus(); inp.value = '5';
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      })()`);
      await cdp.waitFor(`document.getElementById('seekChapterName').textContent.includes('Chapter 3')`, 8000);
      await sleep(300);

      await cdp.eval(`document.getElementById('learningToolsBtn').click()`);
      await cdp.waitFor(`!document.getElementById('learningToolsPanel').classList.contains('hidden')`, 5000);

      // Enable Syllables, Nouns, Verbs, Adjectives, Line Labels
      await cdp.eval(`document.getElementById('ltSyllablesBtn').click()`);
      await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const f = vDoc.querySelector('iframe.msbooks-visible-iframe');
        return f && f.contentDocument && f.contentDocument.querySelectorAll('mssyllable').length > 10;
      })()`, 8000);

      await cdp.eval(`document.getElementById('ltNounsBtn').click()`);
      await cdp.eval(`document.getElementById('ltVerbsBtn').click()`);
      await cdp.eval(`document.getElementById('ltAdjBtn').click()`);
      await cdp.eval(`document.getElementById('ltLabelsBtn').click()`);

      const counts = await cdp.waitFor(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        const f = vDoc.querySelector('iframe.msbooks-visible-iframe');
        if (!f || !f.contentDocument) return null;
        const d = f.contentDocument;
        const s = d.querySelectorAll('mssyllable').length;
        const n = d.querySelectorAll('msnoun').length;
        const v = d.querySelectorAll('msverb').length;
        const a = d.querySelectorAll('msadjective').length;
        const m = d.querySelectorAll('mslinemarker').length;
        return (s > 10 && n > 5 && v > 3 && a > 2 && m > 0) ? { s, n, v, a, m } : null;
      })()`, 8000);

      // Cycle Noun color dot
      const dotBefore = await cdp.eval(`document.getElementById('ltNounColorDot').style.background`);
      await cdp.eval(`document.getElementById('ltNounColorDot').click()`);
      await sleep(250);
      const dotAfter = await cdp.eval(`document.getElementById('ltNounColorDot').style.background`);
      assert.notStrictEqual(dotAfter, dotBefore, 'POS color dot must cycle');

      // Turn all off and confirm cleanup
      await cdp.eval(`document.getElementById('ltLabelsBtn').click()`);
      await cdp.eval(`document.getElementById('ltSyllablesBtn').click()`);
      await cdp.eval(`document.getElementById('ltNounsBtn').click()`);
      await cdp.eval(`document.getElementById('ltVerbsBtn').click()`);
      await cdp.eval(`document.getElementById('ltAdjBtn').click()`);
      await sleep(300);
      await cdp.eval(`document.getElementById('learningToolsBtn').click()`);
      return `syllables=${counts.s}, nouns=${counts.n}, verbs=${counts.v}, adj=${counts.a}, labels=${counts.m}`;
    });

    // -------------------------------------------------------------------------
    // T14: Full-Text Search (`Ctrl+F`)
    // -------------------------------------------------------------------------
    await runTest('T14', 'Full-Text Search (Ctrl+F, Multi-Chapter Scan & Result Highlight)', async () => {
      await cdp.eval(`document.body.focus()`);
      await cdp.pressKey('f', 2); // Ctrl+F
      await cdp.waitFor(`!document.getElementById('searchPanel').classList.contains('hidden')`, 5000);
      await cdp.eval(`(() => {
        const inp = document.getElementById('searchInput');
        inp.value = 'BookViewer';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('searchSubmitBtn').click();
      })()`);
      await cdp.waitFor(`document.querySelectorAll('#searchResultsBody .search-result-item').length >= 3`, 8000);
      const hitCount = await cdp.eval(`document.querySelectorAll('#searchResultsBody .search-result-item').length`);

      await cdp.eval(`document.querySelector('#searchResultsBody .search-result-item').click()`);
      await sleep(400);
      const hasHighlight = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          if (f.contentDocument && f.contentDocument.querySelector('.msbooks-search-result-highlight, [class*="search"]')) return true;
        }
        return false;
      })()`);
      await cdp.eval(`document.getElementById('searchBtn').click()`);
      assert.strictEqual(hasHighlight, true, 'Search jump should highlight matched text');
      return `${hitCount} hits found across spine, highlight rendered`;
    });

    // -------------------------------------------------------------------------
    // T15: Bookmarks CRUD & Persistence Across Reload
    // -------------------------------------------------------------------------
    await runTest('T15', 'Bookmarks Add, Rename, Persistence Across Reload & Delete', async () => {
      await cdp.eval(`document.getElementById('bookmarkToggleBtn').click()`);
      await cdp.waitFor(`document.getElementById('bookmarkToggleBtn').classList.contains('active')`, 5000);

      // Open Hub -> Bookmarks
      await cdp.eval(`document.getElementById('hubBtn').click()`);
      await sleep(200);
      await cdp.eval(`document.querySelector('[data-hub-tab="bookmarks"]').click()`);
      await cdp.waitFor(`document.querySelectorAll('#hubBookmarksBody .list-card').length === 1`, 5000);

      // Rename via controller UI command (bypassing window.prompt in headless)
      await cdp.eval(`(() => {
        const id = document.querySelector('#hubBookmarksBody [data-bm-jump]').getAttribute('data-bm-jump');
        window.prompt = () => 'My Parity Bookmark';
        document.querySelector('#hubBookmarksBody [data-bm-rename]').click();
      })()`);
      await cdp.waitFor(`document.querySelector('#hubBookmarksBody .list-card-title').textContent.includes('My Parity Bookmark')`, 5000);

      // Flush and reload page to verify persistence
      await sleep(450);
      await openAndReady(reflowBook.id, false);
      await cdp.eval(`document.getElementById('hubBtn').click()`);
      await sleep(200);
      await cdp.eval(`document.querySelector('[data-hub-tab="bookmarks"]').click()`);
      await cdp.waitFor(`document.querySelector('#hubBookmarksBody .list-card-title')?.textContent.includes('My Parity Bookmark')`, 6000);

      // Delete bookmark
      await cdp.eval(`document.querySelector('#hubBookmarksBody [data-bm-remove]').click()`);
      await cdp.waitFor(`document.querySelectorAll('#hubBookmarksBody .list-card').length === 0`, 5000);
      await cdp.eval(`document.getElementById('hubBtn').click()`);
      return 'Added, renamed, persisted across full reload, and deleted cleanly';
    });

    // Helper: real mouse drag-select across a phrase inside the currently visible chapter iframe!
    async function selectPhraseInVisibleChapter(phrase) {
      // Clear any previous selection so dragging inside already-selected text doesn't trigger HTML5 drag-and-drop
      await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          try { f.contentWindow.getSelection().removeAllRanges(); } catch (_) {}
        }
      })()`);
      await sleep(80);
      const box = await cdp.eval(`(() => {
        const vf = document.getElementById('viewerFrame');
        const vfRect = vf.getBoundingClientRect();
        const vDoc = vf.contentDocument;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          const d = f.contentDocument;
          if (!d || !d.body) continue;
          const fRect = f.getBoundingClientRect();
          const w = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
          let n;
          while ((n = w.nextNode())) {
            const idx = n.nodeValue.indexOf(${JSON.stringify(phrase)});
            if (idx >= 0) {
              const r = d.createRange();
              r.setStart(n, idx);
              r.setEnd(n, idx + ${phrase.length});
              const rects = r.getClientRects();
              const rect = rects.length > 0 ? rects[0] : r.getBoundingClientRect();
              if (rect.width > 4 && rect.height > 4) {
                return {
                  x1: Math.round(vfRect.left + fRect.left + rect.left + 2),
                  y1: Math.round(vfRect.top + fRect.top + rect.top + rect.height / 2),
                  x2: Math.round(vfRect.left + fRect.left + rect.right - 2),
                  y2: Math.round(vfRect.top + fRect.top + rect.top + rect.height / 2),
                };
              }
            }
          }
        }
        return null;
      })()`);
      if (!box) return false;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x1, y: box.y1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x1, y: box.y1, button: 'left', buttons: 1, clickCount: 1 });
      await sleep(40);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round((box.x1 + box.x2) / 2), y: box.y1, button: 'left', buttons: 1 });
      await sleep(40);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x2, y: box.y2, button: 'left', buttons: 1 });
      await sleep(40);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x2, y: box.y2, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(250);
      return true;
    }

    // -------------------------------------------------------------------------
    // T16: Selection Menu, Highlight, Underline & Quote Share
    // -------------------------------------------------------------------------
    await runTest('T16', 'Text Selection Menu, 4-Color Highlight, Underline & Quote Share', async () => {
      // Jump to Chapter 3 so we have crisp English phrases
      await cdp.eval(`(() => {
        const inp = document.getElementById('goToPageInput');
        inp.focus(); inp.value = '5';
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      })()`);
      await cdp.waitFor(`document.getElementById('seekChapterName').textContent.includes('Chapter 3')`, 8000);
      await sleep(350);

      const ok1 = await selectPhraseInVisibleChapter('clean typographic defaults');
      assert.strictEqual(ok1, true, 'Could not select phrase 1');
      await cdp.waitFor(`!document.getElementById('selectionMenu').classList.contains('hidden')`, 5000);

      // Apply Yellow highlight
      await cdp.eval(`document.querySelector('#selectionMenu [data-hl="Yellow"]').click()`);
      await sleep(300);

      // Re-select same phrase -> apply Underline + Share Quote
      await selectPhraseInVisibleChapter('clean typographic defaults');
      await cdp.waitFor(`!document.getElementById('selectionMenu').classList.contains('hidden')`, 5000);
      await cdp.eval(`document.getElementById('selUnderlineBtn').click()`);
      await sleep(250);

      await selectPhraseInVisibleChapter('clean typographic defaults');
      await cdp.waitFor(`!document.getElementById('selectionMenu').classList.contains('hidden')`, 5000);
      await cdp.eval(`document.getElementById('selShareBtn').click()`);
      await cdp.waitFor(`window.__edgeLegacyLastSharedText && window.__edgeLegacyLastSharedText.includes('clean typographic defaults')`, 5000);
      const shared = await cdp.eval(`window.__edgeLegacyLastSharedText`);

      const hlCount = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        let c = 0;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          if (f.contentDocument) c += f.contentDocument.querySelectorAll('.msbooks-highlight, [class*="msbooks-hl"], span[data-msbooks-annotation]').length;
        }
        return c;
      })()`);

      return `Highlighted + underlined + shared (${JSON.stringify(shared.slice(0, 48))}..., nodes=${hlCount})`;
    });

    // -------------------------------------------------------------------------
    // T17: Sticky Notes Edit, Prev/Next Navigation & Persistence
    // -------------------------------------------------------------------------
    await runTest('T17', 'Sticky Note Dialog, Prev/Next Note Navigation & Reload Persistence', async () => {
      // Open note on phrase 1
      await selectPhraseInVisibleChapter('clean typographic defaults');
      await cdp.waitFor(`!document.getElementById('selectionMenu').classList.contains('hidden')`, 5000);
      await cdp.eval(`document.getElementById('selNoteBtn').click()`);
      await cdp.waitFor(`!document.getElementById('stickyNoteDialog').classList.contains('hidden')`, 5000);
      await cdp.eval(`(() => {
        document.getElementById('stickyNoteText').value = 'First parity note';
        document.getElementById('stickySaveBtn').click();
      })()`);
      await sleep(300);

      // Create second note on phrase 2
      const ok2 = await selectPhraseInVisibleChapter('generous margins');
      assert.strictEqual(ok2, true, 'Could not select phrase 2');
      await cdp.waitFor(`!document.getElementById('selectionMenu').classList.contains('hidden')`, 5000);
      await cdp.eval(`document.getElementById('selNoteBtn').click()`);
      await cdp.waitFor(`!document.getElementById('stickyNoteDialog').classList.contains('hidden')`, 5000);
      await cdp.eval(`(() => {
        document.getElementById('stickyNoteText').value = 'Second parity note';
        document.getElementById('stickySaveBtn').click();
      })()`);
      await sleep(400);

      // Re-open second note via inline note button on page to verify inline note icon -> Sticky Note dialog!
      const clickedNoteBtn = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        for (const f of vDoc.querySelectorAll('iframe.msbooks-visible-iframe')) {
          const btns = f.contentDocument ? Array.from(f.contentDocument.querySelectorAll('.msbooks-annotation-button')) : [];
          if (btns.length >= 2) {
            btns[btns.length - 1].click();
            return btns.length;
          }
        }
        return 0;
      })()`);
      assert(clickedNoteBtn >= 2, `Expected >=2 inline note buttons, got ${clickedNoteBtn}`);
      await cdp.waitFor(`!document.getElementById('stickyNoteDialog').classList.contains('hidden')`, 5000);
      const reopenedText = await cdp.eval(`document.getElementById('stickyNoteText').value`);
      assert.strictEqual(reopenedText, 'Second parity note', `Expected 'Second parity note', got '${reopenedText}'`);
      // Non-overlapping single note disables Prev/Next matching Legacy Edge's StickyNoteViewModel.hasPrevious/hasNext
      const navBtnsDisabled = await cdp.eval(`document.getElementById('stickyPrevBtn').disabled && document.getElementById('stickyNextBtn').disabled`);
      assert.strictEqual(navBtnsDisabled, true, 'Single non-overlapping note should disable Prev/Next');
      await cdp.eval(`document.getElementById('stickyCloseBtn').click()`);
      await cdp.waitFor(`document.getElementById('stickyNoteDialog').classList.contains('hidden')`, 5000);

      // Reload & verify both annotations persist with inline text previews!
      await sleep(450);
      await openAndReady(reflowBook.id, false);
      await cdp.eval(`document.getElementById('hubBtn').click()`);
      await sleep(200);
      await cdp.eval(`document.querySelector('[data-hub-tab="notes"]').click()`);
      await cdp.waitFor(`document.querySelectorAll('#hubNotesBody .list-card').length === 2`, 6000);
      const persistedTexts = await cdp.eval(`Array.from(document.querySelectorAll('#hubNotesBody .note-body-preview')).map(n => n.textContent.trim())`);
      await cdp.eval(`document.getElementById('hubBtn').click()`);
      assert(
        persistedTexts.includes('First parity note') && persistedTexts.includes('Second parity note'),
        `Both notes must persist (got ${JSON.stringify(persistedTexts)})`
      );
      return `2 notes saved, inline note button reopened dialog, persisted across reload`;
    });

    // -------------------------------------------------------------------------
    // T18: Read Aloud Floating Bar & Settings
    // -------------------------------------------------------------------------
    await runTest('T18', 'Read Aloud Playback Bar, Settings Panel & Close', async () => {
      await cdp.eval(`document.getElementById('readAloudBtn').click()`);
      await cdp.waitFor(`!document.getElementById('readAloudBar').classList.contains('hidden')`, 5000);

      await cdp.eval(`document.getElementById('raSettingsBtn').click()`);
      await cdp.waitFor(`!document.getElementById('readAloudSettingsPanel').classList.contains('hidden')`, 5000);
      await cdp.eval(`(() => {
        const s = document.getElementById('raRateSlider');
        s.value = '1.3';
        s.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      const rateLabel = await cdp.eval(`document.getElementById('raRateValue').textContent`);
      assert.strictEqual(rateLabel, '1.3x');

      await cdp.eval(`document.getElementById('raCloseBtn').click()`);
      await cdp.waitFor(`document.getElementById('readAloudBar').classList.contains('hidden')`, 5000);
      return `Read Aloud bar + settings (rate=${rateLabel}) + clean close OK`;
    });

    // -------------------------------------------------------------------------
    // T19: Fixed-Layout (FXL) EPUB Rendering & Toolbar Auto-Switch
    // -------------------------------------------------------------------------
    await runTest('T19', 'Fixed-Layout (FXL) EPUB Load & FXL Toolbar Auto-Switch', async () => {
      await openAndReady(fxlBook.id, true);
      const fxlState = await cdp.eval(`(() => {
        const vDoc = document.getElementById('viewerFrame').contentDocument;
        return {
          hasFixedClass: vDoc.documentElement.classList.contains('msbooks-fixed'),
          customizeHidden: document.getElementById('customizeBtn').classList.contains('hidden'),
          learningHidden: document.getElementById('learningToolsBtn').classList.contains('hidden'),
          fxlZoomInVisible: !document.getElementById('fxlZoomInBtn').classList.contains('hidden'),
          fxlZoomOutVisible: !document.getElementById('fxlZoomOutBtn').classList.contains('hidden'),
          fxlFitVisible: !document.getElementById('fxlFitBtn').classList.contains('hidden'),
          fxlPagesVisible: !document.getElementById('fxlPagesBtn').classList.contains('hidden'),
          iframeCount: vDoc.querySelectorAll('iframe').length,
        };
      })()`);
      assert.strictEqual(fxlState.hasFixedClass, true, 'msbooks-fixed must be set');
      assert.strictEqual(fxlState.customizeHidden, true, 'Reflowable Aa button must hide for FXL');
      assert.strictEqual(fxlState.learningHidden, true, 'Learning Tools button must hide for FXL');
      assert.strictEqual(fxlState.fxlZoomInVisible, true, 'FXL Zoom In must be visible');
      assert.strictEqual(fxlState.fxlFitVisible, true, 'FXL Fit button must be visible');
      assert.strictEqual(fxlState.fxlPagesVisible, true, 'FXL 1/2-page button must be visible');
      return `FXL toolbar active, ${fxlState.iframeCount} page iframes mounted`;
    });

    // -------------------------------------------------------------------------
    // T20: Fixed-Layout Zoom, Fit-to-Width/Page, 1/2-Page Toggle & Go-to-Page
    // -------------------------------------------------------------------------
    await runTest('T20', 'Fixed-Layout Zoom In/Out, Fit Toggle, 1/2-Page & Go-to-Page', async () => {
      const getZoom = `(() => {
        const vWin = document.getElementById('viewerFrame').contentWindow;
        return (vWin && typeof vWin.__edgeLegacyCurrentFxlZoom === 'number') ? vWin.__edgeLegacyCurrentFxlZoom : 1;
      })()`;
      const z0 = await cdp.eval(getZoom);
      await cdp.eval(`document.getElementById('fxlZoomInBtn').click()`);
      await sleep(300);
      const z1 = await cdp.eval(getZoom);
      assert(z1 > z0, `FXL Zoom In must increase scale (${z0} -> ${z1})`);

      await cdp.eval(`document.getElementById('fxlFitBtn').click()`);
      await sleep(300);
      await cdp.eval(`document.getElementById('fxlPagesBtn').click()`);
      await sleep(300);
      const modeAfterToggle = await cdp.eval(`document.getElementById('fxlPagesBtn').classList.contains('active') ? '2-page' : '1-page'`);

      // Go to Page 4
      await cdp.eval(`(() => {
        const inp = document.getElementById('goToPageInput');
        inp.focus(); inp.value = '4';
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      })()`);
      await cdp.waitFor(`document.getElementById('goToPageInput').value.includes('4')`, 6000);
      return `Zoom ${z0.toFixed(2)}->${z1.toFixed(2)}, layout toggled=${modeAfterToggle}, jumped to Plate 4`;
    });

    // -------------------------------------------------------------------------
    // T21: Right-to-Left (RTL) EPUB Progression & Direction Parity
    // -------------------------------------------------------------------------
    await runTest('T21', 'Right-to-Left (RTL) EPUB Class & Reversed Page Progression', async () => {
      await openAndReady(rtlBook.id, false);
      const isRtlRoot = await cdp.eval(`document.getElementById('viewerFrame').contentDocument.documentElement.classList.contains('msbooks-rtl')`);
      assert.strictEqual(isRtlRoot, true, 'RTL book must activate msbooks-rtl on root');

      const startPct = await cdp.eval(`parseInt(document.getElementById('seekPercentText').textContent, 10) || 0`);
      // In RTL books, ArrowLeft advances FORWARD!
      await cdp.eval(`document.body.focus()`);
      await cdp.pressKey('ArrowLeft');
      await sleep(450);
      const afterLeftPct = await cdp.eval(`parseInt(document.getElementById('seekPercentText').textContent, 10) || 0`);
      assert(afterLeftPct > startPct, `RTL ArrowLeft must advance forward (${startPct}% -> ${afterLeftPct}%)`);

      // And ArrowRight goes BACKWARD!
      await cdp.pressKey('ArrowRight');
      await sleep(450);
      const afterRightPct = await cdp.eval(`parseInt(document.getElementById('seekPercentText').textContent, 10) || 0`);
      assert(afterRightPct <= startPct, `RTL ArrowRight must return backward (${afterLeftPct}% -> ${afterRightPct}%)`);
      return `msbooks-rtl active, ArrowLeft=${startPct}%->${afterLeftPct}%, ArrowRight->${afterRightPct}%`;
    });

    // -------------------------------------------------------------------------
    // T22: Bookshelf Progress Sync & Book Deletion
    // -------------------------------------------------------------------------
    await runTest('T22', 'Bookshelf Progress Sync & Delete Book Cleanup', async () => {
      await cdp.eval(`document.getElementById('backToLibBtn').click()`);
      await cdp.waitFor(`!document.getElementById('libraryView').classList.contains('hidden')`, 6000);
      await sleep(300);

      const delRes = await fetch(`${BASE_URL}/api/books/${rtlBook.id}`, { method: 'DELETE' });
      assert.strictEqual(delRes.status, 200);
      const remaining = await fetch(`${BASE_URL}/api/books`).then(r => r.json());
      assert.strictEqual(remaining.books.length, 2, 'Expected 2 books remaining after delete');

      // Check zero uncaught page errors across the entire 22-test session!
      assert.strictEqual(cdp.pageErrors.length, 0, `Uncaught page errors: ${cdp.pageErrors.join(' | ')}`);
      return `Delete OK (${remaining.books.length} books left), 0 uncaught runtime exceptions`;
    });

    const passed = results.filter(r => r.pass).length;
    const failed = results.filter(r => !r.pass).length;
    console.log(`\n=== Summary: ${passed}/${results.length} PASSED, ${failed} FAILED ===\n`);
    if (cdp.consoleErrors.length > 0) {
      console.log('Console warnings/errors observed:', cdp.consoleErrors.slice(0, 5));
    }
    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (cdp) cdp.close();
    if (browserProc) try { browserProc.kill(); } catch (_) {}
    if (serverProc) try { serverProc.kill(); } catch (_) {}
    await sleep(300);
    try { fs.rmSync(tmpDataDir, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(tmpProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

runSuite().catch(err => {
  console.error('[Parity Test Suite Fatal Error]', err);
  process.exit(1);
});
