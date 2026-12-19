(function () {
  const $ = id => document.getElementById(id);
  let serverUrl = 'http://127.0.0.1:18420';

  chrome.storage.sync.get({ serverUrl: 'http://127.0.0.1:18420' }, (cfg) => {
    serverUrl = cfg.serverUrl || serverUrl;
    chrome.runtime.sendMessage({ type: 'check-server', serverUrl }, (resp) => {
      const b = $('serverBadge');
      if (resp && resp.ok) {
        b.textContent = '运行中';
        b.className = 'badge ok';
      } else {
        b.textContent = '离线模式';
        b.className = 'badge warn';
      }
    });
  });

  if (chrome.extension && typeof chrome.extension.isAllowedFileSchemeAccess === 'function') {
    chrome.extension.isAllowedFileSchemeAccess((allowed) => {
      const b = $('filePermBadge');
      if (allowed) {
        b.textContent = '已开启';
        b.className = 'badge ok';
      } else {
        b.textContent = '未开启';
        b.className = 'badge warn';
      }
    });
  }

  $('openReaderBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('reader.html') });
  });
  $('openLibraryBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: serverUrl });
  });
  $('openOptionsBtn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
})();
