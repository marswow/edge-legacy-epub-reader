const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');

const { parseEpubFile, findZipEntry, normalizePosixPath } = require('./epub-parser');
const store = require('./data-store');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const ASSETS_DIR = path.join(PUBLIC_DIR, 'Assets');
const BOOKVIEWER_DIR = path.join(ASSETS_DIR, 'BookViewer');

const MIME_TYPES = {
  '.htm': 'text/html; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.xhtml': 'text/html; charset=utf-8', // Served as HTML5 for maximum compatibility across EPUB 2/3 docs
  '.xml': 'application/xml; charset=utf-8',
  '.smil': 'application/smil+xml; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.epub': 'application/epub+zip',
};

// Authentic EpubReadingSystem bootstrap extracted from C:\Windows\System32\EdgeContent.dll
const EPUB_READING_SYSTEM_SCRIPT = `<script>class EpubReadingSystem {constructor() {this.name = 'EdgeEpubReader'; this.version = 'Edge/44'; this._features = new Map();this._features.set('dom-manipulation', true);this._features.set('layout-changes', true);this._features.set('touch-events', !!navigator.maxTouchPoints);this._features.set('mouse-events', true);this._features.set('keyboard-events', true);this._features.set('spine-scripting', true);this.hasFeature = function(feature) {return !!this._features.get(feature);};};}; navigator['epubReadingSystem'] = new EpubReadingSystem();</script>`;

// Cache open AdmZip instances and parsed metadata per bookId
const bookCache = new Map();

function getLoadedBook(bookId) {
  if (!/^[a-f0-9]{8,64}$/i.test(bookId)) return null;
  if (bookCache.has(bookId)) return bookCache.get(bookId);

  const epubPath = store.getBookEpubPath(bookId);
  if (!fs.existsSync(epubPath)) return null;

  const meta = parseEpubFile(epubPath);
  const zip = new AdmZip(epubPath);
  const loaded = { bookId, epubPath, meta, zip };
  bookCache.set(bookId, loaded);
  return loaded;
}

function invalidateBookCache(bookId) {
  bookCache.delete(bookId);
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function readRequestBody(req, maxBytes = 250 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function serveStaticFile(res, filePath, overrideMime) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = overrideMime || MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': ext === '.ttf' || ext === '.woff2' ? 'public, max-age=86400' : 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
}

function safeJoin(rootDir, relPath) {
  const norm = normalizePosixPath(relPath);
  const resolved = path.resolve(rootDir, norm);
  if (!resolved.startsWith(path.resolve(rootDir))) return null;
  return resolved;
}

/**
 * Prepares XHTML/HTML chapter content from an EPUB so Chromium's HTML5 parser
 * renders self-closing XML tags (<div/>, <script/>, <title/>, <a id="x"/>)
 * cleanly without swallowing subsequent content.
 */
function preprocessXhtmlForHtml5(buf, injectReadingSystem = false) {
  let html = buf.toString('utf8').replace(/^\uFEFF/, '');
  // Strip XML declaration <?xml ... ?>
  html = html.replace(/^\s*<\?xml[\s\S]*?\?>\s*/i, '');
  // Expand self-closing non-void elements like <a id="p1"/>, <span/>, <div/>, <title/>, <script/>
  const voidTags = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr',
  ]);
  html = html.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)(\s[^>]*?)?\s*\/>/g, (full, tag, attrs) => {
    const lower = tag.toLowerCase();
    // Preserve SVG self-closing elements by skipping svg namespaces or common SVG primitives
    if (
      voidTags.has(lower) ||
      ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'use', 'image', 'stop'].includes(lower)
    ) {
      return full;
    }
    return `<${tag}${attrs || ''}></${tag}>`;
  });
  // Only inject EpubReadingSystem when scripts are enabled on the publication
  if (injectReadingSystem && /<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b([^>]*)>/i, `<head$1>${EPUB_READING_SYSTEM_SCRIPT}`);
  }
  return Buffer.from(html, 'utf8');
}

