/**
 * Generates crisp Chrome/Edge extension PNG icons (`16`, `48`, `128`) from the
 * authentic extracted Legacy Edge EPUB icons and packages `extension/` into
 * `dist/edge-legacy-epub-extension.zip` for easy sharing & sideloading.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const AdmZip = require('adm-zip');

const ROOT = path.join(__dirname, '..');
const SRC_48 = path.join(ROOT, 'public', 'Assets', 'MicrosoftEdgeEPUB.targetsize-48.png');
const SRC_256 = path.join(ROOT, 'public', 'Assets', 'MicrosoftEdgeEPUB.targetsize-256.png');
const EXT_DIR = path.join(ROOT, 'extension');
const ICONS_DIR = path.join(EXT_DIR, 'icons');
const DIST_DIR = path.join(ROOT, 'dist');
const ZIP_OUT = path.join(DIST_DIR, 'edge-legacy-epub-extension.zip');

function resizePngWindows(srcPath, destPath, size) {
  const ps = `
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile('${srcPath.replace(/'/g, "''")}')
$bmp = New-Object System.Drawing.Bitmap(${size}, ${size})
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.Clear([System.Drawing.Color]::Transparent)
$g.DrawImage($img, 0, 0, ${size}, ${size})
$bmp.Save('${destPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $img.Dispose()
`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore' });
}

function generateIcons() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  const icon16 = path.join(ICONS_DIR, 'icon-16.png');
  const icon48 = path.join(ICONS_DIR, 'icon-48.png');
  const icon128 = path.join(ICONS_DIR, 'icon-128.png');

  fs.copyFileSync(SRC_48, icon48);
  if (process.platform === 'win32') {
    resizePngWindows(SRC_48, icon16, 16);
    resizePngWindows(SRC_256, icon128, 128);
  } else {
    fs.copyFileSync(SRC_48, icon16);
    fs.copyFileSync(SRC_256, icon128);
  }
  console.log('[Extension] Generated icons in:', ICONS_DIR);
}

function packZip() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const zip = new AdmZip();

  function walk(dir, prefix = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else {
        zip.addLocalFile(full, prefix);
      }
    }
  }

  walk(EXT_DIR);
  zip.writeZip(ZIP_OUT);
  console.log('[Extension] Packaged ZIP:', ZIP_OUT, `(${fs.statSync(ZIP_OUT).size} bytes)`);
}

function main() {
  generateIcons();
  packZip();
}

if (require.main === module) {
  main();
}

module.exports = { generateIcons, packZip, ZIP_OUT, EXT_DIR };
