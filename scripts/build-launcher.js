/**
 * Builds `public/Assets/EdgeLegacyEPUB.ico` (multi-resolution PNG-in-ICO from
 * the authentic extracted Microsoft Edge EPUB icons) and compiles the native
 * Windows GUI launcher `launcher/EdgeLegacyEpub.exe` (WinExe, zero console flash)
 * using the built-in .NET Framework `csc.exe` compiler.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'public', 'Assets');
const ICON_48 = path.join(ASSETS, 'MicrosoftEdgeEPUB.targetsize-48.png');
const ICON_256 = path.join(ASSETS, 'MicrosoftEdgeEPUB.targetsize-256.png');
const ICO_OUT = path.join(ASSETS, 'EdgeLegacyEPUB.ico');
const CS_SRC = path.join(ROOT, 'launcher', 'EdgeLegacyEpub.cs');
const EXE_OUT = path.join(ROOT, 'launcher', 'EdgeLegacyEpub.exe');

function buildMultiSizeIco(entries, outPath) {
  // Standard ICO header: reserved(2), type=1(2), count(2)
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  const dirBuffers = [];
  let offset = 6 + entries.length * 16;

  for (const e of entries) {
    const d = Buffer.alloc(16);
    d.writeUInt8(e.size >= 256 ? 0 : e.size, 0); // width (0 means 256)
    d.writeUInt8(e.size >= 256 ? 0 : e.size, 1); // height (0 means 256)
    d.writeUInt8(0, 2); // color palette
    d.writeUInt8(0, 3); // reserved
    d.writeUInt16LE(1, 4); // planes
    d.writeUInt16LE(32, 6); // bpp
    d.writeUInt32LE(e.data.length, 8);
    d.writeUInt32LE(offset, 12);
    dirBuffers.push(d);
    offset += e.data.length;
  }

  const ico = Buffer.concat([header, ...dirBuffers, ...entries.map(e => e.data)]);
  fs.writeFileSync(outPath, ico);
  return outPath;
}

function findCscExe() {
  const candidates = [
    'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
    'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
  ];
  return candidates.find(p => fs.existsSync(p)) || null;
}

function main() {
  if (!fs.existsSync(ICON_48) || !fs.existsSync(ICON_256)) {
    throw new Error('Missing authentic Edge EPUB PNG icons in public/Assets/');
  }

  buildMultiSizeIco(
    [
      { size: 48, data: fs.readFileSync(ICON_48) },
      { size: 256, data: fs.readFileSync(ICON_256) },
    ],
    ICO_OUT
  );
  console.log('[Launcher] Generated icon:', ICO_OUT);

  if (process.platform !== 'win32') {
    console.log('[Launcher] Skipping .exe compile on non-Windows platform.');
    return;
  }

  const csc = findCscExe();
  if (!csc) {
    console.warn('[Launcher] csc.exe not found; fallback launcher/open-epub.vbs can still be used.');
    return;
  }

  fs.mkdirSync(path.dirname(EXE_OUT), { recursive: true });
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:winexe',
      '/optimize+',
      `/win32icon:${ICO_OUT}`,
      `/out:${EXE_OUT}`,
      CS_SRC,
    ],
    { stdio: 'inherit' }
  );
  console.log('[Launcher] Compiled native launcher:', EXE_OUT);
}

if (require.main === module) {
  main();
}

module.exports = { buildMultiSizeIco, ICO_OUT, EXE_OUT };