function createServer() {
  store.ensureDirs();

  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      // ---------------------------------------------------------------
      // 1. Legacy Edge BookViewer Virtual Routes:
      //    /book/:bookId/Assets/*  -> public/Assets/BookViewer/* (fallback public/Assets/*)
      //    /book/:bookId/Content/* -> unpacked EPUB chapter/image/css/font/audio stream
      // ---------------------------------------------------------------
      const bookAssetMatch = pathname.match(/^\/book\/([a-f0-9]+)\/Assets\/(.*)$/i);
      if (bookAssetMatch && req.method === 'GET') {
        const rel = bookAssetMatch[2];
        const primary = safeJoin(BOOKVIEWER_DIR, rel);
        if (primary && fs.existsSync(primary) && fs.statSync(primary).isFile()) {
          return serveStaticFile(res, primary);
        }
        const fallback = safeJoin(ASSETS_DIR, rel);
        if (fallback && fs.existsSync(fallback) && fs.statSync(fallback).isFile()) {
          return serveStaticFile(res, fallback);
        }
        res.writeHead(404);
        return res.end('Asset not found');
      }

      const bookContentMatch = pathname.match(/^\/book\/([a-f0-9]+)\/Content\/(.*)$/i);
      if (bookContentMatch && req.method === 'GET') {
        const bookId = bookContentMatch[1];
        const relHref = bookContentMatch[2];
        const loaded = getLoadedBook(bookId);
        if (!loaded) {
          res.writeHead(404);
          return res.end('Book not found');
        }
        const entry = findZipEntry(loaded.zip, relHref);
        if (!entry) {
          res.writeHead(404);
          return res.end(`Content not found: ${relHref}`);
        }
        let data = entry.getData();
        const ext = path.extname(entry.entryName).toLowerCase();
        let mime = MIME_TYPES[ext] || 'application/octet-stream';

        if (ext === '.xhtml' || ext === '.html' || ext === '.htm') {
          data = preprocessXhtmlForHtml5(data, false);
          mime = 'text/html; charset=utf-8';
        }
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': data.length,
          'Cache-Control': 'no-store',
        });
        return res.end(data);
      }

      // ---------------------------------------------------------------
      // 2. REST API Endpoints
      // ---------------------------------------------------------------
      if (pathname === '/api/books' && req.method === 'GET') {
        return sendJson(res, 200, { books: store.getLibrary() });
      }

      if (pathname === '/api/books/import' && req.method === 'POST') {
        const rawFilename = req.headers['x-file-name']
          ? decodeURIComponent(String(req.headers['x-file-name']))
          : 'book.epub';
        const buf = await readRequestBody(req);
        if (!buf || buf.length < 32) {
          return sendError(res, 400, 'Empty or invalid EPUB file');
        }
        const bookId = store.generateBookId(buf);
        const tmpPath = path.join(store.getBookEpubPath(bookId));
        fs.mkdirSync(path.dirname(tmpPath), { recursive: true });
        fs.writeFileSync(tmpPath, buf);

        let meta;
        try {
          meta = parseEpubFile(tmpPath);
        } catch (err) {
          fs.rmSync(path.dirname(tmpPath), { recursive: true, force: true });
          return sendError(res, 400, `Failed to parse EPUB: ${err.message}`);
        }

        const record = store.upsertBook(bookId, buf, meta, rawFilename);
        invalidateBookCache(bookId);
        return sendJson(res, 200, { book: record });
      }

      const bookApiMatch = pathname.match(/^\/api\/books\/([a-f0-9]+)(?:\/(cover|bundle|data|download))?$/i);
      if (bookApiMatch) {
        const bookId = bookApiMatch[1];
        const sub = bookApiMatch[2] || '';

        if (!sub && req.method === 'DELETE') {
          invalidateBookCache(bookId);
          store.deleteBook(bookId);
          return sendJson(res, 200, { ok: true });
        }

        const loaded = getLoadedBook(bookId);
        if (!loaded) {
          return sendError(res, 404, 'Book not found');
        }

        if (sub === 'cover' && req.method === 'GET') {
          if (loaded.meta.coverHref) {
            const entry = findZipEntry(loaded.zip, loaded.meta.coverHref);
            if (entry) {
              const data = entry.getData();
              const ext = path.extname(entry.entryName).toLowerCase();
              res.writeHead(200, {
                'Content-Type': loaded.meta.coverMediaType || MIME_TYPES[ext] || 'image/jpeg',
                'Cache-Control': 'public, max-age=86400',
              });
              return res.end(data);
            }
          }
          return serveStaticFile(res, path.join(ASSETS_DIR, 'BookLibrary', 'GenericCover.png'));
        }

        if (sub === 'bundle' && req.method === 'GET') {
          const userData = store.getBookUserData(bookId);
          const prefs = store.getPreferences();
          // Update lastOpenedAt
          const lib = store.getLibrary();
          const rec = lib.find(b => b.id === bookId);
          if (rec) {
            rec.lastOpenedAt = Date.now();
            store.saveLibrary(lib);
          }
          return sendJson(res, 200, {
            bookId,
            meta: loaded.meta,
            preferences: prefs,
            userData: {
              initialDataCommand: store.buildInitialDataCommand(userData),
              position: userData.position,
              prescanningData: userData.prescanningData,
            },
          });
        }

        if (sub === 'data' && req.method === 'POST') {
          const body = await readRequestBody(req, 10 * 1024 * 1024);
          const parsed = JSON.parse(body.toString('utf8'));
          const cmds = Array.isArray(parsed) ? parsed : (parsed.commands || []);
          store.applyStorageCommands(bookId, cmds);
          return sendJson(res, 200, { ok: true });
        }

        if (sub === 'download' && req.method === 'GET') {
          const lib = store.getLibrary();
          const rec = lib.find(b => b.id === bookId);
          const dlName = encodeURIComponent((rec && rec.filename) || `${loaded.meta.title}.epub`);
          res.writeHead(200, {
            'Content-Type': 'application/epub+zip',
            'Content-Disposition': `attachment; filename*=UTF-8''${dlName}`,
          });
          return fs.createReadStream(loaded.epubPath).pipe(res);
        }
      }

      if (pathname === '/api/preferences') {
        if (req.method === 'GET') {
          return sendJson(res, 200, store.getPreferences());
        }
        if (req.method === 'PATCH' || req.method === 'POST') {
          const body = await readRequestBody(req, 1024 * 1024);
          const patch = JSON.parse(body.toString('utf8'));
          const updated = store.updatePreferences(patch);
          return sendJson(res, 200, updated);
        }
      }

      // ---------------------------------------------------------------
      // 3. Static Shell & Assets
      // ---------------------------------------------------------------
      if (pathname === '/' || pathname === '/index.html') {
        return serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
      }
      const staticPath = safeJoin(PUBLIC_DIR, pathname);
      if (staticPath && fs.existsSync(staticPath) && fs.statSync(staticPath).isFile()) {
        return serveStaticFile(res, staticPath);
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      console.error('[Server Error]', err);
      if (!res.headersSent) {
        sendError(res, 500, err.message || 'Internal Server Error');
      }
    }
  });
}

