/**
 * Runs at `document_start` on `file:///*.epub` pages to redirect immediately
 * into the extension reader before Chrome/Edge attempts to download the file.
 */
(function () {
  const url = window.location.href;
  if (!/^file:\/\/.*\.epub([?#].*)?$/i.test(url)) return;
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.runtime) {
    chrome.storage.sync.get({ interceptFileUrls: true }, (cfg) => {
      if (cfg && cfg.interceptFileUrls === false) return;
      const readerUrl = chrome.runtime.getURL(`reader.html?url=${encodeURIComponent(url)}`);
      window.location.replace(readerUrl);
    });
  }
})();
