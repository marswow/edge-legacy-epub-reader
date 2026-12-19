/**
 * Windows `.epub` File Association Manager (per-user HKCU — NO admin required!)
 *
 * Supports two association modes:
 *   1. Executable App Association (`--mode app`)
 *      Registers `launcher/EdgeLegacyEpub.exe` (or fallback `open-epub.vbs`) with
 *      the authentic Edge EPUB icon to open `.epub` files in a standalone window.
 *   2. Browser Association (`--mode browser --browser edge|chrome|auto`)
 *      Registers Microsoft Edge or Google Chrome to open `.epub` files so the
 *      accompanying MV3 browser extension takes over rendering directly.
 *
 * Also supports:
 *   --status         Output JSON status of current HKCU registrations
 *   --uninstall      Cleanly remove all HKCU keys created by this project
 *   --open-settings  Open Windows Settings -> Default Apps
 */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ICO_PATH = path.join(ROOT, 'public', 'Assets', 'EdgeLegacyEPUB.ico');
const EXE_PATH = path.join(ROOT, 'launcher', 'EdgeLegacyEpub.exe');
const VBS_PATH = path.join(ROOT, 'launcher', 'open-epub.vbs');

const APP_PROGID = 'EdgeLegacyEpubReader.App';
const BROWSER_PROGID = 'EdgeLegacyEpubReader.Browser';
const APP_REG_NAME = 'EdgeLegacyEpubReaderApp';
const BROWSER_REG_NAME = 'EdgeLegacyEpubReaderBrowser';

