const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.EDGE_EPUB_DATA_DIR
  ? path.resolve(process.env.EDGE_EPUB_DATA_DIR)
  : path.join(__dirname, '..', 'data');
const BOOKS_DIR = path.join(DATA_DIR, 'books');
const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');
const PREFS_FILE = path.join(DATA_DIR, 'preferences.json');

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(BOOKS_DIR, { recursive: true });
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, obj) {
  ensureDirs();
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

const DEFAULT_PREFS = {
  fontSize: 'Medium',
  textSpacing: 'Off',
  fontFamily: 'BookDefault',
  readingTheme: 'Light',
  pageLayoutMode: 'auto', // 'auto' | '1' | '2'
  uiLanguage: 'zh-CN',
  readOutLoudSpeechPreferences: '',
  partsOfSpeechColors: '',
  lineMarkersEnabled: false,
};

function getPreferences() {
  return { ...DEFAULT_PREFS, ...readJson(PREFS_FILE, {}) };
}

function updatePreferences(patch) {
  const merged = { ...getPreferences(), ...patch };
  writeJson(PREFS_FILE, merged);
  return merged;
}

function getLibrary() {
  ensureDirs();
  return readJson(LIBRARY_FILE, []);
}

function saveLibrary(list) {
  writeJson(LIBRARY_FILE, list);
}

function generateBookId(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
}

function getBookDir(bookId) {
  return path.join(BOOKS_DIR, bookId);
}

function getBookEpubPath(bookId) {
  return path.join(getBookDir(bookId), 'book.epub');
}

function getBookUserDataPath(bookId) {
  return path.join(getBookDir(bookId), 'userdata.json');
}

function createDefaultUserData(bookId) {
  return {
    bookId,
    sets: [
      {
        id: 'default-local-set',
        ownerId: 'local-user',
        ownerName: 'Local Reader',
        permissions: ['Read', 'Write'],
        sharedWith: null,
        name: 'My Notes',
        syncStatus: 'Synced',
      },
    ],
    position: null,
    bookmarks: [],
    annotations: [],
    prescanningData: null,
  };
}

function getBookUserData(bookId) {
  const p = getBookUserDataPath(bookId);
  const base = createDefaultUserData(bookId);
  const loaded = readJson(p, null);
  if (!loaded) return base;
  return {
    ...base,
    ...loaded,
    sets: Array.isArray(loaded.sets) && loaded.sets.length > 0 ? loaded.sets : base.sets,
    bookmarks: Array.isArray(loaded.bookmarks) ? loaded.bookmarks : [],
    annotations: Array.isArray(loaded.annotations) ? loaded.annotations : [],
  };
}

function saveBookUserData(bookId, userData) {
  fs.mkdirSync(getBookDir(bookId), { recursive: true });
  writeJson(getBookUserDataPath(bookId), userData);
}

/**
 * Applies BookDataStorageClient command array sent by BookViewer via
 * `sendCommandToBookDataStore` and persists changes immediately.
 */
function applyStorageCommands(bookId, commands) {
  const data = getBookUserData(bookId);
  let progressUpdated = null;

  for (const cmd of commands) {
    if (!cmd || !cmd.dataName) continue;
    let payload = null;
    try {
      payload = typeof cmd.value === 'string' ? JSON.parse(cmd.value) : cmd.value;
    } catch {
      payload = null;
    }
    if (!payload) continue;

    switch (cmd.dataName) {
      case 'PositionData': {
        data.position = payload;
        if (typeof payload.progressInBook === 'number') {
          progressUpdated = payload.progressInBook;
        }
        break;
      }
      case 'PrescanningData': {
        data.prescanningData = payload;
        break;
      }
      case 'BookmarksData': {
        if (cmd.action === 'Add') {
          data.bookmarks = data.bookmarks.filter(b => b.id !== payload.id);
          data.bookmarks.unshift(payload);
        } else if (cmd.action === 'UpdateTitle') {
          const item = data.bookmarks.find(b => b.id === payload.id);
          if (item) {
            item.title = payload.title;
            item.updatedDate = payload.updatedDate;
          }
        } else if (cmd.action === 'Remove') {
          data.bookmarks = data.bookmarks.filter(b => b.id !== payload.id);
        }
        break;
      }
      case 'AnnotationsData': {
        if (cmd.action === 'Add') {
          data.annotations = data.annotations.filter(a => a.id !== payload.id);
          data.annotations.push(payload);
        } else if (
          cmd.action === 'UpdateHighlightColor' ||
          cmd.action === 'UpdateLineStyle' ||
          cmd.action === 'UpdatePosition' ||
          cmd.action === 'UpdateNote'
        ) {
          const idx = data.annotations.findIndex(a => a.id === payload.id);
          if (idx >= 0) {
            data.annotations[idx] = { ...data.annotations[idx], ...payload };
          } else {
            data.annotations.push(payload);
          }
        } else if (cmd.action === 'Remove') {
          data.annotations = data.annotations.filter(a => a.id !== payload.id);
        }
        break;
      }
    }
  }

  saveBookUserData(bookId, data);

  if (progressUpdated !== null) {
    const library = getLibrary();
    const entry = library.find(b => b.id === bookId);
    if (entry) {
      entry.progress = Math.max(0, Math.min(1, progressUpdated));
      entry.lastOpenedAt = Date.now();
      saveLibrary(library);
    }
  }

  return data;
}

/**
 * Formats stored sets, bookmarks, and annotations into the exact `DataUpdates`
 * payload expected by `BookViewer.sendDataCommandToViewer(json)`.
 */
function buildInitialDataCommand(userData) {
  return {
    SetsData: (userData.sets || []).map(s => ({
      action: 'AddOrUpdate',
      value: JSON.stringify(s),
    })),
    AnnotationsData: (userData.annotations || []).map(a => ({
      action: 'AddOrUpdate',
      value: JSON.stringify(a),
    })),
    BookmarksData: (userData.bookmarks || []).map(b => ({
      action: 'AddOrUpdate',
      value: JSON.stringify(b),
    })),
    PositionData: userData.position ? JSON.stringify(userData.position) : null,
  };
}

function upsertBook(bookId, epubBuffer, meta, originalFilename) {
  ensureDirs();
  const dir = getBookDir(bookId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(getBookEpubPath(bookId), epubBuffer);

  const library = getLibrary();
  const existingIdx = library.findIndex(b => b.id === bookId);
  const now = Date.now();
  const record = {
    id: bookId,
    title: meta.title,
    author: meta.author,
    publisher: meta.publisher,
    language: meta.language,
    filename: originalFilename || `${meta.title}.epub`,
    hasCover: Boolean(meta.coverHref),
    isFixedLayout: Boolean(meta.rendition && meta.rendition.isPrepaginated),
    chapterCount: (meta.rendition && meta.rendition.spines ? meta.rendition.spines.length : 0),
    fileSize: epubBuffer.length,
    progress: existingIdx >= 0 ? (library[existingIdx].progress || 0) : 0,
    addedAt: existingIdx >= 0 ? library[existingIdx].addedAt : now,
    lastOpenedAt: now,
  };

  if (existingIdx >= 0) {
    library[existingIdx] = record;
  } else {
    library.unshift(record);
  }
  saveLibrary(library);
  return record;
}

function deleteBook(bookId) {
  const library = getLibrary().filter(b => b.id !== bookId);
  saveLibrary(library);
  const dir = getBookDir(bookId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = {
  ensureDirs,
  getPreferences,
  updatePreferences,
  getLibrary,
  saveLibrary,
  generateBookId,
  getBookEpubPath,
  getBookUserData,
  saveBookUserData,
  applyStorageCommands,
  buildInitialDataCommand,
  upsertBook,
  deleteBook,
};