function importCliEpub(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  const bookId = store.generateBookId(buf);
  const epubPath = store.getBookEpubPath(bookId);
  fs.mkdirSync(path.dirname(epubPath), { recursive: true });
  fs.writeFileSync(epubPath, buf);
  const meta = parseEpubFile(epubPath);
  const record = store.upsertBook(bookId, buf, meta, path.basename(filePath));
  invalidateBookCache(bookId);
  return record;
}

function launchStandaloneWindow(url) {
  if (process.platform !== 'win32') return;
  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  const exe = candidates.find(c => fs.existsSync(c));
  if (exe) {
    spawn(exe, [`--app=${url}`, '--window-size=1280,860'], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let port = Number(process.env.PORT || 18420);
  let openApp = false;
  let epubToOpen = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) {
      port = Number(args[++i]);
    } else if (args[i] === '--open-app') {
      openApp = true;
    } else if (!args[i].startsWith('--') && args[i].toLowerCase().endsWith('.epub')) {
      epubToOpen = path.resolve(args[i]);
    }
  }

  let initialBookId = null;
  if (epubToOpen) {
    try {
      const rec = importCliEpub(epubToOpen);
      if (rec) {
        initialBookId = rec.id;
        console.log(`[EPUB] Imported "${rec.title}" (${rec.id})`);
      }
    } catch (e) {
      console.error(`[EPUB] Failed to import ${epubToOpen}:`, e.message);
    }
  }

  const server = createServer();
  server.listen(port, '127.0.0.1', () => {
    const baseUrl = `http://127.0.0.1:${port}`;
    const targetUrl = initialBookId ? `${baseUrl}/?book=${initialBookId}` : baseUrl;
    console.log('');
    console.log('==============================================================');
    console.log('  Edge Legacy EPUB Reader (Extracted EdgeHTML BookViewer)');
    console.log(`  Listening at: ${targetUrl}`);
    console.log('==============================================================');
    console.log('');
    if (openApp) {
      launchStandaloneWindow(targetUrl);
    }
  });
}

module.exports = { createServer, importCliEpub };
