(function () {
  const DEFAULT_SETTINGS = {
    openMode: 'auto',
    serverUrl: 'http://127.0.0.1:18420',
    interceptFileUrls: true,
    interceptWebUrls: false,
  };
  const $ = id => document.getElementById(id);

  chrome.storage.sync.get(DEFAULT_SETTINGS, (cfg) => {
    const mode = cfg.openMode || 'auto';
    const radio = document.querySelector(`input[name="openMode"][value="${mode}"]`);
    if (radio) radio.checked = true;
    $('serverUrlInput').value = cfg.serverUrl || DEFAULT_SETTINGS.serverUrl;
    $('interceptFileCb').checked = cfg.interceptFileUrls !== false;
    $('interceptWebCb').checked = Boolean(cfg.interceptWebUrls);
  });

  if (chrome.extension && typeof chrome.extension.isAllowedFileSchemeAccess === 'function') {
    chrome.extension.isAllowedFileSchemeAccess((allowed) => {
      const box = $('filePermBox');
      if (allowed) {
        box.className = 'perm-box ok';
        box.textContent = '已开启「允许访问文件网址」，双击本地 .epub 可直接由本扩展接管。';
      } else {
        box.className = 'perm-box warn';
        box.textContent = '尚未开启「允许访问文件网址」。请在浏览器扩展管理页面找到本扩展 -> 详情 -> 开启该开关。';
      }
    });
  }

  $('saveBtn').addEventListener('click', () => {
    const checked = document.querySelector('input[name="openMode"]:checked');
    const data = {
      openMode: checked ? checked.value : 'auto',
      serverUrl: ($('serverUrlInput').value || DEFAULT_SETTINGS.serverUrl).trim().replace(/\/+$/, ''),
      interceptFileUrls: $('interceptFileCb').checked,
      interceptWebUrls: $('interceptWebCb').checked,
    };
    chrome.storage.sync.set(data, () => {
      const msg = $('savedMsg');
      msg.classList.add('show');
      setTimeout(() => msg.classList.remove('show'), 2000);
    });
  });
})();
