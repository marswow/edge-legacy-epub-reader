/**
 * Host BookController Bridge
 *
 * Implements the exact two-way protocol of EdgeContent.dll's
 * `BookReadingControllerJsWrapper.cpp` + XAML host shell:
 *   - Viewer -> Host: `postMessageToHost([messageName, ...args])`
 *   - Host -> Viewer: `viewerProxy.onMessageFromHost([methodName, ...args])`
 */
window.EdgeLegacyBookController = (function () {
  class HostBookController {
    constructor(bookBundle, uiCallbacks, uiLanguage) {
      this.bookBundle = bookBundle;
      this.callbacks = uiCallbacks;
      this.uiLanguage = uiLanguage || 'zh-CN';
      this.viewerProxy = null;
      this.viewerWindow = null;
      this._storageQueue = [];
      this._storageFlushTimer = null;
      this._prefPatch = {};
      this._prefFlushTimer = null;
    }

    attachViewerWindow(win) {
      this.viewerWindow = win;
    }

    // Called by BookViewerProxy via BookControllerProxy.bindViewer(s)
    bindViewer(viewerProxy) {
      this.viewerProxy = viewerProxy;
    }

    // Called by BookControllerProxy.postExtensionMessage(...)
    postMessageToHost(messageArray) {
      if (!Array.isArray(messageArray) || messageArray.length === 0) return;
      const [msgName, ...args] = messageArray;

      switch (msgName) {
        case 'bind':
          // Must be async (matching EdgeContent.dll IPC) so BookViewer constructor
          // finishes creating `this.Er = new XamlProxy(this.Ee)` before initialize() runs!
          setTimeout(() => this._bootstrapBookViewer(), 0);
          break;

        case 'reportPublicationOpened':
          this.callbacks.onPublicationOpened && this.callbacks.onPublicationOpened(args[0]);
          break;

        case 'sendBar':
          this.callbacks.onBarUpdate && this.callbacks.onBarUpdate(this._safeJson(args[0]));
          break;

        case 'sendMainControls':
          this.callbacks.onMainControlsUpdate && this.callbacks.onMainControlsUpdate(this._safeJson(args[0]));
          break;

        case 'sendSeekBar':
          this.callbacks.onSeekBarUpdate && this.callbacks.onSeekBarUpdate(this._safeJson(args[0]));
          break;

        case 'sendTableOfContentsStatus':
          this.callbacks.onTocStatus && this.callbacks.onTocStatus(this._safeJson(args[0]));
          break;

        case 'sendTableOfContentsList':
          this.callbacks.onTocList && this.callbacks.onTocList(this._safeJson(args[0]));
          break;

        case 'sendBookmarksStatus':
          this.callbacks.onBookmarksStatus && this.callbacks.onBookmarksStatus(this._safeJson(args[0]));
          break;

        case 'sendBookmarksList':
          this.callbacks.onBookmarksList && this.callbacks.onBookmarksList(this._safeJson(args[0]));
          break;

        case 'sendAnnotationsStatus':
          this.callbacks.onAnnotationsStatus && this.callbacks.onAnnotationsStatus(this._safeJson(args[0]));
          break;

        case 'sendAnnotationsList':
          this.callbacks.onAnnotationsList && this.callbacks.onAnnotationsList(this._safeJson(args[0]));
          break;

        case 'sendSearchStatus':
          this.callbacks.onSearchStatus && this.callbacks.onSearchStatus(this._safeJson(args[0]));
          break;

        case 'sendSearchList':
          this.callbacks.onSearchList && this.callbacks.onSearchList(this._safeJson(args[0]));
          break;

        case 'sendFontFamiliesList':
          this.callbacks.onFontFamiliesList && this.callbacks.onFontFamiliesList(this._safeJson(args[0]));
          break;

        case 'sendLayoutCustomization':
          this.callbacks.onLayoutCustomization && this.callbacks.onLayoutCustomization(this._safeJson(args[0]));
          break;

        case 'sendReadOutLoudStatus':
          this.callbacks.onReadOutLoudStatus && this.callbacks.onReadOutLoudStatus(this._safeJson(args[0]));
          break;

        case 'sendReadOutLoudSettings':
          this.callbacks.onReadOutLoudSettings && this.callbacks.onReadOutLoudSettings(this._safeJson(args[0]));
          break;

        case 'sendLearningToolsStatus':
          this.callbacks.onLearningToolsStatus && this.callbacks.onLearningToolsStatus(this._safeJson(args[0]));
          break;

        case 'sendNLXRequest':
          this._handleLocalNLXRequest(args);
          break;

        case 'launchSharing':
          this.callbacks.onLaunchSharing && this.callbacks.onLaunchSharing(this._safeJson(args[0]));
          break;

        case 'sendCustomContextMenu':
          this.callbacks.onCustomContextMenu && this.callbacks.onCustomContextMenu(this._safeJson(args[0]), args[1]);
          break;

        case 'setPartsOfSpeechColors':
          if (args[0]) this._queuePrefSave({ partsOfSpeechColors: args[0] });
          break;

        case 'setLineMarkersEnabled':
          this._queuePrefSave({ lineMarkersEnabled: args[0] === 'true' || args[0] === true });
          break;

        case 'showSelectionContextUI':
          this.callbacks.onShowSelectionUI && this.callbacks.onShowSelectionUI(this._safeJson(args[0]));
          break;

        case 'closeSelectionContextUI':
          this.callbacks.onCloseSelectionUI && this.callbacks.onCloseSelectionUI(args[0]);
          break;

        case 'showStickyNote':
          this.callbacks.onShowStickyNote && this.callbacks.onShowStickyNote(this._safeJson(args[0]));
          break;

        case 'hideStickyNote':
          this.callbacks.onHideStickyNote && this.callbacks.onHideStickyNote();
          break;

        case 'copySelection':
          this.callbacks.onCopySelection && this.callbacks.onCopySelection(this._safeJson(args[0]));
          break;

        case 'saveAs':
          this.callbacks.onSaveAs && this.callbacks.onSaveAs();
          break;

        case 'setTheme':
          this.callbacks.onThemeChanged && this.callbacks.onThemeChanged(args[0]);
          if (args[0] && args[0] !== 'NoTheme') {
            this._queuePrefSave({ readingTheme: args[0] });
          }
          break;

        case 'setFontSize':
          if (args[0]) this._queuePrefSave({ fontSize: args[0] });
          break;

        case 'setFontFamily':
          if (args[0]) this._queuePrefSave({ fontFamily: args[0] });
          break;

        case 'setTextSpacing':
          if (args[0]) this._queuePrefSave({ textSpacing: args[0] });
          break;

        case 'setReadOutLoudSpeechPreferences':
          if (args[0]) this._queuePrefSave({ readOutLoudSpeechPreferences: args[0] });
          break;

        case 'sendCommandToBookDataStore': {
          const cmds = this._safeJson(args[0]);
          if (Array.isArray(cmds) && cmds.length > 0) {
            this._queueStorageCommands(cmds);
          }
          break;
        }

        case 'focusOnReadingBar':
          this.callbacks.onFocusReadingBar && this.callbacks.onFocusReadingBar();
          break;

        case 'close':
          this.flushAll();
          break;

        default:
          // Telemetry / non-essential host notifications are safely ignored
          break;
      }
    }

    // -------------------------------------------------------------------------
    // Host -> BookViewer bootstrap sequence (mirrors EdgeContent.dll exactly)
    // -------------------------------------------------------------------------
    _bootstrapBookViewer() {
      if (!this.viewerProxy || !this.bookBundle) return;
      const { bookId, meta, preferences, userData } = this.bookBundle;

      const localizedStrings = window.EdgeLegacyI18n.buildViewerLocalizedStrings(this.uiLanguage);
      const externalConfig = JSON.stringify({
        newControlsEnabled: false,
        scriptsEnabled: false,
        classroomAnnotationSharingEnabled: false,
      });

      // Apply saved page layout override (auto / 1 / 2) before initialization
      if (this.viewerWindow && typeof this.viewerWindow.__edgeLegacySetPageLayoutOverride === 'function') {
        this.viewerWindow.__edgeLegacySetPageLayoutOverride(preferences.pageLayoutMode || 'auto');
      }

      // 1. initialize(12 args)
      //    showDeprecatedNotice = "false" so Legacy Edge's 2019 deprecation banner never pops up!
      this.sendToViewer([
        'initialize',
        `/book/${bookId}/book.epub`,
        '',
        preferences.fontSize || 'Medium',
        preferences.textSpacing || 'Off',
        preferences.fontFamily || 'BookDefault',
        preferences.readingTheme || 'Light',
        preferences.readOutLoudSpeechPreferences || '',
        JSON.stringify({
          partsOfSpeechColors: preferences.partsOfSpeechColors || '',
          lineMarkersEnabled: Boolean(preferences.lineMarkersEnabled),
        }),
        externalConfig,
        JSON.stringify(localizedStrings),
        'false', // isMobile
        'false', // showDeprecatedNotice
      ]);

      // 2. onLoadingComplete(9 args)
      //    (renditionJson, title, author, publisher, tocJson, unused, pageListJson, prescanJson, initPositionJson)
      this.sendToViewer([
        'onLoadingComplete',
        JSON.stringify(meta.rendition),
        meta.title || '',
        meta.author || '',
        meta.publisher || '',
        JSON.stringify(meta.toc || []),
        '',
        JSON.stringify(meta.pageList || []),
        userData.prescanningData ? JSON.stringify(userData.prescanningData) : '',
        userData.position ? JSON.stringify(userData.position) : '',
      ]);

      // 3. sendDataCommandToViewer (sets, annotations, bookmarks)
      if (userData.initialDataCommand) {
        this.sendToViewer([
          'sendDataCommandToViewer',
          JSON.stringify(userData.initialDataCommand),
        ]);
      }
    }

    sendToViewer(msgArray) {
      if (!this.viewerProxy) return;
      try {
        this.viewerProxy.onMessageFromHost(msgArray);
      } catch (err) {
        console.error('[HostBookController] sendToViewer error:', msgArray[0], err);
      }
    }

    sendUICommand(command, params = {}) {
      this.sendToViewer([
        'sendUICommandToViewer',
        JSON.stringify({ command, ...params }),
      ]);
    }

    sendSelectionAction(menuId, actionType, highlightColor) {
      const payload = { menuId, actionType };
      if (highlightColor !== undefined) payload.highlightColor = highlightColor;
      this.sendToViewer(['selectionMenuExecuteAction', JSON.stringify(payload)]);
    }

    sendStickyNoteAction(viewerData, actionType, extra = {}) {
      this.sendToViewer([
        'stickyNoteExecuteAction',
        JSON.stringify({ viewerData, actionType, ...extra }),
      ]);
    }

    setPageLayoutMode(mode) {
      this._queuePrefSave({ pageLayoutMode: mode });
      if (this.viewerWindow && typeof this.viewerWindow.__edgeLegacySetPageLayoutOverride === 'function') {
        this.viewerWindow.__edgeLegacySetPageLayoutOverride(mode);
      }
    }

    // -------------------------------------------------------------------------
    // Debounced persistence to local Node server
    // -------------------------------------------------------------------------
    _queueStorageCommands(cmds) {
      this._storageQueue.push(...cmds);
      clearTimeout(this._storageFlushTimer);
      this._storageFlushTimer = setTimeout(() => this._flushStorage(), 250);
    }

    _flushStorage() {
      if (this._storageQueue.length === 0 || !this.bookBundle) return;
      const batch = this._storageQueue.splice(0, this._storageQueue.length);
      fetch(`/api/books/${this.bookBundle.bookId}/data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commands: batch }),
        keepalive: true,
      }).catch(err => console.warn('[Storage sync failed]', err));
    }

    _queuePrefSave(patch) {
      Object.assign(this._prefPatch, patch);
      clearTimeout(this._prefFlushTimer);
      this._prefFlushTimer = setTimeout(() => this._flushPrefs(), 200);
    }

    _flushPrefs() {
      if (Object.keys(this._prefPatch).length === 0) return;
      const patch = { ...this._prefPatch };
      this._prefPatch = {};
      fetch('/api/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
        keepalive: true,
      }).catch(err => console.warn('[Prefs sync failed]', err));
    }

    flushAll() {
      clearTimeout(this._storageFlushTimer);
      clearTimeout(this._prefFlushTimer);
      this._flushStorage();
      this._flushPrefs();
    }

    // -------------------------------------------------------------------------
    // Offline Local NLX Responder (powers BookViewer Learning Tools locally!)
    // -------------------------------------------------------------------------
    _handleLocalNLXRequest(args) {
      const [contextId, requestType, metaJson, _action, version, optionsJson, dataJson] = args;
      if (requestType === 'CancelOperation') {
        setTimeout(() => {
          this.sendToViewer(['processNLXResponse', contextId, 'OperationCancelled', '', version || '1.0', '200', '', '']);
        }, 0);
        return;
      }
      if (requestType === 'GetLinguisticModel' && window.EdgeLegacyLocalNLX) {
        const parsed = this._safeJson(dataJson);
        const text = (parsed && parsed.text) || '';
        const analyzed = window.EdgeLegacyLocalNLX.analyzeText(text, optionsJson || '');
        setTimeout(() => {
          this.sendToViewer([
            'processNLXResponse',
            contextId,
            'LinguisticModelResponse',
            metaJson || '',
            version || '1.0',
            '200',
            JSON.stringify(analyzed),
            '',
          ]);
        }, 10);
      }
    }

    _safeJson(str) {
      if (!str) return null;
      try {
        return JSON.parse(str);
      } catch {
        return null;
      }
    }
  }

  return { HostBookController };
})();
