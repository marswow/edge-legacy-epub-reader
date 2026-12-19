/**
 * Edge Legacy EPUB Reader - Application Shell Controller
 * Manages Bookshelf Library, XAML Reading Chrome, Flyout Panels, Selection Menu,
 * Sticky Notes, Read Aloud Controls, and bidirectional sync with BookViewer.
 */
(function () {
  'use strict';

  const { UI_STRINGS, fmt } = window.EdgeLegacyI18n;
  const { HostBookController } = window.EdgeLegacyBookController;

  const state = {
    lang: 'zh-CN',
    preferences: null,
    books: [],
    activeBookId: null,
    activeBundle: null,
    controller: null,
    activeHubTab: 'toc',
    activePanel: null, // 'hub' | 'search' | 'customize' | 'learningTools' | null
    barsPinnedByHover: false,
    barStatus: null,
    seekStatus: null,
    learningToolsStatus: null,
    posPalette: [
      '#4da4fc', '#6ec136', '#e4c400', '#f58f00', '#ff5e5e', '#c577e4',
      '#0063c3', '#008923', '#c49800', '#e06a00', '#d82904', '#b639d8',
    ],
    tocList: [],
    tocIndex: -1,
    bookmarksList: [],
    annotationsList: [],
    searchResults: [],
    searchStatus: null,
    selectionMenuData: null,
    stickyNoteData: null,
    stickyNoteColor: 'Yellow',
    readAloudStatus: null,
    readAloudSettings: null,
    isSeeking: false,
  };

  // DOM refs
  const el = {
    libraryView: document.getElementById('libraryView'),
    libraryGrid: document.getElementById('libraryGrid'),
    libraryEmpty: document.getElementById('libraryEmpty'),
    importBtn: document.getElementById('importBtn'),
    importEmptyBtn: document.getElementById('importEmptyBtn'),
    epubFileInput: document.getElementById('epubFileInput'),
    assocGuideBtn: document.getElementById('assocGuideBtn'),
    assocModal: document.getElementById('assocModal'),
    assocCloseBtn: document.getElementById('assocCloseBtn'),
    assocModalBody: document.getElementById('assocModalBody'),
    langToggleLibBtn: document.getElementById('langToggleLibBtn'),
    langToggleReaderBtn: document.getElementById('langToggleReaderBtn'),

    readerView: document.getElementById('readerView'),
    viewerFrame: document.getElementById('viewerFrame'),
    topHoverZone: document.getElementById('topHoverZone'),
    bottomHoverZone: document.getElementById('bottomHoverZone'),
    topBar: document.getElementById('topBar'),
    backToLibBtn: document.getElementById('backToLibBtn'),
    readerBookTitle: document.getElementById('readerBookTitle'),
    hubBtn: document.getElementById('hubBtn'),
    searchBtn: document.getElementById('searchBtn'),
    customizeBtn: document.getElementById('customizeBtn'),
    learningToolsBtn: document.getElementById('learningToolsBtn'),
    fxlZoomOutBtn: document.getElementById('fxlZoomOutBtn'),
    fxlZoomInBtn: document.getElementById('fxlZoomInBtn'),
    fxlFitBtn: document.getElementById('fxlFitBtn'),
    fxlPagesBtn: document.getElementById('fxlPagesBtn'),
    readAloudBtn: document.getElementById('readAloudBtn'),
    bookmarkToggleBtn: document.getElementById('bookmarkToggleBtn'),
    bookmarkIconOutline: document.getElementById('bookmarkIconOutline'),
    bookmarkIconSolid: document.getElementById('bookmarkIconSolid'),
    saveAsBtn: document.getElementById('saveAsBtn'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),

    navLeftBtn: document.getElementById('navLeftBtn'),
    navRightBtn: document.getElementById('navRightBtn'),

    seekBar: document.getElementById('seekBar'),
    seekChapterName: document.getElementById('seekChapterName'),
    seekSubchapterName: document.getElementById('seekSubchapterName'),
    goToPageWrap: document.getElementById('goToPageWrap'),
    goToPageInput: document.getElementById('goToPageInput'),
    goToPageTotal: document.getElementById('goToPageTotal'),
    seekPageLabel: document.getElementById('seekPageLabel'),
    seekPercentText: document.getElementById('seekPercentText'),
    seekSlider: document.getElementById('seekSlider'),
    seekTooltip: document.getElementById('seekTooltip'),

    hubPanel: document.getElementById('hubPanel'),
    hubTocBody: document.getElementById('hubTocBody'),
    hubBookmarksBody: document.getElementById('hubBookmarksBody'),
    hubNotesBody: document.getElementById('hubNotesBody'),

    searchPanel: document.getElementById('searchPanel'),
    searchInput: document.getElementById('searchInput'),
    searchSubmitBtn: document.getElementById('searchSubmitBtn'),
    searchStatus: document.getElementById('searchStatus'),
    searchResultsBody: document.getElementById('searchResultsBody'),

    customizePanel: document.getElementById('customizePanel'),
    fontDecBtn: document.getElementById('fontDecBtn'),
    fontIncBtn: document.getElementById('fontIncBtn'),
    spacingOffBtn: document.getElementById('spacingOffBtn'),
    spacingOnBtn: document.getElementById('spacingOnBtn'),
    fontFamilySelect: document.getElementById('fontFamilySelect'),

    learningToolsPanel: document.getElementById('learningToolsPanel'),
    ltSyllablesBtn: document.getElementById('ltSyllablesBtn'),
    ltNounsBtn: document.getElementById('ltNounsBtn'),
    ltVerbsBtn: document.getElementById('ltVerbsBtn'),
    ltAdjBtn: document.getElementById('ltAdjBtn'),
    ltLabelsBtn: document.getElementById('ltLabelsBtn'),
    ltNounColorDot: document.getElementById('ltNounColorDot'),
    ltVerbColorDot: document.getElementById('ltVerbColorDot'),
    ltAdjColorDot: document.getElementById('ltAdjColorDot'),

    readAloudBar: document.getElementById('readAloudBar'),
    raPrevBtn: document.getElementById('raPrevBtn'),
    raPlayPauseBtn: document.getElementById('raPlayPauseBtn'),
    raIconPlay: document.getElementById('raIconPlay'),
    raIconPause: document.getElementById('raIconPause'),
    raNextBtn: document.getElementById('raNextBtn'),
    raSettingsBtn: document.getElementById('raSettingsBtn'),
    raCloseBtn: document.getElementById('raCloseBtn'),
    readAloudSettingsPanel: document.getElementById('readAloudSettingsPanel'),
    raSettingsCloseBtn: document.getElementById('raSettingsCloseBtn'),
    raRateSlider: document.getElementById('raRateSlider'),
    raRateValue: document.getElementById('raRateValue'),
    raVoiceSelect: document.getElementById('raVoiceSelect'),

    selectionMenu: document.getElementById('selectionMenu'),
    selClearHlBtn: document.getElementById('selClearHlBtn'),
    selUnderlineBtn: document.getElementById('selUnderlineBtn'),
    selNoteBtn: document.getElementById('selNoteBtn'),
    selShareBtn: document.getElementById('selShareBtn'),
    selCopyBtn: document.getElementById('selCopyBtn'),

    stickyNoteDialog: document.getElementById('stickyNoteDialog'),
    stickyNoteText: document.getElementById('stickyNoteText'),
    stickyCloseBtn: document.getElementById('stickyCloseBtn'),
    stickyPrevBtn: document.getElementById('stickyPrevBtn'),
    stickyNextBtn: document.getElementById('stickyNextBtn'),
    stickyDeleteBtn: document.getElementById('stickyDeleteBtn'),
    stickySaveBtn: document.getElementById('stickySaveBtn'),

    toast: document.getElementById('toast'),
  };

  function t(key) {
    const dict = UI_STRINGS[state.lang] || UI_STRINGS['zh-CN'];
    return dict[key] !== undefined ? dict[key] : key;
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('visible'), 2400);
  }

  function applyI18n() {
    document.documentElement.lang = state.lang;
    document.querySelectorAll('[data-i18n]').forEach(node => {
      node.textContent = t(node.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(node => {
      node.title = t(node.getAttribute('data-i18n-title'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(node => {
      node.placeholder = t(node.getAttribute('data-i18n-placeholder'));
    });
    el.langToggleLibBtn.textContent = t('switchLang');
    el.langToggleReaderBtn.textContent = t('switchLang');
    renderFontFamilyOptions();
    renderLibrary();
    renderTocList();
    renderBookmarksList();
    renderAnnotationsList();
  }

  function toggleLanguage() {
    state.lang = state.lang === 'zh-CN' ? 'en-US' : 'zh-CN';
    fetch('/api/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uiLanguage: state.lang }),
    }).catch(() => {});
    applyI18n();
  }

  function applyThemeClass(themeName) {
    document.body.className = document.body.className
      .split(/\s+/)
      .filter(c => c && !c.startsWith('theme-'))
      .join(' ');
    const valid = themeName && themeName !== 'NoTheme' ? themeName : 'Light';
    document.body.classList.add('theme-' + valid);

    document.querySelectorAll('[data-theme]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-theme') === valid);
    });
  }

  function renderFontFamilyOptions(current) {
    const dict = (UI_STRINGS[state.lang] || UI_STRINGS['zh-CN']).fontNames;
    const keys = ['BookDefault', 'Classic', 'Focus', 'Pure', 'News', 'Relaxed'];
    const selected = current || el.fontFamilySelect.value || (state.preferences && state.preferences.fontFamily) || 'BookDefault';
    el.fontFamilySelect.innerHTML = keys
      .map(k => `<option value="${k}" ${k === selected ? 'selected' : ''}>${escapeHtml(dict[k] || k)}</option>`)
      .join('');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================================
  // BOOKSHELF LIBRARY
  // =========================================================================
  async function loadLibrary() {
    const [booksRes, prefsRes] = await Promise.all([
      fetch('/api/books').then(r => r.json()),
      fetch('/api/preferences').then(r => r.json()),
    ]);
    state.books = booksRes.books || [];
    state.preferences = prefsRes || {};
    state.lang = state.preferences.uiLanguage || 'zh-CN';
    applyI18n();
    updateLayoutModeButtons(state.preferences.pageLayoutMode || 'auto');
  }

  function renderLibrary() {
    if (!state.books || state.books.length === 0) {
      el.libraryGrid.innerHTML = '';
      el.libraryEmpty.classList.remove('hidden');
      return;
    }
    el.libraryEmpty.classList.add('hidden');

    el.libraryGrid.innerHTML = state.books.map(book => {
      const pct = Math.round((book.progress || 0) * 100);
      const progressText = pct > 0 ? fmt(t('readProgress'), pct) : t('unread');
      const coverHtml = book.hasCover
        ? `<img src="/api/books/${book.id}/cover" alt="${escapeHtml(book.title)}" loading="lazy" />`
        : `<div class="book-cover-fallback">
             <div class="book-cover-fallback-title">${escapeHtml(book.title)}</div>
             ${book.author ? `<div class="book-cover-fallback-author">${escapeHtml(book.author)}</div>` : ''}
           </div>`;

      return `
        <article class="book-card" data-open-book="${book.id}">
          <div class="book-cover-wrap">
            ${coverHtml}
            <button class="book-delete-btn" data-delete-book="${book.id}" title="${escapeHtml(t('deleteBook'))}" type="button">&#x2715;</button>
            <div class="book-progress-bar"><div class="book-progress-fill" style="width:${pct}%"></div></div>
          </div>
          <div class="book-meta">
            <div class="book-meta-title" title="${escapeHtml(book.title)}">${escapeHtml(book.title)}</div>
            <div class="book-meta-author">${escapeHtml(book.author || book.publisher || 'EPUB')}</div>
            <div class="book-meta-foot">
              <span>${escapeHtml(progressText)}</span>
              <span>${book.isFixedLayout ? escapeHtml(t('fixedLayoutBadge')) : escapeHtml(fmt(t('chaptersCount'), book.chapterCount || 0))}</span>
            </div>
          </div>
        </article>`;
    }).join('');

    el.libraryGrid.querySelectorAll('[data-open-book]').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-delete-book]')) return;
        openBook(card.getAttribute('data-open-book'));
      });
    });

    el.libraryGrid.querySelectorAll('[data-delete-book]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-delete-book');
        const book = state.books.find(b => b.id === id);
        if (!book) return;
        if (!window.confirm(fmt(t('confirmDelete'), book.title))) return;
        await fetch(`/api/books/${id}`, { method: 'DELETE' });
        await loadLibrary();
      });
    });
  }

  async function importEpubFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => f.name.toLowerCase().endsWith('.epub'));
    if (files.length === 0) return;
    let lastBook = null;
    for (const file of files) {
      try {
        const res = await fetch('/api/books/import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/epub+zip',
            'X-File-Name': encodeURIComponent(file.name),
          },
          body: file,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Import failed');
        lastBook = data.book;
        showToast(fmt(t('importedToast'), data.book.title));
      } catch (err) {
        showToast(t('importErrorPrefix') + err.message);
      }
    }
    await loadLibrary();
    if (files.length === 1 && lastBook) {
      openBook(lastBook.id);
    }
  }

  // =========================================================================
  // OPEN / CLOSE BOOK & BOOKCONTROLLER BRIDGE
  // =========================================================================
  async function openBook(bookId) {
    closeAllPanels();
    hideSelectionMenu();
    hideStickyNoteDialog();
    el.readAloudBar.classList.add('hidden');
    el.readAloudSettingsPanel.classList.add('hidden');

    const res = await fetch(`/api/books/${bookId}/bundle`);
    if (!res.ok) {
      showToast('Failed to open book');
      return;
    }
    const bundle = await res.json();
    state.activeBookId = bookId;
    state.activeBundle = bundle;
    state.preferences = bundle.preferences || state.preferences;
    state.tocList = [];
    state.bookmarksList = [];
    state.annotationsList = [];
    state.searchResults = [];

    el.readerBookTitle.textContent = bundle.meta.title || '';
    document.title = `${bundle.meta.title} - ${t('appTitle')}`;
    applyThemeClass(bundle.preferences.readingTheme || 'Light');
    updateLayoutModeButtons(bundle.preferences.pageLayoutMode || 'auto');

    // Create HostBookController that bookviewer.htm will bind to on load
    const controller = new HostBookController(bundle, createViewerCallbacks(), state.lang);
    state.controller = controller;

    window.__edgeLegacyCreateBookController = function (viewerWin) {
      controller.attachViewerWindow(viewerWin);
      return controller;
    };

    window.__edgeLegacyOpenSearch = function () {
      if (state.controller) {
        state.controller.sendUICommand('ui_command_openSearch');
      }
    };

    window.__edgeLegacyToggleBookmark = function () {
      if (state.controller && !el.bookmarkToggleBtn.disabled) {
        el.bookmarkToggleBtn.click();
      }
    };

    // Switch UI views
    el.libraryView.classList.add('hidden');
    el.readerView.classList.remove('hidden');
    showBars(true);

    // Update URL query string cleanly
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('book', bookId);
      window.history.replaceState(null, '', u.toString());
    } catch (_) {}

    // Load the authentic extracted Legacy Edge bookviewer.htm under /book/:id/Assets/
    el.viewerFrame.src = `/book/${bookId}/Assets/bookviewer.htm`;
  }

  async function closeBook() {
    if (state.controller) {
      state.controller.flushAll();
      state.controller = null;
    }
    state.activeBookId = null;
    state.activeBundle = null;
    el.viewerFrame.src = 'about:blank';
    closeAllPanels();
    hideSelectionMenu();
    hideStickyNoteDialog();
    el.readAloudBar.classList.add('hidden');
    el.readAloudSettingsPanel.classList.add('hidden');
    el.readerView.classList.add('hidden');
    el.libraryView.classList.remove('hidden');
    applyThemeClass('Light');
    document.title = t('appTitle');

    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('book');
      window.history.replaceState(null, '', u.toString());
    } catch (_) {}

    await loadLibrary();
  }

  // =========================================================================
  // BOOKVIEWER -> XAML SHELL CALLBACKS
  // =========================================================================
  function createViewerCallbacks() {
    return {
      onThemeChanged(theme) {
        applyThemeClass(theme);
      },

      onBarUpdate(status) {
        if (!status) return;
        state.barStatus = status;

        const barsShouldShow = Boolean(status.isBarVisible) || state.barsPinnedByHover || Boolean(state.activePanel);
        showBars(barsShouldShow);

        // Bookmark toggle state
        const bmVis = status.addRemoveBookmarkButtonVisibility;
        const isBookmarked = bmVis === 'Active';
        el.bookmarkToggleBtn.disabled = bmVis === 'Disabled';
        el.bookmarkToggleBtn.classList.toggle('active', isBookmarked);
        el.bookmarkIconOutline.classList.toggle('hidden', isBookmarked);
        el.bookmarkIconSolid.classList.toggle('hidden', !isBookmarked);
        el.bookmarkToggleBtn.title = isBookmarked ? t('bookmarkRemove') : t('bookmarkAdd');

        // Button active / disabled states
        setToolbarBtnState(el.searchBtn, status.searchButtonVisibility);
        setToolbarBtnState(el.customizeBtn, status.layoutCustomizationButtonVisibility);
        setToolbarBtnState(el.learningToolsBtn, status.learningToolsButtonVisibility);
        if (state.activePanel === 'learningTools') {
          el.learningToolsBtn.classList.add('active');
        }
        // Fixed-Layout (FXL) zoom & spread toolbar controls
        setToolbarBtnState(el.fxlZoomOutBtn, status.fixedZoomOutVisibility);
        setToolbarBtnState(el.fxlZoomInBtn, status.fixedZoomInVisibility);
        setToolbarBtnState(el.fxlFitBtn, status.fixedZoomFitToVisibility);
        setToolbarBtnState(el.fxlPagesBtn, status.fixedPagesLayoutVisibility);
        // In XamlReadingBarView, readOutButtonVisibility uses 'Active' to mean eligible/clickable
        el.readAloudBtn.classList.toggle('hidden', status.readOutButtonVisibility === 'Hidden');
        el.readAloudBtn.disabled = status.readOutButtonVisibility === 'Disabled';
        const raPlaying = state.readAloudStatus && state.readAloudStatus.closeButtonVisibility !== 'Hidden';
        el.readAloudBtn.classList.toggle('active', Boolean(raPlaying));
        const hubActive =
          status.tableOfContentsButtonVisibility === 'Active' ||
          status.bookmarksButtonVisibility === 'Active' ||
          status.annotationsButtonVisibility === 'Active';
        el.hubBtn.classList.toggle('active', hubActive);
      },

      onMainControlsUpdate(ctrl) {
        if (!ctrl) return;
        const showArrows = Boolean(ctrl.isVisible);
        el.navLeftBtn.disabled = !ctrl.leftEnabled;
        el.navRightBtn.disabled = !ctrl.rightEnabled;
        el.navLeftBtn.classList.toggle('visible', showArrows && ctrl.leftEnabled);
        el.navRightBtn.classList.toggle('visible', showArrows && ctrl.rightEnabled);
        el.navLeftBtn.title = ctrl.isLeftPreviousPage ? t('prevPage') : t('nextPage');
        el.navRightBtn.title = ctrl.isRightPreviousPage ? t('prevPage') : t('nextPage');
      },

      onSeekBarUpdate(s) {
        if (!s) return;
        state.seekStatus = s;
        if (s.isBarVisible || state.barsPinnedByHover || state.activePanel) {
          el.seekBar.classList.add('visible');
        } else {
          el.seekBar.classList.remove('visible');
        }
        el.seekChapterName.textContent = s.chapterName || s.title || '';
        el.seekSubchapterName.textContent = s.subchapterName ? ` · ${s.subchapterName}` : '';
        const pctStr = typeof s.progressPercentage === 'number'
          ? `${Math.round(s.progressPercentage)}%`
          : (String(s.progressPercentage || '0%').includes('%')
              ? String(s.progressPercentage)
              : `${Math.round(parseFloat(s.progressPercentage) || 0)}%`);
        el.seekPercentText.textContent = pctStr;
        if (s.isGoToPageEnabled) {
          el.goToPageWrap.classList.remove('hidden');
          el.seekPageLabel.classList.add('hidden');
          if (document.activeElement !== el.goToPageInput) {
            el.goToPageInput.value = s.pageLabel || '';
          }
          el.goToPageTotal.textContent = s.lastPageLabel ? `/ ${s.lastPageLabel}` : '';
        } else {
          el.goToPageWrap.classList.add('hidden');
          el.seekPageLabel.classList.remove('hidden');
          el.seekPageLabel.textContent = s.pageLabel
            ? (s.lastPageLabel ? `${s.pageLabel} / ${s.lastPageLabel}` : `${s.pageLabel}`)
            : '';
        }
        el.seekSlider.disabled = !s.isSeekEnabled;
        if (!state.isSeeking && typeof s.seekValue === 'number' && !isNaN(s.seekValue)) {
          el.seekSlider.value = String(s.seekValue);
        }
        if (state.isSeeking && (s.tooltipChapterName || s.tooltipSubchapterName)) {
          const tipText = [s.tooltipChapterName, s.tooltipSubchapterName].filter(Boolean).join(' · ');
          el.seekTooltip.textContent = tipText;
          el.seekTooltip.classList.remove('hidden');
          const pct = Math.max(5, Math.min(95, (parseFloat(el.seekSlider.value) || 0) * 100));
          el.seekTooltip.style.left = pct + '%';
        } else if (!state.isSeeking) {
          el.seekTooltip.classList.add('hidden');
        }
      },

      onTocStatus(st) {
        if (!st) return;
        state.tocIndex = typeof st.currentTableOfContentsIndex === 'number' ? st.currentTableOfContentsIndex : -1;
        if (st.isPanelVisible) {
          openHubTab('toc', false);
        } else if (state.activePanel === 'hub' && state.activeHubTab === 'toc') {
          closeAllPanels(false);
        }
        renderTocList();
      },

      onTocList(payload) {
        state.tocList = (payload && payload.tableOfContents) || [];
        renderTocList();
      },

      onBookmarksStatus(st) {
        if (!st) return;
        if (st.isPanelVisible) {
          openHubTab('bookmarks', false);
        } else if (state.activePanel === 'hub' && state.activeHubTab === 'bookmarks') {
          closeAllPanels(false);
        }
      },

      onBookmarksList(payload) {
        state.bookmarksList = (payload && payload.bookmarks) || [];
        renderBookmarksList();
      },

      onAnnotationsStatus(st) {
        if (!st) return;
        if (st.isPanelVisible) {
          openHubTab('notes', false);
        } else if (state.activePanel === 'hub' && state.activeHubTab === 'notes') {
          closeAllPanels(false);
        }
      },

      onAnnotationsList(payload) {
        state.annotationsList = (payload && payload.annotations) || [];
        renderAnnotationsList();
      },

      onSearchStatus(st) {
        if (!st) return;
        state.searchStatus = st;
        if (st.isPanelVisible) {
          showPanel('search');
        } else if (state.activePanel === 'search') {
          closeAllPanels(false);
        }
        renderSearchStatus();
      },

      onSearchList(payload) {
        state.searchResults = (payload && payload.results) || [];
        renderSearchResults();
      },

      onFontFamiliesList() {
        renderFontFamilyOptions();
      },

      onLayoutCustomization(st) {
        if (!st) return;
        if (st.isPanelVisible) {
          showPanel('customize');
        } else if (state.activePanel === 'customize') {
          closeAllPanels(false);
        }
        el.fontDecBtn.disabled = st.fontSizeDecreaseVisibility === 'Disabled';
        el.fontIncBtn.disabled = st.fontSizeIncreaseVisibility === 'Disabled';
        el.spacingOffBtn.classList.toggle('active', st.textSpacingOffVisibility === 'Disabled' && st.textSpacingOnVisibility !== 'Disabled');
        el.spacingOnBtn.classList.toggle('active', st.textSpacingOnVisibility === 'Disabled' && st.textSpacingOffVisibility !== 'Disabled');
        if (st.currentFontFamily) {
          renderFontFamilyOptions(st.currentFontFamily);
        }
        if (st.theme) {
          applyThemeClass(st.theme);
        }
      },

      onLearningToolsStatus(st) {
        if (!st) return;
        state.learningToolsStatus = st;
        if (st.isPanelVisible) {
          showPanel('learningTools');
        } else if (state.activePanel === 'learningTools') {
          closeAllPanels(false);
        }
        const setSwitch = (btn, active) => {
          btn.classList.toggle('active', Boolean(active));
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        };
        setSwitch(el.ltSyllablesBtn, st.syllablesButtonVisibility === 'Active');
        setSwitch(el.ltNounsBtn, st.nounsButtonVisibility === 'Active');
        setSwitch(el.ltVerbsBtn, st.verbsButtonVisibility === 'Active');
        setSwitch(el.ltAdjBtn, st.adjectivesButtonVisibility === 'Active');
        setSwitch(el.ltLabelsBtn, Boolean(st.isLineMarkersActive));
        if (typeof st.nounsColorIndex === 'number' && state.posPalette[st.nounsColorIndex]) {
          el.ltNounColorDot.style.background = state.posPalette[st.nounsColorIndex];
        }
        if (typeof st.verbsColorIndex === 'number' && state.posPalette[st.verbsColorIndex]) {
          el.ltVerbColorDot.style.background = state.posPalette[st.verbsColorIndex];
        }
        if (typeof st.adjectivesColorIndex === 'number' && state.posPalette[st.adjectivesColorIndex]) {
          el.ltAdjColorDot.style.background = state.posPalette[st.adjectivesColorIndex];
        }
      },

      onLaunchSharing(info) {
        if (!info) return;
        const parts = [];
        if (info.selectionText) parts.push(`"${info.selectionText}"`);
        if (info.noteTextContent) parts.push(info.noteTextContent);
        const meta = [info.title, info.author ? `(${info.author})` : ''].filter(Boolean).join(' ');
        if (meta) parts.push(`— ${meta}`);
        const shareText = parts.join('\n') || info.title || '';
        window.__edgeLegacyLastSharedText = shareText;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(shareText).catch(() => {});
        }
        showToast(t('sharedToast'));
      },

      onReadOutLoudStatus(st) {
        if (!st) return;
        state.readAloudStatus = st;
        const active = st.closeButtonVisibility !== 'Hidden';
        el.readAloudBar.classList.toggle('hidden', !active);
        if (!active) {
          el.readAloudSettingsPanel.classList.add('hidden');
          return;
        }
        const isPlaying = st.togglePlaybackButtonVisibility === 'Displayed';
        el.raIconPlay.classList.toggle('hidden', isPlaying);
        el.raIconPause.classList.toggle('hidden', !isPlaying);
        el.raPlayPauseBtn.title = isPlaying ? t('readAloudPause') : t('readAloudPlay');
        el.raPrevBtn.disabled = st.previousButtonVisibility === 'Disabled';
        el.raNextBtn.disabled = st.nextButtonVisibility === 'Disabled';
        el.raSettingsBtn.classList.toggle('active', st.settingsButtonVisibility === 'Active');
      },

      onReadOutLoudSettings(st) {
        if (!st) return;
        state.readAloudSettings = st;
        el.readAloudSettingsPanel.classList.toggle('hidden', !st.isPanelVisible);
        if (typeof st.currentReadingRate === 'number') {
          el.raRateSlider.value = String(st.currentReadingRate);
          el.raRateValue.textContent = st.currentReadingRate.toFixed(1) + 'x';
        }
        const voices = st.supportedVoices || [];
        if (voices.length > 0) {
          el.raVoiceSelect.innerHTML = voices
            .map(v => `<option value="${escapeHtml(v.uri)}" ${v.name === st.currentVoiceURI ? 'selected' : ''}>${escapeHtml(v.name)}</option>`)
            .join('');
        }
      },

      onShowSelectionUI(data) {
        if (!data || !data.selectionMenuData) return;
        showSelectionMenu(data);
      },

      onCloseSelectionUI() {
        hideSelectionMenu();
      },

      onShowStickyNote(data) {
        if (!data) return;
        showStickyNoteDialog(data);
      },

      onHideStickyNote() {
        hideStickyNoteDialog();
      },

      onCopySelection(payload) {
        if (!payload || !payload.clipboardText) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(payload.clipboardText).then(() => showToast(t('copiedToast'))).catch(() => {});
        }
      },

      onSaveAs() {
        if (state.activeBookId) {
          window.location.href = `/api/books/${state.activeBookId}/download`;
        }
      },

      onFocusReadingBar() {
        showBars(true);
      },
    };
  }

  function setToolbarBtnState(btn, visibility) {
    if (!visibility) return;
    btn.classList.toggle('hidden', visibility === 'Hidden');
    btn.disabled = visibility === 'Disabled';
    btn.classList.toggle('active', visibility === 'Active');
  }

  function showBars(visible) {
    el.topBar.classList.toggle('visible', Boolean(visible));
    el.seekBar.classList.toggle('visible', Boolean(visible));
  }

  // =========================================================================
  // PANEL MANAGEMENT (Hub: TOC/Bookmarks/Notes, Search, Customize)
  // =========================================================================
  function showPanel(panelName) {
    state.activePanel = panelName;
    el.hubPanel.classList.toggle('hidden', panelName !== 'hub');
    el.searchPanel.classList.toggle('hidden', panelName !== 'search');
    el.customizePanel.classList.toggle('hidden', panelName !== 'customize');
    el.learningToolsPanel.classList.toggle('hidden', panelName !== 'learningTools');
    el.learningToolsBtn.classList.toggle('active', panelName === 'learningTools');
    showBars(true);
    if (panelName === 'search') {
      setTimeout(() => el.searchInput.focus(), 40);
    }
  }

  function closeAllPanels(notifyViewer = true) {
    const prev = state.activePanel;
    state.activePanel = null;
    el.hubPanel.classList.add('hidden');
    el.searchPanel.classList.add('hidden');
    el.customizePanel.classList.add('hidden');
    el.learningToolsPanel.classList.add('hidden');
    el.learningToolsBtn.classList.remove('active');
    if (notifyViewer && state.controller && prev) {
      if (prev === 'hub') {
        state.controller.sendUICommand('ui_command_closeTableOfContents');
        state.controller.sendUICommand('ui_command_closeBookmarks');
        state.controller.sendUICommand('ui_command_closeAnnotations');
      } else if (prev === 'search') {
        state.controller.sendUICommand('ui_command_closeSearch');
      } else if (prev === 'customize') {
        state.controller.sendUICommand('ui_command_closeLayoutCustomization');
      } else if (prev === 'learningTools') {
        state.controller.sendUICommand('ui_command_closeLearningTools');
      }
    }
  }

  function openHubTab(tabName, notifyViewer = true) {
    state.activeHubTab = tabName;
    showPanel('hub');
    document.querySelectorAll('[data-hub-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-hub-tab') === tabName);
    });
    el.hubTocBody.classList.toggle('hidden', tabName !== 'toc');
    el.hubBookmarksBody.classList.toggle('hidden', tabName !== 'bookmarks');
    el.hubNotesBody.classList.toggle('hidden', tabName !== 'notes');

    if (notifyViewer && state.controller) {
      if (tabName === 'toc') state.controller.sendUICommand('ui_command_openTableOfContents');
      else if (tabName === 'bookmarks') state.controller.sendUICommand('ui_command_openBookmarks');
      else if (tabName === 'notes') state.controller.sendUICommand('ui_command_openAnnotations');
    }
  }

  function renderTocList() {
    if (!state.tocList || state.tocList.length === 0) {
      el.hubTocBody.innerHTML = `<div class="panel-empty">${escapeHtml(t('tocEmpty'))}</div>`;
      return;
    }
    el.hubTocBody.innerHTML = state.tocList.map((item, idx) => {
      const indent = Math.min(5, item.indentation || 0) * 16 + 18;
      const active = idx === state.tocIndex ? 'active' : '';
      return `
        <div class="toc-item ${active}" data-toc-id="${escapeHtml(item.itemId)}" style="padding-left:${indent}px;">
          <span class="toc-item-title">${escapeHtml(item.title)}</span>
          <span class="toc-item-progress">${escapeHtml(item.pageLabel || item.progress || '')}</span>
        </div>`;
    }).join('');

    el.hubTocBody.querySelectorAll('[data-toc-id]').forEach(row => {
      row.addEventListener('click', () => {
        if (!state.controller) return;
        state.controller.sendUICommand('ui_tableOfContent_jumpTo', { itemId: row.getAttribute('data-toc-id') });
        closeAllPanels(true);
      });
    });
  }

  function renderBookmarksList() {
    if (!state.bookmarksList || state.bookmarksList.length === 0) {
      el.hubBookmarksBody.innerHTML = `<div class="panel-empty">${escapeHtml(t('bookmarksEmpty'))}</div>`;
      return;
    }
    el.hubBookmarksBody.innerHTML = state.bookmarksList.map(bm => `
      <div class="list-card" data-bm-jump="${escapeHtml(bm.itemId)}">
        <div class="list-card-top">
          <div class="list-card-title">${escapeHtml(bm.title || 'Bookmark')}</div>
          <div class="list-card-actions">
            <button class="mini-btn" data-bm-rename="${escapeHtml(bm.itemId)}" title="${escapeHtml(t('rename'))}" type="button">&#x270E;</button>
            <button class="mini-btn" data-bm-remove="${escapeHtml(bm.itemId)}" title="${escapeHtml(t('delete'))}" type="button">&#x2715;</button>
          </div>
        </div>
        <div class="list-card-sub">${escapeHtml(bm.pageLabel || bm.progress || '')}</div>
      </div>`).join('');

    el.hubBookmarksBody.querySelectorAll('[data-bm-jump]').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.mini-btn') || !state.controller) return;
        state.controller.sendUICommand('ui_bookmark_jumpTo', { itemId: row.getAttribute('data-bm-jump') });
        closeAllPanels(true);
      });
    });

    el.hubBookmarksBody.querySelectorAll('[data-bm-rename]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-bm-rename');
        const bm = state.bookmarksList.find(b => b.itemId === id);
        const nextTitle = window.prompt(t('renamePrompt'), bm ? bm.title : '');
        if (nextTitle !== null && nextTitle.trim() && state.controller) {
          state.controller.sendUICommand('ui_bookmark_rename', { itemId: id, title: nextTitle.trim() });
        }
      });
    });

    el.hubBookmarksBody.querySelectorAll('[data-bm-remove]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.controller) {
          state.controller.sendUICommand('ui_bookmark_remove', { itemId: btn.getAttribute('data-bm-remove') });
        }
      });
    });
  }

  function renderAnnotationsList() {
    if (!state.annotationsList || state.annotationsList.length === 0) {
      el.hubNotesBody.innerHTML = `<div class="panel-empty">${escapeHtml(t('notesEmpty'))}</div>`;
      return;
    }
    el.hubNotesBody.innerHTML = state.annotationsList.map(ann => {
      const pct = typeof ann.normalizedProgress === 'number' ? `${Math.round(ann.normalizedProgress * 100)}%` : '';
      return `
        <div class="list-card" data-ann-jump="${escapeHtml(ann.itemId)}">
          <div class="list-card-top">
            <div class="note-quote color-${escapeHtml(ann.highlightColor || 'Yellow')}">${escapeHtml(ann.context || '')}</div>
            <div class="list-card-actions">
              <button class="mini-btn" data-ann-share="${escapeHtml(ann.itemId)}" title="${escapeHtml(t('shareQuote'))}" type="button">&#x21AA;</button>
              <button class="mini-btn" data-ann-remove="${escapeHtml(ann.itemId)}" title="${escapeHtml(t('delete'))}" type="button">&#x2715;</button>
            </div>
          </div>
          ${ann.textContent ? `<div class="note-body-preview">${escapeHtml(ann.textContent)}</div>` : ''}
          <div class="list-card-sub">${escapeHtml([ann.chapterName, ann.pageLabel || pct].filter(Boolean).join(' · '))}</div>
        </div>`;
    }).join('');

    el.hubNotesBody.querySelectorAll('[data-ann-jump]').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.mini-btn') || !state.controller) return;
        state.controller.sendUICommand('ui_annotation_jumpTo', { itemId: row.getAttribute('data-ann-jump') });
      });
    });

    el.hubNotesBody.querySelectorAll('[data-ann-share]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.controller) {
          state.controller.sendUICommand('ui_annotation_share', { itemId: btn.getAttribute('data-ann-share') });
        }
      });
    });

    el.hubNotesBody.querySelectorAll('[data-ann-remove]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.controller) {
          state.controller.sendUICommand('ui_annotation_remove', { itemId: btn.getAttribute('data-ann-remove') });
        }
      });
    });
  }

  function renderSearchStatus() {
    const st = state.searchStatus;
    if (!st || !st.searchText) {
      el.searchStatus.classList.add('hidden');
      return;
    }
    el.searchStatus.classList.remove('hidden');
    if (st.statusCode === 'Searching' || st.statusCode === 'Running') {
      el.searchStatus.textContent = t('searchSearching');
    } else if (!st.resultsCount) {
      el.searchStatus.textContent = t('searchNoResults');
    } else {
      el.searchStatus.textContent = fmt(t('searchCount'), st.resultsCount);
    }
  }

  function renderSearchResults() {
    const curIdx = state.searchStatus ? state.searchStatus.currentResultIndex : -1;
    if (!state.searchResults || state.searchResults.length === 0) {
      el.searchResultsBody.innerHTML = '';
      return;
    }
    el.searchResultsBody.innerHTML = state.searchResults.map((r, idx) => `
      <div class="search-result-item ${idx === curIdx ? 'active' : ''}" data-search-id="${escapeHtml(r.resultId)}">
        <span>${escapeHtml(r.beforeResultText || '')}</span><mark class="search-match">${escapeHtml(r.matchResultText || '')}</mark><span>${escapeHtml(r.afterResultText || '')}</span>
      </div>`).join('');

    el.searchResultsBody.querySelectorAll('[data-search-id]').forEach(item => {
      item.addEventListener('click', () => {
        if (state.controller) {
          state.controller.sendUICommand('ui_search_resultPicked', { resultId: item.getAttribute('data-search-id') });
        }
      });
    });
  }

  // =========================================================================
  // SELECTION CONTEXT MENU & STICKY NOTE DIALOG
  // =========================================================================
  function showSelectionMenu(data) {
    state.selectionMenuData = data.selectionMenuData;
    const annState = data.selectionMenuData.annotationState || {};

    el.selectionMenu.querySelectorAll('[data-hl]').forEach(btn => {
      const color = btn.getAttribute('data-hl');
      if (color === 'None') return;
      btn.classList.toggle('active', annState.currentColor === color);
    });
    el.selClearHlBtn.classList.toggle('hidden', data.selectionMenuData.highlightNoneButtonVisibility === 'Hidden');
    el.selShareBtn.classList.toggle('hidden', data.selectionMenuData.shareButtonVisibility === 'Hidden');
    el.selUnderlineBtn.classList.toggle('active', Boolean(annState.isUnderlined));
    el.selNoteBtn.title = annState.hasNote ? t('editNote') : t('addNote');

    const x = Math.max(150, Math.min(window.innerWidth - 150, data.positionX || window.innerWidth / 2));
    const y = Math.max(68, Math.min(window.innerHeight - 60, data.positionY || window.innerHeight / 2));
    el.selectionMenu.style.left = x + 'px';
    el.selectionMenu.style.top = y + 'px';
    el.selectionMenu.classList.remove('hidden');
  }

  function hideSelectionMenu() {
    state.selectionMenuData = null;
    el.selectionMenu.classList.add('hidden');
  }

  function showStickyNoteDialog(data) {
    state.stickyNoteData = data;
    state.stickyNoteColor = data.highlightColor && data.highlightColor !== 'None' ? data.highlightColor : 'Yellow';
    el.stickyNoteText.value = data.textContent || '';
    const titleEl = el.stickyNoteDialog.querySelector('.sticky-header strong');
    if (titleEl) {
      titleEl.textContent = data.noteHeader ? `${t('stickyNoteTitle')} (${data.noteHeader})` : t('stickyNoteTitle');
    }
    el.stickyPrevBtn.disabled = !data.hasPrevious;
    el.stickyNextBtn.disabled = !data.hasNext;
    updateStickyColorDots();
    el.stickyNoteDialog.classList.remove('hidden');
    setTimeout(() => el.stickyNoteText.focus(), 30);
  }

  function hideStickyNoteDialog() {
    state.stickyNoteData = null;
    el.stickyNoteDialog.classList.add('hidden');
  }

  function updateStickyColorDots() {
    document.querySelectorAll('[data-note-color]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-note-color') === state.stickyNoteColor);
    });
  }

  function updateLayoutModeButtons(mode) {
    document.querySelectorAll('[data-layout-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-layout-mode') === mode);
    });
  }

  // =========================================================================
  // WIRE DOM EVENTS
  // =========================================================================
  function bindEvents() {
    // Library import & drag-and-drop
    el.importBtn.addEventListener('click', () => el.epubFileInput.click());
    el.importEmptyBtn.addEventListener('click', () => el.epubFileInput.click());
    el.epubFileInput.addEventListener('change', (e) => {
      importEpubFiles(e.target.files);
      e.target.value = '';
    });

    ['dragenter', 'dragover'].forEach(evt => {
      el.libraryView.addEventListener(evt, (e) => {
        e.preventDefault();
        el.libraryView.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach(evt => {
      el.libraryView.addEventListener(evt, (e) => {
        e.preventDefault();
        el.libraryView.classList.remove('drag-over');
      });
    });
    el.libraryView.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files) {
        importEpubFiles(e.dataTransfer.files);
      }
    });

    el.langToggleLibBtn.addEventListener('click', toggleLanguage);
    el.langToggleReaderBtn.addEventListener('click', toggleLanguage);

    // File Association & Browser Extension Info Modal
    if (el.assocGuideBtn) {
      el.assocGuideBtn.addEventListener('click', openAssocModal);
    }
    if (el.assocCloseBtn) {
      el.assocCloseBtn.addEventListener('click', () => el.assocModal.classList.add('hidden'));
    }
    if (el.assocModal) {
      el.assocModal.addEventListener('click', (e) => {
        if (e.target === el.assocModal) el.assocModal.classList.add('hidden');
      });
    }

    // Top bar & bottom hover reveal
    const enterBarHover = () => {
      state.barsPinnedByHover = true;
      showBars(true);
    };
    const leaveBarHover = () => {
      state.barsPinnedByHover = false;
      if (!state.activePanel && (!state.barStatus || !state.barStatus.isBarVisible)) {
        showBars(false);
      }
    };
    [el.topHoverZone, el.topBar, el.bottomHoverZone, el.seekBar].forEach(node => {
      node.addEventListener('mouseenter', enterBarHover);
      node.addEventListener('mouseleave', leaveBarHover);
    });

    // Reader toolbar buttons
    el.backToLibBtn.addEventListener('click', closeBook);

    el.hubBtn.addEventListener('click', () => {
      if (state.activePanel === 'hub') {
        closeAllPanels(true);
      } else {
        openHubTab(state.activeHubTab || 'toc', true);
      }
    });

    document.querySelectorAll('[data-hub-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        openHubTab(btn.getAttribute('data-hub-tab'), true);
      });
    });

    el.searchBtn.addEventListener('click', () => {
      if (!state.controller) return;
      if (state.activePanel === 'search') {
        closeAllPanels(true);
      } else {
        state.controller.sendUICommand('ui_command_openSearch');
      }
    });

    el.customizeBtn.addEventListener('click', () => {
      if (!state.controller) return;
      if (state.activePanel === 'customize') {
        closeAllPanels(true);
      } else {
        state.controller.sendUICommand('ui_command_openLayoutCustomization');
      }
    });

    el.learningToolsBtn.addEventListener('click', () => {
      if (!state.controller) return;
      if (state.activePanel === 'learningTools') {
        closeAllPanels(true);
      } else {
        state.controller.sendUICommand('ui_command_openLearningTools');
      }
    });

    // Learning Tools Grammar switches & POS color pickers
    el.ltSyllablesBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isOn = el.ltSyllablesBtn.classList.contains('active');
      state.controller.sendUICommand(
        isOn ? 'ui_command_comprehensionTools_removeSyllables' : 'ui_command_comprehensionTools_addSyllables',
        isOn ? {} : { comprehensionId: 'syllables' }
      );
    });
    el.ltNounsBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isOn = el.ltNounsBtn.classList.contains('active');
      state.controller.sendUICommand(
        isOn ? 'ui_command_comprehensionTools_removeNouns' : 'ui_command_comprehensionTools_addNouns',
        isOn ? {} : { comprehensionId: 'nouns' }
      );
    });
    el.ltVerbsBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isOn = el.ltVerbsBtn.classList.contains('active');
      state.controller.sendUICommand(
        isOn ? 'ui_command_comprehensionTools_removeVerbs' : 'ui_command_comprehensionTools_addVerbs',
        isOn ? {} : { comprehensionId: 'verbs' }
      );
    });
    el.ltAdjBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isOn = el.ltAdjBtn.classList.contains('active');
      state.controller.sendUICommand(
        isOn ? 'ui_command_comprehensionTools_removeAdjectives' : 'ui_command_comprehensionTools_addAdjectives',
        isOn ? {} : { comprehensionId: 'adjectives' }
      );
    });
    el.ltLabelsBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isOn = el.ltLabelsBtn.classList.contains('active');
      state.controller.sendUICommand(
        isOn ? 'ui_command_comprehensionTools_removeLineMarkers' : 'ui_command_comprehensionTools_addLineMarkers'
      );
      el.ltLabelsBtn.classList.toggle('active', !isOn);
      el.ltLabelsBtn.setAttribute('aria-pressed', !isOn ? 'true' : 'false');
    });
    el.ltNounColorDot.addEventListener('click', () => {
      if (!state.controller) return;
      const cur = (state.learningToolsStatus && typeof state.learningToolsStatus.nounsColorIndex === 'number')
        ? state.learningToolsStatus.nounsColorIndex : 11;
      state.controller.sendUICommand('ui_command_comprehensionTools_setNounColor', { colorIndex: (cur + 1) % 12 });
    });
    el.ltVerbColorDot.addEventListener('click', () => {
      if (!state.controller) return;
      const cur = (state.learningToolsStatus && typeof state.learningToolsStatus.verbsColorIndex === 'number')
        ? state.learningToolsStatus.verbsColorIndex : 10;
      state.controller.sendUICommand('ui_command_comprehensionTools_setVerbColor', { colorIndex: (cur + 1) % 12 });
    });
    el.ltAdjColorDot.addEventListener('click', () => {
      if (!state.controller) return;
      const cur = (state.learningToolsStatus && typeof state.learningToolsStatus.adjectivesColorIndex === 'number')
        ? state.learningToolsStatus.adjectivesColorIndex : 7;
      state.controller.sendUICommand('ui_command_comprehensionTools_setAdjectiveColor', { colorIndex: (cur + 1) % 12 });
    });

    // Fixed-Layout (FXL) toolbar buttons
    el.fxlZoomOutBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_layout_fixedZoomOut');
    });
    el.fxlZoomInBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_layout_fixedZoomIn');
    });
    el.fxlFitBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isFitPage = state.barStatus && state.barStatus.fixedZoomFitToVisibility === 'Active';
      state.controller.sendUICommand(isFitPage ? 'ui_layout_fixedZoomFitToWidth' : 'ui_layout_fixedZoomFitToPage');
    });
    el.fxlPagesBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isTwoPages = state.barStatus && state.barStatus.fixedPagesLayoutVisibility === 'Active';
      state.controller.sendUICommand(isTwoPages ? 'ui_layout_fixedZoomOnePage' : 'ui_layout_fixedZoomTwoPages');
    });

    // Go-to-Page input in bottom seek bar
    el.goToPageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const label = el.goToPageInput.value.trim();
        if (label && state.controller) {
          state.controller.sendUICommand('ui_command_goToPage', { pageLabel: label });
          el.goToPageInput.blur();
        }
      }
    });

    el.bookmarkToggleBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isBookmarked = state.barStatus && state.barStatus.addRemoveBookmarkButtonVisibility === 'Active';
      state.controller.sendUICommand(isBookmarked ? 'ui_bookmark_removeCurrentPage' : 'ui_bookmark_addCurrentPage');
    });

    el.readAloudBtn.addEventListener('click', () => {
      if (!state.controller) return;
      closeAllPanels(true);
      state.controller.sendUICommand('ui_command_readOut_start');
    });

    el.saveAsBtn.addEventListener('click', () => {
      if (state.activeBookId) {
        window.location.href = `/api/books/${state.activeBookId}/download`;
      }
    });

    el.fullscreenBtn.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
      } else {
        document.exitFullscreen && document.exitFullscreen();
      }
    });

    document.querySelectorAll('[data-close-panels]').forEach(btn => {
      btn.addEventListener('click', () => closeAllPanels(true));
    });

    // Edge left/right navigation arrows
    el.navLeftBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_command_navigateLeft');
    });
    el.navRightBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_command_navigateRight');
    });

    // Bottom seek scrubber
    el.seekSlider.addEventListener('input', () => {
      state.isSeeking = true;
      const val = parseFloat(el.seekSlider.value);
      if (state.controller && !isNaN(val)) {
        state.controller.sendUICommand('ui_seek_changed', { seekValue: val });
      }
    });
    el.seekSlider.addEventListener('change', () => {
      state.isSeeking = false;
      el.seekTooltip.classList.add('hidden');
      if (state.controller) {
        state.controller.sendUICommand('ui_seek_completed', { requestImmediateNavigation: true });
      }
    });

    // Search panel
    el.searchInput.addEventListener('input', () => {
      if (state.controller) {
        state.controller.sendUICommand('ui_search_inputChanged', { searchText: el.searchInput.value });
      }
    });
    const submitSearch = () => {
      if (!state.controller) return;
      state.controller.sendUICommand('ui_search_inputChanged', { searchText: el.searchInput.value });
      state.controller.sendUICommand('ui_search_querySubmitted');
    };
    el.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitSearch();
      }
    });
    el.searchSubmitBtn.addEventListener('click', submitSearch);

    // Text Options (Customize) controls
    el.fontDecBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_layout_decreaseFontSize');
    });
    el.fontIncBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_layout_increaseFontSize');
    });
    el.spacingOffBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_layout_turnOffTextSpacing');
    });
    el.spacingOnBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_layout_turnOnTextSpacing');
    });
    el.fontFamilySelect.addEventListener('change', () => {
      state.controller && state.controller.sendUICommand('ui_layout_setFontFamily', {
        currentFontFamily: el.fontFamilySelect.value,
      });
    });

    document.querySelectorAll('[data-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        const theme = btn.getAttribute('data-theme');
        state.controller && state.controller.sendUICommand('ui_layout_setTheme', { theme });
      });
    });

    document.querySelectorAll('[data-layout-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-layout-mode');
        updateLayoutModeButtons(mode);
        state.controller && state.controller.setPageLayoutMode(mode);
      });
    });

    // Read Aloud controls
    el.raPrevBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_command_readOut_previousParagraph');
    });
    el.raNextBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_command_readOut_nextParagraph');
    });
    el.raPlayPauseBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isPlaying = state.readAloudStatus && state.readAloudStatus.togglePlaybackButtonVisibility === 'Displayed';
      state.controller.sendUICommand(isPlaying ? 'ui_command_readOut_pause' : 'ui_command_readOut_play');
    });
    el.raCloseBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_command_readOut_close');
    });
    el.raSettingsBtn.addEventListener('click', () => {
      if (!state.controller) return;
      const isOpen = state.readAloudSettings && state.readAloudSettings.isPanelVisible;
      state.controller.sendUICommand(isOpen ? 'ui_command_readOut_hideSettings' : 'ui_command_readOut_showSettings');
    });
    el.raSettingsCloseBtn.addEventListener('click', () => {
      state.controller && state.controller.sendUICommand('ui_command_readOut_hideSettings');
    });
    el.raRateSlider.addEventListener('input', () => {
      const rate = parseFloat(el.raRateSlider.value);
      el.raRateValue.textContent = rate.toFixed(1) + 'x';
      state.controller && state.controller.sendUICommand('ui_command_readOut_settings_setReadingRate', { newReadingRate: rate });
    });
    el.raVoiceSelect.addEventListener('change', () => {
      state.controller && state.controller.sendUICommand('ui_command_readOut_settings_setVoice', { newVoiceURI: el.raVoiceSelect.value });
    });

    // Selection Context Menu actions
    el.selectionMenu.querySelectorAll('[data-hl]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!state.controller || !state.selectionMenuData) return;
        state.controller.sendSelectionAction(state.selectionMenuData.menuId, 'setHighlight', btn.getAttribute('data-hl'));
        hideSelectionMenu();
      });
    });

    el.selUnderlineBtn.addEventListener('click', () => {
      if (!state.controller || !state.selectionMenuData) return;
      const underlined = state.selectionMenuData.annotationState && state.selectionMenuData.annotationState.isUnderlined;
      state.controller.sendSelectionAction(
        state.selectionMenuData.menuId,
        underlined ? 'removeUnderline' : 'setUnderline'
      );
      hideSelectionMenu();
    });

    el.selNoteBtn.addEventListener('click', () => {
      if (!state.controller || !state.selectionMenuData) return;
      state.controller.sendSelectionAction(state.selectionMenuData.menuId, 'openNote');
      hideSelectionMenu();
    });

    el.selShareBtn.addEventListener('click', () => {
      if (!state.controller || !state.selectionMenuData) return;
      state.controller.sendSelectionAction(state.selectionMenuData.menuId, 'share');
      hideSelectionMenu();
    });

    el.selCopyBtn.addEventListener('click', () => {
      if (!state.controller || !state.selectionMenuData) return;
      state.controller.sendSelectionAction(state.selectionMenuData.menuId, 'copy');
      hideSelectionMenu();
    });

    // Sticky Note Dialog actions
    document.querySelectorAll('[data-note-color]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.stickyNoteColor = btn.getAttribute('data-note-color');
        updateStickyColorDots();
      });
    });

    el.stickySaveBtn.addEventListener('click', () => {
      if (!state.controller || !state.stickyNoteData) return;
      state.controller.sendStickyNoteAction(state.stickyNoteData.viewerData, 'edit', {
        highlightColor: state.stickyNoteColor,
        textContent: el.stickyNoteText.value,
        inkBlobId: '',
      });
      state.controller.sendStickyNoteAction(state.stickyNoteData.viewerData, 'close');
      hideStickyNoteDialog();
    });

    el.stickyPrevBtn.addEventListener('click', () => {
      if (!state.controller || !state.stickyNoteData) return;
      state.controller.sendStickyNoteAction(state.stickyNoteData.viewerData, 'moveToPrevious');
    });

    el.stickyNextBtn.addEventListener('click', () => {
      if (!state.controller || !state.stickyNoteData) return;
      state.controller.sendStickyNoteAction(state.stickyNoteData.viewerData, 'moveToNext');
    });

    el.stickyDeleteBtn.addEventListener('click', () => {
      if (!state.controller || !state.stickyNoteData) return;
      state.controller.sendStickyNoteAction(state.stickyNoteData.viewerData, 'delete');
      hideStickyNoteDialog();
    });

    el.stickyCloseBtn.addEventListener('click', () => {
      if (state.controller && state.stickyNoteData) {
        state.controller.sendStickyNoteAction(state.stickyNoteData.viewerData, 'close');
      }
      hideStickyNoteDialog();
    });

    // Forward keyboard shortcuts directly to BookViewerUserInputHandler for 1:1 Legacy Edge parity
    function forwardKeyToViewer(e) {
      try {
        const vDoc = el.viewerFrame.contentDocument;
        const vWin = el.viewerFrame.contentWindow;
        if (!vDoc || !vWin) return false;
        const ev = new vWin.KeyboardEvent('keydown', {
          key: e.key,
          code: e.code,
          keyCode: e.keyCode,
          which: e.which,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          metaKey: e.metaKey,
          bubbles: true,
          cancelable: true,
        });
        vDoc.dispatchEvent(ev);
        return true;
      } catch (_) {
        return false;
      }
    }

    // Global keyboard shortcuts when focus is on the outer shell
    window.addEventListener('keydown', (e) => {
      if (!state.activeBookId || !state.controller) return;
      const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (e.key === 'Escape') {
          if (!el.stickyNoteDialog.classList.contains('hidden')) {
            el.stickyCloseBtn.click();
          } else {
            closeAllPanels(true);
            document.activeElement.blur();
          }
        }
        return;
      }

      const lowerKey = (e.key || '').toLowerCase();

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && lowerKey === 'f') {
        e.preventDefault();
        state.controller.sendUICommand('ui_command_openSearch');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && lowerKey === 'd') {
        e.preventDefault();
        if (!el.bookmarkToggleBtn.disabled) el.bookmarkToggleBtn.click();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        try {
          const vWin = el.viewerFrame.contentWindow;
          if (vWin && vWin.history) {
            if (e.key === 'ArrowLeft') vWin.history.back();
            else vWin.history.forward();
          }
        } catch (_) {}
        return;
      }
      if (e.key === 'Escape') {
        if (!el.stickyNoteDialog.classList.contains('hidden')) {
          el.stickyCloseBtn.click();
        } else if (state.activePanel) {
          closeAllPanels(true);
        } else if (!el.selectionMenu.classList.contains('hidden')) {
          hideSelectionMenu();
        } else {
          forwardKeyToViewer(e);
        }
        return;
      }

      // Forward all standard Legacy Edge BookViewer shortcuts (arrows, space, PageUp/Down,
      // Home/End, Ctrl+PageUp/Down, Ctrl+Shift+D/Y/A, Ctrl+/-/0, modal zoom +/-/0)
      const isBookShortcut =
        ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageDown', 'PageUp', ' ', 'Home', 'End', '+', '=', '-', '_', '0'].includes(e.key) ||
        (e.ctrlKey && e.shiftKey && ['d', 'y', 'a'].includes(lowerKey));
      if (isBookShortcut) {
        e.preventDefault();
        forwardKeyToViewer(e);
      }
    });

    window.addEventListener('beforeunload', () => {
      if (state.controller) state.controller.flushAll();
    });
  }

  async function openAssocModal() {
    if (!el.assocModal || !el.assocModalBody) return;
    el.assocModal.classList.remove('hidden');
    el.assocModalBody.innerHTML = '<div style="padding:16px;text-align:center;color:#666;">Loading…</div>';
    try {
      const info = await fetch('/api/system/info').then(r => r.json());
      const a = info.assoc || {};
      const extDir = a.extensionDir || `${info.rootDir}\\extension`;
      const isZh = state.lang !== 'en-US';
      el.assocModalBody.innerHTML = `
        <div class="assoc-section">
          <h4>
            <span>${isZh ? '1. 独立执行程序关联 (EdgeLegacyEpub.exe)' : '1. Standalone Executable Association'}</span>
            <span class="assoc-badge ${a.appRegistered ? 'on' : 'off'}">${a.appRegistered ? (isZh ? '已注册' : 'Registered') : (isZh ? '未注册' : 'Not registered')}</span>
          </h4>
          <div>${isZh
            ? '双击项目根目录下的 <code>associate-app.bat</code>，即可将带原版图标的 <code>EdgeLegacyEpub.exe</code> 注册到 Windows，双击任意 <code>.epub</code> 无黑框独立窗口打开（自动复用已运行服务）。'
            : 'Run <code>associate-app.bat</code> in the project root to register <code>EdgeLegacyEpub.exe</code> for <code>.epub</code> files (per-user HKCU, no admin required).'}</div>
        </div>
        <div class="assoc-section">
          <h4>
            <span>${isZh ? '2. Chrome / Edge 浏览器关联' : '2. Chrome / Edge Browser Association'}</span>
            <span class="assoc-badge ${a.browserRegistered ? 'on' : 'off'}">${a.browserRegistered ? (isZh ? '已注册' : 'Registered') : (isZh ? '未注册' : 'Not registered')}</span>
          </h4>
          <div>${isZh
            ? '双击运行 <code>associate-browser.bat</code>（选择 Edge 或 Chrome），再配合下方 MV3 扩展即可双击 <code>.epub</code> 直接在浏览器中打开并接管渲染。卸载关联请运行 <code>unassociate.bat</code>。'
            : 'Run <code>associate-browser.bat</code> (Edge or Chrome) together with the MV3 extension below. Run <code>unassociate.bat</code> to remove associations.'}</div>
        </div>
        <div class="assoc-section">
          <h4>
            <span>${isZh ? '3. Chrome / Edge 浏览器扩展 (Manifest V3)' : '3. Chrome / Edge MV3 Extension'}</span>
            <span class="assoc-badge on">${isZh ? '已就绪' : 'Ready'}</span>
          </h4>
          <div>${isZh
            ? '打开 <code>edge://extensions</code> 或 <code>chrome://extensions</code> → 开启「开发者模式」→ 点击「加载解压缩的扩展」并选择下方目录；然后进入扩展详情开启<strong>「允许访问文件网址」</strong>。'
            : 'Open <code>edge://extensions</code> or <code>chrome://extensions</code>, enable Developer mode, click Load unpacked for the folder below, and enable <strong>Allow access to file URLs</strong>.'}</div>
          <div class="assoc-path-row">
            <code title="${escapeHtml(extDir)}">${escapeHtml(extDir)}</code>
            <button id="copyExtDirBtn" class="edge-btn" type="button" style="height:28px;padding:0 10px;">${isZh ? '复制路径' : 'Copy'}</button>
          </div>
          ${a.extensionZipExists ? `<div style="margin-top:8px;font-size:12px;color:#57606a;">${isZh ? '离线分发压缩包：' : 'Packaged ZIP: '}<code>dist/edge-legacy-epub-extension.zip</code></div>` : ''}
        </div>`;
      const copyBtn = document.getElementById('copyExtDirBtn');
      if (copyBtn) {
        copyBtn.addEventListener('click', () => {
          navigator.clipboard && navigator.clipboard.writeText(extDir).then(() => showToast(t('copiedToast'))).catch(() => {});
        });
      }
    } catch (err) {
      el.assocModalBody.innerHTML = `<div style="color:#c42b1c;">${escapeHtml(err.message)}</div>`;
    }
  }

  // =========================================================================
  // BOOTSTRAP
  // =========================================================================
  async function init() {
    bindEvents();
    await loadLibrary();

    const params = new URLSearchParams(window.location.search);
    const bookParam = params.get('book');
    if (bookParam && state.books.some(b => b.id === bookParam)) {
      openBook(bookParam);
    }
  }

  init().catch(err => console.error('[Init Error]', err));
})();