function findBrowser(pref = 'auto') {
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const edgeCandidates = [
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  const chromeCandidates = [
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  const edge = edgeCandidates.find(p => fs.existsSync(p)) || null;
  const chrome = chromeCandidates.find(p => fs.existsSync(p)) || null;

  if (pref === 'edge') return { name: 'Microsoft Edge', key: 'edge', exe: edge, edge, chrome };
  if (pref === 'chrome') return { name: 'Google Chrome', key: 'chrome', exe: chrome, edge, chrome };
  if (edge) return { name: 'Microsoft Edge', key: 'edge', exe: edge, edge, chrome };
  if (chrome) return { name: 'Google Chrome', key: 'chrome', exe: chrome, edge, chrome };
  return { name: null, key: null, exe: null, edge, chrome };
}

function regAdd(key, valueName, data, type = 'REG_SZ') {
  const args = ['add', key, '/f', '/t', type, '/d', String(data)];
  if (valueName === null || valueName === '') {
    args.push('/ve');
  } else {
    args.push('/v', valueName);
  }
  execFileSync('reg.exe', args, { stdio: 'ignore' });
}

function regDeleteKey(key) {
  try {
    execFileSync('reg.exe', ['delete', key, '/f'], { stdio: 'ignore' });
  } catch {}
}

function regDeleteValue(key, valueName) {
  try {
    execFileSync('reg.exe', ['delete', key, '/v', valueName, '/f'], { stdio: 'ignore' });
  } catch {}
}

function regQueryValue(key, valueName) {
  try {
    const args = ['query', key];
    if (valueName === null || valueName === '') args.push('/ve');
    else args.push('/v', valueName);
    const out = execFileSync('reg.exe', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const line = out.split(/\r?\n/).find(l => l.includes('REG_'));
    if (!line) return null;
    const parts = line.trim().split(/\s{2,}/);
    const val = parts.length >= 3 ? parts.slice(2).join('  ').trim() : null;
    return val === '(value not set)' ? null : val;
  } catch {
    return null;
  }
}

function notifyShellAssocChanged() {
  if (process.platform !== 'win32') return;
  try {
    const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellRefresh {
  [DllImport("shell32.dll")]
  public static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@
[ShellRefresh]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
`;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore' });
  } catch {}
}

function getStatus() {
  if (process.platform !== 'win32') {
    return { supported: false, appRegistered: false, browserRegistered: false };
  }
  const browsers = findBrowser('auto');
  const appCmd = regQueryValue(`HKCU\\Software\\Classes\\${APP_PROGID}\\shell\\open\\command`, '');
  const browserCmd = regQueryValue(`HKCU\\Software\\Classes\\${BROWSER_PROGID}\\shell\\open\\command`, '');
  const userChoiceProgId = regQueryValue(
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.epub\\UserChoice',
    'ProgId'
  );
  const defaultEpubProgId = regQueryValue('HKCU\\Software\\Classes\\.epub', '');
  return {
    supported: true,
    launcherExists: fs.existsSync(EXE_PATH),
    iconExists: fs.existsSync(ICO_PATH),
    launcherPath: EXE_PATH,
    browsers: {
      edge: browsers.edge,
      chrome: browsers.chrome,
    },
    appRegistered: Boolean(appCmd),
    appCommand: appCmd,
    browserRegistered: Boolean(browserCmd),
    browserCommand: browserCmd,
    currentUserChoiceProgId: userChoiceProgId,
    defaultHkcuProgId: defaultEpubProgId,
    extensionDir: path.join(ROOT, 'extension'),
    extensionZipExists: fs.existsSync(path.join(ROOT, 'dist', 'edge-legacy-epub-extension.zip')),
  };
}

function registerAppAssociation() {
  if (process.platform !== 'win32') throw new Error('File association is only supported on Windows.');
  const hasExe = fs.existsSync(EXE_PATH);
  const command = hasExe
    ? `"${EXE_PATH}" "%1"`
    : `wscript.exe "${VBS_PATH}" "%1"`;
  const icon = fs.existsSync(ICO_PATH) ? `"${ICO_PATH}",0` : (hasExe ? `"${EXE_PATH}",0` : '');
  const friendlyName = 'Edge Legacy EPUB Reader (独立程序)';

  // ProgId
  regAdd(`HKCU\\Software\\Classes\\${APP_PROGID}`, '', friendlyName);
  regAdd(`HKCU\\Software\\Classes\\${APP_PROGID}`, 'FriendlyTypeName', friendlyName);
  if (icon) regAdd(`HKCU\\Software\\Classes\\${APP_PROGID}\\DefaultIcon`, '', icon);
  regAdd(`HKCU\\Software\\Classes\\${APP_PROGID}\\shell\\open`, '', '使用 Edge 经典阅读器打开');
  regAdd(`HKCU\\Software\\Classes\\${APP_PROGID}\\shell\\open`, 'Icon', icon || `"${EXE_PATH}",0`);
  regAdd(`HKCU\\Software\\Classes\\${APP_PROGID}\\shell\\open\\command`, '', command);

  // OpenWithProgids & default HKCU class (effective immediately if no UserChoice locks .epub)
  regAdd('HKCU\\Software\\Classes\\.epub', 'Content Type', 'application/epub+zip');
  regAdd('HKCU\\Software\\Classes\\.epub', 'PerceivedType', 'document');
  regAdd('HKCU\\Software\\Classes\\.epub\\OpenWithProgids', APP_PROGID, '', 'REG_NONE');
  if (!regQueryValue('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.epub\\UserChoice', 'ProgId')) {
    regAdd('HKCU\\Software\\Classes\\.epub', '', APP_PROGID);
  }

  // Capabilities + RegisteredApplications (so it appears cleanly in Windows Default Apps!)
  const capKey = `HKCU\\Software\\EdgeLegacyEpubReader\\App\\Capabilities`;
  regAdd(capKey, 'ApplicationName', friendlyName);
  regAdd(capKey, 'ApplicationDescription', '使用提取自 Windows 10 旧版 Edge (EdgeHTML) 的 BookViewer 引擎在独立窗口中阅读 EPUB 电子书。');
  regAdd(`${capKey}\\FileAssociations`, '.epub', APP_PROGID);
  regAdd('HKCU\\Software\\RegisteredApplications', APP_REG_NAME, 'Software\\EdgeLegacyEpubReader\\App\\Capabilities');

  notifyShellAssocChanged();
  return { mode: 'app', progId: APP_PROGID, command, friendlyName };
}

function registerBrowserAssociation(browserPref = 'auto') {
  if (process.platform !== 'win32') throw new Error('File association is only supported on Windows.');
  const b = findBrowser(browserPref);
  if (!b.exe) {
    throw new Error(`未找到 ${browserPref === 'chrome' ? 'Google Chrome' : 'Microsoft Edge'} 可执行文件，请先安装对应浏览器。`);
  }
  const friendlyName = `Edge Legacy EPUB Reader (${b.name} 扩展模式)`;
  const command = `"${b.exe}" "%1"`;
  const icon = fs.existsSync(ICO_PATH) ? `"${ICO_PATH}",0` : `"${b.exe}",0`;

  // ProgId
  regAdd(`HKCU\\Software\\Classes\\${BROWSER_PROGID}`, '', friendlyName);
  regAdd(`HKCU\\Software\\Classes\\${BROWSER_PROGID}`, 'FriendlyTypeName', friendlyName);
  regAdd(`HKCU\\Software\\Classes\\${BROWSER_PROGID}\\DefaultIcon`, '', icon);
  regAdd(`HKCU\\Software\\Classes\\${BROWSER_PROGID}\\shell\\open`, '', `使用 ${b.name} (EPUB 阅读扩展) 打开`);
  regAdd(`HKCU\\Software\\Classes\\${BROWSER_PROGID}\\shell\\open`, 'Icon', icon);
  regAdd(`HKCU\\Software\\Classes\\${BROWSER_PROGID}\\shell\\open\\command`, '', command);

  // OpenWithProgids
  regAdd('HKCU\\Software\\Classes\\.epub', 'Content Type', 'application/epub+zip');
  regAdd('HKCU\\Software\\Classes\\.epub', 'PerceivedType', 'document');
  regAdd('HKCU\\Software\\Classes\\.epub\\OpenWithProgids', BROWSER_PROGID, '', 'REG_NONE');
  if (!regQueryValue('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.epub\\UserChoice', 'ProgId')) {
    regAdd('HKCU\\Software\\Classes\\.epub', '', BROWSER_PROGID);
  }

  // Capabilities + RegisteredApplications
  const capKey = `HKCU\\Software\\EdgeLegacyEpubReader\\Browser\\Capabilities`;
  regAdd(capKey, 'ApplicationName', friendlyName);
  regAdd(capKey, 'ApplicationDescription', `通过 ${b.name} 打开本地 .epub 文件，并配合 Edge Legacy EPUB Reader 扩展自动接管渲染。`);
  regAdd(`${capKey}\\FileAssociations`, '.epub', BROWSER_PROGID);
  regAdd('HKCU\\Software\\RegisteredApplications', BROWSER_REG_NAME, 'Software\\EdgeLegacyEpubReader\\Browser\\Capabilities');

  notifyShellAssocChanged();
  return { mode: 'browser', browser: b.name, progId: BROWSER_PROGID, command, friendlyName };
}

function uninstallAssociations() {
  if (process.platform !== 'win32') return { ok: true };
  regDeleteKey(`HKCU\\Software\\Classes\\${APP_PROGID}`);
  regDeleteKey(`HKCU\\Software\\Classes\\${BROWSER_PROGID}`);
  regDeleteKey('HKCU\\Software\\EdgeLegacyEpubReader');
  regDeleteValue('HKCU\\Software\\Classes\\.epub\\OpenWithProgids', APP_PROGID);
  regDeleteValue('HKCU\\Software\\Classes\\.epub\\OpenWithProgids', BROWSER_PROGID);
  regDeleteValue('HKCU\\Software\\RegisteredApplications', APP_REG_NAME);
  regDeleteValue('HKCU\\Software\\RegisteredApplications', BROWSER_REG_NAME);

  const curDef = regQueryValue('HKCU\\Software\\Classes\\.epub', '');
  if (curDef === APP_PROGID || curDef === BROWSER_PROGID) {
    regDeleteValue('HKCU\\Software\\Classes\\.epub', '');
  }
  notifyShellAssocChanged();
  return { ok: true };
}

function openDefaultAppsSettings() {
  if (process.platform !== 'win32') return;
  spawn('cmd', ['/c', 'start', '', 'ms-settings:defaultapps'], { detached: true, stdio: 'ignore' }).unref();
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let mode = null;
  let browser = 'auto';
  let statusOnly = false;
  let uninstall = false;
  let openSettings = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--mode' && args[i + 1]) mode = args[++i];
    else if (args[i] === '--browser' && args[i + 1]) browser = args[++i];
    else if (args[i] === '--status') statusOnly = true;
    else if (args[i] === '--uninstall') uninstall = true;
    else if (args[i] === '--open-settings') openSettings = true;
  }

  try {
    if (statusOnly) {
      console.log(JSON.stringify(getStatus(), null, 2));
    } else if (uninstall) {
      uninstallAssociations();
      console.log('[FileAssoc] 已移除所有 Edge Legacy EPUB Reader 的 .epub 文件关联注册表项。');
    } else if (mode === 'app') {
      const res = registerAppAssociation();
      console.log(`[FileAssoc] 已注册执行程序关联：${res.friendlyName}`);
      console.log(`[FileAssoc] 启动命令：${res.command}`);
      console.log('[FileAssoc] 若 Windows 已有其他默认 .epub 程序，请在「设置 → 应用 → 默认应用 → .epub」中选择本程序。');
    } else if (mode === 'browser') {
      const res = registerBrowserAssociation(browser);
      console.log(`[FileAssoc] 已注册浏览器关联：${res.friendlyName}`);
      console.log(`[FileAssoc] 启动命令：${res.command}`);
      console.log(`[FileAssoc] 请在 ${res.browser} 中加载 extension\\ 目录的扩展并开启「允许访问文件网址」。`);
    } else {
      console.log('Usage: node scripts/register-file-assoc.js [--mode app | --mode browser --browser edge|chrome|auto | --uninstall | --status] [--open-settings]');
    }
    if (openSettings) openDefaultAppsSettings();
  } catch (err) {
    console.error('[FileAssoc Error]', err.message);
    process.exit(1);
  }
}

module.exports = {
  getStatus,
  registerAppAssociation,
  registerBrowserAssociation,
  uninstallAssociations,
  openDefaultAppsSettings,
  findBrowser,
};
